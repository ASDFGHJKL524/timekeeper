/**
 * The arithmetic behind dragging a duration pill, kept away from the DOM.
 *
 * Dragging is the part that goes subtly wrong: a pixel delta has to become a
 * sensible number of minutes, land on a step a human would pick, and never
 * collapse a task to zero or grow it past a day. Those rules are pure, so they
 * are tested here rather than discovered while dragging in a long task list.
 */

/** Durations snap to this, so dragging produces 45m / 50m, never 47m. */
export const DURATION_STEP_MIN = 5;
/** A task shorter than this is not worth a schedule slot. */
export const DURATION_MIN_MIN = 5;
/** Beyond this the user is planning a project, not a task. */
export const DURATION_MAX_MIN = 8 * 60;

const MIN_MS = 60 * 1000;

/** Snaps to the step and keeps the result inside the allowed range. */
export const snapDurationMinutes = (
  minutes: number,
  step: number = DURATION_STEP_MIN,
): number => {
  if (!Number.isFinite(minutes)) return DURATION_MIN_MIN;
  const snapped = Math.round(minutes / step) * step;
  return Math.min(DURATION_MAX_MIN, Math.max(DURATION_MIN_MIN, snapped));
};

/**
 * The new duration after dragging `deltaPx` at `pxPerMinute`.
 *
 * A non-positive `pxPerMinute` would make the drag direction meaningless (and
 * dividing by it would produce Infinity), so the base duration is returned
 * unchanged instead of a nonsense value.
 */
export const durationAfterDrag = (params: {
  baseMs: number;
  deltaPx: number;
  pxPerMinute: number;
  step?: number;
}): number => {
  const { baseMs, deltaPx, pxPerMinute, step } = params;
  if (!(pxPerMinute > 0) || !Number.isFinite(deltaPx)) {
    return baseMs;
  }
  const baseMinutes = (Number.isFinite(baseMs) ? baseMs : 0) / MIN_MS;
  const draggedMinutes = deltaPx / pxPerMinute;
  const minutes = snapDurationMinutes(baseMinutes + draggedMinutes, step);
  return minutes * MIN_MS;
};

/**
 * A user's "that was quicker/slower than you said" correction.
 *
 * This is the only honest way a button can produce calibration evidence: the
 * button does not know the real duration, but the *number it writes back* is a
 * duration the user chose, so the ratio between the old estimate and the new
 * one is a real assertion about the task, not a fabricated measurement.
 */
export type EstimateFeedback = 'quicker' | 'slower';

/** How much a single feedback click moves the estimate. */
export const FEEDBACK_FACTOR = 1.5;

export const durationAfterFeedback = (
  baseMs: number,
  feedback: EstimateFeedback,
): number => {
  const factor = feedback === 'slower' ? FEEDBACK_FACTOR : 1 / FEEDBACK_FACTOR;
  const minutes = snapDurationMinutes(((baseMs || 0) / MIN_MS) * factor);
  return minutes * MIN_MS;
};

/**
 * The sample a feedback click contributes: what the plan said versus what the
 * user just asserted. `undefined` when there is no prior estimate to compare
 * against — a correction with nothing to correct is not evidence.
 */
export const feedbackSample = (params: {
  previousMs: number;
  correctedMs: number;
}): { plannedMs: number; actualMs: number } | undefined => {
  if (!(params.previousMs > 0)) return undefined;
  return { plannedMs: params.previousMs, actualMs: params.correctedMs };
};
