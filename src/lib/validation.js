import { ValidationError } from './errors.js';

export const PROFILE_OPTIONS = Object.freeze({
  ageGroup: ['child', 'adult', 'senior'],
  conditions: ['asthma', 'copd', 'heart', 'pregnancy', 'allergies'],
  commuteMode: ['car', 'motorbike', 'auto', 'bus', 'metro', 'bicycle', 'walk', 'wfh'],
  exercise: ['outdoor_run', 'outdoor_walk', 'indoor', 'none'],
  cookingFuel: ['lpg', 'electric', 'biomass', 'kerosene'],
  heating: ['none', 'electric', 'gas', 'wood_coal'],
});

const PROFILE_DEFAULTS = Object.freeze({
  ageGroup: 'adult',
  commuteMode: 'bus',
  exercise: 'outdoor_walk',
  cookingFuel: 'lpg',
  heating: 'none',
});

const MAX_COMMUTE_KM = 200;
const CITY_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\s.,'()-]*$/u;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBlank(value) {
  return value === undefined || value === null || value === '';
}

/** Strips control characters, collapses whitespace and enforces a max length. */
export function sanitizeText(value, maxLength) {
  if (isBlank(value)) return '';
  if (typeof value !== 'string') throw new ValidationError('Text fields must be strings.');
  return value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function pickEnum(value, field) {
  if (isBlank(value)) return PROFILE_DEFAULTS[field];
  const allowed = PROFILE_OPTIONS[field];
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}.`);
  }
  return value;
}

function parseCoordinate(value, limit, name) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || Math.abs(number) > limit) {
    throw new ValidationError(`${name} must be a number between -${limit} and ${limit}.`);
  }
  // ~100 m precision: enough for air quality, better for privacy and cache hits.
  return Math.round(number * 1000) / 1000;
}

/** Accepts either `{ city }` or `{ latitude, longitude }`. */
export function parseLocation(input) {
  if (!isPlainObject(input)) throw new ValidationError('A location is required.');

  if (!isBlank(input.latitude) || !isBlank(input.longitude)) {
    return {
      latitude: parseCoordinate(input.latitude, 90, 'latitude'),
      longitude: parseCoordinate(input.longitude, 180, 'longitude'),
    };
  }

  const city = sanitizeText(input.city, 80);
  if (city.length < 2) {
    throw new ValidationError('Enter a city name (at least 2 characters) or share your location.');
  }
  if (!CITY_PATTERN.test(city)) {
    throw new ValidationError('City names may only contain letters, spaces and basic punctuation.');
  }
  return { city };
}

export function parseProfile(input = {}) {
  if (!isPlainObject(input)) throw new ValidationError('Profile must be an object.');

  const rawConditions = input.conditions ?? [];
  if (!Array.isArray(rawConditions) || rawConditions.length > PROFILE_OPTIONS.conditions.length) {
    throw new ValidationError('conditions must be a list of known health conditions.');
  }
  const conditions = [...new Set(rawConditions)];
  for (const condition of conditions) {
    if (!PROFILE_OPTIONS.conditions.includes(condition)) {
      throw new ValidationError(`conditions must only contain: ${PROFILE_OPTIONS.conditions.join(', ')}.`);
    }
  }

  const commuteKm = isBlank(input.commuteKm) ? 0 : Number(input.commuteKm);
  if (!Number.isFinite(commuteKm) || commuteKm < 0 || commuteKm > MAX_COMMUTE_KM) {
    throw new ValidationError(`commuteKm must be between 0 and ${MAX_COMMUTE_KM}.`);
  }

  return {
    ageGroup: pickEnum(input.ageGroup, 'ageGroup'),
    conditions,
    commuteMode: pickEnum(input.commuteMode, 'commuteMode'),
    commuteKm: Math.round(commuteKm * 10) / 10,
    exercise: pickEnum(input.exercise, 'exercise'),
    cookingFuel: pickEnum(input.cookingFuel, 'cookingFuel'),
    heating: pickEnum(input.heating, 'heating'),
    hasPurifier: input.hasPurifier === true,
    notes: sanitizeText(input.notes, 300),
  };
}

export function parsePlanRequest(body) {
  if (!isPlainObject(body)) throw new ValidationError('Request body must be a JSON object.');
  return { location: parseLocation(body.location), profile: parseProfile(body.profile ?? {}) };
}

export function parseChatRequest(body) {
  if (!isPlainObject(body)) throw new ValidationError('Request body must be a JSON object.');
  const question = sanitizeText(body.question, 500);
  if (question.length < 3) throw new ValidationError('Please type a question (at least 3 characters).');

  const context = isPlainObject(body.context) ? body.context : {};
  const aqi = Number(context.aqi);
  return {
    question,
    context: {
      place: sanitizeText(context.place, 120),
      aqi: Number.isFinite(aqi) && aqi >= 0 && aqi <= 1000 ? Math.round(aqi) : null,
      riskLabel: sanitizeText(context.riskLabel, 40),
    },
  };
}
