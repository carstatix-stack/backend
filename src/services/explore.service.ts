import type { Prisma } from '@prisma/client';

import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import type { ExploreQuery } from '../schemas/explore.schema.js';

type MediaCover = {
  type: string;
  category: string;
  url: string | null;
};

type ReportCardSource = {
  publicSlug: string | null;
  publishedAt: Date | null;
  vehicle: {
    make: string | null;
    model: string | null;
    year: number | null;
    vin: string;
  };
  listing: {
    inspector: string | null;
    location: string | null;
  } | null;
  media?: MediaCover[];
};

const COVER_CATEGORY_PRIORITY = [
  'insp_lights',
  'insp_brakes',
  'insp_tires',
  'insp_steering_suspension',
  'front_exterior',
];

/**
 * Prefer the first (oldest) photo in each category so Explore matches the
 * public report hero, which loads media ascending by createdAt.
 */
function resolveCoverImageUrl(report: ReportCardSource): string | null {
  const photos = (report.media ?? []).filter(
    (m) => m.type === 'PHOTO' && typeof m.url === 'string' && m.url.trim(),
  );
  if (!photos.length) return null;

  for (const category of COVER_CATEGORY_PRIORITY) {
    const match = photos.find(
      (m) => m.category.toLowerCase() === category.toLowerCase(),
    );
    if (match?.url) return match.url.trim();
  }
  return photos[0]!.url!.trim();
}

export function toPublicReportCard(report: ReportCardSource) {
  return {
    slug: report.publicSlug!,
    publicUrl: `${env.PUBLIC_BASE_URL}/r/${report.publicSlug}`,
    publishedAt: report.publishedAt,
    coverImageUrl: resolveCoverImageUrl(report),
    vehicle: {
      make: report.vehicle.make,
      model: report.vehicle.model,
      year: report.vehicle.year,
      vin: report.vehicle.vin.trim().toUpperCase(),
    },
    listing: report.listing
      ? {
          inspector: report.listing.inspector,
          location: report.listing.location,
        }
      : null,
  };
}

const cardInclude = {
  vehicle: true,
  listing: true,
  media: {
    where: { type: 'PHOTO' as const, url: { not: null } },
    // Oldest-first so the first insp_lights shot matches the public report cover.
    orderBy: { createdAt: 'asc' as const },
    select: { type: true, category: true, url: true },
  },
} as const;

export async function listExploreFeed(query: ExploreQuery) {
  const where: Prisma.ReportWhereInput = {
    status: 'PUBLISHED',
    publicSlug: { not: null },
  };

  if (query.q) {
    const term = query.q;
    where.OR = [
      { vehicle: { make: { contains: term, mode: 'insensitive' } } },
      { vehicle: { model: { contains: term, mode: 'insensitive' } } },
      { vehicle: { vin: { contains: term.toUpperCase() } } },
    ];
  }

  if (query.location) {
    where.listing = {
      location: { contains: query.location, mode: 'insensitive' },
    };
  }

  if (query.cursor) {
    where.publishedAt = { lt: new Date(query.cursor) };
  }

  const reports = await prisma.report.findMany({
    where,
    include: cardInclude,
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
    take: query.limit,
  });

  const items = reports.map(toPublicReportCard);
  const nextCursor =
    reports.length === query.limit && reports[reports.length - 1]?.publishedAt
      ? reports[reports.length - 1]!.publishedAt!.toISOString()
      : null;

  const [verifiedInventory, withLocation] = await Promise.all([
    prisma.report.count({
      where: { status: 'PUBLISHED', publicSlug: { not: null } },
    }),
    query.location
      ? prisma.report.count({
          where: {
            status: 'PUBLISHED',
            publicSlug: { not: null },
            listing: {
              location: { contains: query.location, mode: 'insensitive' },
            },
          },
        })
      : Promise.resolve(null),
  ]);

  return {
    items,
    nextCursor,
    stats: {
      verifiedInventory,
      localMatches: withLocation,
    },
  };
}

export async function listSavedReports(userId: string) {
  const saved = await prisma.savedReport.findMany({
    where: {
      userId,
      report: { status: 'PUBLISHED', publicSlug: { not: null } },
    },
    include: {
      report: { include: cardInclude },
    },
    orderBy: { createdAt: 'desc' },
  });

  return saved.map((row) => ({
    ...toPublicReportCard(row.report),
    savedAt: row.createdAt,
  }));
}

export async function saveReportBySlug(userId: string, slug: string) {
  const report = await prisma.report.findFirst({
    where: { publicSlug: slug, status: 'PUBLISHED' },
    select: { id: true, publicSlug: true },
  });

  if (!report) {
    throw new AppError(404, 'Report not found', 'REPORT_NOT_FOUND');
  }

  const existing = await prisma.savedReport.findUnique({
    where: {
      userId_reportId: { userId, reportId: report.id },
    },
  });

  if (existing) {
    return { saved: true, created: false, slug: report.publicSlug };
  }

  await prisma.savedReport.create({
    data: { userId, reportId: report.id },
  });

  return { saved: true, created: true, slug: report.publicSlug };
}

export async function unsaveReportBySlug(userId: string, slug: string) {
  const report = await prisma.report.findFirst({
    where: { publicSlug: slug, status: 'PUBLISHED' },
    select: { id: true },
  });

  if (!report) {
    throw new AppError(404, 'Report not found', 'REPORT_NOT_FOUND');
  }

  await prisma.savedReport.deleteMany({
    where: { userId, reportId: report.id },
  });

  return { saved: false };
}

export async function isReportSaved(userId: string, slug: string) {
  const report = await prisma.report.findFirst({
    where: { publicSlug: slug, status: 'PUBLISHED' },
    select: { id: true },
  });
  if (!report) return false;

  const row = await prisma.savedReport.findUnique({
    where: {
      userId_reportId: { userId, reportId: report.id },
    },
  });
  return Boolean(row);
}
