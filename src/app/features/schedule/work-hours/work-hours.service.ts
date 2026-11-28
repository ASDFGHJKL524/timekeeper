import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { updateGlobalConfigSection } from '../../config/store/global-config.actions';
import { selectTimelineWorkStartEndHours } from '../../config/store/global-config.reducer';
import { selectConfigFeatureState } from '../../config/store/global-config.reducer';
import {
  DialogWorkHoursComponent,
  WorkHoursDialogResult,
} from './dialog-work-hours.component';

/** "HH:mm" (or "H:mm") to minutes of the day, or null when unreadable. */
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
 * Opens the working-hours editor and writes the answer.
 *
 * The hours are a normal config field; this only spares the walk into Settings.
 * A phone user adjusts them while looking at the timeline, where the two lines
 * are the thing that is wrong.
 */
@Injectable({ providedIn: 'root' })
export class WorkHoursService {
  private readonly _dialog = inject(MatDialog);
  private readonly _store = inject(Store);

  openEditor(): void {
    const schedule = this._store.selectSignal(selectConfigFeatureState)().schedule;
    const ref = this._dialog.open<
      DialogWorkHoursComponent,
      unknown,
      WorkHoursDialogResult
    >(DialogWorkHoursComponent, {
      restoreFocus: true,
      data: {
        start: schedule.workStart || '09:00',
        end: schedule.workEnd || '17:00',
      },
    });

    ref.afterClosed().subscribe((result) => {
      if (!result) return;
      this._store.dispatch(
        updateGlobalConfigSection({
          sectionKey: 'schedule',
          sectionCfg: {
            isWorkStartEndEnabled: true,
            workStart: result.start,
            workEnd: result.end,
          },
        }),
      );
    });
  }

  /**
   * Writes one of the two lines straight from a drag — "what I dropped is what
   * I meant", without a dialog in between.
   *
   * The pair is validated before it is written: a drop past the other line, or
   * one that would leave start >= end, is refused rather than written, because
   * an invalid pair makes both lines disappear from the timeline and looks
   * like the drag deleted them.
   */
  saveHours(which: 'start' | 'end', hhmm: string): void {
    const schedule = this._store.selectSignal(selectConfigFeatureState)().schedule;
    const currentStart = schedule.workStart || '09:00';
    const currentEnd = schedule.workEnd || '17:00';
    const nextStart = which === 'start' ? hhmm : currentStart;
    const nextEnd = which === 'end' ? hhmm : currentEnd;
    if (toMinutes(nextStart) === null || toMinutes(nextEnd) === null) {
      return;
    }
    if ((toMinutes(nextStart) as number) >= (toMinutes(nextEnd) as number)) {
      return;
    }
    this._store.dispatch(
      updateGlobalConfigSection({
        sectionKey: 'schedule',
        sectionCfg: {
          isWorkStartEndEnabled: true,
          workStart: nextStart,
          workEnd: nextEnd,
        },
      }),
    );
  }

  /** The frame the auto-scheduler may use, or null when the lines are hidden. */
  currentWindow(): { startHour: number; endHour: number } | null {
    const hours = this._store.selectSignal(selectTimelineWorkStartEndHours)();
    return hours ? { startHour: hours.workStart, endHour: hours.workEnd } : null;
  }
}
