/**
 * What to offer when the time the user picked is already taken.
 *
 * Silently moving the task is what made the calendar untrustworthy: the user
 * asked for 14:00 and something else happened. The alternatives are computed
 * here and shown as choices, so the decision stays with the person.
 */
import { findFreeStart, NEIGHBOUR_GAP_MS, BusyBlock } from './free-slot.util';

export type ConflictChoice = 'nearest' | 'afterHours' | 'tomorrow' | 'insert' | 'keep';

export interface ConflictOption {
  choice: ConflictChoice;
  /** Epoch ms this option would schedule at. */
  at: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Is the wished slot itself occupied (or too close to something that is)? */
export const hasConflict = (params: {
  desired: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  gapMs?: number;
}): boolean => {
  const gap = params.gapMs ?? NEIGHBOUR_GAP_MS;
  const end = params.desired + params.durationMs;
  return params.busy.some(
    (block) => params.desired < block.end + gap && end > block.start - gap,
  );
};

/**
 * The four answers to "this slot is taken":
 * - nearest: the first free slot that day (what the scheduler would pick),
 * - afterHours: once the working day is over (overflow past work end),
 * - tomorrow: the same clock time tomorrow,
 * - insert: keep the wished time and push the rest of the day later,
 * - keep: leave it where the user asked, side by side with the neighbour.
 */
export const buildConflictOptions = (params: {
  desired: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  /** End of the working day, epoch ms. */
  workEnd: number;
  gapMs?: number;
}): ConflictOption[] => {
  const gap = params.gapMs ?? NEIGHBOUR_GAP_MS;
  const nearest = findFreeStart({
    desired: params.desired,
    durationMs: params.durationMs,
    busy: params.busy,
    gapMs: gap,
  });

  const afterHours = Math.max(params.workEnd, params.desired) + gap;
  const tomorrow = params.desired + DAY_MS;

  return [
    { choice: 'insert', at: params.desired },
    { choice: 'nearest', at: nearest },
    { choice: 'afterHours', at: afterHours },
    { choice: 'tomorrow', at: tomorrow },
    { choice: 'keep', at: params.desired },
  ];
};
