import { findFreeStart, NEIGHBOUR_GAP_MS } from './free-slot.util';

const MINUTE = 60 * 1000;
const at = (h: number, m = 0): number => new Date(2026, 10, 28, h, m, 0, 0).getTime();

describe('findFreeStart', () => {
  it('takes the wished time when the slot is empty', () => {
    expect(findFreeStart({ desired: at(9, 0), durationMs: 60 * MINUTE, busy: [] })).toBe(
      at(9, 0),
    );
  });

  it('moves the new task behind a block it would overlap', () => {
    const start = findFreeStart({
      desired: at(9, 0),
      durationMs: 60 * MINUTE,
      busy: [{ start: at(9, 0), end: at(10, 0) }],
    });
    expect(start).toBe(at(10, 0) + NEIGHBOUR_GAP_MS);
  });

  it('leaves the neighbour gap, not a butt joint', () => {
    const start = findFreeStart({
      desired: at(10, 0),
      durationMs: 30 * MINUTE,
      busy: [{ start: at(9, 0), end: at(10, 0) }],
    });
    expect(start - at(10, 0)).toBeGreaterThanOrEqual(NEIGHBOUR_GAP_MS);
  });

  it('jumps over several blocks when it has to', () => {
    const start = findFreeStart({
      desired: at(9, 0),
      durationMs: 30 * MINUTE,
      busy: [
        { start: at(9, 0), end: at(10, 0) },
        { start: at(10, 5), end: at(11, 0) },
      ],
    });
    expect(start).toBe(at(11, 0) + NEIGHBOUR_GAP_MS);
  });

  it('fits between two blocks when the gap is big enough', () => {
    const start = findFreeStart({
      desired: at(9, 0),
      durationMs: 30 * MINUTE,
      busy: [
        { start: at(8, 0), end: at(9, 0) },
        { start: at(10, 0), end: at(11, 0) },
      ],
    });
    expect(start).toBe(at(9, 5));
    const blockLength = 30 * MINUTE;
    expect(start + blockLength).toBeLessThanOrEqual(at(10, 0) - NEIGHBOUR_GAP_MS);
  });

  it('aligns to five minutes', () => {
    const start = findFreeStart({
      desired: at(9, 7),
      durationMs: 15 * MINUTE,
      busy: [],
    });
    expect(new Date(start).getMinutes() % 5).toBe(0);
    expect(start).toBeGreaterThanOrEqual(at(9, 7));
  });
});
