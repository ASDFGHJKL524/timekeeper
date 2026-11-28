import { TestBed } from '@angular/core/testing';
import { provideMockActions } from '@ngrx/effects/testing';
import { Action } from '@ngrx/store';
import { Subject } from 'rxjs';
import { AutoEstimateEffects } from './auto-estimate.effects';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { PlannerActions } from '../../planner/store/planner.actions';
import { LOCAL_ACTIONS } from '../../../util/local-actions.token';
import { DateService } from '../../../core/date/date.service';
import { DurationEstimationService } from '../estimation/duration-estimation.service';
import { DEFAULT_TASK, Task } from '../task.model';

const TODAY = '2026-11-28';

const buildTask = (overrides: Partial<Task> = {}): Task =>
  ({
    ...DEFAULT_TASK,
    id: 't1',
    projectId: 'INBOX',
    title: '写方案',
    ...overrides,
  }) as Task;

describe('AutoEstimateEffects', () => {
  let actions$: Subject<Action>;
  let effects: AutoEstimateEffects;
  let estimation: jasmine.SpyObj<DurationEstimationService>;

  beforeEach(() => {
    actions$ = new Subject<Action>();
    estimation = jasmine.createSpyObj<DurationEstimationService>(
      'DurationEstimationService',
      ['estimateForTitle', 'refresh', 'isLoaded'],
    );
    estimation.isLoaded.and.returnValue(true);
    estimation.estimateForTitle.and.returnValue({
      ms: 90 * 60 * 1000,
      source: 'rule',
      rule: 'writing',
      isLearning: true,
      bias: {
        sampleCount: 0,
        dayCount: 0,
        medianRatio: 1,
        medianDeltaMs: 0,
        overrunShare: 0,
        p90DeltaMs: 0,
        isReady: false,
      },
    });

    TestBed.configureTestingModule({
      providers: [
        AutoEstimateEffects,
        provideMockActions(() => actions$),
        { provide: LOCAL_ACTIONS, useValue: actions$ },
        { provide: DateService, useValue: { todayStr: () => TODAY } },
        { provide: DurationEstimationService, useValue: estimation },
      ],
    });

    effects = TestBed.inject(AutoEstimateEffects);
  });

  const emitAddTask = (task: Task): Action[] => {
    const emitted: Action[] = [];
    const sub = effects.autoEstimateNewTask$.subscribe((a) => emitted.push(a));
    actions$.next(TaskSharedActions.addTask({ task, workContextId: 'TODAY' } as never));
    sub.unsubscribe();
    return emitted;
  };

  it('estimates the duration and plans the task for today', () => {
    const emitted = emitAddTask(buildTask());

    expect(emitted.length).toBe(2);
    const update = emitted[0] as ReturnType<typeof TaskSharedActions.updateTask>;
    expect(update.type).toBe(TaskSharedActions.updateTask.type);
    expect(update.task.id).toBe('t1');
    expect(update.task.changes).toEqual({ timeEstimate: 90 * 60 * 1000 });

    const plan = emitted[1] as ReturnType<typeof PlannerActions.planTaskForDay>;
    expect(plan.type).toBe(PlannerActions.planTaskForDay.type);
    expect(plan.day).toBe(TODAY);
  });

  it('never overwrites a duration the user already set', () => {
    const emitted = emitAddTask(buildTask({ timeEstimate: 30 * 60 * 1000 }));
    expect(emitted.length).toBe(0);
    expect(estimation.estimateForTitle).not.toHaveBeenCalled();
  });

  it('leaves a task that already has a date where the user put it', () => {
    const emitted = emitAddTask(buildTask({ dueDay: '2026-12-01' }));
    expect(emitted.length).toBe(1);
    expect(emitted[0].type).toBe(TaskSharedActions.updateTask.type);
  });

  it('leaves a timed task alone as well', () => {
    const emitted = emitAddTask(buildTask({ dueWithTime: new Date(2026, 11, 1, 9).getTime() }));
    expect(emitted.length).toBe(1);
  });

  it('estimates from the task title', () => {
    emitAddTask(buildTask());
    expect(estimation.estimateForTitle).toHaveBeenCalledWith('写方案');
  });

  it('loads the evidence on the first task when it is not loaded yet', () => {
    estimation.isLoaded.and.returnValue(false);
    emitAddTask(buildTask());
    expect(estimation.refresh).toHaveBeenCalled();
  });
});
