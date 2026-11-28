import {
  collectDurationSamples,
  DEFAULT_MAX_PLAUSIBLE_RATIO,
} from './duration-samples.util';
import type { DurationSampleSourceTask } from './duration-samples.util';

const MIN = 60 * 1000;
const H = 60 * MIN;

const task = (
  overrides: Partial<DurationSampleSourceTask> = {},
): DurationSampleSourceTask => ({
  id: 't1',
  title: '写方案',
  timeEstimate: H,
  timeSpent: 1.5 * H,
  isDone: true,
  projectId: 'P1',
  ...overrides,
});

/** Built via fromEntries: date-shaped object keys trip the naming-convention rule. */
const days = (entries: [string, number][]): Record<string, number> =>
  Object.fromEntries(entries);

describe('collectDurationSamples', () => {
  it('turns a finished, estimated, tracked task into one sample', () => {
    const { samples } = collectDurationSamples([task()]);
    expect(samples).toEqual([
      { plannedMs: H, actualMs: 1.5 * H, day: undefined, category: 'P1' },
    ]);
  });

  it('prefers the per-day total over the flat timeSpent', () => {
    const { samples } = collectDurationSamples([
      task({
        timeSpent: 999 * H,
        timeSpentOnDay: days([
          ['2026-11-20', 0.5 * H],
          ['2026-11-21', 0.75 * H],
        ]),
      }),
    ]);
    expect(samples[0].actualMs).toBe(1.25 * H);
  });

  it('dates the sample on the last day the work actually landed', () => {
    const { samples } = collectDurationSamples([
      task({
        timeSpentOnDay: days([
          ['2026-11-20', H],
          ['2026-11-23', H],
        ]),
      }),
    ]);
    expect(samples[0].day).toBe('2026-11-23');
  });

  it('falls back to the completion date when nothing was logged per day', () => {
    const doneOn = new Date(2026, 10, 21, 12).getTime();
    const { samples } = collectDurationSamples([task({ doneOn })]);
    expect(samples[0].day).toBe('2026-11-21');
  });

  it('refuses an unfinished task', () => {
    const result = collectDurationSamples([task({ isDone: false })]);
    expect(result.samples.length).toBe(0);
    expect(result.skipped).toEqual([{ taskId: 't1', reason: 'not-done' }]);
  });

  it('refuses a task nobody estimated — there is nothing to compare against', () => {
    const result = collectDurationSamples([task({ timeEstimate: 0 })]);
    expect(result.skipped[0].reason).toBe('no-estimate');
  });

  it('refuses a task that was never tracked', () => {
    const result = collectDurationSamples([task({ timeSpent: 0, timeSpentOnDay: {} })]);
    expect(result.skipped[0].reason).toBe('not-tracked');
  });

  it('refuses a parent whose subs carry the real time', () => {
    const result = collectDurationSamples([task({ subTaskIds: ['s1', 's2'] })]);
    expect(result.skipped[0].reason).toBe('parent-of-subtasks');
  });

  it('refuses a timer that was clearly left running', () => {
    const result = collectDurationSamples([
      task({ timeSpent: (DEFAULT_MAX_PLAUSIBLE_RATIO + 1) * H }),
    ]);
    expect(result.skipped[0].reason).toBe('implausible-ratio');
  });

  it('still keeps a large but plausible overrun', () => {
    const result = collectDurationSamples([task({ timeSpent: 3 * H })]);
    expect(result.samples.length).toBe(1);
  });

  it('honours a rolling window', () => {
    const result = collectDurationSamples(
      [
        task({ id: 'old', timeSpentOnDay: days([['2026-11-01', H]]) }),
        task({ id: 'new', timeSpentOnDay: days([['2026-11-20', H]]) }),
      ],
      { sinceDay: '2026-11-10' },
    );
    expect(result.samples.length).toBe(1);
    expect(result.skipped).toEqual([{ taskId: 'old', reason: 'before-window' }]);
  });

  it('keeps a sample without any date — it still proves the ratio', () => {
    const result = collectDurationSamples([task({ doneOn: null, timeSpentOnDay: {} })]);
    expect(result.samples.length).toBe(1);
    expect(result.samples[0].day).toBeUndefined();
  });
});
