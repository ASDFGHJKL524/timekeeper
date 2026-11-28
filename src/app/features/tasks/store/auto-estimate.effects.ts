import { inject, Injectable } from '@angular/core';
import { createEffect } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { of } from 'rxjs';
import { concatMap, filter } from 'rxjs/operators';
import { LOCAL_ACTIONS } from '../../../util/local-actions.token';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { PlannerActions } from '../../planner/store/planner.actions';
import { DateService } from '../../../core/date/date.service';
import { DurationEstimationService } from '../estimation/duration-estimation.service';

/**
 * Gives every newly created task a duration, and drops it into today, so that
 * "type a task" is the whole interaction.
 *
 * Lives in an effect rather than in the add-task bar on purpose: the bar is
 * covered by dozens of call-count assertions, and an extra write inside it
 * breaks them wholesale. An effect also only fires for *local* actions, so a
 * task arriving from sync is never re-estimated on the receiving device.
 *
 * It plans the day rather than picking a clock time: an explicit `dueWithTime`
 * would freeze the task at a slot this effect made up. Planning leaves the
 * placement to the schedule, which already knows about meetings and the work
 * day — and the user can still drag it.
 */
@Injectable()
export class AutoEstimateEffects {
  private readonly _actions$ = inject(LOCAL_ACTIONS);
  private readonly _estimation = inject(DurationEstimationService);
  private readonly _dateService = inject(DateService);

  readonly autoEstimateNewTask$ = createEffect(
    () =>
      this._actions$.pipe(
        filter(
          (action): action is ReturnType<typeof TaskSharedActions.addTask> =>
            action.type === TaskSharedActions.addTask.type,
        ),
        // A hand-entered estimate is the user's answer; never replace it.
        filter(({ task }) => !!task && !task.timeEstimate),
        concatMap(({ task }) => {
          if (!this._estimation.isLoaded()) {
            void this._estimation.refresh();
          }
          const estimate = this._estimation.estimateForTitle(task.title ?? '');

          const actions: Action[] = [
            TaskSharedActions.updateTask({
              task: { id: task.id, changes: { timeEstimate: estimate.ms } },
            }),
          ];

          // Only when the task carries no date of its own: a date the user set
          // is a decision, not something to overwrite.
          if (!task.dueDay && typeof task.dueWithTime !== 'number') {
            actions.push(
              PlannerActions.planTaskForDay({
                task,
                day: this._dateService.todayStr(),
              }),
            );
          }

          return of(...actions);
        }),
      ),
    { dispatch: true },
  );
}
