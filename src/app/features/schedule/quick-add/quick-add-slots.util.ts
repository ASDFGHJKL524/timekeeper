/**
 * The four buttons the capture capsule offers after a title is typed.
 *
 * They are generated from the clock: an evening user must not be offered
 * "this morning", so every option is in the future and they run forward from
 * now until tomorrow evening.
 */
export interface QuickAddSlot {
  /** Button text: `现在`, `22:00`, `明早`, … */
  label: string;
  /** Epoch ms the task lands on. */
  at: number;
}

/** One row of buttons on a 390px phone. */
const MAX_SLOTS = 4;
/** Nothing closer than this to the previous option, and nothing too soon. */
const MIN_LEAD_MS = 60 * 60 * 1000;

/** Same-day anchors worth offering, in hours. Only future ones survive. */
const TODAY_ANCHORS = [12, 14, 18, 20, 22];

/** Tomorrow's anchors, with labels that stay short enough for a 1/4-width button. */
const TOMORROW_ANCHORS: readonly { hour: number; label: string }[] = [
  { hour: 9, label: '明早' },
  { hour: 14, label: '明下午' },
  { hour: 19, label: '明晚' },
];

const roundUpToFiveMinutes = (now: Date): number =>
  Math.ceil(now.getTime() / (5 * 60 * 1000)) * 5 * 60 * 1000;

const atHour = (now: Date, dayOffset: number, hour: number): number =>
  new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    hour,
    0,
    0,
    0,
  ).getTime();

const hourLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

export const buildQuickAddSlots = (now: Date): QuickAddSlot[] => {
  const start = roundUpToFiveMinutes(now);
  const earliest = start + MIN_LEAD_MS;
  const slots: QuickAddSlot[] = [{ label: '现在', at: start }];

  const candidates: QuickAddSlot[] = [];
  for (const hour of TODAY_ANCHORS) {
    const at = atHour(now, 0, hour);
    if (at >= earliest) {
      candidates.push({ label: hourLabel(hour), at });
    }
  }
  for (const anchor of TOMORROW_ANCHORS) {
    candidates.push({ label: anchor.label, at: atHour(now, 1, anchor.hour) });
  }

  for (const candidate of candidates) {
    if (slots.length >= MAX_SLOTS) {
      break;
    }
    const previous = slots[slots.length - 1];
    if (candidate.at - previous.at < MIN_LEAD_MS) {
      continue;
    }
    slots.push(candidate);
  }

  return slots;
};
