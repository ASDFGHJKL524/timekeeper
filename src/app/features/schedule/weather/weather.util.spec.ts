import {
  formatTemperature,
  parseHourlyWeather,
  summarizeDayIcon,
  weatherHourKey,
  weatherIconName,
} from './weather.util';

describe('weatherHourKey', () => {
  it('pads the hour to the two digits the API uses', () => {
    expect(weatherHourKey('2026-11-28', 9)).toBe('2026-11-28T09');
    expect(weatherHourKey('2026-11-28', 23)).toBe('2026-11-28T23');
    expect(weatherHourKey('2026-11-28', 0)).toBe('2026-11-28T00');
  });
});

describe('parseHourlyWeather', () => {
  const answer = {
    hourly: {
      time: ['2026-11-28T00:00', '2026-11-28T01:00', '2026-11-29T00:00'],
      temperature_2m: [-1.4, 2.6, 5],
      weather_code: [0, 61, 3],
      is_day: [0, 1, 1],
    },
  };
  const at = (
    dayStr: string,
    hour: number,
  ): ReturnType<typeof parseHourlyWeather>[string] =>
    parseHourlyWeather(answer)[weatherHourKey(dayStr, hour)];

  it('keeps temperature, code and day flag per hour', () => {
    expect(at('2026-11-28', 0)).toEqual({ temperature: -1.4, code: 0, isDay: false });
    expect(at('2026-11-28', 1)).toEqual({ temperature: 2.6, code: 61, isDay: true });
    expect(at('2026-11-29', 0)).toEqual({ temperature: 5, code: 3, isDay: true });
    expect(Object.keys(parseHourlyWeather(answer)).length).toBe(3);
  });

  it('drops a reading with no usable temperature instead of inventing 0°C', () => {
    const parsed = parseHourlyWeather({
      hourly: {
        time: ['2026-11-28T00:00', '2026-11-28T01:00'],
        temperature_2m: [null, 4],
      },
    });
    expect(parsed[weatherHourKey('2026-11-28', 0)]).toBeUndefined();
    expect(parsed[weatherHourKey('2026-11-28', 1)]).toEqual({
      temperature: 4,
      code: -1,
      isDay: true,
    });
  });

  it('keeps the temperature when the sky is missing, with an unknown code', () => {
    const parsed = parseHourlyWeather({
      hourly: { time: ['2026-11-28T00:00'], temperature_2m: [7] },
    });
    expect(parsed[weatherHourKey('2026-11-28', 0)]?.code).toBe(-1);
  });

  it('treats a missing is_day as daytime', () => {
    const parsed = parseHourlyWeather({
      hourly: {
        time: ['2026-11-28T00:00'],
        temperature_2m: [7],
        weather_code: [0],
      },
    });
    expect(parsed[weatherHourKey('2026-11-28', 0)]?.isDay).toBe(true);
  });

  it('survives a shape it does not recognize', () => {
    expect(parseHourlyWeather(null)).toEqual({});
    expect(parseHourlyWeather({})).toEqual({});
    expect(parseHourlyWeather({ hourly: { time: 'nope' } })).toEqual({});
    expect(
      parseHourlyWeather({
        hourly: { time: ['nope'], temperature_2m: [3] },
      }),
    ).toEqual({});
  });
});

describe('weatherIconName', () => {
  it('uses day and night variants for clear and partly cloudy skies', () => {
    expect(weatherIconName(0, true)).toBe('wb_sunny');
    expect(weatherIconName(0, false)).toBe('bedtime');
    expect(weatherIconName(2, true)).toBe('partly_cloudy_day');
    expect(weatherIconName(2, false)).toBe('nightlight');
  });

  it('maps the wet and cold codes', () => {
    expect(weatherIconName(3, true)).toBe('cloud');
    expect(weatherIconName(45, true)).toBe('foggy');
    expect(weatherIconName(61, true)).toBe('rainy');
    expect(weatherIconName(71, true)).toBe('ac_unit');
    expect(weatherIconName(81, true)).toBe('umbrella');
    expect(weatherIconName(95, true)).toBe('thunderstorm');
  });

  it('falls back to a cloud rather than to nothing', () => {
    expect(weatherIconName(-1, true)).toBe('cloud');
    expect(weatherIconName(42, false)).toBe('cloud');
  });
});

describe('summarizeDayIcon', () => {
  const hour = (code: number): { temperature: number; code: number; isDay: boolean } => ({
    temperature: 10,
    code,
    isDay: true,
  });

  it('says nothing when the day has no reading', () => {
    expect(summarizeDayIcon([])).toBeNull();
  });

  it('takes the most notable sky of the day, not the most common one', () => {
    expect(summarizeDayIcon([hour(0), hour(0), hour(61), hour(0)])).toBe('rainy');
    expect(summarizeDayIcon([hour(0), hour(0), hour(1)])).toBe('partly_cloudy_day');
    expect(summarizeDayIcon([hour(3), hour(3), hour(3)])).toBe('cloud');
  });

  it('lets the loudest weather win', () => {
    expect(summarizeDayIcon([hour(61), hour(95)])).toBe('thunderstorm');
    expect(summarizeDayIcon([hour(3), hour(71)])).toBe('ac_unit');
    expect(summarizeDayIcon([hour(45), hour(2)])).toBe('foggy');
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
