import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { ScheduleEvent } from '../schedule.model';
import { SVEType } from '../schedule.const';
import { ScheduleEventComponent } from '../schedule-event/schedule-event.component';
import { safeFormatDate } from 'src/app/util/safe-format-date';
import { ScheduleService } from '../schedule.service';
import { DateTimeFormatService } from 'src/app/core/date-time-format/date-time-format.service';
import { parseDbDateStr } from 'src/app/util/parse-db-date-str';
import { TranslatePipe, TranslateService, TranslateStore } from '@ngx-translate/core';
import { getPluralKey } from '../../../util/get-plural-key';
import { TaskCopy } from '../../tasks/task.model';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { T } from '../../../t.const';

// `grid-template-rows` repeats `var(--nr-of-weeks)`, which otherwise resolves to
// the static 6 declared on `schedule`. At 5 weeks that leaves a sixth, empty row
// and sizes every row 1/6 instead of 1/5 (#9584).
const HOST_WEEKS_VAR = '[style.--nr-of-weeks]' as const;

const HOST_BINDINGS = {
  [HOST_WEEKS_VAR]: 'weeksToShow()',
} as const;

/** A day's scheduled work, in hours: this is what "full" means on the strip. */
const LOAD_FULL_HOURS = 8;
/** From here the day turns orange — five focused hours is a lot already. */
const LOAD_HEAVY_HOURS = 5;

/**
 * Entry types that are NOT the user's own task work: a calendar feed, the
 * lunch/workday markers. Everything else on the grid is a task block — and a
 * task that was planned for a time arrives as `ScheduledTask`, not `Task`,
 * which is exactly the type a plan-in-progress turns into.
 */
const NON_TASK_EVENT_TYPES = new Set<SVEType>([
  SVEType.CalendarEvent,
  SVEType.WorkdayStart,
  SVEType.WorkdayEnd,
  SVEType.LunchBreak,
]);

@Component({
  selector: 'schedule-month',
  imports: [ScheduleEventComponent, TranslatePipe, MatIcon, MatTooltip],
  templateUrl: './schedule-month.component.html',
  styleUrl: './schedule-month.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  host: HOST_BINDINGS,
})
export class ScheduleMonthComponent {
  /** A tapped day cell asks the schedule to show that day. */
  readonly openDay = output<string>();

  private _scheduleService = inject(ScheduleService);
  private _dateTimeFormatService = inject(DateTimeFormatService);
  private _translateService = inject(TranslateService);
  private _translateStore = inject(TranslateStore);

  readonly events = input<ScheduleEvent[] | null>([]);
  readonly daysToShow = input<string[]>([]);
  readonly weeksToShow = input<number>(6);
  readonly firstDayOfWeek = input<number>(1);
  readonly deadlineTasksByDay = input<Record<string, TaskCopy[]> | null>(null);

  // Generate weekday headers based on firstDayOfWeek setting
  readonly weekdayHeaders = computed(() => {
    const firstDay = this.firstDayOfWeek();
    const headers: string[] = [];
    const isoTextLocale = this._dateTimeFormatService.isoTextLocale();
    const formatter = isoTextLocale
      ? new Intl.DateTimeFormat(isoTextLocale, { weekday: 'short' })
      : null;
    const locale = this._dateTimeFormatService.currentLocale();

    // Create a date for each day of week (using a week starting on Sunday)
    // January 2, 2000 was a Sunday
    const sundayDate = new Date(2000, 0, 2);

    for (let i = 0; i < 7; i++) {
      const dayIndex = (firstDay + i) % 7;
      const date = new Date(sundayDate);
      date.setDate(sundayDate.getDate() + dayIndex);
      headers.push(
        formatter ? formatter.format(date) : safeFormatDate(date, 'EEE', locale),
      );
    }

    return headers;
  });

  // Precompute the day-of-month label for every visible day, keyed on the day
  // list + current locale. Replaces a per-cell `| localeDate: 'd'` pipe (up to
  // 42 cells) so no date formatting happens during change detection; the map
  // only recomputes when the days or the locale change.
  readonly dayNumberByDay = computed<Record<string, string>>(() => {
    const locale = this._dateTimeFormatService.currentLocale();
    const map: Record<string, string> = {};
    for (const day of this.daysToShow()) {
      map[day] = safeFormatDate(day, 'd', locale);
    }
    return map;
  });

  readonly deadlineBadgesByDay = computed<
    Record<string, { count: number; tooltip: string }>
  >(() => {
    const deadlinesByDay = this.deadlineTasksByDay() || {};
    const badges: Record<string, { count: number; tooltip: string }> = {};

    for (const day of this.daysToShow()) {
      const tasks = deadlinesByDay[day] || [];
      if (tasks.length === 0) continue;

      badges[day] = {
        count: tasks.length,
        tooltip: this._translateService.instant(
          tasks.length === 1
            ? T.F.SCHEDULE.DEADLINE_TASKS_TOOLTIP_ONE
            : T.F.SCHEDULE.DEADLINE_TASKS_TOOLTIP,
          {
            count: tasks.length,
            titles: tasks.map((task) => task.title).join(', '),
          },
        ),
      };
    }

    return badges;
  });

  // Determine the reference month from the displayed days
  // Find the first day that's actually in the target month (not padding days)
  readonly referenceMonth = computed(() => {
    const days = this.daysToShow();
    if (days.length === 0) return new Date();

    // Use the middle day as reference (around day 14-15 of the month)
    // This ensures we get a day that's actually in the target month
    const middleIndex = Math.floor(days.length / 2);
    return parseDbDateStr(days[middleIndex]);
  });

  getDayClass(day: string): string {
    return this._scheduleService.getDayClass(day, this.referenceMonth());
  }

  getWeekIndex(dayIndex: number): number {
    return Math.floor(dayIndex / 7);
  }

  getDayIndex(dayIndex: number): number {
    return dayIndex % 7;
  }

  /**
   * How many hours of task work each day already holds, for the load strip on
   * the left edge of the cell. Calendar entries are someone else's time and are
   * not counted; an entry the projection marked "beyond budget" is counted,
   * because it is work on that day either way.
   */
  readonly loadHoursByDay = computed<Record<string, number>>(() => {
    const events = this.events() ?? [];
    const byDay: Record<string, number> = {};
    for (const day of this.daysToShow()) {
      const dayEvents = this._scheduleService.getEventsForDay(day, events);
      let hours = 0;
      for (const event of dayEvents) {
        if (NON_TASK_EVENT_TYPES.has(event.type)) continue;
        hours += Math.max(event.timeLeftInHours, 0);
      }
      byDay[day] = hours;
    }
    return byDay;
  });

  /**
   * Fill height for the day's cell: five hours is exactly half the cell, eight
   * fills it, anything more stays full. Deliberately not linear — "half a day"
   * is the number people actually think in.
   */
  loadPercent(day: string): number {
    const hours = this.loadHoursByDay()[day] ?? 0;
    if (hours <= 0) return 0;
    const half = LOAD_HEAVY_HOURS;
    if (hours <= half) {
      return Math.round((hours / half) * 50);
    }
    const span = LOAD_FULL_HOURS - half;
    const over = Math.min(hours - half, span);
    const overRatio = over / span;
    const overPercent = overRatio * 50;
    return Math.round(50 + overPercent);
  }

  /** Hours with one decimal, or a whole number when it is one. */
  loadLabel(day: string): string {
    const hours = this.loadHoursByDay()[day] ?? 0;
    const rounded = Math.round(hours * 2) / 2;
    return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
  }

  loadLevel(day: string): 'light' | 'heavy' | 'full' | 'empty' {
    const hours = this.loadHoursByDay()[day] ?? 0;
    if (hours <= 0) return 'empty';
    if (hours >= LOAD_FULL_HOURS) return 'full';
    if (hours >= LOAD_HEAVY_HOURS) return 'heavy';
    return 'light';
  }

  getEventsForDay(day: string): ScheduleEvent[] {
    return this._scheduleService.getEventsForDay(day, this.events() || []);
  }

  getMoreEventsKey(count: number): string {
    return getPluralKey(
      this._translateService,
      this._translateStore,
      count,
      'F.SCHEDULE.MORE_EVENTS',
    );
  }

  getEventDayStr(ev: ScheduleEvent): string | null {
    return this._scheduleService.getEventDayStr(ev);
  }
}
