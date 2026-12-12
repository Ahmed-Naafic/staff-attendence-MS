-- The Android staff app's download link, offered in the web app's "Install app" choices (null: not offered).
ALTER TABLE "PlatformSettings" ADD COLUMN "androidAppUrl" TEXT;
