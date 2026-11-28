import { buildQuickAddSlots } from './quick-add-slots.util';

const at = (y: number, m: number, d: number, h: number, min = 0): Date =>
  new Date(y, m - 1, d, h, min, 0, 0);

const labels = (now: Date): string[] => buildQuickAddSlots(now).map((s) => s.label);

describe('buildQuickAddSlots', () => {
  it('starts with now and never offers a past hour', () => {
    const now = at(2026, 11, 28, 19, 30);
    const slots = buildQuickAddSlots(now);
    expect(slots[0].label).toBe('现在');
    for (const slot of slots) {
      expect(slot.at).toBeGreaterThanOrEqual(now.getTime());
    }
  });

  it('an evening user gets tonight and tomorrow, not this morning', () => {
    expect(labels(at(2026, 11, 28, 19, 30))).toEqual(['现在', '22:00', '明早', '明下午']);
  });

  it('a morning user gets the rest of today', () => {
    expect(labels(at(2026, 11, 28, 8, 10))).toEqual(['现在', '12:00', '14:00', '18:00']);
  });

  it('late at night the row is tomorrow only', () => {
    expect(labels(at(2026, 11, 28, 23, 40))).toEqual(['现在', '明早', '明下午', '明晚']);
  });

  it('keeps an hour of air between options', () => {
    const slots = buildQuickAddSlots(at(2026, 11, 28, 13, 10));
    for (let i = 1; i < slots.length; i++) {
      expect(slots[i].at - slots[i - 1].at).toBeGreaterThanOrEqual(60 * 60 * 1000);
    }
  });

  it('rounds "now" up to the next five minutes', () => {
    const slots = buildQuickAddSlots(at(2026, 11, 28, 9, 7));
    const minute = new Date(slots[0].at).getMinutes();
    expect(minute % 5).toBe(0);
    expect(new Date(slots[0].at).getTime()).toBeGreaterThanOrEqual(
      at(2026, 11, 28, 9, 7).getTime(),
    );
  });
});
