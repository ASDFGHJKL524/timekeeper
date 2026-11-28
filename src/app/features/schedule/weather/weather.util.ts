/**
 * The Open-Meteo hourly answer is a set of parallel arrays — a wall-clock
 * timestamp per entry plus one array per field — so it is read here, once, into
 * a lookup the schedule row can use without any per-row parsing.
 */
export interface OpenMeteoForecastResponse {
  hourly?: {
    time?: unknown;
    temperature_2m?: unknown;
    weather_code?: unknown;
    is_day?: unknown;
    wind_speed_10m?: unknown;
  };
}

/** One hour of weather, as much as the time column can show. */
export interface WeatherHour {
  temperature: number;
  /** WMO code, see {@link weatherIconName}. */
  code: number;
  isDay: boolean;
  /** km/h, when the answer carries it — used to judge outdoor hours. */
  windSpeed?: number;
}

/** Open-Meteo returns local wall-clock time without a zone: "2026-11-28T09:00". */
const LOCAL_HOUR_PREFIX = /^(\d{4}-\d{2}-\d{2})T(\d{2})/;

/** The key a day string (`2026-11-28`) plus an hour (9) reads as in the answer. */
export const weatherHourKey = (dayStr: string, hour: number): string =>
  `${dayStr}T${String(hour).padStart(2, '0')}`;

/**
 * Flattens the answer into `YYYY-MM-DDTHH` -> weather.
 *
 * A reading without a usable temperature is dropped instead of defaulted: a
 * 0°C that came from a parse failure is a lie on the schedule. A missing or
 * unknown WMO code is not dropped — the temperature is still true — it just
 * gets the generic cloud icon.
 */
export const parseHourlyWeather = (json: unknown): Record<string, WeatherHour> => {
  if (!json || typeof json !== 'object') {
    return {};
  }
  const hourly = (json as OpenMeteoForecastResponse).hourly;
  const times = Array.isArray(hourly?.time) ? hourly.time : null;
  const temperatures = Array.isArray(hourly?.temperature_2m)
    ? hourly.temperature_2m
    : null;
  if (!times || !temperatures) {
    return {};
  }
  const codes = Array.isArray(hourly?.weather_code) ? hourly.weather_code : [];
  const isDay = Array.isArray(hourly?.is_day) ? hourly.is_day : [];
  const winds = Array.isArray(hourly?.wind_speed_10m) ? hourly.wind_speed_10m : [];

  const byHour: Record<string, WeatherHour> = {};
  for (let i = 0; i < times.length; i++) {
    const time = times[i];
    const temperature = temperatures[i];
    if (typeof time !== 'string') {
      continue;
    }
    if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
      continue;
    }
    const match = LOCAL_HOUR_PREFIX.exec(time);
    if (!match) {
      continue;
    }
    const code = codes[i];
    const wind = winds[i];
    byHour[`${match[1]}T${match[2]}`] = {
      temperature,
      code: typeof code === 'number' && Number.isFinite(code) ? code : -1,
      // `is_day` is 1/0; treat anything else as day so the icon never goes
      // blank just because the field was absent.
      isDay: isDay[i] !== 0,
      windSpeed: typeof wind === 'number' && Number.isFinite(wind) ? wind : undefined,
    };
  }
  return byHour;
};

/**
 * WMO weather code -> the Material icon the row draws. Only names that exist in
 * `material-icons.const.ts` are used; an unknown code falls back to a cloud
 * rather than to nothing, because a temperature without any sky reads worse
 * than a slightly wrong icon.
 */
export const weatherIconName = (code: number, isDay: boolean): string => {
  if (code === 0) {
    return isDay ? 'wb_sunny' : 'bedtime';
  }
  if (code === 1 || code === 2) {
    return isDay ? 'partly_cloudy_day' : 'nightlight';
  }
  if (code === 3) {
    return 'cloud';
  }
  if (code === 45 || code === 48) {
    return 'foggy';
  }
  if (code >= 51 && code <= 67) {
    return 'rainy';
  }
  if (code >= 71 && code <= 77) {
    return 'ac_unit';
  }
  if (code >= 80 && code <= 82) {
    return 'umbrella';
  }
  if (code === 85 || code === 86) {
    return 'ac_unit';
  }
  if (code >= 95) {
    return 'thunderstorm';
  }
  return 'cloud';
};

/**
 * The one icon that stands for a whole day: the most notable sky between
 * morning and evening, because "it rained at four" matters more on a calendar
 * header than the hours it did not. Returns null when the day has no reading.
 */
export const summarizeDayIcon = (hours: readonly WeatherHour[]): string | null => {
  if (!hours.length) {
    return null;
  }
  const rank = (code: number): number => {
    if (code >= 95) return 6; // thunder
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 5; // snow
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 4; // rain
    if (code === 45 || code === 48) return 3; // fog
    if (code === 3) return 2; // overcast
    if (code === 1 || code === 2) return 1; // partly cloudy
    return 0; // clear or unknown
  };
  const worst = hours.reduce(
    (best, hour) => (rank(hour.code) > rank(best.code) ? hour : best),
    hours[0],
  );
  return weatherIconName(worst.code, true);
};

/** Whole degrees the way a clock face shows them: 11.6 -> "12°", -0.4 -> "0°". */
export const formatTemperature = (celsius: number): string => `${Math.round(celsius)}°`;

/**
 * Same forecast or not. The periodic refresh must not repaint anything when the
 * answer is identical to what is already on screen; the comparison covers the
 * fields the row actually draws.
 */
export const hasWeatherChanged = (
  before: Readonly<Record<string, WeatherHour>>,
  after: Readonly<Record<string, WeatherHour>>,
): boolean => {
  const keysBefore = Object.keys(before);
  const keysAfter = Object.keys(after);
  if (keysBefore.length !== keysAfter.length) {
    return true;
  }
  for (const key of keysAfter) {
    const a = before[key];
    const b = after[key];
    if (!a) {
      return true;
    }
    if (a.temperature !== b.temperature || a.code !== b.code || a.isDay !== b.isDay) {
      return true;
    }
  }
  return false;
};
