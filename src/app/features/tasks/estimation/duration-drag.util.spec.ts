import {
  DURATION_MAX_MIN,
  DURATION_MIN_MIN,
  durationAfterDrag,
  durationAfterFeedback,
  feedbackSample,
  snapDurationMinutes,
} from './duration-drag.util';

const MIN_MS = 60 * 1000;
const minutes = (ms: number): number => ms / MIN_MS;

describe('snapDurationMinutes', () => {
  it('rounds to the nearest 5 minutes', () => {
    expect(snapDurationMinutes(47)).toBe(45);
    expect(snapDurationMinutes(48)).toBe(50);
  });

  it('never collapses a task below the minimum', () => {
    expect(snapDurationMinutes(0)).toBe(DURATION_MIN_MIN);
    expect(snapDurationMinutes(-30)).toBe(DURATION_MIN_MIN);
  });

  it('never grows a task past the maximum', () => {
    expect(snapDurationMinutes(5000)).toBe(DURATION_MAX_MIN);
  });

  it('falls back to the minimum for a non-finite value', () => {
    expect(snapDurationMinutes(Number.NaN)).toBe(DURATION_MIN_MIN);
  });
});

describe('durationAfterDrag', () => {
  it('turns a pixel delta into minutes at the given scale', () => {
    // 30px at 2px per minute = +15 minutes on a 45 minute task
    expect(
      minutes(durationAfterDrag({ baseMs: 45 * MIN_MS, deltaPx: 30, pxPerMinute: 2 })),
    ).toBe(60);
  });

  it('shrinks when dragging left', () => {
    expect(
      minutes(durationAfterDrag({ baseMs: 90 * MIN_MS, deltaPx: -30, pxPerMinute: 2 })),
    ).toBe(75);
  });

  it('leaves the duration alone when the scale is unusable', () => {
    expect(durationAfterDrag({ baseMs: 45 * MIN_MS, deltaPx: 30, pxPerMinute: 0 })).toBe(
      45 * MIN_MS,
    );
  });

  it('leaves the duration alone for a non-finite delta', () => {
    expect(
      durationAfterDrag({ baseMs: 45 * MIN_MS, deltaPx: Number.NaN, pxPerMinute: 2 }),
    ).toBe(45 * MIN_MS);
  });

  it('clamps a drag that would go past the day', () => {
    expect(
      minutes(durationAfterDrag({ baseMs: 60 * MIN_MS, deltaPx: 5000, pxPerMinute: 1 })),
    ).toBe(DURATION_MAX_MIN);
  });
});

describe('durationAfterFeedback', () => {
  it('lengthens the estimate for "slower"', () => {
    expect(minutes(durationAfterFeedback(45 * MIN_MS, 'slower'))).toBe(70);
  });

  it('shortens the estimate for "quicker"', () => {
    expect(minutes(durationAfterFeedback(90 * MIN_MS, 'quicker'))).toBe(60);
  });

  it('keeps the result inside the bounds', () => {
    expect(minutes(durationAfterFeedback(5 * MIN_MS, 'quicker'))).toBe(DURATION_MIN_MIN);
    expect(minutes(durationAfterFeedback(8 * 60 * MIN_MS, 'slower'))).toBe(
      DURATION_MAX_MIN,
    );
  });
});

describe('feedbackSample', () => {
  it('records the plan against the number the user just asserted', () => {
    expect(feedbackSample({ previousMs: 45 * MIN_MS, correctedMs: 70 * MIN_MS })).toEqual(
      {
        plannedMs: 45 * MIN_MS,
        actualMs: 70 * MIN_MS,
      },
    );
  });

  it('has nothing to record when there was no estimate to correct', () => {
    expect(feedbackSample({ previousMs: 0, correctedMs: 70 * MIN_MS })).toBeUndefined();
  });
});
