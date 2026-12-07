import bcrypt from 'bcrypt';
import type { FastifyInstance } from 'fastify';

import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import type {
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from '../schemas/auth.schema.js';

const SALT_ROUNDS = 12;

type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  role: string;
};

async function signSession(app: FastifyInstance, user: AuthUser) {
  const token = await app.jwt.sign({
    sub: user.id,
    email: user.email,
    role: user.role,
  });

  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
  };
}

export async function registerUser(app: FastifyInstance, input: RegisterInput) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email.toLowerCase() },
  });

  if (existing) {
    throw new AppError(409, 'Email already registered', 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      email: input.email.toLowerCase(),
      passwordHash,
      name: input.name,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
    },
  });

  return signSession(app, user);
}

export async function loginUser(app: FastifyInstance, input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email.toLowerCase() },
  });

  if (!user) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  return signSession(app, {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  });
}

export async function getUserById(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      phone: true,
      role: true,
      billingPlan: true,
      aiExplanationsUsed: true,
      paidAt: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }

  const { getBillingStatus } = await import('./billing.service.js');
  const billing = await getBillingStatus(userId);

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    role: user.role,
    billingPlan: user.billingPlan,
    paidAt: user.paidAt,
    createdAt: user.createdAt,
    billing,
  };
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput,
) {
  const data: { name?: string | null; phone?: string | null } = {};

  if (input.name !== undefined) {
    data.name = input.name.trim();
  }
  if (input.phone !== undefined) {
    const phone = input.phone.trim();
    data.phone = phone.length > 0 ? phone : null;
  }

  if (Object.keys(data).length === 0) {
    throw new AppError(400, 'No profile fields to update', 'EMPTY_UPDATE');
  }

  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
  }

  await prisma.user.update({
    where: { id: userId },
    data,
  });

  return getUserById(userId);
}
