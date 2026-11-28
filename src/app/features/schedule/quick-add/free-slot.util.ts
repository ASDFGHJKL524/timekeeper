/**
 * Where a new task actually goes when the user picks a time.
 *
 * Picking "现在" at 19:30 while something is booked 19:00–20:00 used to drop the
 * new task straight onto the same slot, so two blocks sat on top of each other.
 * This finds the first free start at or after the wish, keeping a real gap to
 * the neighbours: the one before it ends before this begins, and the one after
 * it starts after this ends.
 */

import { HourWeather, isGoodWeather } from '../weather/weather-fit.util';

export interface BusyBlock {
  start: number;
  end: number;
}

/** Breathing room between two tasks — the same five minutes the auto-scheduler keeps. */
export const NEIGHBOUR_GAP_MS = 5 * 60 * 1000;

/** How far ahead to look before giving up and using the last candidate. */
const SEARCH_HORIZON_MS = 24 * 60 * 60 * 1000;

const STEP_MS = 5 * 60 * 1000;

const alignUp = (ms: number, step: number): number => Math.ceil(ms / step) * step;

const overlaps = (start: number, end: number, block: BusyBlock, gap: number): boolean =>
  start < block.end + gap && end > block.start - gap;

/**
 * First start at or after `desired` where `[start, start + duration)` clears
 * every busy block (with `gap` on both sides), aligned to five minutes.
 * Returns the last candidate when the day is full, so the caller still has a
 * time to write instead of nothing.
 */
export const findFreeStart = (params: {
  desired: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  gapMs?: number;
  horizonMs?: number;
}): number => {
  const gap = params.gapMs ?? NEIGHBOUR_GAP_MS;
  const horizon = params.horizonMs ?? SEARCH_HORIZON_MS;
  const busy = [...params.busy].sort((a, b) => a.start - b.start);

  let candidate = alignUp(params.desired, STEP_MS);
  const limit = params.desired + horizon;

  while (candidate < limit) {
    const end = candidate + params.durationMs;
    const blocker = busy.find((block) => overlaps(candidate, end, block, gap));
    if (!blocker) {
      return candidate;
    }
    // Jump past the blocking block instead of crawling forward five minutes.
    candidate = alignUp(blocker.end + gap, STEP_MS);
  }

  return alignUp(params.desired, STEP_MS);
};

/** "YYYY-MM-DDTHH" for the local hour a timestamp falls in. */
const hourKeyOf = (ms: number): string => {
  const d = new Date(ms);
  const day =
    `${d.getFullYear()}-` +
    `${String(d.getMonth() + 1).padStart(2, '0')}-` +
    `${String(d.getDate()).padStart(2, '0')}`;
  return `${day}T${String(d.getHours()).padStart(2, '0')}`;
};

/** Every hour the block would touch has to be good weather. */
const blockWeatherFits = (
  start: number,
  durationMs: number,
  hourly: Readonly<Record<string, HourWeather>>,
): boolean => {
  let cursor = start;
  const end = start + durationMs;
  while (cursor < end) {
    if (!isGoodWeather(hourly[hourKeyOf(cursor)])) {
      return false;
    }
    // step to the next hour boundary so a block spanning two hours checks both
    const next = new Date(cursor);
    next.setMinutes(0, 0, 0);
    next.setHours(next.getHours() + 1);
    cursor = next.getTime();
  }
  return true;
};

/**
 * Start for an outdoor task: the first free slot whose whole span is good
 * weather. Indoor tasks, or a day without a forecast, fall back to the plain
 * first-free rule — the scheduler must never refuse to place a task because it
 * could not read the sky.
 */
export const findWeatherAwareStart = (params: {
  desired: number;
  durationMs: number;
  busy: readonly BusyBlock[];
  hourly: Readonly<Record<string, HourWeather>>;
  isOutdoor: boolean;
  latestStart?: number;
  gapMs?: number;
}): number => {
  const plain = findFreeStart({
    desired: params.desired,
    durationMs: params.durationMs,
    busy: params.busy,
    gapMs: params.gapMs,
  });
  if (!params.isOutdoor || !Object.keys(params.hourly).length) {
    return plain;
  }

  const gap = params.gapMs ?? NEIGHBOUR_GAP_MS;
  const busy = [...params.busy].sort((a, b) => a.start - b.start);
  const defaultHorizon = 18 * 60 * 60 * 1000;
  const latest = params.latestStart ?? params.desired + defaultHorizon;
  const step = 15 * 60 * 1000;

  for (
    let candidate = alignUp(params.desired, step);
    candidate <= latest;
    candidate += step
  ) {
    const end = candidate + params.durationMs;
    const blocked = busy.some(
      (block) => candidate < block.end + gap && end > block.start - gap,
    );
    if (blocked) continue;
    if (!blockWeatherFits(candidate, params.durationMs, params.hourly)) continue;
    return candidate;
  }

  // No good hour left today (or none that fits): keep the time the user asked
  // for rather than pushing an outdoor task into tomorrow without saying so.
  return plain;
};
