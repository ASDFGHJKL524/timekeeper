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

  /** The frame the auto-scheduler may use, or null when the lines are hidden. */
  currentWindow(): { startHour: number; endHour: number } | null {
    const hours = this._store.selectSignal(selectTimelineWorkStartEndHours)();
    return hours ? { startHour: hours.workStart, endHour: hours.workEnd } : null;
  }
}
