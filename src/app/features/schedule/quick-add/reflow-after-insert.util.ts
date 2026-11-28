/**
 * Inserting a task in the middle of a full day: everything after it slides
 * later, and the slide keeps the same rest rhythm the auto-scheduler uses —
 * five minutes between tasks, ten after fifty minutes of focus, twenty after
 * two hours.
 *
 * Only the tasks that actually collide move; the rest keep their time.
 */

export interface ReflowBlock {
  id: string;
  start: number;
  end: number;
}

const MINUTE = 60 * 1000;

export const SWITCH_GAP_MS = 5 * MINUTE;
export const REST_AFTER_MS = 50 * MINUTE;
export const REST_MS = 10 * MINUTE;
export const LONG_REST_AFTER_MS = 120 * MINUTE;
export const LONG_REST_MS = 20 * MINUTE;

/** How much rest the stretch before needs before the next block may start. */
export const restForFocus = (continuousFocusMs: number): number => {
  if (continuousFocusMs >= LONG_REST_AFTER_MS) return LONG_REST_MS;
  if (continuousFocusMs >= REST_AFTER_MS) return REST_MS;
  return SWITCH_GAP_MS;
};

/**
 * Returns the blocks that had to move, with their new start (and the end that
 * follows from the same length). The inserted block itself is not returned.
 */
export const reflowAfterInsert = (params: {
  blocks: readonly ReflowBlock[];
  inserted: ReflowBlock;
  /**
   * Focus already banked when the insertion starts (the task that ends right
   * before it). Without it the rest after the new task would be sized from the
   * new task alone, which under-breaks a long morning.
   */
  focusBeforeMs?: number;
}): { id: string; start: number; end: number }[] => {
  const { inserted } = params;
  const later = params.blocks
    .filter((block) => block.id !== inserted.id && block.start >= inserted.start)
    .sort((a, b) => a.start - b.start);

  let cursor = inserted.end;
  let continuousFocusMs = (params.focusBeforeMs ?? 0) + (inserted.end - inserted.start);
  const moved: { id: string; start: number; end: number }[] = [];

  for (const block of later) {
    const gap = restForFocus(continuousFocusMs);
    const earliest = cursor + gap;
    const start = Math.max(block.start, earliest);
    const length = block.end - block.start;
    if (start !== block.start) {
      moved.push({ id: block.id, start, end: start + length });
      continuousFocusMs += length;
    } else {
      // It already clears the insertion; the focus stretch continues.
      continuousFocusMs += length;
    }
    cursor = start + length;
  }

  return moved;
};
