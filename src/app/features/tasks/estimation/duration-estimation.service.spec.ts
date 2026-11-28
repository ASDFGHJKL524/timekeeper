import { TestBed } from '@angular/core/testing';
import { TaskArchiveOrchestratorService } from '../task-archive-orchestrator.service';
import { DurationEstimationService } from './duration-estimation.service';
import { LEARNING_MIN_SAMPLES } from './duration-estimate.util';

const H = 60 * 60 * 1000;

const finishedTask = (
  id: string,
  day: string,
  plannedMs = H,
  actualMs = 1.5 * H,
): Record<string, unknown> => ({
  id,
  title: '写方案',
  timeEstimate: plannedMs,
  timeSpent: actualMs,
  timeSpentOnDay: { [day]: actualMs },
  isDone: true,
  projectId: 'P1',
});

/** Enough evidence (both the count and the distinct days) to leave learning mode. */
const readyTasks = (): Record<string, unknown>[] =>
  Array.from({ length: LEARNING_MIN_SAMPLES }, (_, i) =>
    finishedTask(`t${i}`, `2026-11-${String(10 + (i % 3)).padStart(2, '0')}`),
  );

describe('DurationEstimationService', () => {
  const setup = (
    tasks: readonly Record<string, unknown>[] = [],
  ): {
    service: DurationEstimationService;
    spy: jasmine.SpyObj<TaskArchiveOrchestratorService>;
  } => {
    const spy = jasmine.createSpyObj<TaskArchiveOrchestratorService>(
      'TaskArchiveOrchestratorService',
      ['getAllTasksEverywhere'],
    );
    spy.getAllTasksEverywhere.and.resolveTo(tasks as never);

    TestBed.configureTestingModule({
      providers: [{ provide: TaskArchiveOrchestratorService, useValue: spy }],
    });

    return { service: TestBed.inject(DurationEstimationService), spy };
  };

  it('starts empty and in learning mode', () => {
    const { service } = setup();
    expect(service.isLoaded()).toBe(false);
    expect(service.bias().isReady).toBe(false);
  });

  it('collects samples from everywhere once refreshed', async () => {
    const { service, spy } = setup(readyTasks());
    await service.refresh();
    expect(spy.getAllTasksEverywhere).toHaveBeenCalled();
    expect(service.isLoaded()).toBe(true);
    expect(service.samples().length).toBe(LEARNING_MIN_SAMPLES);
  });

  it('reports the measured bias after loading', async () => {
    const { service } = setup(readyTasks());
    await service.refresh();
    expect(service.bias().isReady).toBe(true);
    expect(service.bias().medianRatio).toBe(1.5);
  });

  it('calibrates the estimate once the evidence is ready', async () => {
    const { service } = setup(readyTasks());
    await service.refresh();
    const result = service.estimateForTitle('写方案');
    expect(result.isLearning).toBe(false);
    // 90 minutes of writing, corrected by the measured 1.5x
    expect(result.ms).toBe(135 * 60 * 1000);
  });

  it('stays on the raw rule while still learning', async () => {
    const { service } = setup([finishedTask('only-one', '2026-11-20')]);
    await service.refresh();
    const result = service.estimateForTitle('写方案');
    expect(result.isLearning).toBe(true);
    expect(result.ms).toBe(90 * 60 * 1000);
  });

  it('reads the archive only once for concurrent refreshes', async () => {
    const { service, spy } = setup(readyTasks());
    await Promise.all([service.refresh(), service.refresh(), service.refresh()]);
    expect(spy.getAllTasksEverywhere).toHaveBeenCalledTimes(1);
  });

  it('accepts a new sample without a reload', async () => {
    const { service, spy } = setup([]);
    await service.refresh();
    service.addSample({ plannedMs: H, actualMs: 2 * H, day: '2026-11-21' });
    expect(service.samples().length).toBe(1);
    expect(spy.getAllTasksEverywhere).toHaveBeenCalledTimes(1);
  });
});
