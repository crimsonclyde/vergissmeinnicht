import { conditionFromWmo, roundCoordinate, type WeatherDay, type WeatherCondition, type WeatherLocation } from '@vergissmeinnicht/domain';

const LOCATION_KEY = 'vmn.tv.offline-location';
const WEATHER_KEY = 'vmn.tv.offline-weather';
const MAX_AGE = 3 * 60 * 60_000;

export type LocalWeather = {
  temperature: number;
  condition: WeatherCondition | undefined;
  fetchedAt: number;
  days?: readonly WeatherDay[];
};

export function tvPreference<T>(key: string, fallback: T): T {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback; }
  catch { return fallback; }
}

export function setTvPreference(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* The TV can still be used with storage disabled. */ }
}

export function readOfflineLocation(): WeatherLocation | null {
  const place = tvPreference<WeatherLocation | null>(LOCATION_KEY, null);
  if (!place || !Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90 || !Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180 || typeof place.name !== 'string' || typeof place.timeZone !== 'string') return null;
  try { new Intl.DateTimeFormat('en', { timeZone: place.timeZone }); }
  catch { return null; }
  return place;
}

export function saveOfflineLocation(place: WeatherLocation | null) {
  if (place === null) setTvPreference(WEATHER_KEY, null);
  setTvPreference(LOCATION_KEY, place && {
    name: place.name,
    latitude: roundCoordinate(place.latitude),
    longitude: roundCoordinate(place.longitude),
    elevation: null,
    timeZone: place.timeZone,
  });
}

const weatherKey = (place: Pick<WeatherLocation, 'latitude' | 'longitude'>) => `${place.latitude},${place.longitude}`;

export function readLocalWeather(place: Pick<WeatherLocation, 'latitude' | 'longitude'>): LocalWeather | null {
  const entry = tvPreference<{ key: string; weather: LocalWeather } | null>(WEATHER_KEY, null);
  const cached = entry?.key === weatherKey(place) ? entry.weather : null;
  return cached && Number.isFinite(cached.temperature) && Date.now() >= cached.fetchedAt && Date.now() - cached.fetchedAt < MAX_AGE ? cached : null;
}

export async function fetchLocalWeather(place: Pick<WeatherLocation, 'latitude' | 'longitude'>, signal: AbortSignal): Promise<LocalWeather> {
  const query = new URLSearchParams({ latitude: String(roundCoordinate(place.latitude)), longitude: String(roundCoordinate(place.longitude)) });
  const response = await fetch(`/tv-public-weather?${query}`, { signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Public weather unavailable');
  const body: {
    current?: { temperature_2m?: number; weather_code?: number };
    daily?: { time?: unknown[]; temperature_2m_min?: unknown[]; temperature_2m_max?: unknown[]; weather_code?: unknown[] };
  } = await response.json();
  const current = body.current;
  if (typeof current?.temperature_2m !== 'number' || !Number.isFinite(current.temperature_2m)) throw new Error('Current weather unavailable');
  const daily = body.daily;
  const days: WeatherDay[] = [];
  if (Array.isArray(daily?.time)) {
    daily.time.slice(0, 5).forEach((date, index) => {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      const min = daily.temperature_2m_min?.[index];
      const max = daily.temperature_2m_max?.[index];
      const code = daily.weather_code?.[index];
      if (typeof min !== 'number' || !Number.isFinite(min) || typeof max !== 'number' || !Number.isFinite(max)) return;
      const condition = typeof code === 'number' ? conditionFromWmo(code) : undefined;
      days.push({ date, min, max, ...(condition === undefined ? {} : { condition }) });
    });
  }
  const weather = { temperature: current.temperature_2m, condition: conditionFromWmo(current.weather_code), fetchedAt: Date.now(), days };
  setTvPreference(WEATHER_KEY, { key: weatherKey(place), weather });
  return weather;
}
