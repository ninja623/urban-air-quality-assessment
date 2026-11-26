import { DEFAULT_MODELS } from './services/assistant.js';

/**
 * Reads runtime configuration from environment variables.
 * Secrets (GEMINI_API_KEY) are only ever read server-side.
 */
export function loadConfig(env = process.env) {
  const port = Number.parseInt(env.PORT ?? '8080', 10);
  // GEMINI_MODEL accepts a comma-separated list, tried in order as fallbacks.
  const models = (env.GEMINI_MODEL ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  return Object.freeze({
    port: Number.isInteger(port) && port > 0 ? port : 8080,
    geminiApiKey: env.GEMINI_API_KEY?.trim() ?? '',
    geminiModels: models.length > 0 ? models : [...DEFAULT_MODELS],
    upstreamTimeoutMs: 8000,
  });
}
