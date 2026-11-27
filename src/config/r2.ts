import { S3Client } from '@aws-sdk/client-s3';

import { env, isR2Configured } from './env.js';

export type R2RuntimeConfig = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBaseUrl: string;
  folder: string;
  maxPhotoBytes: number;
  maxVideoBytes: number;
};

let client: S3Client | null = null;

export function requireR2Config(): R2RuntimeConfig {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 is not configured');
  }

  return {
    accountId: env.R2_ACCOUNT_ID!.trim(),
    accessKeyId: env.R2_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!.trim(),
    bucket: env.R2_BUCKET!.trim(),
    publicBaseUrl: env.R2_PUBLIC_BASE_URL!.trim().replace(/\/$/, ''),
    folder: (env.R2_FOLDER || 'carstatix').replace(/^\/+|\/+$/g, ''),
    maxPhotoBytes: env.R2_MAX_PHOTO_BYTES,
    maxVideoBytes: env.R2_MAX_VIDEO_BYTES,
  };
}

export function getR2Client(): S3Client {
  const cfg = requireR2Config();
  if (!client) {
    client = new S3Client({
      region: 'auto',
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return client;
}
