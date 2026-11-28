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

/** Where the user wants the task to land. Asked once, with four big targets. */
export type CapsuleSlot = 'now' | 'am' | 'pm' | 'tomorrow';

export interface CapsuleResult {
  title: string;
  slot: CapsuleSlot;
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
          <button
            type="button"
            (click)="pick('now')"
          >
            现在
          </button>
          <button
            type="button"
            (click)="pick('am')"
          >
            上午
          </button>
          <button
            type="button"
            (click)="pick('pm')"
          >
            下午
          </button>
          <button
            type="button"
            (click)="pick('tomorrow')"
          >
            明天
          </button>
        </div>
      } @else {
        <button
          type="button"
          class="menu"
          (click)="openMenu.emit()"
          aria-label="菜单"
        >
          ☰
        </button>
        <input
          #inputEl
          type="text"
          enterkeyhint="done"
          placeholder="写点什么…"
          (keydown.enter)="onEnter($event)"
          (compositionstart)="isComposing = true"
          (compositionend)="isComposing = false"
        />
        <button
          type="button"
          class="add"
          (click)="onEnter($event)"
          aria-label="添加"
        >
          +
        </button>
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
        padding: 8px 8px 8px 16px;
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
      .menu {
        flex: 0 0 auto;
        width: 36px;
        height: 36px;
        border: none;
        border-radius: 50%;
        background: transparent;
        color: inherit;
        font-size: 18px;
        line-height: 1;
        opacity: 0.6;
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
  /** The nav bar is covered by this bar, so it carries the menu entry itself. */
  readonly openMenu = output<void>();

  private readonly _taskScheduling = inject(TaskSchedulingService);

  private readonly _input = viewChild<ElementRef<HTMLInputElement>>('inputEl');

  readonly isChoosing = signal(false);
  readonly pendingTitle = signal('');

  /** True while a Chinese IME is composing; Enter then means "pick candidate". */
  isComposing = false;

  onEnter(event: Event): void {
    event.preventDefault();
    if (this.isComposing) return;

    if (this.isChoosing()) return;

    const input = this._input()?.nativeElement;
    const title = (input?.value ?? '').trim();
    if (!title) return;

    this.pendingTitle.set(title);
    this.isChoosing.set(true);
  }

  pick(slot: CapsuleSlot): void {
    const title = this.pendingTitle();
    if (!title) return;

    // The capsule owns the write: it is mounted by the app shell, which has no
    // business knowing how a task is created or scheduled.
    this._taskScheduling.addAndSchedule(
      title,
      {},
      this._slotTimestamp(slot),
      TaskReminderOptionId.DoNotRemind,
    );
    this.create.emit({ title, slot });
    this.pendingTitle.set('');
    this.isChoosing.set(false);
    // Re-open for the next task: capture boxes stay open.
    queueMicrotask(() => this._input()?.nativeElement.focus());
  }

  private _slotTimestamp(slot: CapsuleSlot): number {
    const d = new Date();
    d.setSeconds(0, 0);
    switch (slot) {
      case 'am':
        d.setHours(9, 0, 0, 0);
        return d.getTime();
      case 'pm':
        d.setHours(14, 0, 0, 0);
        return d.getTime();
      case 'tomorrow':
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
        return d.getTime();
      case 'now':
      default:
        return d.getTime();
    }
  }
}
