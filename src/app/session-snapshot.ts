import type { Markup, Calibration } from '../engine/types';
import type { Viewport } from '../engine/viewports';

export interface StoredSessionSnapshot {
  markups: Markup[];
  calibrations: [number, Calibration][];
  viewports?: Viewport[];
}
export interface SessionRestoreTarget {
  markups: Markup[];
  calibrations: Map<number, Calibration>;
  viewports: Viewport[];
}
export interface SessionRestoreSummary {
  restored: boolean;
  markupCount: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isCalibration(value: unknown): value is Calibration {
  return isRecord(value) && typeof value.source === 'string' &&
    typeof value.metersPerPt === 'number' && Number.isFinite(value.metersPerPt) && value.metersPerPt > 0;
}

/** Restore any meaningful saved drawing state, including scale-only sessions. */
export function restoreStoredSessionSnapshot(
  value: unknown,
  target: SessionRestoreTarget,
): SessionRestoreSummary {
  if (!isRecord(value) || !Array.isArray(value.markups)) return { restored: false, markupCount: 0 };

  const markups = value.markups as Markup[];
  const calibrations = Array.isArray(value.calibrations)
    ? value.calibrations.filter((entry): entry is [number, Calibration] =>
        Array.isArray(entry) && entry.length === 2 &&
        typeof entry[0] === 'number' && Number.isSafeInteger(entry[0]) && entry[0] > 0 && isCalibration(entry[1]))
    : [];
  const viewports = Array.isArray(value.viewports) ? value.viewports as Viewport[] : [];
  const restored = markups.length > 0 || calibrations.length > 0 || viewports.length > 0;
  if (!restored) return { restored: false, markupCount: 0 };

  target.markups = markups;
  target.calibrations = new Map(calibrations);
  target.viewports = viewports;
  return { restored: true, markupCount: markups.length };
}
