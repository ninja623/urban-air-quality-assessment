import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeAirQuality } from '../src/services/airQuality.js';
import {
  assessRisk,
  buildPlan,
  findCleanWindows,
  isSensitive,
  weeklyCommuteEmissions,
} from '../src/services/recommendations.js';
import { baseProfile, openMeteoAirPayload } from './fixtures.js';

const titles = (items) => items.map((item) => item.title).join(' | ');

describe('assessRisk', () => {
  it('uses the AQI band for healthy adults', () => {
    const risk = assessRisk(120, baseProfile);
    assert.equal(risk.aqiCategoryKey, 'sensitive');
    assert.equal(risk.label, 'Elevated');
    assert.equal(risk.sensitive, false);
  });

  it('raises risk one level for sensitive groups', () => {
    const risk = assessRisk(120, { ...baseProfile, conditions: ['asthma'] });
    assert.equal(risk.label, 'High');
    assert.equal(risk.sensitive, true);
  });

  it('keeps clean air low-risk even for sensitive groups', () => {
    assert.equal(assessRisk(20, { ...baseProfile, ageGroup: 'child' }).label, 'Low');
  });

  it('never exceeds the top level', () => {
    assert.equal(assessRisk(450, { ...baseProfile, ageGroup: 'senior' }).label, 'Severe');
  });

  it('detects sensitive groups by age or condition', () => {
    assert.equal(isSensitive(baseProfile), false);
    assert.equal(isSensitive({ ...baseProfile, ageGroup: 'senior' }), true);
    assert.equal(isSensitive({ ...baseProfile, conditions: ['pregnancy'] }), true);
  });
});

describe('findCleanWindows', () => {
  const { forecast } = normalizeAirQuality(openMeteoAirPayload());

  it('finds the cleanest daytime windows ahead of the current time', () => {
    const windows = findCleanWindows(forecast, '2026-11-26T08:20');
    assert.equal(windows.length, 2);
    assert.deepEqual(
      windows.map((w) => w.label),
      ['Today 13:00–15:00', 'Today 15:00–17:00'],
    );
    assert.ok(windows.every((w) => w.avgAqi === 90));
  });

  it('labels windows on the next day as tomorrow', () => {
    const windows = findCleanWindows(forecast, '2026-11-26T18:00');
    assert.ok(windows.length > 0);
    assert.ok(windows.every((w) => w.label.startsWith('Tomorrow')));
  });

  it('ignores night hours', () => {
    const nightClean = normalizeAirQuality(
      openMeteoAirPayload({ aqiForHour: (hour) => (hour < 5 ? 10 : 150) }),
    ).forecast;
    const windows = findCleanWindows(nightClean, '2026-11-26T00:00');
    assert.ok(windows.every((w) => w.avgAqi === 150));
  });

  it('handles missing data', () => {
    assert.deepEqual(findCleanWindows([], '2026-11-26T08:00'), []);
    assert.deepEqual(findCleanWindows(forecast, undefined), []);
  });
});

describe('weeklyCommuteEmissions', () => {
  it('uses round trips over five workdays', () => {
    const { co2Kg } = weeklyCommuteEmissions('car', 10);
    assert.ok(Math.abs(co2Kg - 0.17 * 100) < 1e-9);
  });
});

describe('buildPlan', () => {
  const smoggyAir = normalizeAirQuality(openMeteoAirPayload({ aqi: 220 }));
  const moderateAir = normalizeAirQuality(openMeteoAirPayload({ aqi: 140 }));
  const cleanAir = normalizeAirQuality(openMeteoAirPayload({ aqi: 30, aqiForHour: () => 30 }));

  it('moves outdoor runs indoors on high-risk days', () => {
    const plan = buildPlan({ ...baseProfile, exercise: 'outdoor_run' }, smoggyAir);
    assert.match(titles(plan.routine), /indoor workout/);
  });

  it('shifts outdoor activity to a cleaner window when risk allows', () => {
    const plan = buildPlan({ ...baseProfile, exercise: 'outdoor_walk' }, moderateAir);
    const shift = plan.routine.find((item) => item.title.startsWith('Move your walk'));
    assert.ok(shift, titles(plan.routine));
    assert.match(shift.impact, /36% less pollution/);
  });

  it('recommends masks for exposed commuters and recirculation for drivers', () => {
    assert.match(titles(buildPlan({ ...baseProfile, commuteMode: 'motorbike' }, smoggyAir).routine), /N95/);
    assert.match(titles(buildPlan({ ...baseProfile, commuteMode: 'car' }, smoggyAir).routine), /recirculate/);
  });

  it('adds condition-specific advice', () => {
    const plan = buildPlan({ ...baseProfile, conditions: ['asthma', 'heart', 'pregnancy'] }, moderateAir);
    const all = titles(plan.routine);
    assert.match(all, /inhaler/);
    assert.match(all, /strenuous/);
    assert.match(all, /heavy traffic/);
  });

  it('quantifies the CO2 impact of switching a car commute', () => {
    const plan = buildPlan({ ...baseProfile, commuteMode: 'car', commuteKm: 12 }, moderateAir);
    const metro = plan.alternatives.find((item) => item.title.includes('to metro/rail'));
    assert.ok(metro);
    // (0.17 - 0.03) kg/km * 12 km * 2 * 5 days = 16.8 kg
    assert.equal(metro.co2SavedKgPerWeek, 16.8);
    assert.equal(plan.impact.weeklyCo2SavedKg, 16.8);
    assert.equal(plan.impact.yearlyCo2SavedKg, Math.round(16.8 * 48));
    assert.match(titles(plan.alternatives), /Carpool/);
  });

  it('only suggests cycling for short commutes', () => {
    const short = buildPlan({ ...baseProfile, commuteMode: 'car', commuteKm: 5 }, moderateAir);
    const long = buildPlan({ ...baseProfile, commuteMode: 'car', commuteKm: 25 }, moderateAir);
    assert.match(titles(short.alternatives), /to bicycle/);
    assert.doesNotMatch(titles(long.alternatives), /to bicycle/);
  });

  it('targets household fuel and heating sources', () => {
    const plan = buildPlan({ ...baseProfile, cookingFuel: 'biomass', heating: 'wood_coal' }, smoggyAir);
    assert.match(titles(plan.indoor), /Ventilate hard while cooking/);
    assert.match(titles(plan.indoor), /wood or coal/);
    assert.match(titles(plan.alternatives), /LPG or induction/);
  });

  it('tailors purifier advice', () => {
    assert.match(titles(buildPlan({ ...baseProfile, hasPurifier: true }, smoggyAir).indoor), /purifier on high/);
    assert.match(titles(buildPlan(baseProfile, smoggyAir).indoor), /DIY air filter/);
  });

  it('encourages ventilation on clean days and reports zero savings for low-emission commutes', () => {
    const plan = buildPlan({ ...baseProfile, commuteMode: 'wfh' }, cleanAir);
    assert.equal(plan.risk.label, 'Low');
    assert.match(titles(plan.routine), /Open the windows/);
    assert.equal(plan.impact.weeklyCo2SavedKg, 0);
  });
});
