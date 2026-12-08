-- Drop stored QR data URLs; QR codes are generated on demand from publicSlug.
ALTER TABLE "reports" DROP COLUMN IF EXISTS "qr_image_url";
