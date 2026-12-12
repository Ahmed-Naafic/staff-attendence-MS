import express from 'express';
import { authRouter } from './features/auth/auth.routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { sameOrigin } from './middleware/sameOrigin.js';
import { env } from './config/env.js';
import { getBrandingImage, getPublicBranding } from './features/platform-settings/settings.service.js';
import { assertHost, publicBrandingForHost, servePublishedAsset } from './features/school-branding/branding.routes.js';
import { serveManifest } from './features/school-branding/pwaManifest.js';
import { serveDeviceBranding, serveDeviceToken } from './features/school-branding/deviceSchool.js';
import { requireAuth } from './middleware/requireAuth.js';
import { platformRouter } from './platform/platform.routes.js';
import { attendanceRouter } from './attendance/attendance.routes.js';
import { teacherRouter } from './teacher/teacher.routes.js';
import { devicesRouter } from './features/devices/devices.routes.js';
import { managerRouter } from './manager/manager.routes.js';
import { ownerRouter } from './owner/owner.routes.js';
import { accountantRouter } from './accountant/accountant.routes.js';
import { notificationJobHandler, notificationsRouter } from './features/notifications/notifications.routes.js';
import { checkStorageConfig, validateStorageConfigAtStartup } from './common/storage/storageConfig.js';

// File storage (Supabase): configuration problems are logged once, without secrets; with
// STORAGE_REQUIRED=true a missing or invalid configuration stops the server here.
validateStorageConfigAtStartup();

const app = express();

app.disable('x-powered-by');
// On Vercel the request arrives through Vercel's proxy, which sets X-Forwarded-For to the client's
// address. Trust that one hop so req.ip (sign-in rate limiting, audit IP) is the client, not the
// proxy. Elsewhere (local development) the header is ignored, so it cannot be spoofed.
if (env.onVercel) app.set('trust proxy', 1);
const smallJson = express.json({ limit: '10kb' });
// Student attendance marks for a whole class (up to 300 students) need more room than other requests.
const marksJson = express.json({ limit: '64kb' });
const MARKS_PATH = /^\/api\/(teacher\/lessons\/marks|teacher\/class-attendance\/sessions\/[^/]+\/marks|manager\/student-attendance\/sessions\/[^/]+\/marks)$/;
// Logos arrive as base64 data URLs: the platform logo and favicon (at most 300 KB of image, about
// 400 KB as text) and the receipt and invoice design with its school logo (at most 300,000 characters;
// only the School Owner saves it).
const imageJson = express.json({ limit: '512kb' });
const IMAGE_PATH = /^\/api\/(platform\/settings\/branding\/(logo|favicon)|owner\/fees\/branding)$/;
app.use((req, res, next) => (IMAGE_PATH.test(req.path) ? imageJson : MARKS_PATH.test(req.path) ? marksJson : smallJson)(req, res, next));
// Responses carry private data: never cache them in shared caches.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api', sameOrigin);

// Public: whether file storage is configured (yes/no only; never which variable is wrong or any
// value). The bucket is checked on first use, so configured=true does not prove uploads work.
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', storage: { configured: checkStorageConfig(env).configured } });
});

// Public (no sign-in): the platform name and logo/favicon links for the sign-in page and the app shell,
// and — for ?host= — the public display branding of the school owning that host (docs/branding/).
// Display only: a host never grants access to anything. No other setting.
app.get('/api/branding', async (req, res) => {
  assertHost(req.query.host);
  const [platform, school] = await Promise.all([getPublicBranding(), publicBrandingForHost(req.query.host)]);
  res.json({ ...platform, school });
});
// Public (no sign-in): the platform logo and favicon images. A versioned link (?v=, from
// /api/branding) never changes content, so browsers may keep it; an unversioned one is rechecked.
for (const kind of ['logo', 'favicon']) {
  app.get(`/api/branding/${kind}`, async (req, res) => {
    const image = await getBrandingImage(kind);
    if (!image) return res.status(404).json({ error: 'No image is set.', code: 'NOT_FOUND' });
    res.set({
      'Content-Type': image.type,
      'Cache-Control': req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    });
    res.send(image.bytes);
  });
}
// Published branding images (content-addressed; long-lived public cache).
app.get('/api/branding/assets/:assetId/:file', servePublishedAsset);
// Public: the installable web app's manifest for the address it is requested on (EduTrack's or a school's).
app.get('/api/pwa/manifest.webmanifest', serveManifest);
// The installed app's school on a device used at the central address: a server-signed token (signed in)
// and that school's public display branding for it (public; display only).
app.get('/api/pwa/device-token', requireAuth, serveDeviceToken);
app.get('/api/pwa/device-branding', serveDeviceBranding);

app.use('/api/auth', authRouter);
app.use('/api/platform', platformRouter);
app.use('/api/owner', ownerRouter);
app.use('/api/manager', managerRouter);
app.use('/api/accountant', accountantRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/teacher', teacherRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/devices', devicesRouter);
// Scheduled notification job (Vercel Cron or another scheduler; Bearer CRON_SECRET).
app.get('/api/internal/jobs/notifications', notificationJobHandler);
app.post('/api/internal/jobs/notifications', notificationJobHandler);

app.use(notFound);
app.use(errorHandler);

export default app;
