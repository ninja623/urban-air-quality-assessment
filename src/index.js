import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createAirQualityService } from './services/airQuality.js';
import { createAssistant } from './services/assistant.js';

const config = loadConfig();

const app = createApp({
  airQuality: createAirQualityService({ timeoutMs: config.upstreamTimeoutMs }),
  assistant: createAssistant({ apiKey: config.geminiApiKey, models: config.geminiModels }),
});

const server = app.listen(config.port, () => {
  const aiStatus = config.geminiApiKey
    ? `Gemini (${config.geminiModels.join(' → ')})`
    : 'rule-based fallback (no GEMINI_API_KEY)';
  console.log(`BreatheWise listening on http://localhost:${config.port} — AI: ${aiStatus}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down gracefully`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
