import { TtlCache } from '../lib/cache.js';
import { NotFoundError, UpstreamError } from '../lib/errors.js';

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const CURRENT_VARIABLES = [
  'us_aqi',
  'pm2_5',
  'pm10',
  'nitrogen_dioxide',
  'ozone',
  'carbon_monoxide',
  'sulphur_dioxide',
];

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;

function roundOrNull(value, digits = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Converts the raw Open-Meteo payload into the shape the app uses. */
export function normalizeAirQuality(data) {
  const current = data?.current;
  if (!current || typeof current.us_aqi !== 'number' || !Number.isFinite(current.us_aqi)) {
    throw new UpstreamError('Air quality data is not available for this location right now.');
  }

  const hourly = data.hourly ?? {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const forecast = times
    .map((time, i) => ({ time, aqi: hourly.us_aqi?.[i], pm25: roundOrNull(hourly.pm2_5?.[i]) }))
    .filter((hour) => typeof hour.aqi === 'number' && Number.isFinite(hour.aqi))
    .map((hour) => ({ ...hour, aqi: Math.round(hour.aqi) }));

  return {
    time: current.time,
    timezone: typeof data.timezone === 'string' ? data.timezone : 'UTC',
    aqi: Math.round(current.us_aqi),
    pollutants: {
      pm25: roundOrNull(current.pm2_5),
      pm10: roundOrNull(current.pm10),
      no2: roundOrNull(current.nitrogen_dioxide),
      o3: roundOrNull(current.ozone),
      co: roundOrNull(current.carbon_monoxide, 0),
      so2: roundOrNull(current.sulphur_dioxide),
    },
    forecast,
  };
}

/**
 * Fetches live air quality from Open-Meteo (CAMS data, no API key required).
 * `fetchImpl` is injectable so the service can be unit-tested offline.
 */
export function createAirQualityService({
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
  geocodeCache = new TtlCache({ ttlMs: DAY_MS, maxEntries: 1000 }),
  airCache = new TtlCache({ ttlMs: TEN_MINUTES_MS, maxEntries: 500 }),
} = {}) {
  async function getJson(url) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new UpstreamError();
    }
    if (!response.ok) throw new UpstreamError();
    return response.json();
  }

  function geocode(city) {
    return geocodeCache.getOrLoad(city.toLowerCase(), async () => {
      const url = new URL(GEOCODE_URL);
      url.search = new URLSearchParams({ name: city, count: '1', language: 'en', format: 'json' });
      const place = (await getJson(url))?.results?.[0];
      if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
        throw new NotFoundError(`We couldn't find "${city}". Try a nearby larger city.`);
      }
      return {
        name: [place.name, place.admin1, place.country].filter(Boolean).join(', '),
        latitude: place.latitude,
        longitude: place.longitude,
      };
    });
  }

  function getAirQuality(latitude, longitude) {
    // ~1 km grid key: CAMS resolution is far coarser, so this is lossless in practice.
    const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
    return airCache.getOrLoad(key, async () => {
      const url = new URL(AIR_QUALITY_URL);
      url.search = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        current: CURRENT_VARIABLES.join(','),
        hourly: 'us_aqi,pm2_5',
        forecast_days: '2',
        timezone: 'auto',
      });
      return normalizeAirQuality(await getJson(url));
    });
  }

  async function resolve(location) {
    const place = location.city
      ? await geocode(location.city)
      : { name: 'Your current location', latitude: location.latitude, longitude: location.longitude };
    const air = await getAirQuality(place.latitude, place.longitude);
    return { place, air };
  }

  return { geocode, getAirQuality, resolve };
}
