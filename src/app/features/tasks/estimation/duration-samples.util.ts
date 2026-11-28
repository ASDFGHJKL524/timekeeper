/**
 * Turns finished tasks into the evidence the estimator learns from.
 *
 * The whole calibration rests on this mapping being honest: it must read
 * *tracked* time as reality, never a second estimate, and it must refuse the
 * tasks that cannot say anything (never tracked, never estimated, or a timer
 * that was clearly left running).
 *
 * Kept pure and separate from the store so the rules can be tested without the
 * app, and so a wrong rule shows up as a failing expectation rather than as a
 * badly calibrated schedule three weeks later.
 */

/** The fields of a task this mapping needs. */
export interface DurationSampleSourceTask {
  id: string;
  title: string;
  timeEstimate: number;
  timeSpent: number;
  timeSpentOnDay?: Record<string, number> | null;
  doneOn?: number | null;
  isDone?: boolean;
  subTaskIds?: readonly string[];
  parentId?: string | null;
  projectId?: string | null;
}

export interface SampleCollectionOptions {
  /**
   * A tracked/planned ratio above this is treated as a timer left running, not
   * as evidence. Without a ceiling one overnight timer would drag the measured
   * bias for every future estimate.
   */
  maxPlausibleRatio?: number;
  /** Only days on or after this (YYYY-MM-DD), for a rolling window. */
  sinceDay?: string;
}

export const DEFAULT_MAX_PLAUSIBLE_RATIO = 12;

const sumSpent = (task: DurationSampleSourceTask): number => {
  const perDay = task.timeSpentOnDay;
  if (perDay && Object.keys(perDay).length) {
    return Object.values(perDay).reduce(
      (acc, ms) => acc + (Number.isFinite(ms) ? ms : 0),
      0,
    );
  }
  return Number.isFinite(task.timeSpent) ? task.timeSpent : 0;
};

const dayKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
};

/**
 * The day the work actually landed on: the last tracked day when there is one,
 * otherwise the completion date, otherwise nothing (the sample still counts for
 * the ratio, it just cannot prove a distinct day).
 */
const resolveDay = (task: DurationSampleSourceTask): string | undefined => {
  const perDay = task.timeSpentOnDay;
  if (perDay) {
    const days = Object.keys(perDay)
      .filter((d) => perDay[d] > 0)
      .sort();
    if (days.length) return days[days.length - 1];
  }
  if (typeof task.doneOn === 'number' && Number.isFinite(task.doneOn)) {
    return dayKey(task.doneOn);
  }
  return undefined;
};

/** Why a task cannot be evidence — kept as a reason, not a silent drop. */
export type SampleSkipReason =
  | 'not-done'
  | 'no-estimate'
  | 'not-tracked'
  | 'parent-of-subtasks'
  | 'implausible-ratio'
  | 'before-window';

export interface SkippedTask {
  taskId: string;
  reason: SampleSkipReason;
}

export interface SampleCollection {
  samples: {
    plannedMs: number;
    actualMs: number;
    day?: string;
    category?: string;
  }[];
  skipped: SkippedTask[];
}

export const collectDurationSamples = (
  tasks: readonly DurationSampleSourceTask[],
  options: SampleCollectionOptions = {},
): SampleCollection => {
  const maxRatio = options.maxPlausibleRatio ?? DEFAULT_MAX_PLAUSIBLE_RATIO;
  const samples: SampleCollection['samples'] = [];
  const skipped: SkippedTask[] = [];

  for (const task of tasks) {
    const skip = (reason: SampleSkipReason): void => {
      skipped.push({ taskId: task.id, reason });
    };

    // Only a finished task says anything about how long it really took.
    if (!task.isDone) {
      skip('not-done');
      continue;
    }
    // A parent's estimate describes the whole tree; its own tracked time is
    // usually empty, and its children carry the real evidence.
    if (task.subTaskIds?.length) {
      skip('parent-of-subtasks');
      continue;
    }
    if (!task.timeEstimate || task.timeEstimate <= 0) {
      skip('no-estimate');
      continue;
    }
    const actualMs = sumSpent(task);
    if (actualMs <= 0) {
      skip('not-tracked');
      continue;
    }
    const ratio = actualMs / task.timeEstimate;
    if (ratio > maxRatio) {
      skip('implausible-ratio');
      continue;
    }

    const day = resolveDay(task);
    if (options.sinceDay && day && day < options.sinceDay) {
      skip('before-window');
      continue;
    }

    samples.push({
      plannedMs: task.timeEstimate,
      actualMs,
      day,
      category: task.projectId ?? undefined,
    });
  }

  return { samples, skipped };
};
