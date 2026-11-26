import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { NotFoundError } from '../src/lib/errors.js';
import { normalizeAirQuality } from '../src/services/airQuality.js';
import { createAssistant } from '../src/services/assistant.js';
import { openMeteoAirPayload } from './fixtures.js';

const stubAirQuality = {
  async resolve(location) {
    if (location.city === 'Atlantis') throw new NotFoundError('We couldn\'t find "Atlantis".');
    if (location.city === 'Crash') throw new Error('database password leaked in stack');
    return {
      place: { name: 'New Delhi, Delhi, India', latitude: 28.6, longitude: 77.2 },
      air: normalizeAirQuality(openMeteoAirPayload({ aqi: 180 })),
    };
  },
};

describe('HTTP API', () => {
  let server;
  let baseUrl;
  const originalConsoleError = console.error;

  before(async () => {
    console.error = () => {};
    const app = createApp({
      airQuality: stubAirQuality,
      assistant: createAssistant({ apiKey: '' }),
      rateLimitPerMinute: 1000,
    });
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    console.error = originalConsoleError;
    await new Promise((resolve) => server.close(resolve));
  });

  const post = (path, body, headers = {}) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('serves the accessible front-end with security headers', async () => {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<html lang="en">/);
    assert.match(html, /Skip to main content/);
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-powered-by'), null);
  });

  it('reports health', async () => {
    const response = await fetch(`${baseUrl}/healthz`);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  it('returns a personalised plan', async () => {
    const response = await post('/api/plan', {
      location: { city: 'Delhi' },
      profile: { commuteMode: 'car', commuteKm: 10, exercise: 'outdoor_run', conditions: ['asthma'] },
    });
    assert.equal(response.status, 200);
    const data = await response.json();

    assert.equal(data.place.name, 'New Delhi, Delhi, India');
    assert.equal(data.place.latitude, undefined, 'coordinates are not echoed back');
    assert.equal(data.air.aqi, 180);
    assert.ok(data.air.forecast.length <= 24);
    assert.equal(data.air.forecast[0].time, '2026-11-26T08:00');
    assert.equal(typeof data.air.forecast[0].category, 'string');
    assert.equal(data.plan.risk.label, 'Very high');
    assert.ok(data.plan.routine.length > 0);
    assert.ok(data.plan.indoor.length > 0);
    assert.ok(data.plan.alternatives.length > 0);
    assert.equal(data.narrative.source, 'rules');
  });

  it('rejects invalid input with a 400 and a helpful message', async () => {
    const response = await post('/api/plan', { location: { city: '' } });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /city/i);
  });

  it('rejects malformed JSON', async () => {
    const response = await post('/api/plan', '{"location":');
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'Request body must be valid JSON.');
  });

  it('rejects oversized bodies', async () => {
    const response = await post('/api/plan', { location: { city: 'Delhi' }, profile: { notes: 'x'.repeat(20_000) } });
    assert.equal(response.status, 413);
  });

  it('passes through user-safe upstream errors', async () => {
    const response = await post('/api/plan', { location: { city: 'Atlantis' } });
    assert.equal(response.status, 404);
    assert.match((await response.json()).error, /Atlantis/);
  });

  it('hides internal error details', async () => {
    const response = await post('/api/plan', { location: { city: 'Crash' } });
    assert.equal(response.status, 500);
    const { error } = await response.json();
    assert.doesNotMatch(error, /password/);
  });

  it('answers chat questions', async () => {
    const response = await post('/api/chat', { question: 'Should I open my windows?', context: { aqi: 180 } });
    assert.equal(response.status, 200);
    assert.equal(typeof (await response.json()).answer, 'string');
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const response = await fetch(`${baseUrl}/api/nope`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Not found.' });
  });
});

describe('rate limiting', () => {
  it('limits repeated API calls per client', async () => {
    const app = createApp({ airQuality: stubAirQuality, assistant: createAssistant({ apiKey: '' }), rateLimitPerMinute: 2 });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const url = `http://127.0.0.1:${server.address().port}/api/chat`;
    const send = () =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"question":"hello"}' });
    try {
      assert.equal((await send()).status, 200);
      assert.equal((await send()).status, 200);
      assert.equal((await send()).status, 429);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
