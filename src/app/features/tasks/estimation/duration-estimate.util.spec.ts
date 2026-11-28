import {
  calibratedEstimateMs,
  computeBias,
  DEFAULT_ESTIMATE_MS,
  estimateDuration,
  estimateFromRules,
  LEARNING_MIN_DAYS,
  LEARNING_MIN_SAMPLES,
  MAX_ESTIMATE_MS,
  median,
  MIN_ESTIMATE_MS,
} from './duration-estimate.util';
import type { EstimateSample } from './duration-estimate.util';

const MIN = 60 * 1000;
const H = 60 * MIN;

const sample = (
  plannedMs: number,
  actualMs: number,
  day = '2026-11-20',
): EstimateSample => ({ plannedMs, actualMs, day });

/** Enough samples and days to clear both learning thresholds. */
const readySamples = (plannedMs: number, actualMs: number): EstimateSample[] =>
  Array.from({ length: LEARNING_MIN_SAMPLES }, (_, i) =>
    sample(
      plannedMs,
      actualMs,
      `2026-11-${String(10 + (i % LEARNING_MIN_DAYS)).padStart(2, '0')}`,
    ),
  );

describe('median', () => {
  it('returns the middle value for an odd count', () => {
    expect(median([3, 1, 2])).toBe(2);
  });

  it('averages the two middle values for an even count', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('returns 0 for an empty list', () => {
    expect(median([])).toBe(0);
  });
});

describe('computeBias', () => {
  it('reports a consistent overrun as a ratio above 1', () => {
    const bias = computeBias([sample(H, 1.5 * H), sample(2 * H, 3 * H)]);
    expect(bias.medianRatio).toBe(1.5);
    expect(bias.overrunShare).toBe(1);
    // deltas are 0.5h and 1h — the median of the deltas, not the delta of the medians
    expect(bias.medianDeltaMs).toBe(0.75 * H);
  });

  it('reports an underrun as a ratio below 1 and a negative delta', () => {
    const bias = computeBias([sample(H, 0.5 * H)]);
    expect(bias.medianRatio).toBe(0.5);
    expect(bias.medianDeltaMs).toBe(-0.5 * H);
    expect(bias.overrunShare).toBe(0);
  });

  it('is not moved by a single extreme overrun (median, not mean)', () => {
    const bias = computeBias([
      sample(H, 1.2 * H),
      sample(H, 1.2 * H),
      sample(H, 1.2 * H),
      sample(H, 10 * H),
    ]);
    // the mean would be 3.4x; the median stays with the bulk
    expect(bias.medianRatio).toBe(1.2);
  });

  it('ignores samples with no usable plan instead of dividing by zero', () => {
    const bias = computeBias([sample(0, 2 * H), sample(H, H)]);
    expect(bias.sampleCount).toBe(1);
    expect(bias.medianRatio).toBe(1);
  });

  it('counts distinct days, not samples', () => {
    const bias = computeBias([sample(H, H, '2026-11-20'), sample(H, H, '2026-11-20')]);
    expect(bias.sampleCount).toBe(2);
    expect(bias.dayCount).toBe(1);
  });

  it('stays in learning mode below the sample threshold', () => {
    const bias = computeBias(
      Array.from({ length: LEARNING_MIN_SAMPLES - 1 }, (_, i) =>
        sample(H, H, `2026-11-${String(10 + (i % LEARNING_MIN_DAYS)).padStart(2, '0')}`),
      ),
    );
    expect(bias.isReady).toBe(false);
  });

  it('stays in learning mode below the distinct-day threshold', () => {
    const bias = computeBias(
      Array.from({ length: LEARNING_MIN_SAMPLES }, () => sample(H, H, '2026-11-20')),
    );
    expect(bias.dayCount).toBe(1);
    expect(bias.isReady).toBe(false);
  });

  it('becomes ready once both thresholds are met', () => {
    expect(computeBias(readySamples(H, 1.5 * H)).isReady).toBe(true);
  });

  it('has no bias to report before any sample', () => {
    const bias = computeBias([]);
    expect(bias.medianRatio).toBe(1);
    expect(bias.medianDeltaMs).toBe(0);
    expect(bias.isReady).toBe(false);
  });
});

describe('calibratedEstimateMs', () => {
  it('does not apply the correction while learning', () => {
    const bias = computeBias([sample(H, 2 * H)]);
    expect(calibratedEstimateMs(H, bias)).toBe(H);
  });

  it('applies the measured ratio once ready', () => {
    const bias = computeBias(readySamples(H, 1.5 * H));
    expect(calibratedEstimateMs(H, bias)).toBe(1.5 * H);
  });

  it('clamps an absurd measured ratio instead of exploding the plan', () => {
    const bias = computeBias(readySamples(H, 40 * H));
    expect(calibratedEstimateMs(H, bias)).toBe(3 * H);
  });

  it('keeps the result inside the estimator bounds', () => {
    const bias = computeBias(readySamples(H, 0.1 * H));
    // the ratio is floored at 0.5 before the absolute bounds apply
    expect(calibratedEstimateMs(H, bias)).toBe(0.5 * H);
    const over = computeBias(readySamples(8 * H, 8 * H));
    expect(calibratedEstimateMs(8 * H, over)).toBeLessThanOrEqual(MAX_ESTIMATE_MS);
  });
});

describe('estimateFromRules', () => {
  it('reads an email task as 15 minutes', () => {
    expect(estimateFromRules('回邮件给王总')).toEqual({ ms: 15 * MIN, rule: 'email' });
  });

  it('reads a meeting task as an hour', () => {
    expect(estimateFromRules('准备周会')).toEqual({ ms: H, rule: 'meeting' });
  });

  it('reads a coding task as 45 minutes, even when it says 写', () => {
    expect(estimateFromRules('写代码修登录 bug')).toEqual({
      ms: 45 * MIN,
      rule: 'coding',
    });
  });

  it('reads a writing task as 90 minutes', () => {
    expect(estimateFromRules('写方案')).toEqual({ ms: 90 * MIN, rule: 'writing' });
  });

  it('falls back to the default when nothing matches', () => {
    // no keyword of any rule, not even the permissive 看/读
    expect(estimateFromRules('ZZZ-42')).toEqual({ ms: DEFAULT_ESTIMATE_MS });
  });
});

describe('estimateDuration', () => {
  it('is marked as learning until the bias is ready', () => {
    const result = estimateDuration('写方案', []);
    expect(result.isLearning).toBe(true);
    expect(result.source).toBe('rule');
    expect(result.ms).toBe(90 * MIN);
  });

  it('applies the calibration and stops claiming to be learning once ready', () => {
    const result = estimateDuration('写方案', readySamples(H, 1.5 * H));
    expect(result.isLearning).toBe(false);
    expect(result.source).toBe('rule+calibrated');
    expect(result.ms).toBe(135 * MIN);
  });

  it('never returns a zero or unbounded duration', () => {
    const result = estimateDuration('x', []);
    expect(result.ms).toBeGreaterThanOrEqual(MIN_ESTIMATE_MS);
    expect(result.ms).toBeLessThanOrEqual(MAX_ESTIMATE_MS);
  });
});
