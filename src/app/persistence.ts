// Session persistence in IndexedDB, keyed by a fast sampled hash of the file
// bytes. Markups and calibrations survive refreshes and re-opens; the PDF
// itself is never stored or uploaded anywhere.

import { state, type Markup, type Calibration, type ToolPreset } from './state';
import type { CustomColumn } from '../engine/export';
import type { Viewport } from '../engine/viewports';
import { fileHash } from '../engine/export';
import { restoreStoredSessionSnapshot } from './session-snapshot';

const DB_NAME = 'pdf2takeoff-sessions';
const STORE = 'sessions';
const PRESET_STORE = 'presets';
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        // guard BOTH stores: re-creating an existing one throws inside the
        // upgrade transaction and silently kills all persistence
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        if (!req.result.objectStoreNames.contains(PRESET_STORE)) {
          req.result.createObjectStore(PRESET_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null); // private mode / blocked storage
    }
  });
  return dbPromise;
}

interface StoredSession {
  markups: Markup[];
  calibrations: [number, Calibration][];
  viewports?: Viewport[];
  savedAt: number;
}

let saveTimer: number | undefined;
let saveGeneration = 0;

/** Cancel pending or not-yet-started autosave work before a replacement. */
export function cancelScheduledSave(): void {
  saveGeneration++;
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = undefined;
}

/** Debounced autosave — call on any state change while a document is open. */
export function scheduleSave(): void {
  if (!state.fileBytes) return;
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  const generation = ++saveGeneration;
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined;
    void save(generation);
  }, 700);
}

async function save(generation: number): Promise<void> {
  const db = await openDb();
  if (generation !== saveGeneration || !db || !state.fileBytes) return;
  const session: StoredSession = {
    markups: state.markups,
    calibrations: [...state.calibrations],
    viewports: state.viewports,
    savedAt: Date.now(),
  };
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(session, fileHash(state.fileBytes));
  } catch {
    /* storage full or unavailable */
  }
}

/** Restore the authoritative saved session for these exact bytes, including an empty takeoff. */
export interface SessionRestoreResult { restored: boolean; markups: number; hasScaleOrViewport: boolean; }

export async function restoreSession(bytes: Uint8Array): Promise<SessionRestoreResult> {
  const db = await openDb();
  if (!db) return { restored: false, markups: 0, hasScaleOrViewport: false };
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(fileHash(bytes));
      req.onsuccess = () => {
        const summary = restoreStoredSessionSnapshot(req.result, state);
        resolve({ restored: summary.restored, markups: summary.markupCount, hasScaleOrViewport: summary.hasScaleOrViewport });
      };
      req.onerror = () => resolve({ restored: false, markups: 0, hasScaleOrViewport: false });
    } catch {
      resolve({ restored: false, markups: 0, hasScaleOrViewport: false });
    }
  });
}

// --- tool library (global, not per-file) ---

const PRESET_KEY = 'default';

export async function savePresets(presets: ToolPreset[]): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(PRESET_STORE, 'readwrite');
    tx.objectStore(PRESET_STORE).put(presets, PRESET_KEY);
  } catch {
    /* storage unavailable */
  }
}

export async function loadPresets(): Promise<ToolPreset[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const req = db.transaction(PRESET_STORE, 'readonly').objectStore(PRESET_STORE).get(PRESET_KEY);
      req.onsuccess = () => {
        const list = req.result as ToolPreset[] | undefined;
        resolve(Array.isArray(list) ? list.filter((p) => p && typeof p.label === 'string') : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

const COLUMN_KEY = 'columns';

export async function saveColumns(columns: CustomColumn[]): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(PRESET_STORE, 'readwrite');
    tx.objectStore(PRESET_STORE).put(columns, COLUMN_KEY);
  } catch {
    /* storage unavailable */
  }
}

export async function loadColumns(): Promise<CustomColumn[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const req = db.transaction(PRESET_STORE, 'readonly').objectStore(PRESET_STORE).get(COLUMN_KEY);
      req.onsuccess = () => {
        const list = req.result as CustomColumn[] | undefined;
        resolve(Array.isArray(list) ? list.filter((c) => c && typeof c.formula === 'string') : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}
