import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import { getR2Client, requireR2Config } from '../config/r2.js';
import { AppError } from '../lib/errors.js';

export type R2SignedUpload = {
  uploadUrl: string;
  method: 'PUT';
  expiresIn: number;
  headers: Record<string, string>;
};

export function buildR2PublicUrl(storageKey: string): string {
  const { publicBaseUrl } = requireR2Config();
  const key = storageKey.replace(/^\/+/, '');
  return `${publicBaseUrl}/${key}`;
}

export async function createR2SignedUpload(params: {
  storageKey: string;
  contentType: string;
  fileSize: number;
}): Promise<R2SignedUpload> {
  const cfg = requireR2Config();
  const client = getR2Client();
  const expiresIn = 10 * 60;

  const command = new PutObjectCommand({
    Bucket: cfg.bucket,
    Key: params.storageKey,
    ContentType: params.contentType,
    ContentLength: params.fileSize,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn });

  return {
    uploadUrl,
    method: 'PUT',
    expiresIn,
    headers: {
      'Content-Type': params.contentType,
    },
  };
}

/** True when URL is under our public R2 base and contains the storage key. */
export function isAllowedR2Url(url: string, storageKey: string): boolean {
  try {
    const { publicBaseUrl } = requireR2Config();
    const expected = new URL(buildR2PublicUrl(storageKey));
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

    const base = new URL(publicBaseUrl);
    if (parsed.hostname.toLowerCase() !== base.hostname.toLowerCase()) {
      return false;
    }

    const expectedPath = expected.pathname.replace(/\/+$/, '');
    const actualPath = parsed.pathname.replace(/\/+$/, '');
    return actualPath === expectedPath;
  } catch {
    return false;
  }
}

export async function assertR2AssetExists(storageKey: string): Promise<string> {
  const cfg = requireR2Config();
  const client = getR2Client();

  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucket,
        Key: storageKey,
      }),
    );
    return buildR2PublicUrl(storageKey);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      400,
      'Uploaded file not found in R2. Complete the upload before confirming.',
      'UPLOAD_NOT_FOUND',
    );
  }
}

export async function deleteR2Asset(storageKey: string): Promise<void> {
  const cfg = requireR2Config();
  const client = getR2Client();
  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucket,
        Key: storageKey,
      }),
    );
  } catch {
    // Asset may never have been uploaded; ignore.
  }
}
