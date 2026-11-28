/**
 * Duration estimation and the bias measurement behind it.
 *
 * A planner is only as good as its task durations: the schedule lays work out
 * from `timeEstimate`, so a missing or systematically low estimate silently
 * overbooks the day. Two pieces live here:
 *
 * 1. a cheap rule prior, so a task never enters the schedule with no duration;
 * 2. a measurement of how far the plan and reality diverge, so the prior can be
 *    corrected by the user's own behaviour instead of by a guess.
 *
 * The second one is the point. While there is not enough evidence the correction
 * stays off (`isReady: false`) and the estimate is reported as "learning" — a
 * planner that pretends to be calibrated on day one is lying.
 */

/** A task no longer needs a smaller slot than this. */
export const MIN_ESTIMATE_MS = 5 * 60 * 1000;
/** Nobody schedules a single task longer than this through the estimator. */
export const MAX_ESTIMATE_MS = 8 * 60 * 60 * 1000;
/** Used when no rule matches. */
export const DEFAULT_ESTIMATE_MS = 30 * 60 * 1000;

/** Below either threshold the measured bias is noise, not a calibration. */
export const LEARNING_MIN_SAMPLES = 20;
export const LEARNING_MIN_DAYS = 3;

/**
 * One finished task, as evidence: what the plan reserved and what it actually
 * took. `actualMs` is tracked time, never a second estimate.
 */
export interface EstimateSample {
  plannedMs: number;
  actualMs: number;
  /** Local day (YYYY-MM-DD) the work landed on, for the distinct-days check. */
  day?: string;
  /** Grouping key (project or tag id) for a per-category view later. */
  category?: string;
}

export interface BiasSummary {
  /** Samples that carried a usable plan (> 0). */
  sampleCount: number;
  /** Distinct days covered, when the samples carry one. */
  dayCount: number;
  /**
   * Median of actual / planned. 1.35 means "takes 35% longer than planned".
   * Median, not mean: one three-hour overrun must not move the number that
   * every future estimate is multiplied by.
   */
  medianRatio: number;
  /** Median of actual - planned in ms. Positive = you ran over. */
  medianDeltaMs: number;
  /** Share of samples that ran over plan, 0..1. */
  overrunShare: number;
  /** The 90th percentile overrun, so the tail is visible instead of averaged away. */
  p90DeltaMs: number;
  /** True once there is enough evidence to correct estimates with. */
  isReady: boolean;
}

export type EstimateSource = 'rule' | 'default' | 'rule+calibrated';

export interface EstimateResult {
  ms: number;
  source: EstimateSource;
  /** The keyword rule that matched, so "why 2 hours?" stays answerable. */
  rule?: string;
  /** True while the bias is still being measured and not yet applied. */
  isLearning: boolean;
  bias: BiasSummary;
}

const clamp = (ms: number): number =>
  Math.min(MAX_ESTIMATE_MS, Math.max(MIN_ESTIMATE_MS, Math.round(ms)));

export const median = (values: readonly number[]): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const percentile = (values: readonly number[], p: number): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
};

/**
 * Measures plan-vs-reality. Samples without a usable plan are dropped: a ratio
 * against zero is infinite and would poison every later estimate.
 */
export const computeBias = (samples: readonly EstimateSample[]): BiasSummary => {
  const usable = samples.filter((s) => s.plannedMs > 0 && s.actualMs >= 0);
  const ratios = usable.map((s) => s.actualMs / s.plannedMs);
  const deltas = usable.map((s) => s.actualMs - s.plannedMs);
  const days = new Set(
    usable
      .map((s) => s.day)
      .filter((d): d is string => typeof d === 'string' && d.length > 0),
  );
  const overruns = deltas.filter((d) => d > 0).length;

  return {
    sampleCount: usable.length,
    dayCount: days.size,
    medianRatio: ratios.length ? median(ratios) : 1,
    medianDeltaMs: deltas.length ? median(deltas) : 0,
    overrunShare: usable.length ? overruns / usable.length : 0,
    p90DeltaMs: percentile(deltas, 0.9),
    isReady: usable.length >= LEARNING_MIN_SAMPLES && days.size >= LEARNING_MIN_DAYS,
  };
};

/**
 * Applies the measured ratio to a base estimate.
 *
 * Multiplicative on purpose: people under-plan proportionally ("that's a two
 * hour job" that takes three), not by a fixed number of minutes. The ratio is
 * clamped so a few pathological samples cannot explode the plan, and it is only
 * applied once the evidence is ready.
 */
export const calibratedEstimateMs = (baseMs: number, bias: BiasSummary): number => {
  if (!bias.isReady) return clamp(baseMs);
  const ratio = Math.min(3, Math.max(0.5, bias.medianRatio));
  return clamp(baseMs * ratio);
};

interface DurationRule {
  readonly label: string;
  readonly pattern: RegExp;
  readonly ms: number;
}

const MIN = 60 * 1000;

/**
 * Ordered, first match wins — the earliest entries are the most specific.
 * Deliberately small and explainable: a user can see why "回邮件" became 15
 * minutes, which matters more than a marginally better opaque guess.
 */
const DURATION_RULES: readonly DurationRule[] = [
  { label: 'email', pattern: /邮件|回信|回复|mail|inbox|e-?mail/i, ms: 15 * MIN },
  { label: 'call', pattern: /电话|通话|打个|call|calling/i, ms: 15 * MIN },
  {
    label: 'meeting',
    pattern: /开会|会议|讨论|评审|对齐|周会|例会|日会|meeting|sync|standup|review/i,
    ms: 60 * MIN,
  },
  // Coding before writing: "写代码" contains 写, and would otherwise be read as
  // a writing task at 90 minutes.
  {
    label: 'coding',
    pattern: /改代码|写代码|修|bug|调试|重构|实现|code|fix|debug|refactor|implement/i,
    ms: 45 * MIN,
  },
  {
    label: 'writing',
    pattern: /写|文档|方案|报告|文章|总结|笔记|write|doc|report|draft|article/i,
    ms: 90 * MIN,
  },
  { label: 'design', pattern: /设计|画|原型|figma|design|mockup/i, ms: 60 * MIN },
  {
    label: 'reading',
    pattern: /读|看|学习|调研|研究|read|research|learn|study/i,
    ms: 30 * MIN,
  },
  { label: 'testing', pattern: /测试|验证|验收|test|qa|verify/i, ms: 30 * MIN },
  {
    label: 'tidy',
    pattern: /整理|归档|清理|收拾|tidy|clean|organi[sz]e|archive/i,
    ms: 30 * MIN,
  },
];

/** The prior for a task with no duration, with the rule that produced it. */
export const estimateFromRules = (title: string): { ms: number; rule?: string } => {
  for (const rule of DURATION_RULES) {
    if (rule.pattern.test(title)) {
      return { ms: rule.ms, rule: rule.label };
    }
  }
  return { ms: DEFAULT_ESTIMATE_MS };
};

/**
 * The single entry point: a prior from the title, corrected by the measured
 * bias once there is enough of it.
 */
export const estimateDuration = (
  title: string,
  samples: readonly EstimateSample[],
): EstimateResult => {
  const bias = computeBias(samples);
  const { ms: baseMs, rule } = estimateFromRules(title);
  const ms = calibratedEstimateMs(baseMs, bias);

  if (!bias.isReady) {
    return { ms, source: rule ? 'rule' : 'default', rule, isLearning: true, bias };
  }
  return {
    ms,
    source: rule ? 'rule+calibrated' : 'default',
    rule,
    isLearning: false,
    bias,
  };
};
