import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { categorizeAqi } from '../src/lib/aqi.js';

describe('categorizeAqi', () => {
  it('maps each US AQI band boundary correctly', () => {
    const cases = [
      [0, 'good'],
      [50, 'good'],
      [51, 'moderate'],
      [100, 'moderate'],
      [101, 'sensitive'],
      [150, 'sensitive'],
      [151, 'unhealthy'],
      [200, 'unhealthy'],
      [201, 'very_unhealthy'],
      [300, 'very_unhealthy'],
      [301, 'hazardous'],
      [999, 'hazardous'],
    ];
    for (const [aqi, key] of cases) {
      assert.equal(categorizeAqi(aqi).key, key, `AQI ${aqi}`);
    }
  });

  it('returns an index usable for risk escalation', () => {
    assert.equal(categorizeAqi(10).index, 0);
    assert.equal(categorizeAqi(350).index, 5);
  });

  it('rejects invalid input', () => {
    for (const value of [-1, Number.NaN, Infinity, '50', null]) {
      assert.throws(() => categorizeAqi(value), RangeError);
    }
  });
});
