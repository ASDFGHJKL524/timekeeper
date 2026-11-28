import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { Task, TaskReminderOptionId, TaskWithSubTasks } from '../../tasks/task.model';
import { TaskSchedulingService } from '../../tasks/task-scheduling.service';
import { ScheduleService } from '../schedule.service';
import { ScheduleCalendarMapEntry, ScheduleDay, SVE } from '../schedule.model';
import { SVEType } from '../schedule.const';
import { selectTimelineTasks } from '../../work-context/store/work-context.selectors';
import { selectPlannerDayMap } from '../../planner/store/planner.selectors';
import { selectTaskRepeatCfgsWithAndWithoutStartTime } from '../../task-repeat-cfg/store/task-repeat-cfg.selectors';
import { selectTimelineConfig } from '../../config/store/global-config.reducer';
import { CalendarIntegrationService } from '../../calendar-integration/calendar-integration.service';
import { HiddenCalendarProvidersService } from '../../calendar-integration/hidden-calendar-providers.service';
import { PlannerActions } from '../../planner/store/planner.actions';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { anchorContextNow } from '../anchor-context-now';
import { insertBreaks, PlannedBreak } from './auto-schedule-breaks.util';
import { WorkHoursService } from '../work-hours/work-hours.service';

export interface AutoScheduleItem {
  taskId: string;
  title: string;
  start: number;
  end: number;
}

export interface AutoSchedulePreview {
  /** What would be written, in the order the day layout produced it. */
  items: AutoScheduleItem[];
  /** Rests the plan keeps free: the day has to be workable, not just full. */
  breaks: PlannedBreak[];
  /** Tasks the projection had no room left for. */
  unplaced: { taskId: string; title: string }[];
}

/** Everything needed to put a task back exactly as it was before auto-scheduling. */
export interface AutoScheduleApplied {
  task: Task;
  prevDueDay: string | null;
  prevDueWithTime: number | null;
  prevRemindAt: number | null;
}

/**
 * The entry types that START a task. A task split by a meeting keeps one entry
 * per segment; only the start of the first one is the task's schedule.
 */
const TASK_START_ENTRY_TYPES = new Set<SVEType>([
  SVEType.Task,
  SVEType.TaskPlannedForDay,
  SVEType.SplitTask,
  SVEType.SplitTaskPlannedForDay,
]);

/** A scheduled task without an estimate still reserves a visible minimum. */
const MIN_BLOCK_MS = 10 * 60 * 1000;

/** 3 = high, 2 = medium, 1 = low, 0 = unset. Legacy string encodings are read too. */
const priorityRank = (task: Task): number => {
  switch (task.priority) {
    case 3:
    case 'high':
      return 3;
    case 2:
    case 'medium':
      return 2;
    case 1:
    case 'low':
      return 1;
    default:
      return 0;
  }
};

const deadlineTimestamp = (task: Task): number => {
  if (typeof task.deadlineWithTime === 'number') {
    return task.deadlineWithTime;
  }
  if (task.deadlineDay) {
    const parsed = new Date(`${task.deadlineDay}T23:59:59`).getTime();
    return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
  }
  return Number.POSITIVE_INFINITY;
};

/**
 * Orders the pool that the Schedule's flow placement consumes, so the tasks
 * that matter most win a contested day budget: nearest deadline first, then
 * higher priority, then the shorter task (it still fits a leftover gap), then
 * id for a stable order that replays identically.
 */
export const sortTasksForAutoSchedule = <T extends Task>(tasks: readonly T[]): T[] =>
  [...tasks].sort((a, b) => {
    // Compared rather than subtracted: two tasks without a deadline are both
    // Infinity, and `Infinity - Infinity` is NaN — a NaN comparator result
    // silently leaves the pool in its original order, so priority would never
    // decide anything.
    const deadlineA = deadlineTimestamp(a);
    const deadlineB = deadlineTimestamp(b);
    if (deadlineA !== deadlineB) {
      return deadlineA < deadlineB ? -1 : 1;
    }
    const priorityDiff = priorityRank(b) - priorityRank(a);
    if (priorityDiff !== 0) return priorityDiff;
    const estimateDiff = (a.timeEstimate || 0) - (b.timeEstimate || 0);
    if (estimateDiff !== 0) return estimateDiff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

const entryTaskId = (entry: SVE): string | null => {
  const data = entry.data as { id?: unknown } | null | undefined;
  return data && typeof data.id === 'string' ? data.id : null;
};

/**
 * Reads the start of every flow-placed task out of the schedule projection.
 * Only the first segment counts (a task split by a meeting is still scheduled
 * once); an entry the projection marked as beyond budget means "no room left",
 * so it is reported instead of written.
 */
export const collectPlacements = (
  days: readonly ScheduleDay[],
): { placements: { taskId: string; start: number }[]; unplacedTaskIds: string[] } => {
  const placements: { taskId: string; start: number }[] = [];
  const unplacedTaskIds: string[] = [];
  const seen = new Set<string>();

  for (const day of days) {
    for (const entry of day.entries) {
      if (!TASK_START_ENTRY_TYPES.has(entry.type)) continue;
      const taskId = entryTaskId(entry);
      if (!taskId || seen.has(taskId)) continue;
      seen.add(taskId);
      if (entry.isBeyondBudget) {
        unplacedTaskIds.push(taskId);
      } else {
        placements.push({ taskId, start: entry.start });
      }
    }
  }

  return { placements, unplacedTaskIds };
};

/**
 * Turns the Schedule's "untimed work flows around fixed events" projection into
 * real scheduling.
 *
 * Split in three on purpose: `buildPreview` computes and writes nothing,
 * `applyPreview` commits what the user confirmed, `undoApplied` puts every task
 * back exactly as it was. An auto-scheduler that writes straight to the
 * calendar has no cheap way back, which is the main reason people stop
 * trusting one.
 *
 * It deliberately does not touch the projection itself — the rendering path
 * stays the single source of truth for how work is laid out; this only commits
 * the result of it.
 */
@Injectable({ providedIn: 'root' })
export class AutoScheduleService {
  private readonly _store = inject(Store);
  private readonly _scheduleService = inject(ScheduleService);
  private readonly _taskSchedulingService = inject(TaskSchedulingService);
  private readonly _calendarIntegrationService = inject(CalendarIntegrationService);
  private readonly _hiddenCalendarProviders = inject(HiddenCalendarProvidersService);
  private readonly _workHours = inject(WorkHoursService);

  private readonly _timelineTasks = toSignal(this._store.select(selectTimelineTasks));
  private readonly _taskRepeatCfgs = toSignal(
    this._store.select(selectTaskRepeatCfgsWithAndWithoutStartTime),
  );
  private readonly _plannerDayMap = toSignal(this._store.select(selectPlannerDayMap));
  private readonly _timelineCfg = toSignal(this._store.select(selectTimelineConfig));
  private readonly _calendarEvents = toSignal(
    this._calendarIntegrationService.calendarEvents$,
    { initialValue: [] as ScheduleCalendarMapEntry[] },
  );

  /** Days ahead the auto-scheduler may fill, counting today. */
  readonly daysToFill = 7;

  /** Computes the plan without touching the store. */
  buildPreview(): AutoSchedulePreview {
    const timelineTasks = this._timelineTasks();
    if (!timelineTasks) {
      return { items: [], breaks: [], unplaced: [] };
    }

    const daysToShow = this._scheduleService.getDaysToShow(this.daysToFill);
    if (!daysToShow.length) {
      return { items: [], breaks: [], unplaced: [] };
    }

    const realNow = Date.now();
    const now = anchorContextNow(daysToShow[0], realNow);

    // Priority order only changes who wins a day's budget; the placement math
    // itself stays entirely in the existing projection.
    const orderedUnPlanned = sortTasksForAutoSchedule<TaskWithSubTasks>(
      timelineTasks.unPlanned,
    );

    const days = this._scheduleService.buildScheduleDays({
      now,
      realNow,
      daysToShow,
      timelineTasks: { planned: timelineTasks.planned, unPlanned: orderedUnPlanned },
      taskRepeatCfgs: this._taskRepeatCfgs() ?? null,
      calendarEvents: this._visibleCalendarEvents(),
      plannerDayMap: this._plannerDayMap() ?? null,
      timelineCfg: this._timelineCfg() ?? null,
      currentTaskId: null,
      // an explicit "schedule it" must not be silently skipped by tray mode
      isAutoPlacementOnly: true,
    });

    const { placements, unplacedTaskIds } = collectPlacements(days);
    const byId = new Map(orderedUnPlanned.map((task) => [task.id, task]));

    const rawItems = placements.map((placement) => {
      const task = byId.get(placement.taskId);
      const duration = Math.max(task?.timeEstimate || 0, MIN_BLOCK_MS);
      return {
        taskId: placement.taskId,
        title: task?.title ?? placement.taskId,
        start: placement.start,
        end: placement.start + duration,
      };
    });

    // The projection packs the day as tightly as it fits. Re-anchor it with
    // rest so the result is a day someone can work, not just a full one.
    // The user's own working hours are the frame the plan may use; without
    // them the day's own bounds apply.
    const window = this._workHours.currentWindow();
    const dayStart = window
      ? new Date(new Date(realNow).setHours(window.startHour, 0, 0, 0)).getTime()
      : undefined;
    const dayEnd = window
      ? new Date(new Date(realNow).setHours(window.endHour, 0, 0, 0)).getTime()
      : undefined;
    const withBreaks = insertBreaks({ items: rawItems, now: realNow, dayStart, dayEnd });
    const byTaskId = new Map(rawItems.map((item) => [item.taskId, item]));

    return {
      items: withBreaks.items.map((placed) => ({
        taskId: placed.taskId,
        title: byTaskId.get(placed.taskId)?.title ?? placed.taskId,
        start: placed.start,
        end: placed.end,
      })),
      breaks: withBreaks.breaks,
      unplaced: [
        ...unplacedTaskIds.map((taskId) => ({
          taskId,
          title: byId.get(taskId)?.title ?? taskId,
        })),
        ...withBreaks.unplacedTaskIds.map((taskId) => ({
          taskId,
          title: byId.get(taskId)?.title ?? taskId,
        })),
      ],
    };
  }

  /** Writes the confirmed plan and returns what is needed to undo it. */
  applyPreview(items: readonly AutoScheduleItem[]): AutoScheduleApplied[] {
    const byId = new Map(
      (this._timelineTasks()?.unPlanned ?? []).map((task) => [task.id, task]),
    );
    const applied: AutoScheduleApplied[] = [];

    for (const item of items) {
      const task = byId.get(item.taskId);
      if (!task) continue;
      applied.push({
        task,
        prevDueDay: task.dueDay ?? null,
        prevDueWithTime: task.dueWithTime ?? null,
        prevRemindAt: task.remindAt ?? null,
      });
      this._taskSchedulingService.scheduleTask(
        task,
        item.start,
        TaskReminderOptionId.DoNotRemind,
      );
    }

    return applied;
  }

  /** Puts every applied task back to the scheduling it had before. */
  undoApplied(applied: readonly AutoScheduleApplied[]): void {
    for (const entry of applied) {
      const { task, prevDueDay, prevDueWithTime, prevRemindAt } = entry;
      if (typeof prevDueWithTime === 'number') {
        this._store.dispatch(
          TaskSharedActions.reScheduleTaskWithTime({
            task,
            dueWithTime: prevDueWithTime,
            remindAt: prevRemindAt ?? undefined,
            isMoveToBacklog: false,
          }),
        );
      } else if (prevDueDay) {
        this._store.dispatch(
          PlannerActions.planTaskForDay({
            task,
            day: prevDueDay,
          }),
        );
      } else {
        this._store.dispatch(
          TaskSharedActions.unscheduleTask({
            id: task.id,
            isSkipToast: true,
          }),
        );
      }
    }
  }

  private _visibleCalendarEvents(): ScheduleCalendarMapEntry[] {
    const hiddenProviderIds = this._hiddenCalendarProviders.hiddenProviderIds();
    const events = this._calendarEvents();
    if (!hiddenProviderIds.length) {
      return events;
    }
    return events
      .map((entry) => ({
        ...entry,
        items: entry.items.filter(
          (item) => !hiddenProviderIds.includes(item.calProviderId),
        ),
      }))
      .filter((entry) => entry.items.length > 0);
  }
}
