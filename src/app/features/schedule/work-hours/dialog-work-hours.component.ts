import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from 'src/app/t.const';

export interface WorkHoursDialogData {
  /** "HH:mm", as stored in the config. */
  start: string;
  end: string;
}

export interface WorkHoursDialogResult {
  start: string;
  end: string;
}

/**
 * `<input type="time">` only accepts two-digit hours, while the stored config
 * may hold "9:00". Without this the field renders empty on an untouched config.
 */
const toTimeInputValue = (value: string | undefined, fallback: string): string => {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? '').trim());
  if (!match) return fallback;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
};

const MINUTES_PER_DAY = 24 * 60;

const toMinutes = (value: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59) return null;
  const fromHours = hours * 60;
  return fromHours + minutes;
};

/**
 * Work start and end are the frame the schedule is drawn in — and the frame the
 * auto-scheduler is allowed to fill. They live in the config, but reaching them
 * meant walking into Settings, so the two lines on the timeline open this.
 */
@Component({
  selector: 'dialog-work-hours',
  imports: [MatDialogContent, MatDialogActions, MatButton, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ T.F.SCHEDULE.WORK_HOURS | translate }}</h2>
    <mat-dialog-content>
      <div class="field">
        <label for="work-hours-start">{{
          T.GCF.SCHEDULE.L_WORK_START | translate
        }}</label>
        <input
          id="work-hours-start"
          type="time"
          [value]="start"
          (input)="start = $any($event.target).value"
        />
      </div>
      <div class="field">
        <label for="work-hours-end">{{ T.GCF.SCHEDULE.L_WORK_END | translate }}</label>
        <input
          id="work-hours-end"
          type="time"
          [value]="end"
          (input)="end = $any($event.target).value"
        />
      </div>
      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        mat-button
        type="button"
        (click)="cancel()"
      >
        {{ T.G.CANCEL | translate }}
      </button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        (click)="save()"
      >
        {{ T.G.OK | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .field {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 12px;
      }
      input[type='time'] {
        font: inherit;
        font-size: 18px;
        padding: 6px 8px;
        border: 1px solid var(--extra-border-color);
        border-radius: 8px;
        background: transparent;
        color: inherit;
      }
      .error {
        color: var(--c-warn);
        margin: 4px 0 0;
      }
    `,
  ],
})
export class DialogWorkHoursComponent {
  T: typeof T = T;
  data = inject<WorkHoursDialogData>(MAT_DIALOG_DATA);
  private readonly _dialogRef =
    inject<MatDialogRef<DialogWorkHoursComponent>>(MatDialogRef);

  start = toTimeInputValue(this.data.start, '09:00');
  end = toTimeInputValue(this.data.end, '17:00');
  readonly error = signal<string | null>(null);

  save(): void {
    const startMinutes = toMinutes(this.start);
    const endMinutes = toMinutes(this.end);
    if (startMinutes === null || endMinutes === null) {
      this.error.set(T.F.SCHEDULE.WORK_HOURS_INVALID);
      return;
    }
    if (startMinutes >= endMinutes) {
      this.error.set(T.F.SCHEDULE.WORK_HOURS_ORDER);
      return;
    }
    if (endMinutes > MINUTES_PER_DAY) {
      this.error.set(T.F.SCHEDULE.WORK_HOURS_INVALID);
      return;
    }
    this._dialogRef.close({ start: this.start, end: this.end });
  }

  cancel(): void {
    this._dialogRef.close(null);
  }
}
