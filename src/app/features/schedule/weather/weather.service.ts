import { computed, Injectable, signal } from '@angular/core';
import { LS } from '../../../core/persistence/storage-keys.const';
import { parseHourlyWeather, summarizeDayIcon, WeatherHour } from './weather.util';

/** Weather is decoration: it is not worth a request per minute. */
const CACHE_TTL_MS = 30 * 60 * 1000;
/** A city does not change between launches, so ask the device rarely. */
const COORDS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const GEO_TIMEOUT_MS = 10_000;

interface CachedCoordinates {
  fetchedAt: number;
  latitude: number;
  longitude: number;
}

interface CachedWeather {
  fetchedAt: number;
  hours: Record<string, WeatherHour>;
}

const isWeatherHour = (value: unknown): value is WeatherHour =>
  !!value &&
  typeof value === 'object' &&
  Number.isFinite((value as WeatherHour).temperature);

const readJson = <T>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or a disabled store: the feature simply does not cache.
  }
};

const isFreshCoordinates = (
  value: CachedCoordinates | null,
): value is CachedCoordinates =>
  !!value &&
  Number.isFinite(value.latitude) &&
  Number.isFinite(value.longitude) &&
  Date.now() - value.fetchedAt <= COORDS_TTL_MS;

/**
 * Hourly temperatures for the schedule's hour rows, via Open-Meteo (free, no
 * key, no account).
 *
 * Privacy: the coordinates are asked from the device once, kept in
 * localStorage and sent to Open-Meteo only — the service that cannot answer
 * without them. Denied permission, an offline device and a failed request are
 * all the same to the schedule: no weather, and nothing to dismiss.
 */
@Injectable({ providedIn: 'root' })
export class WeatherService {
  private readonly _hourly = signal<Readonly<Record<string, WeatherHour>>>({});
  /** `YYYY-MM-DDTHH` -> hour of weather, as the API reports it (local wall clock). */
  readonly hourly = this._hourly.asReadonly();

  /**
   * One icon for the whole of today, for places that show a day rather than an
   * hour (the header title of the task list).
   */
  readonly todayIcon = computed<string | null>(() => {
    const byHour = this._hourly();
    const today = new Date();
    const dayPrefix =
      `${today.getFullYear()}-` +
      `${String(today.getMonth() + 1).padStart(2, '0')}-` +
      `${String(today.getDate()).padStart(2, '0')}`;
    const hours: WeatherHour[] = [];
    for (let hour = 8; hour <= 20; hour++) {
      const key = `${dayPrefix}T${String(hour).padStart(2, '0')}`;
      const reading = byHour[key];
      if (reading) {
        hours.push(reading);
      }
    }
    return summarizeDayIcon(hours);
  });

  private _isStarted = false;

  /** Safe to call from every mount: the work happens at most once per launch. */
  ensureLoaded(): void {
    if (this._isStarted) {
      return;
    }
    this._isStarted = true;

    const cached = this._readCache();
    if (cached) {
      this._hourly.set(cached);
      return;
    }
    void this._load();
  }

  private async _load(): Promise<void> {
    try {
      const coordinates = await this._resolveCoordinates();
      if (!coordinates) {
        return;
      }
      const hours = await this._fetchWeather(coordinates);
      if (!hours) {
        return;
      }
      this._hourly.set(hours);
      this._writeCache(hours);
    } catch {
      // Optional by design: a missing forecast must not surface an error.
    }
  }

  private async _resolveCoordinates(): Promise<CachedCoordinates | null> {
    const cached = readJson<CachedCoordinates>(LS.WEATHER_COORDS);
    if (isFreshCoordinates(cached)) {
      return cached;
    }

    const position = await this._askDevice();
    if (!position) {
      // Stale coordinates still beat none — a moved city is a much later
      // problem than "the schedule has no weather after a month".
      return cached ?? null;
    }

    const coordinates: CachedCoordinates = {
      fetchedAt: Date.now(),
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    };
    writeJson(LS.WEATHER_COORDS, coordinates);
    return coordinates;
  }

  private _askDevice(): Promise<GeolocationPosition | null> {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => resolve(position),
        () => resolve(null),
        {
          // Let the OS hand back its own cached fix: this is a temperature
          // row, not navigation.
          maximumAge: COORDS_TTL_MS,
          timeout: GEO_TIMEOUT_MS,
          enableHighAccuracy: false,
        },
      );
    });
  }

  private async _fetchWeather(
    coordinates: Pick<CachedCoordinates, 'latitude' | 'longitude'>,
  ): Promise<Record<string, WeatherHour> | null> {
    const url =
      'https://api.open-meteo.com/v1/forecast' +
      `?latitude=${coordinates.latitude}` +
      `&longitude=${coordinates.longitude}` +
      // A week, so swiping to tomorrow or next Friday still has a reading;
      // the answer is cached for all of it either way.
      '&hourly=temperature_2m,weather_code,is_day' +
      '&timezone=auto&forecast_days=7';

    const response = await fetch(url);
    if (!response.ok) {
      return null;
    }
    const hours = parseHourlyWeather(await response.json());
    return Object.keys(hours).length ? hours : null;
  }

  private _readCache(): Record<string, WeatherHour> | null {
    const cached = readJson<CachedWeather>(LS.WEATHER_CACHE);
    if (!cached || !cached.hours || typeof cached.hours !== 'object') {
      return null;
    }
    if (Date.now() - cached.fetchedAt > CACHE_TTL_MS) {
      return null;
    }
    // An entry written by the temperature-only build has plain numbers here;
    // refetch instead of rendering half a reading.
    if (!Object.values(cached.hours).every(isWeatherHour)) {
      return null;
    }
    return cached.hours;
  }

  private _writeCache(hours: Record<string, WeatherHour>): void {
    writeJson(LS.WEATHER_CACHE, {
      fetchedAt: Date.now(),
      hours,
    } satisfies CachedWeather);
  }
}
