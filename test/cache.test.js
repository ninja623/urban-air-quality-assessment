import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TtlCache } from '../src/lib/cache.js';

function fakeClock(start = 0) {
  let now = start;
  return { now: () => now, advance: (ms) => (now += ms) };
}

describe('TtlCache', () => {
  it('returns values until they expire', () => {
    const clock = fakeClock();
    const cache = new TtlCache({ ttlMs: 1000, now: clock.now });
    cache.set('a', 1);
    assert.equal(cache.get('a'), 1);
    clock.advance(999);
    assert.equal(cache.get('a'), 1);
    clock.advance(1);
    assert.equal(cache.get('a'), undefined);
    assert.equal(cache.size, 0);
  });

  it('evicts the least recently used entry when full', () => {
    const cache = new TtlCache({ ttlMs: 1000, maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // "a" is now most recent
    cache.set('c', 3);
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.get('a'), 1);
    assert.equal(cache.get('c'), 3);
  });

  it('de-duplicates concurrent loads', async () => {
    const cache = new TtlCache({ ttlMs: 1000 });
    let calls = 0;
    const loader = async () => {
      calls += 1;
      return 'value';
    };
    const results = await Promise.all([cache.getOrLoad('k', loader), cache.getOrLoad('k', loader)]);
    assert.deepEqual(results, ['value', 'value']);
    assert.equal(calls, 1);
  });

  it('does not cache failed loads', async () => {
    const cache = new TtlCache({ ttlMs: 1000 });
    await assert.rejects(cache.getOrLoad('k', () => Promise.reject(new Error('boom'))), /boom/);
    assert.equal(await cache.getOrLoad('k', () => 'ok'), 'ok');
  });

  it('requires a positive ttl', () => {
    assert.throws(() => new TtlCache({ ttlMs: 0 }), RangeError);
  });
});
