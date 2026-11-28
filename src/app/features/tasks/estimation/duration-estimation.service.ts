import { computed, inject, Injectable, signal } from '@angular/core';
import { TaskArchiveOrchestratorService } from '../task-archive-orchestrator.service';
import {
  BiasSummary,
  computeBias,
  EstimateResult,
  EstimateSample,
  estimateDuration,
} from './duration-estimate.util';
import {
  collectDurationSamples,
  DurationSampleSourceTask,
  SampleCollectionOptions,
} from './duration-samples.util';

/**
 * Supplies the estimator with evidence and answers "how long will this take?".
 *
 * Finished tasks are archived out of the task store by the daily summary, so the
 * evidence has to be read from everywhere (active + archive), which is what the
 * orchestrator already does for the metrics pages.
 *
 * Loading is explicit and async: the estimator must not block the app on a
 * database read, and an empty sample list simply means "still learning".
 */
@Injectable({ providedIn: 'root' })
export class DurationEstimationService {
  private readonly _archiveOrchestrator = inject(TaskArchiveOrchestratorService);

  private readonly _samples = signal<EstimateSample[]>([]);
  private readonly _isLoaded = signal(false);
  private _loadPromise: Promise<void> | null = null;

  readonly samples = this._samples.asReadonly();
  readonly isLoaded = this._isLoaded.asReadonly();
  /** What the plan-vs-reality measurement currently says. */
  readonly bias = computed<BiasSummary>(() => computeBias(this._samples()));

  /**
   * Re-reads the evidence. Shared between concurrent callers so starting the
   * estimate for ten tasks at once does not read the archive ten times.
   */
  refresh(options: SampleCollectionOptions = {}): Promise<void> {
    if (this._loadPromise) return this._loadPromise;

    this._loadPromise = this._load(options).finally(() => {
      this._loadPromise = null;
    });
    return this._loadPromise;
  }

  private async _load(options: SampleCollectionOptions): Promise<void> {
    const tasks = (await this._archiveOrchestrator.getAllTasksEverywhere()) as
      | readonly DurationSampleSourceTask[]
      | undefined;
    const { samples } = collectDurationSamples(tasks ?? [], options);
    this._samples.set(samples);
    this._isLoaded.set(true);
  }

  /**
   * The estimate for a task title. Pure given the current samples, so callers
   * can predict the result without awaiting anything once `refresh()` has run.
   */
  estimateForTitle(title: string): EstimateResult {
    return estimateDuration(title, this._samples());
  }

  /** Adds an already-known sample without a reload (e.g. the task just finished). */
  addSample(sample: EstimateSample): void {
    this._samples.update((samples) => [...samples, sample]);
  }
}
