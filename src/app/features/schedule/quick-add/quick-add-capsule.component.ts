import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TaskSchedulingService } from '../../tasks/task-scheduling.service';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { buildQuickAddSlots, QuickAddSlot } from './quick-add-slots.util';
import { findWeatherAwareStart } from './free-slot.util';
import { reflowAfterInsert, SWITCH_GAP_MS } from './reflow-after-insert.util';
import { findStartOutsideWorkWindow } from './outside-window.util';
import { classifyTask } from './task-domain.util';
import { looksOutdoor } from '../weather/weather-fit.util';
import { buildConflictOptions, hasConflict } from './schedule-conflict.util';
import {
  DialogScheduleConflictComponent,
  ScheduleConflictData,
  ScheduleConflictResult,
} from './dialog-schedule-conflict.component';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { selectAllTasks } from '../../tasks/store/task.selectors';
import { DurationEstimationService } from '../../tasks/estimation/duration-estimation.service';
import { WeatherService } from '../weather/weather.service';
import { WorkHoursService } from '../work-hours/work-hours.service';

/** A scheduled task without an estimate still reserves a visible minimum. */
const MIN_BLOCK_MS = 10 * 60 * 1000;

export interface CapsuleResult {
  title: string;
  /** Label of the option that was tapped ("现在", "22:00", "明早" …). */
  slot: string;
}

/**
 * The phone's only input: a pill pinned to the bottom of the timeline.
 *
 * Two steps on purpose. Typing says *what*, the four buttons say *when* — the
 * planner never has to guess a date out of free text, which is where a rule
 * parser would fail on "明天下午把方案写了".
 *
 * The input stays open after a task is added (it is a capture box, not a
 * dialog), and the composition guard keeps a Chinese IME's Enter key from
 * submitting mid-word.
 */
@Component({
  selector: 'quick-add-capsule',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="capsule"
      [class.is-choosing]="isChoosing()"
    >
      @if (isChoosing()) {
        <div class="preview">{{ pendingTitle() }}</div>
        <div class="slots">
          @for (slot of slots(); track slot.at) {
            <button
              type="button"
              (click)="pick(slot)"
            >
              {{ slot.label }}
            </button>
          }
        </div>
      } @else {
        <input
          #inputEl
          type="text"
          enterkeyhint="done"
          placeholder="写点什么…"
          (keydown.enter)="onEnter($event)"
          (input)="onInput($event)"
          (compositionstart)="isComposing = true"
          (compositionend)="isComposing = false"
        />
        @if (hasText()) {
          <button
            type="button"
            class="add"
            (click)="onAddTap($event)"
            aria-label="添加"
          >
            +
          </button>
        }
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        /* Fixed is safe here: mounted by the app shell, outside the route
           wrapper whose entrance animation would otherwise become the
           containing block and pin it to the page instead of the screen. */
        position: fixed;
        left: 12px;
        right: 12px;
        /* The mobile nav bar is hidden on phones now, so the capsule sits on the
           bottom edge (plus the home-indicator inset). */
        bottom: calc(12px + env(safe-area-inset-bottom, 0px));
        z-index: 60;
      }
      .capsule {
        display: flex;
        align-items: center;
        gap: 8px;
        background: var(--card-bg, #fff);
        border-radius: 999px;
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12);
        padding: 8px 8px 8px 18px;
        flex-wrap: wrap;
      }
      .capsule.is-choosing {
        border-radius: 20px;
        padding: 12px 14px;
      }
      input {
        flex: 1 1 auto;
        min-width: 0;
        /* Stretch to the pill's inner height: the text is 20px tall, and the
           tap target should be the row, not the glyph. */
        align-self: stretch;
        border: none;
        outline: none;
        font-size: 16px;
        background: transparent;
        color: inherit;
      }
      .add {
        flex: 0 0 auto;
        width: 36px;
        height: 36px;
        border: none;
        border-radius: 50%;
        background: #3d6ae0;
        color: #fff;
        font-size: 20px;
        line-height: 1;
      }
      .preview {
        flex: 1 1 100%;
        font-size: 15px;
        opacity: 0.75;
        padding-bottom: 6px;
      }
      .slots {
        flex: 1 1 100%;
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
      }
      .slots button {
        min-height: 44px;
        border: 1px solid rgba(0, 0, 0, 0.12);
        border-radius: 12px;
        background: transparent;
        font-size: 15px;
        color: inherit;
      }
    `,
  ],
})
export class QuickAddCapsuleComponent {
  readonly create = output<CapsuleResult>();

  private readonly _taskScheduling = inject(TaskSchedulingService);
  private readonly _store = inject(Store);
  private readonly _estimation = inject(DurationEstimationService);
  private readonly _weather = inject(WeatherService);
  private readonly _matDialog = inject(MatDialog);
  private readonly _workHours = inject(WorkHoursService);
  private readonly _tasks = this._store.selectSignal(selectAllTasks);

  private readonly _input = viewChild<ElementRef<HTMLInputElement>>('inputEl');

  readonly isChoosing = signal(false);
  readonly pendingTitle = signal('');
  /** The + is only useful once there is something to add, so it appears then. */
  readonly hasText = signal(false);
  /** Generated when the box is submitted: always in the future, never "this morning". */
  readonly slots = signal<QuickAddSlot[]>([]);

  /** True while a Chinese IME is composing; Enter then means "pick candidate". */
  isComposing = false;

  onInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    this.hasText.set(!!target?.value.trim());
  }

  onEnter(event: Event): void {
    event.preventDefault();
    if (this.isComposing) return;

    if (this.isChoosing()) return;

    const input = this._input()?.nativeElement;
    const title = (input?.value ?? '').trim();
    if (!title) return;

    this.pendingTitle.set(title);
    this.slots.set(buildQuickAddSlots(new Date()));
    this.isChoosing.set(true);
  }

  /**
   * The blue + is the thumb's "go". With an empty box it used to do nothing at
   * all, which reads as a dead button; the honest action there is to put the
   * cursor in the box so the keyboard comes up.
   */
  onAddTap(event: Event): void {
    event.preventDefault();
    const input = this._input()?.nativeElement;
    if (input && !input.value.trim()) {
      input.focus();
      return;
    }
    this.onEnter(event);
  }

  pick(slot: QuickAddSlot): void {
    const title = this.pendingTitle();
    if (!title) return;

    // Never drop the new task on top of a neighbour: find the first start that
    // keeps a gap to whatever is already booked that day. The duration is the
    // same estimate the auto-estimate effect will write, so the hole it needs
    // is the hole it gets.
    const durationMs = Math.max(
      this._estimation.estimateForTitle(title).ms,
      MIN_BLOCK_MS,
    );
    const busy = this._busyBlocksOnDay(slot.at);

    // A taken slot is the user's decision, not the scheduler's: ask where it
    // should go instead of moving it behind their back.
    if (hasConflict({ desired: slot.at, durationMs, busy })) {
      this._askAboutConflict(title, slot, durationMs, busy);
      return;
    }

    const at = this._pickStart(title, slot.at, durationMs, busy);
    this._schedule(title, at, slot.label);
  }

  /** "That slot is taken" — offer the alternatives with their real times. */
  private _askAboutConflict(
    title: string,
    slot: QuickAddSlot,
    durationMs: number,
    busy: { start: number; end: number }[],
  ): void {
    const window = this._workHours.currentWindow();
    const workEnd = new Date(slot.at).setHours(window ? window.endHour : 17, 0, 0, 0);
    const data: ScheduleConflictData = {
      title,
      desiredLabel: new Date(slot.at).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      }),
      options: buildConflictOptions({
        desired: slot.at,
        durationMs,
        busy,
        workEnd,
      }),
    };

    this._matDialog
      .open<
        DialogScheduleConflictComponent,
        ScheduleConflictData,
        ScheduleConflictResult
      >(DialogScheduleConflictComponent, { data, restoreFocus: true })
      .afterClosed()
      .subscribe((result) => {
        if (!result) {
          return;
        }
        const chosen = data.options.find((o) => o.choice === result.choice);
        if (!chosen) {
          return;
        }
        if (result.choice === 'insert') {
          // "Free insert": the task keeps the wished time and the rest of the
          // day slides later, keeping the rest rhythm.
          this._schedule(title, chosen.at, slot.label, durationMs);
          return;
        }
        this._schedule(title, chosen.at, slot.label);
      });
  }

  /**
   * The capsule owns the write: it is mounted by the app shell, which has no
   * business knowing how a task is created or scheduled.
   */
  private _schedule(
    title: string,
    at: number,
    slotLabel: string,
    insertDurationMs?: number,
  ): void {
    if (typeof insertDurationMs === 'number') {
      this._shiftLaterTasks(at, insertDurationMs);
    }
    // No explicit option: the config's default reminder applies, which is what
    // the settings screen promises. Passing DoNotRemind here silently made every
    // task captured on the phone reminder-free.
    this._taskScheduling.addAndSchedule(title, {}, at);
    this.create.emit({ title, slot: slotLabel });
    this.pendingTitle.set('');
    this.isChoosing.set(false);
    this.hasText.set(false);
    // Re-open for the next task: capture boxes stay open, and empty again so
    // Enter cannot silently resubmit the task just added.
    queueMicrotask(() => {
      const input = this._input()?.nativeElement;
      if (!input) {
        return;
      }
      input.value = '';
      input.focus();
    });
  }
  /**
   * Where the task actually goes:
   * - rest and homework go outside the working window (that window is for work),
   * - outdoor work waits for a dry, comfortable hour,
   * - everything else takes the first free slot.
   */
  private _pickStart(
    title: string,
    desired: number,
    durationMs: number,
    busy: { start: number; end: number }[],
  ): number {
    const domain = classifyTask(title, looksOutdoor);
    if (domain === 'rest' || domain === 'homework') {
      const window = this._workHours.currentWindow();
      const dayStartHour = window ? Math.max(0, window.startHour - 3) : 7;
      const dayEndHour = window ? Math.min(24, window.endHour + 6) : 23;
      const outside = findStartOutsideWorkWindow({
        desired,
        durationMs,
        busy,
        workStart: new Date(desired).setHours(window ? window.startHour : 9, 0, 0, 0),
        workEnd: new Date(desired).setHours(window ? window.endHour : 17, 0, 0, 0),
        dayStart: new Date(desired).setHours(dayStartHour, 0, 0, 0),
        dayEnd: new Date(desired).setHours(dayEndHour, 0, 0, 0),
      });
      if (outside !== null) {
        return outside;
      }
    }

    return findWeatherAwareStart({
      desired,
      durationMs,
      busy,
      hourly: this._weather.hourly(),
      isOutdoor: domain === 'outdoor',
      latestStart: this._latestOutdoorStart(desired),
    });
  }

  /**
   * How late an outdoor task may be pushed. Not simply the working day's end:
   * adding a run at 20:00 must still be able to wait for a dry 21:00, so the
   * limit is the later of the work day and two hours from now, capped at 22:00.
   */
  private _latestOutdoorStart(ts: number): number {
    const window = this._workHours.currentWindow();
    const workEnd = new Date(ts).setHours(window ? window.endHour : 22, 0, 0, 0);
    const twoHoursMs = 2 * 60 * 60 * 1000;
    const twoHoursOn = new Date(ts).getTime() + twoHoursMs;
    const eveningCap = new Date(ts).setHours(22, 0, 0, 0);
    return Math.min(Math.max(workEnd, twoHoursOn), eveningCap);
  }

  /**
   * Inserting in front of existing work moves it, never overlaps it. Each task
   * that has to move gets its own new time, so undo is still per task.
   */
  private _shiftLaterTasks(at: number, durationMs: number): void {
    const blocks = this._tasks()
      .filter(
        (task) =>
          typeof task.dueWithTime === 'number' &&
          !task.isDone &&
          (task.dueWithTime as number) >= at,
      )
      .map((task) => {
        const start = task.dueWithTime as number;
        return {
          id: task.id,
          start,
          end: start + Math.max(task.timeEstimate || 0, MIN_BLOCK_MS),
        };
      });

    // How much focus is already banked when the insertion starts: the block
    // that ends right before it, if it is contiguous.
    const before = blocks
      .filter((block) => block.end <= at && at - block.end <= SWITCH_GAP_MS)
      .sort((a, b) => b.end - a.end)[0];
    const moved = reflowAfterInsert({
      blocks,
      inserted: { id: '__new__', start: at, end: at + durationMs },
      focusBeforeMs: before ? before.end - before.start : 0,
    });
    for (const block of moved) {
      const task = this._tasks().find((t) => t.id === block.id);
      if (!task) {
        continue;
      }
      // A task that reminded 10 minutes before keeps reminding 10 minutes
      // before, at its new time; one without a reminder stays quiet.
      const offset =
        typeof task.dueWithTime === 'number' && typeof task.remindAt === 'number'
          ? task.dueWithTime - task.remindAt
          : null;
      this._store.dispatch(
        TaskSharedActions.scheduleTaskWithTime({
          task,
          dueWithTime: block.start,
          remindAt: offset === null ? undefined : block.start - offset,
          isMoveToBacklog: false,
        }),
      );
    }
  }

  /** What is already booked on the task's own local day, with its duration. */
  private _busyBlocksOnDay(ts: number): { start: number; end: number }[] {
    const dayStart = new Date(ts).setHours(0, 0, 0, 0);
    const dayMs = 24 * 60 * 60 * 1000;
    const dayEnd = dayStart + dayMs;
    return this._tasks()
      .filter(
        (task) =>
          typeof task.dueWithTime === 'number' &&
          task.dueWithTime >= dayStart &&
          task.dueWithTime < dayEnd &&
          !task.isDone,
      )
      .map((task) => {
        const start = task.dueWithTime as number;
        const length = Math.max(task.timeEstimate || 0, MIN_BLOCK_MS);
        return { start, end: start + length };
      });
  }
}
