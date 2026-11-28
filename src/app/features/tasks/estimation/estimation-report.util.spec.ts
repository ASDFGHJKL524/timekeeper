import {
  buildEstimationReport,
  deltaToMinutes,
  formatMinutes,
} from './estimation-report.util';
import type { BiasSummary } from './duration-estimate.util';

const H = 60 * 60 * 1000;

const bias = (overrides: Partial<BiasSummary> = {}): BiasSummary => ({
  sampleCount: 30,
  dayCount: 5,
  medianRatio: 1,
  medianDeltaMs: 0,
  overrunShare: 0.5,
  p90DeltaMs: 0,
  isReady: true,
  ...overrides,
});

describe('buildEstimationReport', () => {
  it('says nothing while the evidence is not ready', () => {
    const report = buildEstimationReport(bias({ isReady: false, sampleCount: 12 }), 20);
    expect(report.verdict).toBe('unknown');
    expect(report.samplesUntilReady).toBe(8);
  });

  it('calls a consistent overrun under-estimating', () => {
    const report = buildEstimationReport(bias({ medianRatio: 1.35 }), 20);
    expect(report.verdict).toBe('under-estimating');
    expect(report.ratioPercent).toBe(35);
  });

  it('calls a consistent underrun over-estimating', () => {
    const report = buildEstimationReport(bias({ medianRatio: 0.7 }), 20);
    expect(report.verdict).toBe('over-estimating');
    expect(report.ratioPercent).toBe(-30);
  });

  it('treats a small deviation as calibrated, not as bias', () => {
    expect(buildEstimationReport(bias({ medianRatio: 1.05 }), 20).verdict).toBe(
      'calibrated',
    );
    expect(buildEstimationReport(bias({ medianRatio: 0.95 }), 20).verdict).toBe(
      'calibrated',
    );
    expect(buildEstimationReport(bias({ medianRatio: 1.05 }), 20).ratioPercent).toBe(5);
  });

  it('reports the share that ran over, in percent', () => {
    expect(buildEstimationReport(bias({ overrunShare: 0.8 }), 20).overrunPercent).toBe(
      80,
    );
  });

  it('stops asking for samples once it is ready', () => {
    expect(buildEstimationReport(bias({ isReady: true }), 20).samplesUntilReady).toBe(0);
  });

  it('passes the tail through instead of hiding it behind the median', () => {
    const report = buildEstimationReport(
      bias({ medianDeltaMs: 10 * 60 * 1000, p90DeltaMs: H }),
      20,
    );
    expect(report.medianDeltaMs).toBe(10 * 60 * 1000);
    expect(report.p90DeltaMs).toBe(H);
  });
});

describe('deltaToMinutes', () => {
  it('rounds to whole signed minutes', () => {
    expect(deltaToMinutes(27 * 60 * 1000)).toBe(27);
    expect(deltaToMinutes(-15.4 * 60 * 1000)).toBe(-15);
    expect(deltaToMinutes(0)).toBe(0);
  });
});

describe('formatMinutes', () => {
  it('shows bare minutes under an hour', () => {
    expect(formatMinutes(45)).toBe('45m');
  });

  it('adds hours once there is one', () => {
    expect(formatMinutes(90)).toBe('1h 30m');
    expect(formatMinutes(120)).toBe('2h');
  });

  it('keeps the sign on a negative figure', () => {
    expect(formatMinutes(-90)).toBe('-1h 30m');
    expect(formatMinutes(-20)).toBe('-20m');
  });
});
