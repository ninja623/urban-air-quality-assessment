import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { createApiRouter } from './routes/api.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

function notFound(_req, res) {
  res.status(404).json({ error: 'Not found.' });
}

// Express requires the 4-argument signature to recognise error handlers.
function errorHandler(error, _req, res, _next) {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
  if (!error.expose) console.error(error);

  let message = 'Something went wrong. Please try again.';
  if (error.type === 'entity.parse.failed') message = 'Request body must be valid JSON.';
  else if (error.type === 'entity.too.large') message = 'Request body is too large.';
  else if (error.expose) message = error.message;

  res.status(status).json({ error: message });
}

export function createApp({ airQuality, assistant, rateLimitPerMinute = 30 }) {
  const app = express();
  app.disable('x-powered-by');
  // Cloud Run / Render sit behind one proxy hop; needed for correct client IPs in rate limiting.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use(compression());

  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  app.use(
    '/api',
    rateLimit({ windowMs: 60_000, limit: rateLimitPerMinute, standardHeaders: 'draft-7', legacyHeaders: false }),
    express.json({ limit: '10kb' }),
    createApiRouter({ airQuality, assistant }),
    notFound,
  );

  app.use(express.static(PUBLIC_DIR, { maxAge: '1h' }));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
