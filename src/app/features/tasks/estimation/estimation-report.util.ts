import type { BiasSummary } from './duration-estimate.util';

/**
 * Turns the raw plan-vs-reality measurement into the few numbers a person can
 * actually read, and one verdict.
 *
 * Deliberately returns numbers and an enum, not sentences: this file stays free
 * of UI language so the same report can be shown in the app, in a tooltip or in
 * a test without three copies of the wording.
 */

export type EstimationVerdict =
  /** Reality runs longer than the plan — you under-estimate. */
  | 'under-estimating'
  /** Reality runs shorter — you over-estimate. */
  | 'over-estimating'
  /** Within the noise band; nothing worth correcting. */
  | 'calibrated'
  /** Not enough evidence to say anything. */
  | 'unknown';

/** Ratios inside this band are treated as "close enough", not as bias. */
export const CALIBRATED_BAND = 0.1;

export interface EstimationReport {
  isReady: boolean;
  sampleCount: number;
  dayCount: number;
  /** How far the median ratio is from 1, in percent. +35 = 35% longer. */
  ratioPercent: number;
  /** Share of tasks that ran over plan, 0..100. */
  overrunPercent: number;
  /** Median overrun in ms; negative means you usually finish early. */
  medianDeltaMs: number;
  /** The worst decile overrun, so the tail is not hidden. */
  p90DeltaMs: number;
  verdict: EstimationVerdict;
  /** Samples still needed before the correction switches on (0 when ready). */
  samplesUntilReady: number;
}

const MIN_MS = 60 * 1000;

export const buildEstimationReport = (
  bias: BiasSummary,
  minimumSamples: number,
): EstimationReport => {
  const ratioPercent = Math.round((bias.medianRatio - 1) * 100);
  const overrunPercent = Math.round(bias.overrunShare * 100);

  const verdict: EstimationVerdict = !bias.isReady
    ? 'unknown'
    : bias.medianRatio > 1 + CALIBRATED_BAND
      ? 'under-estimating'
      : bias.medianRatio < 1 - CALIBRATED_BAND
        ? 'over-estimating'
        : 'calibrated';

  return {
    isReady: bias.isReady,
    sampleCount: bias.sampleCount,
    dayCount: bias.dayCount,
    ratioPercent,
    overrunPercent,
    medianDeltaMs: bias.medianDeltaMs,
    p90DeltaMs: bias.p90DeltaMs,
    verdict,
    samplesUntilReady: bias.isReady ? 0 : Math.max(0, minimumSamples - bias.sampleCount),
  };
};

/** Signed minutes for a delta, so "+27" and "-15" read at a glance. */
export const deltaToMinutes = (deltaMs: number): number => Math.round(deltaMs / MIN_MS);

/**
 * A compact duration for the tail figure: "27m", "1h 30m". Hours only appear
 * once there is an hour to show.
 */
export const formatMinutes = (minutes: number): string => {
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minutes));
  if (abs < 60) return `${sign}${abs}m`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m ? `${sign}${h}h ${m}m` : `${sign}${h}h`;
};
