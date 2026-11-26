import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ValidationError } from '../src/lib/errors.js';
import { parseChatRequest, parseLocation, parsePlanRequest, parseProfile, sanitizeText } from '../src/lib/validation.js';

describe('sanitizeText', () => {
  it('strips control characters, collapses whitespace and truncates', () => {
    assert.equal(sanitizeText('  hello\u0000\n\tworld  ', 50), 'hello world');
    assert.equal(sanitizeText('abcdef', 3), 'abc');
    assert.equal(sanitizeText(undefined, 10), '');
  });

  it('rejects non-string values', () => {
    assert.throws(() => sanitizeText({ a: 1 }, 10), ValidationError);
  });
});

describe('parseLocation', () => {
  it('accepts a city name', () => {
    assert.deepEqual(parseLocation({ city: '  São Paulo ' }), { city: 'São Paulo' });
  });

  it('accepts and rounds coordinates for privacy', () => {
    assert.deepEqual(parseLocation({ latitude: '28.613912', longitude: 77.209021 }), {
      latitude: 28.614,
      longitude: 77.209,
    });
  });

  it('rejects out-of-range coordinates', () => {
    assert.throws(() => parseLocation({ latitude: 91, longitude: 0 }), ValidationError);
    assert.throws(() => parseLocation({ latitude: 10, longitude: 'east' }), ValidationError);
  });

  it('rejects missing, short or suspicious city names', () => {
    assert.throws(() => parseLocation(undefined), ValidationError);
    assert.throws(() => parseLocation({ city: 'a' }), ValidationError);
    assert.throws(() => parseLocation({ city: '<script>alert(1)</script>' }), ValidationError);
    assert.throws(() => parseLocation({ city: 'Delhi; DROP TABLE' }), ValidationError);
  });
});

describe('parseProfile', () => {
  it('applies safe defaults for an empty profile', () => {
    assert.deepEqual(parseProfile({}), {
      ageGroup: 'adult',
      conditions: [],
      commuteMode: 'bus',
      commuteKm: 0,
      exercise: 'outdoor_walk',
      cookingFuel: 'lpg',
      heating: 'none',
      hasPurifier: false,
      notes: '',
    });
  });

  it('normalises valid input', () => {
    const profile = parseProfile({
      ageGroup: 'senior',
      conditions: ['asthma', 'asthma', 'heart'],
      commuteMode: 'car',
      commuteKm: '12.34',
      hasPurifier: true,
      notes: 'Walk the dog\n at 7am',
    });
    assert.equal(profile.ageGroup, 'senior');
    assert.deepEqual(profile.conditions, ['asthma', 'heart']);
    assert.equal(profile.commuteKm, 12.3);
    assert.equal(profile.hasPurifier, true);
    assert.equal(profile.notes, 'Walk the dog at 7am');
  });

  it('only treats a literal true as having a purifier', () => {
    assert.equal(parseProfile({ hasPurifier: 'yes' }).hasPurifier, false);
  });

  it('rejects unknown enum values and bad numbers', () => {
    assert.throws(() => parseProfile({ ageGroup: 'teen' }), ValidationError);
    assert.throws(() => parseProfile({ conditions: ['flu'] }), ValidationError);
    assert.throws(() => parseProfile({ conditions: 'asthma' }), ValidationError);
    assert.throws(() => parseProfile({ commuteKm: -1 }), ValidationError);
    assert.throws(() => parseProfile({ commuteKm: 500 }), ValidationError);
    assert.throws(() => parseProfile({ commuteMode: { $ne: 1 } }), ValidationError);
    assert.throws(() => parseProfile([]), ValidationError);
  });
});

describe('parsePlanRequest', () => {
  it('requires a JSON object body', () => {
    assert.throws(() => parsePlanRequest(null), ValidationError);
    assert.throws(() => parsePlanRequest('city=Delhi'), ValidationError);
  });

  it('parses location and profile together', () => {
    const { location, profile } = parsePlanRequest({ location: { city: 'Delhi' } });
    assert.deepEqual(location, { city: 'Delhi' });
    assert.equal(profile.ageGroup, 'adult');
  });
});

describe('parseChatRequest', () => {
  it('validates the question and bounds the context', () => {
    const parsed = parseChatRequest({ question: ' Is it safe to jog? ', context: { aqi: '180.6', place: 'Delhi' } });
    assert.equal(parsed.question, 'Is it safe to jog?');
    assert.deepEqual(parsed.context, { place: 'Delhi', aqi: 181, riskLabel: '' });
  });

  it('drops invalid AQI context and rejects empty questions', () => {
    assert.equal(parseChatRequest({ question: 'Hello?', context: { aqi: 99999 } }).context.aqi, null);
    assert.throws(() => parseChatRequest({ question: ' ' }), ValidationError);
  });
});
