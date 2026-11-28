import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from 'src/app/t.const';
import { DateTimeFormatService } from '../../../../core/date-time-format/date-time-format.service';
import { AutoSchedulePreview } from '../auto-schedule.service';

const hhmm = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/**
 * Shows what the auto-scheduler is about to write before it writes anything.
 * The point is the "no" button: a planner that silently rearranges your week is
 * one you stop opening.
 */
@Component({
  selector: 'dialog-auto-schedule',
  imports: [MatDialogContent, MatDialogActions, MatButton, TranslatePipe],
  templateUrl: './dialog-auto-schedule.component.html',
  styleUrl: './dialog-auto-schedule.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DialogAutoScheduleComponent {
  T: typeof T = T;
  data = inject<AutoSchedulePreview>(MAT_DIALOG_DATA);
  private readonly _matDialogRef =
    inject<MatDialogRef<DialogAutoScheduleComponent>>(MatDialogRef);
  private readonly _dateTimeFormat = inject(DateTimeFormatService);

  readonly rows = this.data.items.map((item) => {
    const start = new Date(item.start);
    const end = new Date(item.end);
    return {
      ...item,
      // The configured text locale, not the browser's: the dialog must follow
      // the UI language the user picked, or a Chinese UI prints English weekdays.
      dayLabel: start.toLocaleDateString(this._dateTimeFormat.textLocale(), {
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
      }),
      timeLabel: `${hhmm(start)}–${hhmm(end)}`,
    };
  });

  confirm(): void {
    this._matDialogRef.close(true);
  }

  cancel(): void {
    this._matDialogRef.close(false);
  }
}
