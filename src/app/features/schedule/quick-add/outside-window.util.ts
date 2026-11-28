/**
 * Putting a task outside the working window.
 *
 * Rest and homework do not belong inside the hours that are reserved for work:
 * a break at 14:00 is not a break from anything, and homework slid into the
 * afternoon is work with a different name. This finds a free slot before the
 * day starts or after it ends, preferring the side nearest to what the user
 * asked for.
 */

export interface BusyBlock {
  start: number;
  end: number;
}

const MINUTE = 60 * 1000;
const STEP_MS = 15 * MINUTE;
/** Same breathing room the rest of the scheduler keeps. */
export const NEIGHBOUR_GAP_MS = 5 * MINUTE;

const alignUp = (ms: number, step: number): number => Math.ceil(ms / step) * step;

const fits = (params: {
  start: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  gapMs: number;
}): boolean => {
  const end = params.start + params.durationMs;
  return !params.busy.some(
    (block) =>
      params.start < block.end + params.gapMs && end > block.start - params.gapMs,
  );
};

/**
 * Earliest free start in `[from, to)` that fits, or null.
 */
const scan = (params: {
  from: number;
  to: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  gapMs: number;
}): number | null => {
  for (
    let start = alignUp(params.from, STEP_MS);
    start + params.durationMs <= params.to;
    start += STEP_MS
  ) {
    if (
      fits({
        start,
        durationMs: params.durationMs,
        busy: params.busy,
        gapMs: params.gapMs,
      })
    ) {
      return start;
    }
  }
  return null;
};

/**
 * A start outside `[workStart, workEnd)` — after work when the wish is at or
 * past the working day, before work when it is earlier, after work when it is
 * inside (the working day is for work). Null when neither side has room.
 */
export const findStartOutsideWorkWindow = (params: {
  desired: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  workStart: number;
  workEnd: number;
  /** How early the day may start, e.g. 07:00. */
  dayStart: number;
  /** How late the day may run, e.g. 23:00. */
  dayEnd: number;
  gapMs?: number;
}): number | null => {
  const gap = params.gapMs ?? NEIGHBOUR_GAP_MS;
  const afterFrom = Math.max(params.desired, params.workEnd + gap);
  const after = scan({
    from: afterFrom,
    to: params.dayEnd,
    durationMs: params.durationMs,
    busy: params.busy,
    gapMs: gap,
  });
  const beforeTo = Math.min(params.workStart - gap, params.dayEnd);
  const before = scan({
    from: params.dayStart,
    to: beforeTo,
    durationMs: params.durationMs,
    busy: params.busy,
    gapMs: gap,
  });

  if (params.desired < params.workStart) {
    return before ?? after;
  }
  return after ?? before;
};
