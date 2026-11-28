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
import { TaskReminderOptionId } from '../../tasks/task.model';
import { buildQuickAddSlots, QuickAddSlot } from './quick-add-slots.util';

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

    // The capsule owns the write: it is mounted by the app shell, which has no
    // business knowing how a task is created or scheduled.
    this._taskScheduling.addAndSchedule(
      title,
      {},
      slot.at,
      TaskReminderOptionId.DoNotRemind,
    );
    this.create.emit({ title, slot: slot.label });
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
}
