/* eslint-disable @typescript-eslint/naming-convention */
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  OnDestroy,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  isScheduleCalendarEvent,
  ScheduleDayTray,
  ScheduleEvent,
} from '../schedule.model';
import { ScheduleTrayComponent } from '../schedule-tray/schedule-tray.component';
import { CdkDragMove, CdkDragRelease, CdkDragStart } from '@angular/cdk/drag-drop';
import { FH, SVEType } from '../schedule.const';
import { isDraggableSE } from '../map-schedule-data/is-schedule-types-type';
import { throttle } from '../../../util/decorators';
import { CreateTaskPlaceholderComponent } from '../create-task-placeholder/create-task-placeholder.component';
import { ScheduleEventComponent } from '../schedule-event/schedule-event.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MatIcon } from '@angular/material/icon';
import { T } from '../../../t.const';
import { dragDelayForTouch, isTouchActive } from '../../../util/input-intent';
import { MatTooltip } from '@angular/material/tooltip';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { parseDbDateStr } from '../../../util/parse-db-date-str';
import { safeFormatDate } from '../../../util/safe-format-date';
import { formatMonthDay } from '../../../util/format-month-day.util';
import { ScheduleWeekDragService } from './schedule-week-drag.service';
import { calculatePlaceholderForGridMove } from './schedule-week-placeholder.util';
import { formatScheduleDragPreviewLabel } from './format-schedule-drag-preview-label.util';
import { truncate } from '../../../util/truncate';
import { LS } from '../../../core/persistence/storage-keys.const';
import { CalendarEventActionsService } from '../../calendar-integration/calendar-event-actions.service';
import { TaskCopy } from '../../tasks/task.model';
import {
  formatTemperature,
  weatherHourKey,
  WeatherHour,
  weatherIconName,
} from '../weather/weather.util';
import { WeatherService } from '../weather/weather.service';
import { WorkHoursService } from '../work-hours/work-hours.service';

const D_HOURS = 24;
const DEFAULT_ROW_HEIGHT_PX = 9;
const DEFAULT_MOBILE_ROW_HEIGHT_PX = 7;
const MIN_ROW_HEIGHT_PX = 5;
const MAX_ROW_HEIGHT_PX = 24;
const ROW_HEIGHT_STEP_PX = 1;
const MOBILE_ROW_HEIGHT_FACTOR = DEFAULT_MOBILE_ROW_HEIGHT_PX / DEFAULT_ROW_HEIGHT_PX;

interface ScheduleTaskDataLike {
  id?: string;
  plannedForDay?: string;
  dueDay?: string | null;
}

@Component({
  selector: 'schedule-week',
  imports: [
    ScheduleEventComponent,
    ScheduleTrayComponent,
    CreateTaskPlaceholderComponent,
    MatIcon,
    TranslatePipe,
    MatTooltip,
  ],
  templateUrl: './schedule-week.component.html',
  styleUrl: './schedule-week.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  providers: [ScheduleWeekDragService],
  host: {
    '[class.isCtrlKeyPressed]': 'isCtrlPressed()',
    '[class.isShiftKeyPressed]': 'isShiftNoScheduleMode()',
    '[class.is-dragging]': 'isDragging()',
    '[class.is-not-dragging]': '!isDragging()',
    '[class.is-resizing-event]': 'isAnyEventResizing()',
    '[class]': 'dragEventTypeClass()',
    '[attr.data-horizontal-scroll]': 'isHorizontalScrollMode() || null',
    '[attr.data-hscrolled]': 'isHScrolled() || null',
  },
})
export class ScheduleWeekComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly _service = inject(ScheduleWeekDragService);
  private _dateTimeFormatService = inject(DateTimeFormatService);
  private _translateService = inject(TranslateService);
  private _calendarEventActions = inject(CalendarEventActionsService);
  private readonly _weather = inject(WeatherService);
  private readonly _workHours = inject(WorkHoursService);

  isInPanel = input<boolean>(false);
  isHorizontalScrollMode = input<boolean>(false);
  isHScrolled = input<boolean>(false);
  events = input<ScheduleEvent[] | null>([]);
  beyondBudget = input<ScheduleEvent[][] | null>([]);
  // set in tray mode only: tasks without a time, by day
  trays = input<Record<string, ScheduleDayTray> | null>(null);
  openDay = output<string>();
  daysToShow = input<string[]>([]);
  workStartEnd = input<{ workStartRow: number; workEndRow: number } | null>(null);
  currentTimeRow = input<number | null>(null);
  todayDateStr = input<string | undefined>(undefined);
  deadlineTasksByDay = input<Record<string, TaskCopy[]> | null>(null);
  isCtrlPressed = signal<boolean>(false);
  isTaskDragActive = input<boolean>(false);
  scheduleRowHeightPx = signal<number>(readStoredScheduleRowHeight());
  scheduleRowHeightCss = computed(() => `${this.scheduleRowHeightPx()}px`);
  scheduleRowHeightMobileCss = computed(
    () =>
      `${Math.max(4, Math.round(this.scheduleRowHeightPx() * MOBILE_ROW_HEIGHT_FACTOR))}px`,
  );

  // Shift mode changes drag behavior: instead of scheduling at a time,
  // tasks are planned for the day or reordered relative to other tasks.
  readonly isShiftNoScheduleMode = this._service.isShiftMode;

  FH = FH;
  SVEType: typeof SVEType = SVEType;
  T: typeof T = T;
  protected readonly isDraggableSE = isDraggableSE;
  // Touch drags must wait out the app-wide long press. A shorter delay turns any
  // deliberate (= slow) vertical swipe that starts on an event into a task move,
  // which makes a densely filled schedule unscrollable on mobile (#9675).
  protected readonly dragDelayForTouch = dragDelayForTouch;

  rowsByNr = Array.from({ length: D_HOURS * FH }, (_, index) => index).filter(
    (_, index) => index % FH === 0,
  );

  times = computed(() => {
    const uses24Hour = this._dateTimeFormatService.is24HourFormat();
    const formatter = new Intl.DateTimeFormat(
      this._dateTimeFormatService.currentLocale(),
      {
        hour: uses24Hour ? '2-digit' : 'numeric',
        minute: '2-digit',
        hour12: !uses24Hour,
      },
    );

    return this.rowsByNr.map((_, hourIndex) => {
      const date = new Date(2000, 0, 1, hourIndex, 0, 0);
      return formatter.format(date);
    });
  });

  /**
   * Hour rows carry the label and, when the day's forecast is known, its
   * temperature and sky. One column of hour labels describes one day; a week
   * grid shares that column across five days, so a reading there would be right
   * for one column and wrong for the rest — show none instead.
   */
  private readonly _dayWeather = computed<Record<number, WeatherHour>>(() => {
    const days = this.daysToShow();
    if (days.length !== 1) {
      return {};
    }
    const byHour = this._weather.hourly();
    const weather: Record<number, WeatherHour> = {};
    for (let hour = 0; hour < D_HOURS; hour++) {
      const reading = byHour[weatherHourKey(days[0], hour)];
      if (reading !== undefined) {
        weather[hour] = reading;
      }
    }
    return weather;
  });

  // Formatting happens here instead of in the template: this block re-renders
  // with every visible grid, and a formatter call per cell per pass is waste.
  readonly hourRows = computed<
    { time: string; temperature: string | null; icon: string | null }[]
  >(() => {
    const weather = this._dayWeather();
    return this.times().map((time, hour) => {
      const reading = weather[hour];
      return {
        time,
        temperature:
          reading === undefined ? null : formatTemperature(reading.temperature),
        icon: reading === undefined ? null : weatherIconName(reading.code, reading.isDay),
      };
    });
  });

  // Precompute the day-number ('d') and weekday ('EEE') header labels for each
  // visible day, keyed on the day list + numeric/text locales. Replaces two
  // per-column `| localeDate` pipes so no date formatting runs during change
  // detection; recomputes only when the days or either locale change.
  readonly dayHeaderLabels = computed<Record<string, { num: string; day: string }>>(
    () => {
      const locale = this._dateTimeFormatService.currentLocale();
      const isoTextLocale = this._dateTimeFormatService.isoTextLocale();
      const weekdayFormatter = isoTextLocale
        ? new Intl.DateTimeFormat(isoTextLocale, { weekday: 'short' })
        : null;
      const map: Record<string, { num: string; day: string }> = {};
      for (const day of this.daysToShow()) {
        map[day] = {
          num: safeFormatDate(day, 'd', locale),
          day: weekdayFormatter
            ? weekdayFormatter.format(parseDbDateStr(day))
            : safeFormatDate(day, 'EEE', locale),
        };
      }
      return map;
    },
  );

  endOfDayColRowStart = signal<number>(D_HOURS * 0.5 * FH);
  totalRows: number = D_HOURS * FH;

  safeEvents = computed(() => this.events() || []);
  safeBeyondBudget = computed(() => this.beyondBudget() || []);
  beyondBudgetStats = computed(() => {
    const beyondBudget = this.safeBeyondBudget();
    const visibleEvents = this.safeEvents();
    return (this.daysToShow() || []).map((day, index) => {
      const beyondBudgetDay = beyondBudget[index] || [];
      const taskIds = new Set<string>();

      visibleEvents.forEach((event) => {
        if (!event.isBeyondBudget || getEventDay(event) !== day) {
          return;
        }
        const taskId = getEventTaskId(event);
        if (!taskId) {
          return;
        }
        taskIds.add(taskId);
      });

      beyondBudgetDay.forEach((event) => {
        const taskId = getEventTaskId(event);
        if (!taskId) {
          return;
        }
        taskIds.add(taskId);
      });

      return {
        count: taskIds.size,
      };
    });
  });
  beyondBudgetTooltips = computed(() =>
    this.beyondBudgetStats().map((stats) =>
      this._translateService.instant(
        stats.count === 1
          ? T.F.SCHEDULE.EXCESS_TASKS_DAY_TOOLTIP_ONE
          : T.F.SCHEDULE.EXCESS_TASKS_DAY_TOOLTIP,
        {
          count: stats.count,
        },
      ),
    ),
  );

  deadlineStats = computed(() => {
    const deadlinesByDay = this.deadlineTasksByDay() || {};
    return (this.daysToShow() || []).map((day) => {
      const deadlineTasks = deadlinesByDay[day] || [];
      return {
        count: deadlineTasks.length,
        tasks: deadlineTasks,
      };
    });
  });

  deadlineTooltips = computed(() =>
    this.deadlineStats().map((stats) => {
      if (stats.count === 0) return '';
      const titles = stats.tasks.map((task) => task.title).join(', ');
      return this._translateService.instant(
        stats.count === 1
          ? T.F.SCHEDULE.DEADLINE_TASKS_TOOLTIP_ONE
          : T.F.SCHEDULE.DEADLINE_TASKS_TOOLTIP,
        {
          count: stats.count,
          titles,
        },
      );
    }),
  );

  // Split projections (RepeatProjectionSplit, SplitTaskContinued, …) share the
  // task/repeat-cfg id across segments. Combine day + start hour so each visual
  // segment has a unique @for track key and Angular can reconcile them.
  trackEventKey(ev: ScheduleEvent): string {
    return `${ev.id}_${ev.plannedForDay ?? ''}_${ev.startHours}`;
  }

  canDragEvent(ev: ScheduleEvent): boolean {
    if (isScheduleCalendarEvent(ev)) {
      return this._calendarEventActions.canMoveEvent(ev.data);
    }
    if (isDraggableSE(ev)) {
      return true;
    }
    return false;
  }

  newTaskPlaceholder = signal<{
    style: string;
    time: string;
    date: string;
  } | null>(null);

  isDragging = this._service.isDragging;
  dragOverTrayDay = this._service.dragOverTrayDay;
  isAnyEventResizing = signal(false);
  isCreateTaskActive = signal(false);
  currentDragEvent = this._service.currentDragEvent;
  dragPreviewStyle = this._service.dragPreviewStyle;
  // Show shift key info tooltip
  showShiftKeyInfo = this._service.showShiftKeyInfo;

  // Apply CSS class based on dragged event type to enable type-specific styling,
  // such as different colors or visual treatments for tasks vs split tasks.
  dragEventTypeClass = computed(() => {
    const currentEvent = this.currentDragEvent();
    return currentEvent ? currentEvent.type : '';
  });

  readonly gridContainer = viewChild.required<ElementRef>('gridContainer');
  private readonly _trayRef = viewChild(ScheduleTrayComponent, {
    read: ElementRef<HTMLElement>,
  });

  /**
   * The tray's element while it takes up space in the sticky header; undefined
   * outside tray mode and while the shown days have no task without a time
   * (an empty tray renders nothing).
   */
  getVisibleTrayEl(): HTMLElement | undefined {
    const el = this._trayRef()?.nativeElement;
    return el?.offsetHeight ? el : undefined;
  }

  // Drag preview properties for time indicator
  private readonly _dragPreviewContext = this._service.dragPreviewContext;
  readonly dragPreviewContext = this._service.dragPreviewContext;
  private readonly _dragOverTaskId = this._service.dragOverTaskId;

  dragPreviewLabel = computed(() => {
    // Check if we're hovering over a task for reordering (shift mode)
    const dragOverTaskId = this._dragOverTaskId();
    const currentDraggedEvent = this.currentDragEvent();

    if (dragOverTaskId && currentDraggedEvent) {
      // Find the hovered task from events to display its title
      const allEvents = this.safeEvents();
      const targetEvent = allEvents.find((ev) => {
        const task = ev.data as any;
        return task?.id === dragOverTaskId;
      });

      if (targetEvent && targetEvent.data) {
        const targetTask = targetEvent.data as any;
        const taskTitle = truncate(targetTask.title || 'task', 20);
        const insertBeforeLabel = this._translateService.instant(
          T.F.SCHEDULE.INSERT_BEFORE,
        );
        return `⤷ ${insertBeforeLabel}: ${taskTitle}`;
      }
    }

    const ctx = this._dragPreviewContext();
    if (!ctx) {
      return null;
    }
    if (ctx.kind === 'time') {
      return formatScheduleDragPreviewLabel({
        startTimestamp: ctx.timestamp,
        durationInHours: currentDraggedEvent?.timeLeftInHours,
        formatTime: (timestamp) => this._dateTimeFormatService.formatTime(timestamp),
      });
    }
    if (ctx.kind === 'shift-column') {
      const dateLabel = this._formatDateLabel(ctx.day);
      return (
        (ctx.isEndOfDay ? '⇩' : '⇧') +
        this._translateService.instant(
          ctx.isEndOfDay ? T.F.SCHEDULE.PLAN_END_DAY : T.F.SCHEDULE.PLAN_START_DAY,
          { date: dateLabel },
        )
      );
    }
    if (ctx.kind === 'shift-task') {
      return null;
    }
    return ctx.label;
  });

  private _currentAniTimeout: number | undefined;
  private _resizeObserver?: MutationObserver;

  /** The start/end lines are the only place these hours are visible on a phone. */
  editWorkHours(): void {
    // A drag ends with a click on some browsers; that click must not also open
    // the editor after the line has just been dropped. The window is short on
    // purpose: the next real tap has to work.
    if (this._isWorkLineTapSuppressed) {
      return;
    }
    this._workHours.openEditor();
  }

  /** Which line is being dragged, and where it currently sits (1-based row). */
  readonly dragWorkRow = signal<{ which: 'start' | 'end'; row: number } | null>(null);

  private _workDrag: { which: 'start' | 'end'; startY: number; moved: boolean } | null =
    null;
  private _isWorkLineTapSuppressed = false;

  onWorkLineDown(which: 'start' | 'end', event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this._workDrag = { which, startY: event.clientY, moved: false };
    window.addEventListener('pointermove', this._onWorkLineMove);
    window.addEventListener('pointerup', this._onWorkLineUp);
    window.addEventListener('pointercancel', this._onWorkLineUp);
  }

  private readonly _onWorkLineMove = (event: PointerEvent): void => {
    const drag = this._workDrag;
    const grid = this.gridContainer()?.nativeElement;
    if (!drag || !grid) return;
    if (!drag.moved && Math.abs(event.clientY - drag.startY) < 4) return;
    drag.moved = true;

    // Measured from two real hour labels instead of the row constants: the grid
    // carries extra header rows, so `height / rows` lands hours off the truth.
    const labels = grid.querySelectorAll('.time');
    const firstLabel = labels[0]?.getBoundingClientRect();
    const secondLabel = labels[1]?.getBoundingClientRect();
    if (!firstLabel || !secondLabel) return;
    const pxPerHour = secondLabel.top - firstLabel.top;
    if (!(pxPerHour > 0)) return;
    const rawMinutes = ((event.clientY - firstLabel.top) / pxPerHour) * 60;
    const snappedMinutes = Math.round(rawMinutes / 15) * 15;
    const clampedMinutes = Math.max(0, Math.min(24 * 60, snappedMinutes));
    const row = clampedMinutes / 15;
    this.dragWorkRow.set({ which: drag.which, row: row + 1 });
  };

  private readonly _onWorkLineUp = (): void => {
    const drag = this._workDrag;
    const dragged = this.dragWorkRow();
    this._workDrag = null;
    this.dragWorkRow.set(null);
    window.removeEventListener('pointermove', this._onWorkLineMove);
    window.removeEventListener('pointerup', this._onWorkLineUp);
    window.removeEventListener('pointercancel', this._onWorkLineUp);
    if (!drag || !dragged || !drag.moved) return;

    // The dropped row is the answer: no dialog, no rounding to the hour.
    const minutes = (dragged.row - 1) * 15;
    const label =
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:` +
      `${String(minutes % 60).padStart(2, '0')}`;
    this._workHours.saveHours(dragged.which, label);
    this._isWorkLineTapSuppressed = true;
    setTimeout(() => {
      this._isWorkLineTapSuppressed = false;
    }, 400);
  };

  ngOnInit(): void {
    const workStartEnd = this.workStartEnd();
    // Position the "end of day" planning area based on work hours config,
    // or default to noon if not specified.
    this.endOfDayColRowStart.set(workStartEnd?.workStartRow || D_HOURS * 0.5 * FH);
    // Provide the live days signal so the drag service can map drops to columns.
    this._service.setDaysToShowAccessor(() => this.daysToShow() || []);
    // Cached on the device after the first answer; the row simply stays empty
    // until (or unless) one arrives.
    this._weather.ensureLoaded();
  }

  ngAfterViewInit(): void {
    // Use an accessor function to safely provide grid access without holding
    // a stale reference if the component re-renders or the grid is recreated.
    this._service.setGridContainer(() => {
      try {
        return this.gridContainer().nativeElement as HTMLElement;
      } catch {
        return null;
      }
    });
    this._setupResizeObserver();
  }

  ngOnDestroy(): void {
    window.clearTimeout(this._currentAniTimeout);
    // Clean up resize observer
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = undefined;
    }
    this.isAnyEventResizing.set(false);
    this._service.destroy();
  }

  @HostListener('wheel', ['$event'])
  onWheel(ev: WheelEvent): void {
    if (!ev.ctrlKey || ev.deltaY === 0) {
      return;
    }

    ev.preventDefault();
    ev.stopPropagation();

    const direction = ev.deltaY < 0 ? 1 : -1;
    const rowHeightDelta = direction * ROW_HEIGHT_STEP_PX;
    const nextValue = clampScheduleRowHeight(this.scheduleRowHeightPx() + rowHeightDelta);

    if (nextValue === this.scheduleRowHeightPx()) {
      return;
    }

    this.scheduleRowHeightPx.set(nextValue);
    localStorage.setItem(LS.SCHEDULE_WEEK_ROW_HEIGHT, String(nextValue));
  }

  onGridClick(ev: MouseEvent): void {
    if (this.isAnyEventResizing()) {
      return;
    }
    if (ev.target instanceof HTMLElement) {
      if (ev.target.classList.contains('col')) {
        this.isCreateTaskActive.set(true);
      }
    }
  }

  // Throttle to 30ms to reduce computational overhead during rapid mouse movements.
  @throttle(30)
  onMoveOverGrid(ev: MouseEvent): void {
    // Prevent showing the "create task" placeholder during or right after a drag
    // to avoid confusing visual feedback during the reset animation.
    if (this.isDragging()) {
      return;
    }
    if (this.isAnyEventResizing()) {
      this.newTaskPlaceholder.set(null);
      return;
    }
    if (this.isCreateTaskActive()) {
      return;
    }

    const gridRef = this.gridContainer();
    const gridElement = gridRef?.nativeElement as HTMLElement | undefined;
    if (!gridElement) {
      this.newTaskPlaceholder.set(null);
      return;
    }

    const placeholder = calculatePlaceholderForGridMove({
      event: ev,
      gridElement,
      days: this.daysToShow() || [],
      isTouchPrimary: isTouchActive(),
    });

    this.newTaskPlaceholder.set(placeholder);
  }

  // Throttle drag updates to avoid excessive re-renders and DOM queries.
  @throttle(30)
  dragMoved(ev: CdkDragMove<ScheduleEvent>): void {
    this._service.handleDragMoved(ev);
  }

  dragStarted(ev: CdkDragStart<ScheduleEvent>): void {
    this._service.handleDragStarted(ev);
  }

  dragReleased(ev: CdkDragRelease): void {
    this._service.handleDragReleased(ev);
  }

  // Listen for modifier keys globally so users can switch drag modes mid-drag.
  // Document-level because key events must work even when focus is elsewhere.
  @HostListener('document:keydown', ['$event'])
  onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Shift') {
      this._service.setShiftMode(true);
      // Update preview immediately to reflect the mode change.
      this._service.refreshPreviewForCurrentPointer();
    }
    if (event.key === 'Control' || event.ctrlKey) {
      this.isCtrlPressed.set(true);
    }
  }

  @HostListener('document:keyup', ['$event'])
  onDocumentKeyUp(event: KeyboardEvent): void {
    if (event.key === 'Shift') {
      this._service.setShiftMode(false);
      // Update preview immediately to reflect the mode change.
      this._service.refreshPreviewForCurrentPointer();
    }
    if (event.key === 'Control' || !event.ctrlKey) {
      this.isCtrlPressed.set(false);
    }
  }

  private _setupResizeObserver(): void {
    const gridRef = this.gridContainer();
    const gridElement = gridRef?.nativeElement as HTMLElement | undefined;
    if (!gridElement) {
      this.isAnyEventResizing.set(false);
      return;
    }

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
    }

    this._resizeObserver = new MutationObserver(() => {
      const resizingElements = gridElement.querySelectorAll('schedule-event.is-resizing');
      this.isAnyEventResizing.set(resizingElements.length > 0);
    });

    this._resizeObserver.observe(gridElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  private _formatDateLabel(dayStr: string): string {
    if (!dayStr) {
      return '';
    }
    const date = parseDbDateStr(dayStr);
    if (Number.isNaN(date.getTime())) {
      return dayStr;
    }
    return formatMonthDay(date, this._dateTimeFormatService.currentLocale());
  }

  // Public methods for external preview control (used by schedule-day-panel)
  showExternalPreview(event: ScheduleEvent, style: string, timestamp: number): void {
    this._service.showExternalPreview(event, style, timestamp);
  }

  updateExternalPreview(style: string, timestamp: number): void {
    this._service.updateExternalPreview(style, timestamp);
  }

  hideExternalPreview(): void {
    this._service.hideExternalPreview();
  }
}

const clampScheduleRowHeight = (value: number): number =>
  Math.min(MAX_ROW_HEIGHT_PX, Math.max(MIN_ROW_HEIGHT_PX, value));

const readStoredScheduleRowHeight = (): number => {
  const rawValue = localStorage.getItem(LS.SCHEDULE_WEEK_ROW_HEIGHT);
  const parsedValue = rawValue === null ? DEFAULT_ROW_HEIGHT_PX : Number(rawValue);

  return Number.isFinite(parsedValue)
    ? clampScheduleRowHeight(parsedValue)
    : DEFAULT_ROW_HEIGHT_PX;
};

const getEventTaskData = (event: ScheduleEvent): ScheduleTaskDataLike | null =>
  typeof event.data === 'object' && event.data !== null
    ? (event.data as ScheduleTaskDataLike)
    : null;

const getEventTaskId = (event: ScheduleEvent): string | null => {
  const data = getEventTaskData(event);
  return typeof data?.id === 'string' ? data.id : event.id;
};

const getEventDay = (event: ScheduleEvent): string | null => {
  const data = getEventTaskData(event);
  return event.plannedForDay ?? data?.plannedForDay ?? data?.dueDay ?? null;
};
