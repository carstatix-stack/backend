import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { ZodError } from 'zod';

import { env, getCorsOrigins, isR2Configured, isStripeConfigured } from './config/env.js';
import { isAppError } from './lib/errors.js';
import { registerAuthHooks } from './plugins/auth.plugin.js';
import { authRoutes } from './routes/auth.routes.js';
import { billingRoutes } from './routes/billing.routes.js';
import { exploreRoutes } from './routes/explore.routes.js';
import { dtcExplanationRoutes } from './routes/dtc-explanation.routes.js';
import { obdScansRoutes } from './routes/obd-scans.routes.js';
import { publicRoutes } from './routes/public.routes.js';
import { reportsRoutes } from './routes/reports.routes.js';
import { savedRoutes } from './routes/saved.routes.js';
import { vinRoutes } from './routes/vin.routes.js';

export async function buildApp() {
  const app = Fastify({
    logger: env.NODE_ENV !== 'test',
    // Trust only the first proxy hop (Railway/CDN). Prevents client IP spoofing.
    trustProxy: (_address: string, hop: number) => hop < 1,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        imgSrc: [
          "'self'",
          'https:',
          'data:',
          'blob:',
        ],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Public report HTML ships a small inline lightbox script.
        scriptSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
      },
    },
  });
  await app.register(cors, { origin: getCorsOrigins() });
  await app.register(rateLimit, {
    max: 200,
    timeWindow: '1 minute',
  });

  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: env.JWT_EXPIRES_IN },
  });

  registerAuthHooks(app);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: error.flatten(),
      });
    }

    if (isAppError(error)) {
      return reply.status(error.statusCode).send({
        error: error.message,
        code: error.code,
      });
    }

    app.log.error(error);
    return reply.status(500).send({
      error: 'Internal server error',
      code: 'INTERNAL_ERROR',
    });
  });

  app.get('/health', async () => {
    if (env.NODE_ENV === 'production') {
      return { status: 'ok' };
    }
    return {
      status: 'ok',
      service: 'carstatix-api',
      timestamp: new Date().toISOString(),
      mediaUploads: isR2Configured(),
      aiExplanations: Boolean(env.OPENAI_API_KEY?.trim()),
      stripePayments: isStripeConfigured(),
    };
  });

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(billingRoutes, { prefix: '/api/billing' });
  await app.register(vinRoutes, { prefix: '/api/vin' });
  await app.register(reportsRoutes, { prefix: '/api/reports' });
  await app.register(obdScansRoutes, { prefix: '/api/obd-scans' });
  await app.register(dtcExplanationRoutes, { prefix: '/api/obd' });
  await app.register(exploreRoutes, { prefix: '/api/explore' });
  await app.register(savedRoutes, { prefix: '/api/saved' });
  await app.register(publicRoutes);

  return app;
}
