import { categorizeAqi, RISK_LEVELS } from '../lib/aqi.js';

/**
 * Approximate per-passenger-km emission factors.
 * co2Kg: tailpipe/grid CO2 in kg; pmG: exhaust PM2.5 in grams.
 * Values are rounded mid-range estimates for Indian/Asian urban fleets (see README).
 */
export const COMMUTE_FACTORS = Object.freeze({
  car: { label: 'car', co2Kg: 0.17, pmG: 0.03 },
  motorbike: { label: 'motorbike', co2Kg: 0.08, pmG: 0.02 },
  auto: { label: 'auto-rickshaw/taxi', co2Kg: 0.1, pmG: 0.025 },
  bus: { label: 'bus', co2Kg: 0.05, pmG: 0.008 },
  metro: { label: 'metro/rail', co2Kg: 0.03, pmG: 0.001 },
  bicycle: { label: 'bicycle', co2Kg: 0, pmG: 0 },
  walk: { label: 'walking', co2Kg: 0, pmG: 0 },
  wfh: { label: 'work from home', co2Kg: 0, pmG: 0 },
});

const WORKDAYS_PER_WEEK = 5;
const WEEKS_PER_YEAR = 48;
const TREE_CO2_KG_PER_YEAR = 21;
const MAX_CYCLING_KM = 8;
const POLLUTING_MODES = new Set(['car', 'motorbike', 'auto']);
const EXPOSED_MODES = new Set(['motorbike', 'auto', 'bicycle', 'walk']);
const RISK = Object.freeze({ LOW: 0, MODERATE: 1, ELEVATED: 2, HIGH: 3 });

const round1 = (value) => Math.round(value * 10) / 10;
const hourOf = (time) => Number(time.slice(11, 13));
const dateOf = (time) => time.slice(0, 10);
const formatHour = (hour) => `${String(hour).padStart(2, '0')}:00`;

export function isSensitive(profile) {
  return profile.ageGroup !== 'adult' || profile.conditions.length > 0;
}

/** Personal risk = AQI band, bumped one level for sensitive groups. */
export function assessRisk(aqi, profile) {
  const category = categorizeAqi(aqi);
  const sensitive = isSensitive(profile);
  const bump = sensitive && category.index > 0 ? 1 : 0;
  const index = Math.min(category.index + bump, RISK_LEVELS.length - 1);
  return {
    aqiCategory: category.label,
    aqiCategoryKey: category.key,
    sensitive,
    index,
    label: RISK_LEVELS[index],
  };
}

/** Weekly round-trip commute emissions for a mode. */
export function weeklyCommuteEmissions(mode, oneWayKm) {
  const factor = COMMUTE_FACTORS[mode];
  const weeklyKm = oneWayKm * 2 * WORKDAYS_PER_WEEK;
  return { co2Kg: factor.co2Kg * weeklyKm, pmG: factor.pmG * weeklyKm };
}

/**
 * Finds the cleanest non-overlapping daytime windows in the next `hours`
 * hours of the forecast. Times are local ISO strings ("YYYY-MM-DDTHH:mm").
 */
export function findCleanWindows(
  forecast,
  currentTime,
  { hours = 24, windowSize = 2, firstHour = 6, lastHour = 21, limit = 2 } = {},
) {
  if (typeof currentTime !== 'string' || !Array.isArray(forecast) || forecast.length === 0) return [];

  const fromHour = `${currentTime.slice(0, 13)}:00`;
  const today = dateOf(currentTime);
  const upcoming = forecast.filter((hour) => hour.time >= fromHour).slice(0, hours);
  const isDaytime = (hour) => hourOf(hour.time) >= firstHour && hourOf(hour.time) <= lastHour;

  const candidates = [];
  for (let i = 0; i + windowSize <= upcoming.length; i += 1) {
    const slice = upcoming.slice(i, i + windowSize);
    if (!slice.every(isDaytime)) continue;
    const avgAqi = Math.round(slice.reduce((sum, hour) => sum + hour.aqi, 0) / windowSize);
    const first = slice[0];
    const last = slice.at(-1);
    const day = dateOf(first.time) === today ? 'Today' : 'Tomorrow';
    candidates.push({
      startIndex: i,
      start: first.time,
      label: `${day} ${formatHour(hourOf(first.time))}–${formatHour((hourOf(last.time) + 1) % 24)}`,
      avgAqi,
    });
  }

  candidates.sort((a, b) => a.avgAqi - b.avgAqi || a.startIndex - b.startIndex);
  const chosen = [];
  for (const candidate of candidates) {
    if (chosen.length >= limit) break;
    if (chosen.some((w) => Math.abs(w.startIndex - candidate.startIndex) < windowSize)) continue;
    chosen.push(candidate);
  }

  return chosen
    .sort((a, b) => a.startIndex - b.startIndex)
    .map(({ startIndex: _ignored, ...window }) => ({ ...window, category: categorizeAqi(window.avgAqi).label }));
}

function buildRoutine(profile, risk, air, bestWindow) {
  const items = [];
  const exercisesOutdoors = profile.exercise === 'outdoor_run' || profile.exercise === 'outdoor_walk';
  const activity = profile.exercise === 'outdoor_run' ? 'run' : 'walk';
  const reductionPct = bestWindow && air.aqi > 0 ? Math.round((1 - bestWindow.avgAqi / air.aqi) * 100) : 0;

  if (exercisesOutdoors) {
    if (risk.index >= RISK.HIGH) {
      items.push({
        title: `Swap today's outdoor ${activity} for an indoor workout`,
        detail: 'Try a home workout, yoga or stair climbing with the windows closed.',
        impact: 'You breathe several times more air while exercising, so moving indoors avoids the biggest pollution dose of your day.',
      });
    } else if (bestWindow && reductionPct >= 10) {
      items.push({
        title: `Move your ${activity} to ${bestWindow.label}`,
        detail: `Forecast AQI is about ${bestWindow.avgAqi} then, versus ${air.aqi} right now.`,
        impact: `Roughly ${reductionPct}% less pollution in every breath while you are breathing hardest.`,
      });
    } else if (risk.index <= RISK.MODERATE) {
      items.push({
        title: `Conditions are fine for your ${activity}`,
        detail: 'Prefer parks and quiet lanes over main roads.',
        impact: 'Traffic pollution falls sharply within 100–200 m of busy roads, so route choice still lowers exposure.',
      });
    } else {
      items.push({
        title: `Keep your ${activity} short and gentle`,
        detail: 'Stay away from traffic and stop if you cough or feel breathless.',
        impact: 'Lower intensity means fewer litres of polluted air inhaled per minute.',
      });
    }
  }

  if (profile.commuteMode !== 'wfh' && risk.index >= RISK.ELEVATED) {
    if (profile.commuteMode === 'car') {
      items.push({
        title: 'Drive with windows up and air on recirculate',
        detail: 'Replace the cabin filter before winter, ideally with a PM2.5/activated-carbon filter.',
        impact: 'A sealed cabin with a good filter keeps a large share of traffic fumes out of the car.',
      });
    } else if (EXPOSED_MODES.has(profile.commuteMode)) {
      items.push({
        title: 'Wear a well-fitted N95/FFP2 mask on your commute',
        detail: 'Pick side streets away from main roads where you can.',
        impact: 'A sealed N95 filters at least 95% of fine particles; cloth and surgical masks filter far less.',
      });
    } else {
      items.push({
        title: 'Mask up at stops and stations',
        detail: 'Wait inside stations rather than at roadside stops when possible.',
        impact: 'Roadside waiting is often the most polluted part of a public-transport trip.',
      });
    }
  }

  if (bestWindow && risk.index >= RISK.MODERATE) {
    items.push({
      title: `Air out your home during ${bestWindow.label}`,
      detail: 'Open windows for 10–15 minutes for cross-ventilation, then close them again.',
      impact: 'Flushes indoor CO₂ and cooking fumes without letting peak-hour smog in.',
    });
    const who = profile.ageGroup === 'child' ? 'errands and outdoor play' : 'errands';
    items.push({
      title: `Plan ${who} for ${bestWindow.label}`,
      detail: 'Group outdoor tasks into the cleanest part of the day.',
      impact: 'Less time outside at peak hours means a smaller total dose, which matters most for children and older adults.',
    });
  } else if (risk.index === RISK.LOW) {
    items.push({
      title: 'Open the windows — outdoor air is clean',
      detail: 'Use the good air to ventilate thoroughly.',
      impact: 'Dilutes indoor pollutants from cooking, cleaning and furniture.',
    });
  }

  if (risk.index >= RISK.MODERATE) {
    const { conditions } = profile;
    if (conditions.includes('asthma') || conditions.includes('copd')) {
      items.push({
        title: 'Keep your reliever inhaler with you',
        detail: 'Follow your action plan and contact your doctor if symptoms increase.',
        impact: 'Smog days are a common trigger for flare-ups; acting early prevents them escalating.',
      });
    }
    if (conditions.includes('heart')) {
      items.push({
        title: 'Avoid strenuous effort outdoors',
        detail: 'Seek medical help immediately for chest pain or unusual breathlessness.',
        impact: 'Fine particles raise strain on the heart and blood vessels in people with heart disease.',
      });
    }
    if (conditions.includes('pregnancy')) {
      items.push({
        title: 'Limit time near heavy traffic',
        detail: 'Choose indoor or green routes for walks.',
        impact: 'Lower PM2.5 exposure during pregnancy is linked with healthier birth weight.',
      });
    }
  }

  return items;
}

function buildIndoorHacks(profile, risk) {
  const items = [];

  if (profile.hasPurifier) {
    items.push({
      title: 'Run your purifier on high in the bedroom, door closed',
      detail: 'You spend about a third of the day there; a closed room lets the purifier keep up.',
      impact: 'A correctly sized HEPA purifier can cut bedroom PM2.5 by half or more.',
    });
  } else if (risk.index >= RISK.MODERATE) {
    items.push({
      title: 'Build a low-cost DIY air filter',
      detail: 'Strap a MERV-13 (or better) filter to a box fan, or four filters for a Corsi-Rosenthal cube.',
      impact: 'DIY filters deliver clean-air rates comparable to many commercial purifiers at a fraction of the cost.',
    });
  }

  if (risk.index >= RISK.ELEVATED) {
    items.push({
      title: 'Seal the house during peak smog hours',
      detail: 'Keep windows shut and block gaps under doors with draught strips or rolled towels.',
      impact: 'Reduces how much outdoor smog leaks indoors.',
    });
  }

  if (profile.cookingFuel === 'biomass' || profile.cookingFuel === 'kerosene') {
    items.push({
      title: 'Ventilate hard while cooking',
      detail: 'Use a chimney or exhaust fan, cook near an open window and keep children away from the stove.',
      impact: 'Solid-fuel and kerosene smoke is one of the largest sources of indoor PM2.5 (WHO).',
    });
  } else if (profile.cookingFuel === 'lpg') {
    items.push({
      title: 'Use the exhaust hood and cover pots',
      detail: 'Keep the hood running for 10 minutes after cooking.',
      impact: 'Gas flames emit NO₂ and frying makes fine particles; extraction removes them at the source.',
    });
  }

  if (profile.heating === 'wood_coal') {
    items.push({
      title: 'Avoid burning wood or coal indoors',
      detail: 'Use an electric heater, layered clothing or hot-water bottles instead.',
      impact: 'Indoor combustion can push PM2.5 and carbon monoxide to dangerous levels.',
    });
  }

  items.push(
    {
      title: 'Skip incense, mosquito coils and candles on smoggy days',
      detail: 'Use nets or electric repellents instead of coils.',
      impact: 'One burning mosquito coil can release as much fine particulate as dozens of cigarettes.',
    },
    {
      title: 'Wet-mop instead of sweeping',
      detail: 'Damp-dust surfaces and wash bedding weekly.',
      impact: 'Dry sweeping kicks settled particles back into the air you breathe.',
    },
  );

  return items;
}

function buildAlternatives(profile) {
  const items = [];
  let bestWeeklyCo2SavedKg = 0;
  const { commuteMode, commuteKm } = profile;
  const current = COMMUTE_FACTORS[commuteMode];

  if (POLLUTING_MODES.has(commuteMode) && commuteKm > 0) {
    const baseline = weeklyCommuteEmissions(commuteMode, commuteKm);
    const options = commuteKm <= MAX_CYCLING_KM ? ['bicycle', 'metro', 'bus'] : ['metro', 'bus'];

    for (const option of options) {
      const alternative = weeklyCommuteEmissions(option, commuteKm);
      const co2Saved = round1(baseline.co2Kg - alternative.co2Kg);
      const pmSaved = round1(baseline.pmG - alternative.pmG);
      const pct = Math.round((1 - alternative.co2Kg / baseline.co2Kg) * 100);
      if (co2Saved <= 0) continue;
      bestWeeklyCo2SavedKg = Math.max(bestWeeklyCo2SavedKg, co2Saved);
      items.push({
        title: `Switch your ${commuteKm} km ${current.label} commute to ${COMMUTE_FACTORS[option].label}`,
        detail:
          option === 'bicycle'
            ? 'Great on cleaner days; on smoggy days take the metro or wear an N95.'
            : 'Even two or three days a week makes a measurable difference.',
        impact: `Cuts about ${co2Saved} kg CO₂ and ${pmSaved} g of exhaust PM2.5 per week (${pct}% less).`,
        co2SavedKgPerWeek: co2Saved,
      });
    }

    if (commuteMode === 'car') {
      const co2Saved = round1(baseline.co2Kg / 2);
      items.push({
        title: 'Carpool with one colleague or neighbour',
        detail: 'Apps and office groups make regular carpools easy to set up.',
        impact: `Halves your share: about ${co2Saved} kg CO₂ saved per week and one less car in the smog.`,
        co2SavedKgPerWeek: co2Saved,
      });
      bestWeeklyCo2SavedKg = Math.max(bestWeeklyCo2SavedKg, co2Saved);
    }
  }

  if (commuteMode !== 'wfh' && commuteKm > 0 && current.co2Kg > 0) {
    const co2Saved = round1(current.co2Kg * commuteKm * 2);
    items.push({
      title: 'Work from home one extra day a week',
      detail: 'Especially on days when the AQI forecast is worst.',
      impact: `Saves about ${co2Saved} kg CO₂ a week and skips a full day of commute exposure.`,
      co2SavedKgPerWeek: co2Saved,
    });
  }

  if (commuteMode === 'car' || commuteMode === 'motorbike') {
    items.push({
      title: 'Switch off the engine at long red lights',
      detail: 'Anything over ~10 seconds is worth it; keep tyres inflated and the vehicle serviced.',
      impact: 'Idling burns fuel with zero distance gained and concentrates fumes at crowded junctions.',
    });
  }

  if (profile.cookingFuel === 'biomass' || profile.cookingFuel === 'kerosene') {
    items.push({
      title: 'Move to LPG or induction cooking',
      detail: 'Check for government clean-cooking subsidies in your area.',
      impact: 'WHO links polluting household fuels to millions of premature deaths a year; clean fuels remove most of that smoke.',
    });
  }

  if (profile.heating === 'wood_coal') {
    items.push({
      title: 'Replace wood/coal heating with electric or better insulation',
      detail: 'Seal drafts and use thick curtains to keep heat in.',
      impact: 'Household burning adds directly to neighbourhood winter smog, not just your own home.',
    });
  }

  items.push({
    title: 'Never burn leaves or garbage — compost or use municipal pickup',
    detail: 'Encourage your housing society to do the same.',
    impact: 'Open burning is a major winter smog source and releases toxic dioxins close to homes.',
  });

  return { items, bestWeeklyCo2SavedKg };
}

/** Builds the full, deterministic recommendation plan for a person and location. */
export function buildPlan(profile, air) {
  const risk = assessRisk(air.aqi, profile);
  const cleanWindows = findCleanWindows(air.forecast, air.time);
  const bestWindow = cleanWindows.reduce((best, w) => (!best || w.avgAqi < best.avgAqi ? w : best), null);
  const { items: alternatives, bestWeeklyCo2SavedKg } = buildAlternatives(profile);
  const yearlyCo2SavedKg = Math.round(bestWeeklyCo2SavedKg * WEEKS_PER_YEAR);

  return {
    risk,
    cleanWindows,
    routine: buildRoutine(profile, risk, air, bestWindow),
    indoor: buildIndoorHacks(profile, risk),
    alternatives,
    impact: {
      weeklyCo2SavedKg: bestWeeklyCo2SavedKg,
      yearlyCo2SavedKg,
      treesEquivalent: Math.round(yearlyCo2SavedKg / TREE_CO2_KG_PER_YEAR),
    },
  };
}
