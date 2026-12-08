import QRCode from 'qrcode';

import { buildPublicReportUrl } from '../lib/slug.js';

const QR_OPTIONS = {
  width: 512,
  margin: 2,
  color: {
    dark: '#1A1A2E',
    light: '#FFFFFF',
  },
} as const;

export async function generateQrPngDataUrl(
  publicSlug: string,
  baseUrl: string,
): Promise<string> {
  const url = buildPublicReportUrl(publicSlug, baseUrl);
  return QRCode.toDataURL(url, QR_OPTIONS);
}

/** PNG bytes for the public report URL — generated on demand, not stored. */
export async function generateQrPngBuffer(
  publicSlug: string,
  baseUrl: string,
): Promise<Buffer> {
  const url = buildPublicReportUrl(publicSlug, baseUrl);
  return QRCode.toBuffer(url, {
    type: 'png',
    ...QR_OPTIONS,
  });
}
