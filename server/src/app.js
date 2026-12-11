import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import hpp from 'hpp';
import morgan from 'morgan';
import { env } from './config/env.js';
import { httpLogStream } from './config/logger.js';
import { API_PREFIX } from './constants/index.js';
import { apiLimiter } from './middlewares/rateLimiters.js';
import { xssSanitizer } from './middlewares/sanitize.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { serverTiming } from './middlewares/serverTiming.js';
import v1Routes from './routes/v1.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Correct client IPs behind a proxy; set TRUST_PROXY to match (see .env.example).
  app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      // One year of HTTPS-only once a browser has seen the API over HTTPS.
      hsts: env.isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || env.clientOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      // Read by the panel to tell a slow internet connection from a slow server.
      exposedHeaders: ['Server-Timing'],
      // Cache preflights for 2h (Chromium's max).
      maxAge: 7200,
    }),
  );

  // Private internal API: keep every response out of search results.
  app.use((_req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
    next();
  });

  app.use(compression());
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  // After the body parsers: time spent receiving the body over a slow link is not server time.
  app.use(serverTiming);
  app.use(cookieParser());
  app.use(mongoSanitize({ replaceWith: '_' }));
  app.use(hpp());
  app.use(xssSanitizer);

  app.use(morgan(env.isProduction ? 'combined' : 'dev', { stream: httpLogStream }));

  app.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, message: 'Server is Working', api: API_PREFIX });
  });

  app.use(API_PREFIX, apiLimiter, v1Routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
