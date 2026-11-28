import {
  formatTemperature,
  parseHourlyTemperatures,
  weatherHourKey,
} from './weather.util';

describe('weatherHourKey', () => {
  it('pads the hour to the two digits the API uses', () => {
    expect(weatherHourKey('2026-11-28', 9)).toBe('2026-11-28T09');
    expect(weatherHourKey('2026-11-28', 23)).toBe('2026-11-28T23');
    expect(weatherHourKey('2026-11-28', 0)).toBe('2026-11-28T00');
  });
});

describe('parseHourlyTemperatures', () => {
  const answer = {
    hourly: {
      time: ['2026-11-28T00:00', '2026-11-28T01:00', '2026-11-29T00:00'],
      temperature_2m: [-1.4, 2.6, 5],
    },
  };
  const hour = (dayStr: string, index: number): number | undefined =>
    parseHourlyTemperatures(answer)[weatherHourKey(dayStr, index)];

  it('keeps every reading, keyed by day and hour', () => {
    expect(hour('2026-11-28', 0)).toBe(-1.4);
    expect(hour('2026-11-28', 1)).toBe(2.6);
    expect(hour('2026-11-29', 0)).toBe(5);
    expect(Object.keys(parseHourlyTemperatures(answer)).length).toBe(3);
  });

  it('drops null readings instead of turning them into 0°C', () => {
    const parsed = parseHourlyTemperatures({
      hourly: {
        time: ['2026-11-28T00:00', '2026-11-28T01:00'],
        temperature_2m: [null, 4],
      },
    });
    expect(parsed[weatherHourKey('2026-11-28', 0)]).toBeUndefined();
    expect(parsed[weatherHourKey('2026-11-28', 1)]).toBe(4);
  });

  it('stops at the shorter of the two arrays', () => {
    const parsed = parseHourlyTemperatures({
      hourly: { time: ['2026-11-28T00:00'], temperature_2m: [1, 2, 3] },
    });
    expect(parsed[weatherHourKey('2026-11-28', 0)]).toBe(1);
    expect(Object.keys(parsed).length).toBe(1);
  });

  it('survives a shape it does not recognize', () => {
    expect(parseHourlyTemperatures(null)).toEqual({});
    expect(parseHourlyTemperatures({})).toEqual({});
    expect(parseHourlyTemperatures({ hourly: { time: 'nope' } })).toEqual({});
    expect(
      parseHourlyTemperatures({
        hourly: { time: ['nope'], temperature_2m: [3] },
      }),
    ).toEqual({});
  });
});

describe('formatTemperature', () => {
  it('rounds to whole degrees', () => {
    expect(formatTemperature(11.6)).toBe('12°');
    expect(formatTemperature(11.4)).toBe('11°');
    expect(formatTemperature(-0.4)).toBe('0°');
    expect(formatTemperature(-7.5)).toBe('-7°');
  });
});
