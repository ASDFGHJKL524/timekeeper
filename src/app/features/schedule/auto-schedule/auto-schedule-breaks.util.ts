/**
 * Turns a back-to-back auto-schedule layout into a day a person can actually
 * work through.
 *
 * The layout the schedule projection produces is dense: it packs tasks against
 * each other and against meetings. That is the right packing for "does it fit",
 * and the wrong one for "can I keep going", so this pass re-anchors every task
 * in its original order with rest inserted:
 *
 * - 5 minutes between tasks (context switch, not a break),
 * - 10 minutes after 50 minutes of continuous focus,
 * - 20 minutes after two hours,
 * - a protected lunch window, and
 * - nothing before the current time or after the end of the day.
 *
 * The rules are the standard work-rest split from human-factors practice
 * (ultradian ~90 minute focus ceiling, short breaks much more often than long
 * ones), not a preference; the numbers live here so they can be changed in one
 * place.
 */

export interface BreakAwareItem {
  taskId: string;
  start: number;
  end: number;
}

export type PlannedBreakKind = 'rest' | 'longRest' | 'lunch';

export interface PlannedBreak {
  start: number;
  end: number;
  kind: PlannedBreakKind;
}

export interface BreakInsertion {
  items: BreakAwareItem[];
  breaks: PlannedBreak[];
  /** Tasks that no longer fit once the rests were inserted. */
  unplacedTaskIds: string[];
}

const MINUTE = 60 * 1000;

/** Context switch between two tasks — not counted as rest, just as a gap. */
export const SWITCH_GAP_MS = 5 * MINUTE;
/** Continuous focus that earns a short break. */
export const REST_AFTER_MS = 50 * MINUTE;
/** Short break length. */
export const REST_MS = 10 * MINUTE;
/** Continuous focus that earns a long break. */
export const LONG_REST_AFTER_MS = 120 * MINUTE;
/** Long break length. */
export const LONG_REST_MS = 20 * MINUTE;
/** Lunch is protected: no task may run through it. 11:30, in minutes of the day. */
export const LUNCH_START_MINUTES = 690;
export const LUNCH_END_MINUTES = 13 * 60;

const alignUp = (ms: number, step: number): number => Math.ceil(ms / step) * step;

const startOfLocalDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const minutesIntoDay = (ms: number): number => (ms - startOfLocalDay(ms)) / MINUTE;

const atMinutesIntoDay = (ms: number, minutes: number): number => {
  const dayStart = startOfLocalDay(ms);
  const offset = minutes * MINUTE;
  return dayStart + offset;
};

/**
 * Re-anchors `items` (already in the order they should be worked) so the day
 * contains rest. `now` keeps today's plan out of the past; `dayEnd` is the hard
 * stop (normally the end of the day itself).
 */
export const insertBreaks = (params: {
  items: readonly BreakAwareItem[];
  now: number;
  /** Earliest allowed start today (work start), if the user set one. */
  dayStart?: number;
  dayEnd?: number;
}): BreakInsertion => {
  const { items, now } = params;
  const dayEnd = params.dayEnd ?? atMinutesIntoDay(now, 24 * 60) - MINUTE;
  // Never before now, and never before the working day the user defined.
  const earliestStart = Math.max(now, params.dayStart ?? now);
  const breaks: PlannedBreak[] = [];
  const placed: BreakAwareItem[] = [];
  const unplacedTaskIds: string[] = [];

  let cursor = alignUp(earliestStart, 5 * MINUTE);
  let continuousFocusMs = 0;
  let lastEnd: number | null = null;

  for (const item of items) {
    const duration = Math.max(item.end - item.start, SWITCH_GAP_MS);

    // Never earlier than the projection said, never in the past.
    let start = Math.max(item.start, cursor);
    start = alignUp(start, 5 * MINUTE);

    // Protect lunch: a task must not run into the window.
    const startMinutes = minutesIntoDay(start);
    const durationMinutes = duration / MINUTE;
    const endMinutes = startMinutes + durationMinutes;
    if (startMinutes < LUNCH_END_MINUTES && endMinutes > LUNCH_START_MINUTES) {
      const lunchStart = Math.max(
        atMinutesIntoDay(start, LUNCH_START_MINUTES),
        lastEnd ?? start,
      );
      const lunchEnd = atMinutesIntoDay(start, LUNCH_END_MINUTES);
      if (lunchEnd > lunchStart) {
        breaks.push({ start: lunchStart, end: lunchEnd, kind: 'lunch' });
      }
      start = lunchEnd;
      continuousFocusMs = 0;
    }

    const end = start + duration;
    if (end > dayEnd) {
      unplacedTaskIds.push(item.taskId);
      continue;
    }

    // Rest earned by the previous stretch of work.
    if (lastEnd !== null) {
      const gap = start - lastEnd;
      let neededRest = 0;
      if (continuousFocusMs >= LONG_REST_AFTER_MS) {
        neededRest = LONG_REST_MS;
      } else if (continuousFocusMs >= REST_AFTER_MS) {
        neededRest = REST_MS;
      }

      if (neededRest > 0 && gap < neededRest) {
        const restStart = lastEnd;
        start = alignUp(lastEnd + neededRest, 5 * MINUTE);
        breaks.push({
          start: restStart,
          end: start,
          kind: neededRest === LONG_REST_MS ? 'longRest' : 'rest',
        });
        continuousFocusMs = 0;
      } else if (gap >= REST_MS) {
        // A real break already exists in the layout; the focus stretch ended.
        continuousFocusMs = 0;
      }
    }

    placed.push({ taskId: item.taskId, start, end: start + duration });
    continuousFocusMs += duration;
    lastEnd = start + duration;
    cursor = lastEnd + SWITCH_GAP_MS;
  }

  return { items: placed, breaks, unplacedTaskIds };
};
