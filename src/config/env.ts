import { config } from 'dotenv';
import { z } from 'zod';

config();

function resolvePublicBaseUrl(): string {
  const raw = (process.env.PUBLIC_BASE_URL ?? '').trim().replace(/\/$/, '');
  const railwayDomain = (process.env.RAILWAY_PUBLIC_DOMAIN ?? '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');

  const isLocal =
    !raw ||
    raw.includes('localhost') ||
    raw.includes('127.0.0.1') ||
    raw.includes('0.0.0.0');

  // In production, never ship QR/report links that point at localhost.
  if (process.env.NODE_ENV === 'production' && isLocal) {
    if (railwayDomain) return `https://${railwayDomain}`;
    return 'https://api.carstatix.com';
  }

  if (raw) return raw;
  if (railwayDomain) return `https://${railwayDomain}`;
  return 'http://localhost:3000';
}

process.env.PUBLIC_BASE_URL = resolvePublicBaseUrl();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_BASE_URL: z.string().url(),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  // Shorter access-token lifetime reduces damage from a stolen JWT.
  JWT_EXPIRES_IN: z.string().default('12h'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),

  // Cloudflare R2 — required for inspection photo/video uploads.
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  R2_BUCKET: z.string().min(1).optional(),
  /** Public base URL for objects (custom domain or r2.dev). No trailing slash. */
  R2_PUBLIC_BASE_URL: z.string().url().optional(),
  R2_FOLDER: z.string().min(1).default('carstatix'),
  R2_MAX_PHOTO_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 1024 * 1024),
  R2_MAX_VIDEO_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(50 * 1024 * 1024),

  // OpenAI — optional; required for AI DTC explanations
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),

  // Billing quotas (adjustable without code changes)
  FREE_REPORT_PUBLISH_LIMIT: z.coerce.number().int().min(0).default(1),
  FREE_AI_EXPLANATION_LIMIT: z.coerce.number().int().min(0).default(2),
  PAID_REPORT_PUBLISH_LIMIT: z.coerce.number().int().min(0).default(5),
  PAID_AI_EXPLANATION_LIMIT: z.coerce.number().int().min(0).default(10),

  // Stripe — optional until payments go live
  STRIPE_SECRET_KEY: z.string().min(1).optional(),
  STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
  /** Stripe Price ID for the one-time / Pro upgrade Checkout line item. */
  STRIPE_PRICE_ID: z.string().min(1).optional(),
  STRIPE_SUCCESS_URL: z.string().url().optional(),
  STRIPE_CANCEL_URL: z.string().url().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export function isR2Configured(): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID?.trim() &&
      env.R2_ACCESS_KEY_ID?.trim() &&
      env.R2_SECRET_ACCESS_KEY?.trim() &&
      env.R2_BUCKET?.trim() &&
      env.R2_PUBLIC_BASE_URL?.trim(),
  );
}

export function isStripeConfigured(): boolean {
  return Boolean(
    env.STRIPE_SECRET_KEY?.trim() &&
      env.STRIPE_PRICE_ID?.trim() &&
      env.STRIPE_WEBHOOK_SECRET?.trim(),
  );
}

export function getQuotaLimits(plan: 'FREE' | 'PAID') {
  if (plan === 'PAID') {
    return {
      reports: env.PAID_REPORT_PUBLISH_LIMIT,
      aiExplanations: env.PAID_AI_EXPLANATION_LIMIT,
    };
  }
  return {
    reports: env.FREE_REPORT_PUBLISH_LIMIT,
    aiExplanations: env.FREE_AI_EXPLANATION_LIMIT,
  };
}

export function isMediaConfigured(): boolean {
  return isR2Configured();
}

export function getCorsOrigins(): string[] | boolean {
  if (env.NODE_ENV === 'development') {
    return true;
  }

  const origins = env.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  // Never allow wildcard CORS in production.
  if (origins.length === 0 || origins.includes('*')) {
    console.warn(
      'CORS_ORIGINS missing or "*" in production — falling back to PUBLIC_BASE_URL origin only.',
    );
    try {
      return [new URL(env.PUBLIC_BASE_URL).origin];
    } catch {
      return ['https://api.carstatix.com'];
    }
  }

  return origins;
}
