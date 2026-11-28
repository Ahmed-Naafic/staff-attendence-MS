-- Platform logo and favicon (Super Admin: Platform Settings -> General -> Platform Logo).
-- Nullable columns only: existing rows keep working, nothing is rewritten.
ALTER TABLE "PlatformSettings" ADD COLUMN "logo" TEXT,
ADD COLUMN "favicon" TEXT;
