import {
  Directive,
  ElementRef,
  HostBinding,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { durationAfterDrag } from './duration-drag.util';

/** Pixels per minute at 1:1 zoom; 2px per minute makes 45m about 90px wide. */
const PX_PER_MINUTE = 2;
/** A drag shorter than this is a click that wobbled. */
const DRAG_THRESHOLD_PX = 4;

const MIN_MS = 60 * 1000;

/**
 * Makes a duration readout behave like a handle instead of a button: drag
 * horizontally to change the estimate, tap to keep opening the estimate dialog.
 *
 * The threshold is what keeps both gestures on one element. Without it every
 * click would also register as a 0px drag and the dialog would open on release.
 *
 * The live label is written straight to the host's text on purpose — it is the
 * element's own visible value during a gesture, and rebuilding it through a
 * binding would fight the `{{ timeEstimate | msToString }}` the parent already
 * renders.
 */
@Directive({
  selector: '[durationDrag]',
})
export class DurationDragDirective {
  private readonly _host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly durationMs = input.required<number>({ alias: 'durationDrag' });
  readonly durationDragEnd = output<number>();

  readonly isDragging = signal(false);

  private _isPointerDown = false;
  private _hasDragged = false;
  private _startX = 0;
  private _startMs = 0;
  private _baseLabel = '';
  private _pendingMs: number | null = null;

  private readonly _onMove = (event: PointerEvent): void => {
    if (!this._isPointerDown) return;
    const deltaPx = event.clientX - this._startX;

    if (!this._hasDragged && Math.abs(deltaPx) < DRAG_THRESHOLD_PX) {
      return;
    }
    if (!this._hasDragged) {
      this._hasDragged = true;
      this.isDragging.set(true);
      this._baseLabel = this._host.nativeElement.textContent ?? '';
      // the inline estimate dialog must not open for a gesture that became a drag
      this._host.nativeElement.setAttribute('data-dragging', '');
    }

    const nextMs = durationAfterDrag({
      baseMs: this._startMs,
      deltaPx,
      pxPerMinute: PX_PER_MINUTE,
    });
    this._pendingMs = nextMs;
    this._host.nativeElement.textContent = this._format(nextMs);
  };

  private readonly _onUp = (): void => {
    if (!this._isPointerDown) return;
    this._isPointerDown = false;
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onCancel);

    if (this._hasDragged && this._pendingMs !== null) {
      this.durationDragEnd.emit(this._pendingMs);
    }
    this._host.nativeElement.removeAttribute('data-dragging');
    this.isDragging.set(false);
    // the parent re-renders from the new estimate; fall back to the old label
    // if the change was rejected upstream.
    this._host.nativeElement.textContent =
      this._baseLabel || this._format(this.durationMs());
    this._pendingMs = null;
  };

  private readonly _onCancel = (): void => {
    this._isPointerDown = false;
    this._hasDragged = false;
    this._pendingMs = null;
    this._host.nativeElement.removeAttribute('data-dragging');
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onCancel);
    this._host.nativeElement.textContent = this._baseLabel;
    this.isDragging.set(false);
  };

  @HostBinding('class.is-duration-dragging')
  get isDraggingClass(): boolean {
    return this.isDragging();
  }

  @HostListener('pointerdown', ['$event'])
  onPointerDown(event: PointerEvent): void {
    // left button / touch only
    if (event.button !== undefined && event.button !== 0) return;
    this._isPointerDown = true;
    this._hasDragged = false;
    this._startX = event.clientX;
    this._startMs = this.durationMs();
    this._baseLabel = this._host.nativeElement.textContent ?? '';
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointercancel', this._onCancel);
  }

  /**
   * The task row is wrapped in a swipe block: a horizontal touch gesture there
   * means "complete". A drag that starts on this handle is a different gesture,
   * so the row must not see the touchstart at all — otherwise releasing a
   * duration drag would also mark the task done.
   */
  @HostListener('touchstart', ['$event'])
  onTouchStart(event: TouchEvent): void {
    event.stopPropagation();
  }

  @HostListener('click', ['$event'])
  onClick(event: MouseEvent): void {
    if (!this._hasDragged) return;
    // swallow the click that ends a drag, so the estimate dialog stays closed
    event.preventDefault();
    event.stopPropagation();
    this._hasDragged = false;
  }

  private _format(ms: number): string {
    const minutes = Math.round(ms / MIN_MS);
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h}:${String(m).padStart(2, '0')}h` : `${h}h`;
  }
}
