import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NotFoundError, UpstreamError } from '../src/lib/errors.js';
import { createAirQualityService, normalizeAirQuality } from '../src/services/airQuality.js';
import { geocodePayload, jsonResponse, openMeteoAirPayload } from './fixtures.js';

function routedFetch({ geocode = geocodePayload, air = openMeteoAirPayload() } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    calls.push(href);
    if (href.startsWith('https://geocoding-api.open-meteo.com/')) return jsonResponse(geocode);
    if (href.startsWith('https://air-quality-api.open-meteo.com/')) return jsonResponse(air);
    throw new Error(`Unexpected URL ${href}`);
  };
  return { fetchImpl, calls };
}

describe('normalizeAirQuality', () => {
  it('maps Open-Meteo fields to the app model', () => {
    const air = normalizeAirQuality(openMeteoAirPayload({ aqi: 180.4 }));
    assert.equal(air.aqi, 180);
    assert.equal(air.timezone, 'Asia/Kolkata');
    assert.deepEqual(air.pollutants, { pm25: 110.4, pm10: 190.2, no2: 60.1, o3: 20.5, co: 1201, so2: 15.3 });
    assert.equal(air.forecast.length, 48);
    assert.deepEqual(air.forecast[0], { time: '2026-11-26T00:00', aqi: 200, pm25: 100 });
  });

  it('drops forecast hours with missing AQI', () => {
    const payload = openMeteoAirPayload();
    payload.hourly.us_aqi[0] = null;
    assert.equal(normalizeAirQuality(payload).forecast.length, 47);
  });

  it('throws a user-safe error when current AQI is missing', () => {
    assert.throws(() => normalizeAirQuality({ current: {} }), UpstreamError);
  });
});

describe('createAirQualityService', () => {
  it('geocodes a city and fetches air quality', async () => {
    const { fetchImpl, calls } = routedFetch();
    const service = createAirQualityService({ fetchImpl });
    const { place, air } = await service.resolve({ city: 'Delhi' });

    assert.equal(place.name, 'New Delhi, Delhi, India');
    assert.equal(air.aqi, 180);
    assert.equal(calls.length, 2);
    const airUrl = new URL(calls[1]);
    assert.equal(airUrl.searchParams.get('latitude'), '28.6139');
    assert.equal(airUrl.searchParams.get('timezone'), 'auto');
  });

  it('skips geocoding when coordinates are provided', async () => {
    const { fetchImpl, calls } = routedFetch();
    const service = createAirQualityService({ fetchImpl });
    const { place } = await service.resolve({ latitude: 28.6, longitude: 77.2 });
    assert.equal(place.name, 'Your current location');
    assert.equal(calls.length, 1);
  });

  it('caches geocoding and air quality lookups', async () => {
    const { fetchImpl, calls } = routedFetch();
    const service = createAirQualityService({ fetchImpl });
    await service.resolve({ city: 'Delhi' });
    await service.resolve({ city: 'delhi' });
    assert.equal(calls.length, 2);
  });

  it('returns 404 for unknown cities', async () => {
    const { fetchImpl } = routedFetch({ geocode: { results: [] } });
    const service = createAirQualityService({ fetchImpl });
    await assert.rejects(service.resolve({ city: 'Atlantis' }), NotFoundError);
  });

  it('wraps network and HTTP failures as upstream errors', async () => {
    const failing = createAirQualityService({
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await assert.rejects(failing.resolve({ latitude: 1, longitude: 1 }), UpstreamError);

    const erroring = createAirQualityService({ fetchImpl: async () => jsonResponse({}, 500) });
    await assert.rejects(erroring.resolve({ latitude: 1, longitude: 1 }), UpstreamError);
  });
});
