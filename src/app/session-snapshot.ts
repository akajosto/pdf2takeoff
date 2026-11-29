import type { Markup, Calibration, MarkupType, Pt } from '../engine/types';
import type { Viewport } from '../engine/viewports';

export interface SessionRestoreTarget {
  markups: Markup[];
  calibrations: Map<number, Calibration>;
  viewports: Viewport[];
}
export interface SessionRestoreSummary {
  restored: boolean;
  markupCount: number;
  hasScaleOrViewport: boolean;
}

const MARKUP_TYPES: MarkupType[] = ['length', 'area', 'count', 'perimeter', 'volume', 'angle', 'note'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isPage(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function isPoint(value: unknown): value is Pt {
  return isRecord(value) && typeof value.x === 'number' && Number.isFinite(value.x) &&
    typeof value.y === 'number' && Number.isFinite(value.y);
}
function isCalibration(value: unknown): value is Calibration {
  return isRecord(value) && typeof value.source === 'string' &&
    typeof value.metersPerPt === 'number' && Number.isFinite(value.metersPerPt) && value.metersPerPt > 0;
}
function isMarkup(value: unknown): value is Markup {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id ||
      !isPage(value.page) || typeof value.label !== 'string' ||
      typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt) ||
      !MARKUP_TYPES.includes(value.type as MarkupType) ||
      !Array.isArray(value.points) || !value.points.every(isPoint)) return false;
  const minimum = value.type === 'length' ? 2 :
    ['area', 'perimeter', 'volume', 'angle'].includes(String(value.type)) ? 3 : 1;
  return value.points.length >= minimum &&
    (value.calibration === undefined || isCalibration(value.calibration));
}
function isViewport(value: unknown): value is Viewport {
  return isRecord(value) && typeof value.id === 'string' && !!value.id &&
    isPage(value.page) && Array.isArray(value.points) && value.points.length >= 3 &&
    value.points.every(isPoint) && isCalibration({ source: value.source, metersPerPt: value.metersPerPt });
}

/** Restore any meaningful saved drawing state, including scale-only sessions.
 * Invalid snapshots are ignored atomically rather than partially applied.
 */
export function restoreStoredSessionSnapshot(
  value: unknown,
  target: SessionRestoreTarget,
): SessionRestoreSummary {
  if (!isRecord(value) || !Array.isArray(value.markups)) return { restored: false, markupCount: 0, hasScaleOrViewport: false };

  const markups = value.markups;
  if (!markups.every(isMarkup) || new Set(markups.map((m) => m.id)).size !== markups.length) {
    return { restored: false, markupCount: 0, hasScaleOrViewport: false };
  }

  const rawCalibrations = value.calibrations === undefined ? [] : value.calibrations;
  if (!Array.isArray(rawCalibrations) || !rawCalibrations.every((entry) =>
    Array.isArray(entry) && entry.length === 2 && isPage(entry[0]) && isCalibration(entry[1]))) {
    return { restored: false, markupCount: 0, hasScaleOrViewport: false };
  }
  const calibrations = rawCalibrations as [number, Calibration][];
  if (new Set(calibrations.map(([page]) => page)).size !== calibrations.length) {
    return { restored: false, markupCount: 0, hasScaleOrViewport: false };
  }

  const rawViewports = value.viewports === undefined ? [] : value.viewports;
  if (!Array.isArray(rawViewports) || !rawViewports.every(isViewport) ||
      new Set(rawViewports.map((v) => v.id)).size !== rawViewports.length) {
    return { restored: false, markupCount: 0, hasScaleOrViewport: false };
  }
  const viewports = rawViewports as Viewport[];
  // A valid stored snapshot is authoritative even when it contains zero
  // measurements, scales, or viewports. An intentionally empty takeoff must
  // clear older annotations embedded in the PDF rather than resurrect them.
  target.markups = markups;
  target.calibrations = new Map([...target.calibrations, ...calibrations]);
  target.viewports = viewports;
  return { restored: true, markupCount: markups.length, hasScaleOrViewport: calibrations.length > 0 || viewports.length > 0 };
}
