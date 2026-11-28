/**
 * The Open-Meteo hourly answer is two parallel arrays — a wall-clock timestamp
 * per entry and a temperature per entry — so it is read here, once, into a
 * lookup the schedule row can use without any per-row parsing.
 */
export interface OpenMeteoForecastResponse {
  hourly?: {
    time?: unknown;
    temperature_2m?: unknown;
  };
}

/** Open-Meteo returns local wall-clock time without a zone: "2026-11-28T09:00". */
const LOCAL_HOUR_PREFIX = /^(\d{4}-\d{2}-\d{2})T(\d{2})/;

/** The key a day string (`2026-11-28`) plus an hour (9) reads as in the answer. */
export const weatherHourKey = (dayStr: string, hour: number): string =>
  `${dayStr}T${String(hour).padStart(2, '0')}`;

/**
 * Flattens the answer into `YYYY-MM-DDTHH` -> °C.
 *
 * Anything malformed is dropped instead of defaulted: a missing reading has to
 * read as "no weather", because a 0°C that came from a parse failure is a lie
 * on the schedule.
 */
export const parseHourlyTemperatures = (json: unknown): Record<string, number> => {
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

  const byHour: Record<string, number> = {};
  const length = Math.min(times.length, temperatures.length);
  for (let i = 0; i < length; i++) {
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
    byHour[`${match[1]}T${match[2]}`] = temperature;
  }
  return byHour;
};

/** Whole degrees the way a clock face shows them: 11.6 -> "12°", -0.4 -> "0°". */
export const formatTemperature = (celsius: number): string => `${Math.round(celsius)}°`;
