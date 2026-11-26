/**
 * US EPA AQI categories (the scale returned by Open-Meteo's `us_aqi`).
 * `max` is the inclusive upper bound of each band.
 */
export const AQI_LEVELS = Object.freeze([
  { key: 'good', label: 'Good', max: 50 },
  { key: 'moderate', label: 'Moderate', max: 100 },
  { key: 'sensitive', label: 'Unhealthy for Sensitive Groups', max: 150 },
  { key: 'unhealthy', label: 'Unhealthy', max: 200 },
  { key: 'very_unhealthy', label: 'Very Unhealthy', max: 300 },
  { key: 'hazardous', label: 'Hazardous', max: Infinity },
]);

/** Personal risk labels, indexed in parallel with AQI_LEVELS. */
export const RISK_LEVELS = Object.freeze(['Low', 'Moderate', 'Elevated', 'High', 'Very high', 'Severe']);

export function categorizeAqi(aqi) {
  if (typeof aqi !== 'number' || !Number.isFinite(aqi) || aqi < 0) {
    throw new RangeError('AQI must be a non-negative finite number');
  }
  const index = AQI_LEVELS.findIndex((level) => aqi <= level.max);
  const { key, label } = AQI_LEVELS[index];
  return { key, label, index };
}
