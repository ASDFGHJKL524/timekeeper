import {
  insertBreaks,
  LONG_REST_MS,
  REST_MS,
  SWITCH_GAP_MS,
} from './auto-schedule-breaks.util';

const MINUTE = 60 * 1000;
const at = (h: number, m = 0): number => new Date(2026, 10, 28, h, m, 0, 0).getTime();
const item = (
  taskId: string,
  startH: number,
  startM: number,
  minutes: number,
): { taskId: string; start: number; end: number } => {
  const start = at(startH, startM);
  const durationMs = minutes * MINUTE;
  return { taskId, start, end: start + durationMs };
};

describe('insertBreaks', () => {
  it('never starts in the past', () => {
    const now = at(14, 0);
    const result = insertBreaks({ items: [item('a', 9, 0, 30)], now });
    expect(result.items[0].start).toBeGreaterThanOrEqual(now);
  });

  it('gives ten minutes of rest after fifty minutes of focus', () => {
    const result = insertBreaks({
      items: [item('a', 9, 0, 60), item('b', 10, 0, 60)],
      now: at(8, 0),
    });
    const [a, b] = result.items;
    expect(b.start - a.end).toBe(REST_MS);
    expect(result.breaks[0]).toEqual({ start: a.end, end: b.start, kind: 'rest' });
  });

  it('gives a longer rest after two hours', () => {
    const result = insertBreaks({
      items: [item('a', 9, 0, 80), item('b', 10, 20, 60), item('c', 11, 20, 60)],
      now: at(8, 0),
      dayEnd: at(22, 0),
    });
    const [a, b, c] = result.items;
    expect(b.start - a.end).toBe(REST_MS);
    expect(c.start - b.end).toBeGreaterThanOrEqual(LONG_REST_MS);
  });

  it('keeps a small gap between tasks that need no rest', () => {
    const result = insertBreaks({
      items: [item('a', 9, 0, 20), item('b', 9, 20, 20)],
      now: at(8, 0),
    });
    const [a, b] = result.items;
    expect(b.start - a.end).toBeGreaterThanOrEqual(SWITCH_GAP_MS);
    expect(result.breaks.length).toBe(0);
  });

  it('pushes a task out of the lunch window instead of letting it run through', () => {
    const result = insertBreaks({
      items: [item('a', 11, 40, 45)],
      now: at(8, 0),
    });
    const start = new Date(result.items[0].start);
    const minutesIntoDay = start.getHours() * 60;
    expect(minutesIntoDay + start.getMinutes()).toBeGreaterThanOrEqual(13 * 60);
    expect(result.breaks.some((b) => b.kind === 'lunch')).toBe(true);
  });

  it('reports a task that cannot finish before the end of the day', () => {
    const result = insertBreaks({
      items: [item('a', 23, 0, 120)],
      now: at(22, 30),
      dayEnd: at(23, 59),
    });
    expect(result.items.length).toBe(0);
    expect(result.unplacedTaskIds).toEqual(['a']);
  });

  it('keeps tasks in the order they were given', () => {
    const result = insertBreaks({
      items: [item('a', 9, 0, 30), item('b', 9, 30, 30), item('c', 10, 0, 30)],
      now: at(8, 0),
    });
    expect(result.items.map((i) => i.taskId)).toEqual(['a', 'b', 'c']);
    for (let i = 1; i < result.items.length; i++) {
      expect(result.items[i].start).toBeGreaterThanOrEqual(result.items[i - 1].end);
    }
  });
});
