import { Router } from 'express';
import { categorizeAqi } from '../lib/aqi.js';
import { parseChatRequest, parsePlanRequest } from '../lib/validation.js';
import { buildPlan } from '../services/recommendations.js';

const FORECAST_HOURS = 24;

export function createApiRouter({ airQuality, assistant }) {
  const router = Router();

  router.post('/plan', async (req, res) => {
    const { location, profile } = parsePlanRequest(req.body);
    const { place, air } = await airQuality.resolve(location);
    const plan = buildPlan(profile, air);
    const narrative = await assistant.explainPlan({ place, air, profile, plan });

    const fromHour = `${air.time.slice(0, 13)}:00`;
    res.json({
      place: { name: place.name },
      air: {
        time: air.time,
        timezone: air.timezone,
        aqi: air.aqi,
        pollutants: air.pollutants,
        forecast: air.forecast
          .filter((hour) => hour.time >= fromHour)
          .slice(0, FORECAST_HOURS)
          .map((hour) => ({ ...hour, category: categorizeAqi(hour.aqi).label })),
      },
      plan,
      narrative,
    });
  });

  router.post('/chat', async (req, res) => {
    res.json(await assistant.answer(parseChatRequest(req.body)));
  });

  return router;
}
