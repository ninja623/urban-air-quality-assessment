/** Shared test fixtures that mimic Open-Meteo and Gemini payloads. */

/** Builds 48 hourly entries starting at 2026-11-26T00:00 with the given AQI function. */
export function hourlyAqi(aqiForHour) {
  const time = [];
  const usAqi = [];
  const pm25 = [];
  for (let i = 0; i < 48; i += 1) {
    const day = i < 24 ? '26' : '27';
    time.push(`2026-11-${day}T${String(i % 24).padStart(2, '0')}:00`);
    const aqi = aqiForHour(i % 24, i);
    usAqi.push(aqi);
    pm25.push(aqi / 2);
  }
  return { time, us_aqi: usAqi, pm2_5: pm25 };
}

export function openMeteoAirPayload({ aqi = 180, currentTime = '2026-11-26T08:00', aqiForHour } = {}) {
  return {
    timezone: 'Asia/Kolkata',
    current: {
      time: currentTime,
      us_aqi: aqi,
      pm2_5: 110.4,
      pm10: 190.2,
      nitrogen_dioxide: 60.1,
      ozone: 20.5,
      carbon_monoxide: 1200.7,
      sulphur_dioxide: 15.3,
    },
    hourly: hourlyAqi(aqiForHour ?? ((hour) => (hour >= 13 && hour <= 16 ? 90 : 200))),
  };
}

export const geocodePayload = {
  results: [{ name: 'New Delhi', admin1: 'Delhi', country: 'India', latitude: 28.6139, longitude: 77.209 }],
};

export function geminiPayload(text) {
  return { candidates: [{ content: { parts: [{ text }] } }] };
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export const baseProfile = Object.freeze({
  ageGroup: 'adult',
  conditions: [],
  commuteMode: 'bus',
  commuteKm: 10,
  exercise: 'outdoor_walk',
  cookingFuel: 'lpg',
  heating: 'none',
  hasPurifier: false,
  notes: '',
});

export const silentLogger = { warn() {}, error() {}, log() {} };
