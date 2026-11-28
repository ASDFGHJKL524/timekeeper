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

interface PlanRow {
  key: string;
  /** Sort key: the rendered label is not one ("9:00" sorts after "13:00"). */
  at: number;
  dayLabel: string;
  timeLabel: string;
  title: string;
  isBreak: boolean;
}

/**
 * Shows what the auto-scheduler is about to write before it writes anything.
 * The point is the "no" button: a planner that silently rearranges your week is
 * one you stop opening.
 *
 * Rests are listed in the same column as the tasks, in time order: a plan that
 * hides its breaks reads as an unbroken wall of work.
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

  private readonly _dateTimeRow = (
    start: number,
    end: number,
  ): { dayLabel: string; timeLabel: string } => {
    const from = new Date(start);
    const to = new Date(end);
    return {
      // The configured text locale, not the browser's: the dialog must follow
      // the UI language the user picked, or a Chinese UI prints English weekdays.
      dayLabel: from.toLocaleDateString(this._dateTimeFormat.textLocale(), {
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
      }),
      timeLabel: `${hhmm(from)}–${hhmm(to)}`,
    };
  };

  readonly rows: PlanRow[] = [
    ...this.data.items.map((item) => ({
      key: `task-${item.taskId}`,
      at: item.start,
      ...this._dateTimeRow(item.start, item.end),
      title: item.title,
      isBreak: false,
    })),
    ...(this.data.breaks ?? []).map((rest, index) => ({
      key: `break-${index}-${rest.start}`,
      at: rest.start,
      ...this._dateTimeRow(rest.start, rest.end),
      title: '',
      isBreak: true,
    })),
  ]
    // Sorted by the timestamp, not the rendered label: "9:00" > "13:00" as text.
    .sort((a, b) => a.at - b.at);

  readonly taskCount = this.data.items.length;

  confirm(): void {
    this._matDialogRef.close(true);
  }

  cancel(): void {
    this._matDialogRef.close(false);
  }
}
