import webpush from 'web-push';
import { badRequest } from '../../common/httpError.js';
import { env } from '../../config/env.js';
import { getPrisma } from '../../config/prisma.js';
import { DEFAULT_LANGUAGE } from './notificationTypes.js';
import { PUSH_TEXTS } from './templates.js';

/*
 * Web Push for the installable web app (PWA): the browser's push service (Chrome/FCM, Firefox,
 * Safari/APNs, Edge/WNS) receives an encrypted message signed with the server's VAPID key
 * (`web-push`). It is one more channel of the existing queue (push.js → sendPendingPush): the same
 * PushMessage rows, retries, deliveries and generic texts (N21) as the Staff app's Expo push.
 *
 * Subscriptions belong to one signed-in session (WebPushSubscription.sessionId): they end with the
 * session (sign-out, expiry, suspension, password reset delete the session), and a browser
 * subscription that another account registers moves to that account. The user and school always
 * come from the session; a subscription never names them.
 *
 * Content (N21): a generic text only. The payload holds the reader's generic title and body, the
 * page to open (/notifications) and an opaque reference; the app reloads the notification with the
 * user's own session when it is opened, so the server checks access again.
 */

/** Whether web push is configured (VAPID keys and subject) — the web app offers it only then. */
export const webPushConfigured = () => env.webPush.configured;

const MAX = { endpoint: 1000, key: 200 };
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/**
 * A browser PushSubscription as the web app sends it: { endpoint, keys: { p256dh, auth } }
 * (PushSubscription.toJSON()). The endpoint must be an https URL; nothing else is accepted.
 */
export function readWebSubscription(body) {
  const keys = body && typeof body === 'object' ? Object.keys(body) : [];
  if (keys.some((k) => !['endpoint', 'keys', 'expirationTime'].includes(k))) throw badRequest('Send only the browser subscription.');
  const errors = {};
  let url = null;
  try {
    url = typeof body.endpoint === 'string' && body.endpoint.length <= MAX.endpoint ? new URL(body.endpoint) : null;
  } catch {
    url = null;
  }
  if (!url || url.protocol !== 'https:') errors.endpoint = 'This is not a push subscription.';
  const p256dh = body?.keys?.p256dh;
  const auth = body?.keys?.auth;
  if (typeof p256dh !== 'string' || !B64URL.test(p256dh) || p256dh.length > MAX.key) errors.keys = 'This is not a push subscription.';
  if (typeof auth !== 'string' || !B64URL.test(auth) || auth.length > MAX.key) errors.keys = 'This is not a push subscription.';
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);
  return { endpoint: url.href, p256dh, auth };
}

/**
 * Saves this session's browser subscription (replacing the session's earlier one, and taking the
 * endpoint over from another session — the browser now belongs to this account). → { subscribed: true }.
 */
export async function registerWebSubscription({ userId, sessionId, schoolId, userAgent }, sub) {
  const prisma = getPrisma();
  const save = () =>
    prisma.$transaction([
      prisma.webPushSubscription.deleteMany({ where: { endpoint: sub.endpoint, NOT: { sessionId } } }),
      prisma.webPushSubscription.upsert({
        where: { sessionId },
        create: { userId, sessionId, schoolId, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, userAgent: userAgent?.slice(0, 300) ?? null },
        update: { userId, schoolId, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, userAgent: userAgent?.slice(0, 300) ?? null, lastUsedAt: new Date() },
      }),
    ]);
  for (let attempt = 1; ; attempt += 1) {
    try {
      await save();
      return { subscribed: true };
    } catch (error) {
      if (error?.code !== 'P2002' || attempt === 3) throw error;
    }
  }
}

/** Whether this session has a browser subscription (and since when). */
export async function currentWebSubscription({ sessionId }) {
  const sub = await getPrisma().webPushSubscription.findUnique({ where: { sessionId }, select: { createdAt: true, lastUsedAt: true } });
  return { subscribed: Boolean(sub), since: sub?.createdAt.toISOString() ?? null };
}

/** Removes this session's browser subscription → { removed: number } (0: there was none). */
export async function removeWebSubscription({ sessionId }) {
  const { count } = await getPrisma().webPushSubscription.deleteMany({ where: { sessionId } });
  return { removed: count };
}

/** The generic text of a web push for a category (N21): never a name, amount, result or record. */
export function webPushPayload(category, sourceKey, language = DEFAULT_LANGUAGE) {
  const texts = PUSH_TEXTS[language] ?? PUSH_TEXTS[DEFAULT_LANGUAGE];
  const [source, id] = String(sourceKey ?? '').split(':');
  const body = category === 'EXAMINATION' ? texts.examination : ['ATTENDANCE', 'MISSING_CHECK_OUT', 'DIGEST', 'STUDENT_ATTENDANCE'].includes(category) ? texts.attendance : texts.announcement;
  // Opens the notification in the app (?item=source:id), which loads it with the user's own session.
  return { title: texts.title, body, url: source && id ? `/notifications?item=${source}:${id}` : '/notifications', tag: source && id ? `${source}:${id}` : 'edutrack', source: source || null, id: id || null };
}

/**
 * Sends one web push → { ok: true } or { ok: false, kind, code, message }. kind: `device` (404/410:
 * the subscription is gone; remove it), `transient` (network, 429, 5xx: retry later) or `permanent`.
 */
export async function sendWebPush(subscription, payload) {
  const { publicKey, privateKey, subject } = env.webPush;
  try {
    await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify(payload), {
      vapidDetails: { subject, publicKey, privateKey },
      TTL: 24 * 60 * 60,
      urgency: 'high',
      timeout: 15_000,
    });
    return { ok: true };
  } catch (error) {
    const status = error?.statusCode;
    const message = String(error?.body || error?.message || '').slice(0, 300);
    if (status === 404 || status === 410) return { ok: false, kind: 'device', code: `HTTP_${status}`, message };
    if (!status || status === 429 || status >= 500) return { ok: false, kind: 'transient', code: status ? `HTTP_${status}` : 'NETWORK', message };
    return { ok: false, kind: 'permanent', code: `HTTP_${status}`, message };
  }
}
