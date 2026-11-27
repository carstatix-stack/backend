import { Readable } from 'node:stream';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import * as billingService from '../services/billing.service.js';

type RequestWithRawBody = FastifyRequest & { rawBody?: Buffer };

export async function billingRoutes(app: FastifyInstance): Promise<void> {
  // Stripe webhook must receive the raw body for signature verification.
  app.post(
    '/webhook',
    {
      config: {
        rateLimit: { max: 100, timeWindow: '1 minute' },
      },
      preParsing: async (request, _reply, payload) => {
        const chunks: Buffer[] = [];
        for await (const chunk of payload) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        }
        const rawBody = Buffer.concat(chunks);
        (request as RequestWithRawBody).rawBody = rawBody;
        return Readable.from(rawBody);
      },
    },
    async (request, reply) => {
      const rawBody = (request as RequestWithRawBody).rawBody;
      if (!rawBody) {
        return reply.status(400).send({
          error: 'Missing raw body',
          code: 'STRIPE_RAW_BODY_MISSING',
        });
      }
      const signature = request.headers['stripe-signature'];
      const result = await billingService.handleStripeWebhook(
        rawBody,
        typeof signature === 'string' ? signature : undefined,
      );
      return reply.send(result);
    },
  );

  app.get(
    '/status',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const status = await billingService.getBillingStatus(request.userId!);
      return reply.send({ billing: status });
    },
  );

  app.get(
    '/payments',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const payments = await billingService.listPaymentHistory(request.userId!);
      return reply.send({ payments });
    },
  );

  app.post(
    '/checkout-session',
    {
      preHandler: [app.authenticate],
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
          keyGenerator: (request) => request.userId ?? request.ip,
        },
      },
    },
    async (request, reply) => {
      const session = await billingService.createCheckoutSession(request.userId!);
      return reply.status(201).send(session);
    },
  );
}
