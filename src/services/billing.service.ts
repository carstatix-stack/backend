import type { BillingPlan } from '@prisma/client';
import Stripe from 'stripe';

import { env, getQuotaLimits, isStripeConfigured } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

let stripeClient: Stripe | null = null;

function getStripe(): Stripe {
  if (!isStripeConfigured() || !env.STRIPE_SECRET_KEY) {
    throw new AppError(503, 'Payments are not configured', 'STRIPE_NOT_CONFIGURED');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY);
  }
  return stripeClient;
}

/** Sentinel used in API responses when quotas do not apply. */
const UNLIMITED = -1;

export type BillingStatus = {
  plan: BillingPlan;
  /** Server-managed; when true, payment/quota limits are not applied. */
  billingExempt: boolean;
  paidAt: string | null;
  obdScanning: 'unlimited';
  reports: {
    used: number;
    limit: number;
    remaining: number;
  };
  aiExplanations: {
    used: number;
    limit: number;
    remaining: number;
  };
  stripeConfigured: boolean;
};

async function getPublishedReportCount(userId: string): Promise<number> {
  return prisma.report.count({
    where: { userId, status: 'PUBLISHED' },
  });
}

export async function getBillingStatus(userId: string): Promise<BillingStatus> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      billingPlan: true,
      billingExempt: true,
      aiExplanationsUsed: true,
      paidAt: true,
    },
  });

  if (!user) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }

  const limits = getQuotaLimits(user.billingPlan);
  const reportsUsed = await getPublishedReportCount(userId);
  const aiUsed = user.aiExplanationsUsed;

  if (user.billingExempt) {
    return {
      plan: user.billingPlan,
      billingExempt: true,
      paidAt: user.paidAt?.toISOString() ?? null,
      obdScanning: 'unlimited',
      reports: {
        used: reportsUsed,
        limit: UNLIMITED,
        remaining: UNLIMITED,
      },
      aiExplanations: {
        used: aiUsed,
        limit: UNLIMITED,
        remaining: UNLIMITED,
      },
      stripeConfigured: isStripeConfigured(),
    };
  }

  return {
    plan: user.billingPlan,
    billingExempt: false,
    paidAt: user.paidAt?.toISOString() ?? null,
    obdScanning: 'unlimited',
    reports: {
      used: reportsUsed,
      limit: limits.reports,
      remaining: Math.max(0, limits.reports - reportsUsed),
    },
    aiExplanations: {
      used: aiUsed,
      limit: limits.aiExplanations,
      remaining: Math.max(0, limits.aiExplanations - aiUsed),
    },
    stripeConfigured: isStripeConfigured(),
  };
}

export async function assertCanPublishReport(userId: string): Promise<void> {
  const status = await getBillingStatus(userId);
  if (status.billingExempt) return;
  if (status.reports.remaining <= 0) {
    throw new AppError(
      402,
      status.plan === 'FREE'
        ? 'Free trial includes 1 published report. Upgrade to publish more.'
        : 'You have used all report publishes on your plan. Contact support or wait for a plan reset.',
      'QUOTA_EXCEEDED_REPORTS',
    );
  }
}

export async function assertCanUseAiExplanation(userId: string): Promise<void> {
  const status = await getBillingStatus(userId);
  if (status.billingExempt) return;
  if (status.aiExplanations.remaining <= 0) {
    throw new AppError(
      402,
      status.plan === 'FREE'
        ? 'Free trial includes limited AI explanations. Upgrade for more.'
        : 'You have used all AI explanations on your plan.',
      'QUOTA_EXCEEDED_AI',
    );
  }
}

export async function consumeAiExplanation(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { billingExempt: true },
  });
  if (!user) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }
  // Exempt accounts are not metered.
  if (user.billingExempt) return;

  await prisma.user.update({
    where: { id: userId },
    data: { aiExplanationsUsed: { increment: 1 } },
  });
}

async function ensureStripeCustomer(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, stripeCustomerId: true },
  });
  if (!user) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }

  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  const stripe = getStripe();
  const customer = await stripe.customers.create({
    email: user.email,
    metadata: { userId: user.id },
  });

  await prisma.user.update({
    where: { id: userId },
    data: { stripeCustomerId: customer.id },
  });

  return customer.id;
}

export async function createCheckoutSession(userId: string) {
  if (!isStripeConfigured() || !env.STRIPE_PRICE_ID) {
    throw new AppError(503, 'Payments are not configured', 'STRIPE_NOT_CONFIGURED');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { billingPlan: true, billingExempt: true, email: true },
  });
  if (!user) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }
  if (user.billingExempt) {
    throw new AppError(
      400,
      'This account is billing-exempt and does not require payment',
      'BILLING_EXEMPT',
    );
  }
  if (user.billingPlan === 'PAID') {
    throw new AppError(400, 'Account is already on the paid plan', 'ALREADY_PAID');
  }

  const customerId = await ensureStripeCustomer(userId);
  const stripe = getStripe();

  const successUrl =
    env.STRIPE_SUCCESS_URL ??
    `${env.PUBLIC_BASE_URL}/billing/success?session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl =
    env.STRIPE_CANCEL_URL ?? `${env.PUBLIC_BASE_URL}/billing/cancel`;

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: {
      userId,
      product: 'carstatix_paid_plan',
    },
  });

  await prisma.payment.create({
    data: {
      userId,
      stripeCheckoutSessionId: session.id,
      amountCents: session.amount_total ?? 0,
      currency: session.currency ?? 'usd',
      status: 'PENDING',
      description: 'CarStatix Paid Plan',
    },
  });

  if (!session.url) {
    throw new AppError(502, 'Stripe did not return a checkout URL', 'STRIPE_ERROR');
  }

  return {
    checkoutUrl: session.url,
    sessionId: session.id,
  };
}

export async function listPaymentHistory(userId: string) {
  const payments = await prisma.payment.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      amountCents: true,
      currency: true,
      status: true,
      description: true,
      createdAt: true,
      stripeCheckoutSessionId: true,
    },
  });

  return payments.map((payment) => ({
    id: payment.id,
    amountCents: payment.amountCents,
    currency: payment.currency,
    status: payment.status,
    description: payment.description,
    createdAt: payment.createdAt.toISOString(),
    sessionId: payment.stripeCheckoutSessionId,
  }));
}

export async function markUserPaidFromCheckoutSession(
  session: Stripe.Checkout.Session,
): Promise<void> {
  const userId =
    session.metadata?.userId ??
    session.client_reference_id ??
    null;

  if (!userId) {
    return;
  }

  const amountCents = session.amount_total ?? 0;
  const currency = session.currency ?? 'usd';
  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        billingPlan: 'PAID',
        paidAt: new Date(),
        stripeCustomerId:
          typeof session.customer === 'string'
            ? session.customer
            : session.customer?.id,
      },
    });

    const existing = await tx.payment.findUnique({
      where: { stripeCheckoutSessionId: session.id },
    });

    if (existing) {
      await tx.payment.update({
        where: { id: existing.id },
        data: {
          status: 'SUCCEEDED',
          amountCents,
          currency,
          stripePaymentIntentId: paymentIntentId,
          description: existing.description ?? 'CarStatix Paid Plan',
        },
      });
    } else {
      await tx.payment.create({
        data: {
          userId,
          stripeCheckoutSessionId: session.id,
          stripePaymentIntentId: paymentIntentId,
          amountCents,
          currency,
          status: 'SUCCEEDED',
          description: 'CarStatix Paid Plan',
        },
      });
    }
  });
}

export async function handleStripeWebhook(
  rawBody: Buffer,
  signature: string | undefined,
): Promise<{ received: true }> {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    throw new AppError(503, 'Stripe webhook is not configured', 'STRIPE_NOT_CONFIGURED');
  }
  if (!signature) {
    throw new AppError(400, 'Missing Stripe signature', 'STRIPE_SIGNATURE_MISSING');
  }

  const stripe = getStripe();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    throw new AppError(400, 'Invalid Stripe signature', 'STRIPE_SIGNATURE_INVALID');
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status === 'paid' || session.status === 'complete') {
      await markUserPaidFromCheckoutSession(session);
    }
  }

  if (
    event.type === 'checkout.session.expired' ||
    event.type === 'checkout.session.async_payment_failed'
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    await prisma.payment.updateMany({
      where: { stripeCheckoutSessionId: session.id },
      data: {
        status: event.type === 'checkout.session.expired' ? 'CANCELED' : 'FAILED',
      },
    });
  }

  return { received: true };
}
