import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from 'src/app/t.const';
import { ConflictChoice, ConflictOption } from '../quick-add/schedule-conflict.util';

export interface ScheduleConflictData {
  title: string;
  /** Already formatted, e.g. "14:00". */
  desiredLabel: string;
  options: ConflictOption[];
}

export interface ScheduleConflictResult {
  choice: ConflictChoice;
}

const hhmm = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const dayLabel = (ms: number): string => {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
};

/**
 * "That slot is taken" — said before anything is written, with the alternatives
 * and their real times on the buttons. A scheduler that decides this alone is
 * one whose output has to be re-checked by hand.
 */
@Component({
  selector: 'dialog-schedule-conflict',
  imports: [
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
    MatButton,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ T.F.SCHEDULE.CONFLICT_TITLE | translate }}</h2>
    <mat-dialog-content>
      <p class="what">{{ data.title }}</p>
      <p class="where">
        {{ T.F.SCHEDULE.CONFLICT_TAKEN | translate: { at: data.desiredLabel } }}
      </p>
      <div class="options">
        @for (option of options; track option.choice) {
          <button
            type="button"
            class="option"
            (click)="choose(option.choice)"
          >
            <span class="option-label">{{ labelKey(option) | translate }}</span>
            <span class="option-time">
              {{ dayLabel(option.at) }} {{ hhmm(option.at) }}
            </span>
          </button>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        mat-button
        type="button"
        [mat-dialog-close]="null"
      >
        {{ T.G.CANCEL | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .what {
        font-weight: 600;
        margin: 0 0 4px;
      }
      .where {
        margin: 0 0 16px;
        opacity: 0.75;
      }
      .options {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .option {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        min-height: 48px;
        padding: 8px 12px;
        border: 1px solid var(--extra-border-color);
        border-radius: 10px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .option-time {
        opacity: 0.7;
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class DialogScheduleConflictComponent {
  T: typeof T = T;
  data = inject<ScheduleConflictData>(MAT_DIALOG_DATA);
  private readonly _dialogRef =
    inject<MatDialogRef<DialogScheduleConflictComponent>>(MatDialogRef);

  readonly options = this.data.options;
  readonly hhmm = hhmm;
  readonly dayLabel = dayLabel;

  labelKey(option: ConflictOption): string {
    switch (option.choice) {
      case 'insert':
        return T.F.SCHEDULE.CONFLICT_INSERT;
      case 'nearest':
        return T.F.SCHEDULE.CONFLICT_NEAREST;
      case 'afterHours':
        return T.F.SCHEDULE.CONFLICT_AFTER_HOURS;
      case 'tomorrow':
        return T.F.SCHEDULE.CONFLICT_TOMORROW;
      default:
        return T.F.SCHEDULE.CONFLICT_KEEP;
    }
  }

  choose(choice: ConflictChoice): void {
    this._dialogRef.close({ choice } satisfies ScheduleConflictResult);
  }
}
