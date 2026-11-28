import { DEFAULT_TASK, Task } from '../../tasks/task.model';
import { ScheduleDay, SVE } from '../schedule.model';
import { SVEType } from '../schedule.const';
import { collectPlacements, sortTasksForAutoSchedule } from './auto-schedule.service';

const buildTask = (id: string, overrides: Partial<Task> = {}): Task =>
  ({
    ...DEFAULT_TASK,
    projectId: 'INBOX',
    id,
    ...overrides,
  }) as Task;

const buildDay = (
  dayDate: string,
  entries: {
    type: SVEType;
    start: number;
    taskId: string;
    duration?: number;
    isBeyondBudget?: boolean;
  }[],
): ScheduleDay => ({
  dayDate,
  isToday: false,
  beyondBudgetTasks: [],
  entries: entries.map(
    (entry) =>
      ({
        id: `e-${entry.taskId}-${entry.start}`,
        type: entry.type,
        start: entry.start,
        duration: entry.duration ?? 60 * 60 * 1000,
        data: { id: entry.taskId } as unknown as SVE['data'],
        isBeyondBudget: entry.isBeyondBudget,
      }) as unknown as SVE,
  ),
});

describe('sortTasksForAutoSchedule', () => {
  it('should put the task with the nearest deadline first, regardless of priority', () => {
    const soonLow = buildTask('soon-low', {
      priority: 1,
      deadlineDay: '2026-11-29',
    });
    const lateHigh = buildTask('late-high', {
      priority: 3,
      deadlineDay: '2026-12-31',
    });
    const result = sortTasksForAutoSchedule([lateHigh, soonLow]);
    expect(result.map((t) => t.id)).toEqual(['soon-low', 'late-high']);
  });

  it('should prefer higher priority when no task has a deadline', () => {
    const unset = buildTask('unset');
    const low = buildTask('low', { priority: 1 });
    const high = buildTask('high', { priority: 3 });
    const result = sortTasksForAutoSchedule([unset, low, high]);
    expect(result.map((t) => t.id)).toEqual(['high', 'low', 'unset']);
  });

  it('should read the legacy string priority encodings', () => {
    const low = buildTask('low', { priority: 'low' });
    const high = buildTask('high', { priority: 'high' });
    const result = sortTasksForAutoSchedule([low, high]);
    expect(result.map((t) => t.id)).toEqual(['high', 'low']);
  });

  it('should prefer the shorter task when deadline and priority tie', () => {
    const long = buildTask('long', { timeEstimate: 120 * 60 * 1000 });
    const short = buildTask('short', { timeEstimate: 15 * 60 * 1000 });
    const result = sortTasksForAutoSchedule([long, short]);
    expect(result.map((t) => t.id)).toEqual(['short', 'long']);
  });

  it('should fall back to id so the order replays identically', () => {
    const b = buildTask('b');
    const a = buildTask('a');
    expect(sortTasksForAutoSchedule([b, a]).map((t) => t.id)).toEqual(['a', 'b']);
    expect(sortTasksForAutoSchedule([a, b]).map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('should not mutate the input array', () => {
    const first = buildTask('first', { priority: 1 });
    const second = buildTask('second', { priority: 3 });
    const input = [first, second];
    sortTasksForAutoSchedule(input);
    expect(input.map((t) => t.id)).toEqual(['first', 'second']);
  });
});

describe('collectPlacements', () => {
  it('should take the start of a task split by a blocker only once', () => {
    const { placements, unplacedTaskIds } = collectPlacements([
      buildDay('2026-11-28', [
        { type: SVEType.SplitTask, start: 100, taskId: 'split' },
        { type: SVEType.SplitTaskContinued, start: 500, taskId: 'split' },
      ]),
    ]);
    expect(placements).toEqual([{ taskId: 'split', start: 100 }]);
    expect(unplacedTaskIds).toEqual([]);
  });

  it('should report a task the day had no room for as unplaced', () => {
    const { placements, unplacedTaskIds } = collectPlacements([
      buildDay('2026-11-28', [
        { type: SVEType.Task, start: 100, taskId: 'fits' },
        { type: SVEType.Task, start: 900, taskId: 'overflow', isBeyondBudget: true },
      ]),
    ]);
    expect(placements).toEqual([{ taskId: 'fits', start: 100 }]);
    expect(unplacedTaskIds).toEqual(['overflow']);
  });

  it('should ignore entries that are not tasks and tasks already scheduled', () => {
    const { placements } = collectPlacements([
      buildDay('2026-11-28', [
        { type: SVEType.CalendarEvent, start: 0, taskId: 'meeting' },
        { type: SVEType.ScheduledTask, start: 60, taskId: 'already' },
        { type: SVEType.Task, start: 120, taskId: 'flowed' },
      ]),
    ]);
    expect(placements).toEqual([{ taskId: 'flowed', start: 120 }]);
  });

  it('should keep the earliest start when a task appears on later days too', () => {
    const { placements } = collectPlacements([
      buildDay('2026-11-28', [{ type: SVEType.Task, start: 300, taskId: 'multi' }]),
      buildDay('2026-11-29', [{ type: SVEType.Task, start: 100, taskId: 'multi' }]),
    ]);
    expect(placements).toEqual([{ taskId: 'multi', start: 300 }]);
  });
});
