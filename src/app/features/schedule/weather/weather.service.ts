import { computed, Injectable, signal } from '@angular/core';
import { LS } from '../../../core/persistence/storage-keys.const';
import {
  hasWeatherChanged,
  parseHourlyWeather,
  summarizeDayIcon,
  WeatherHour,
} from './weather.util';

/** How often the forecast is re-read while the app is open. */
const REFRESH_MS = 10 * 60 * 1000;
/** An answer older than this is re-fetched instead of shown. */
const CACHE_TTL_MS = REFRESH_MS;
/** A city does not change between launches, so ask the device rarely. */
const COORDS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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

interface CachedCity {
  fetchedAt: number;
  name: string;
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

  private readonly _city = signal<string | null>(null);
  /** The place the forecast is for, when it could be resolved. */
  readonly city = this._city.asReadonly();

  private _isStarted = false;
  private _refreshTimer: ReturnType<typeof setInterval> | null = null;

  /** Safe to call from every mount: the work happens at most once per launch. */
  ensureLoaded(): void {
    if (this._isStarted) {
      return;
    }
    this._isStarted = true;

    const cached = this._readCache();
    if (cached) {
      this._hourly.set(cached);
      this._startRefreshing();
      return;
    }
    void this._load();
    this._startRefreshing();
  }

  /** Re-read the forecast on a timer; the first load is the caller's job. */
  private _startRefreshing(): void {
    if (this._refreshTimer !== null || typeof window === 'undefined') {
      return;
    }
    this._refreshTimer = setInterval(() => {
      void this._load();
    }, REFRESH_MS);
  }

  private async _load(): Promise<void> {
    try {
      const coordinates = await this._resolveCoordinates();
      if (!coordinates) {
        return;
      }
      void this._resolveCity(coordinates);
      const hours = await this._fetchWeather(coordinates);
      if (!hours) {
        // A failed refresh (offline, blocked host, timeout) must not blank
        // what is already on screen: the last answer we ever got is still a
        // better forecast than an empty column. The next tick retries.
        if (!Object.keys(this._hourly()).length) {
          const stale = this._readCache(Number.POSITIVE_INFINITY);
          if (stale) {
            this._hourly.set(stale);
          }
        }
        return;
      }
      // Ten-minute polling, but a repaint only when the forecast moved: an
      // unchanged answer must not touch the signal the rows are bound to.
      if (hasWeatherChanged(this._hourly(), hours)) {
        this._hourly.set(hours);
      }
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
      '&hourly=temperature_2m,weather_code,is_day,wind_speed_10m' +
      '&timezone=auto&forecast_days=7';

    const response = await fetch(url);
    if (!response.ok) {
      return null;
    }
    const hours = parseHourlyWeather(await response.json());
    return Object.keys(hours).length ? hours : null;
  }

  private _readCache(
    maxAgeMs: number = CACHE_TTL_MS,
  ): Record<string, WeatherHour> | null {
    const cached = readJson<CachedWeather>(LS.WEATHER_CACHE);
    if (!cached || !cached.hours || typeof cached.hours !== 'object') {
      return null;
    }
    if (Date.now() - cached.fetchedAt > maxAgeMs) {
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

  /**
   * Coordinates to a place name, for the one label that says which city this
   * forecast is about. BigDataCloud's client endpoint needs no key; a failure
   * simply leaves the label off rather than inventing a name.
   */
  private async _resolveCity(
    coordinates: Pick<CachedCoordinates, 'latitude' | 'longitude'>,
  ): Promise<void> {
    const cached = readJson<CachedCity>(LS.WEATHER_CITY);
    if (
      cached?.name &&
      Number.isFinite(cached.fetchedAt) &&
      Date.now() - cached.fetchedAt < COORDS_TTL_MS
    ) {
      this._city.set(cached.name);
      return;
    }
    try {
      const url =
        'https://api.bigdatacloud.net/data/reverse-geocode-client' +
        `?latitude=${coordinates.latitude}` +
        `&longitude=${coordinates.longitude}` +
        '&localityLanguage=zh';
      const response = await fetch(url);
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as {
        city?: unknown;
        locality?: unknown;
        principalSubdivision?: unknown;
      };
      const name =
        (typeof data.city === 'string' && data.city) ||
        (typeof data.locality === 'string' && data.locality) ||
        (typeof data.principalSubdivision === 'string' && data.principalSubdivision) ||
        '';
      if (!name) {
        return;
      }
      this._city.set(name);
      writeJson(LS.WEATHER_CITY, {
        fetchedAt: Date.now(),
        name,
      } satisfies CachedCity);
    } catch {
      // The label is decoration: no city is better than a wrong one.
    }
  }
}
