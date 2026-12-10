import { apiRequest } from '../lib/api.js';

/*
 * Notifications on this device (Web Push) from the web app: asks the browser for permission only
 * after the user chooses to turn them on, subscribes with the server's public VAPID key and registers
 * the subscription for this signed-in session (the server takes the user and school from the session).
 * Turning off removes it on the server and in the browser. Sign-out also unsubscribes the browser;
 * the server removes the subscription with the session itself.
 */

/** The VAPID public key (base64url) as the bytes PushManager.subscribe needs. */
export function keyBytes(base64url) {
  const padded = `${base64url}${'='.repeat((4 - (base64url.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = globalThis.atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Whether this browser can receive web push at all (and, on iOS, only as the installed app). */
export function pushSupported(win = globalThis.window) {
  return Boolean(win && 'serviceWorker' in win.navigator && 'PushManager' in win && 'Notification' in win);
}

const registration = async () => (globalThis.navigator?.serviceWorker ? globalThis.navigator.serviceWorker.getRegistration('/') : null);

/** { available (server configured), supported, permission, subscribed (this session, server-side) }. */
export async function pushStatus() {
  const server = await apiRequest('/notifications/web-push');
  const supported = pushSupported();
  return { available: server.available, publicKey: server.publicKey, subscribed: server.subscribed, supported, permission: supported ? globalThis.Notification.permission : 'unsupported' };
}

/** Turns notifications on for this device → 'subscribed' | 'denied' | 'unsupported' | 'no-worker'. */
export async function enablePush(publicKey) {
  if (!pushSupported()) return 'unsupported';
  const permission = await globalThis.Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const reg = await registration();
  if (!reg) return 'no-worker';
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await apiRequest('/notifications/web-push', { method: 'POST', body: sub.toJSON() });
  return 'subscribed';
}

/** Turns notifications off for this device: removed on the server first, then in the browser. */
export async function disablePush() {
  await apiRequest('/notifications/web-push', { method: 'DELETE' });
  await unsubscribeBrowser();
}

/**
 * After signing in: a subscription this browser still holds that is not this session's (an earlier
 * account that never signed out here) is ended, so this browser never shows another account's alerts.
 */
export async function reconcilePush() {
  try {
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const server = await apiRequest('/notifications/web-push');
    if (!server.subscribed) await sub.unsubscribe();
  } catch {
    // Offline or no worker: checked again at the next sign-in.
  }
}

/** Ends the browser's subscription (sign-out): no server call needed, the session's removal deletes it there. */
export async function unsubscribeBrowser() {
  try {
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {
    // Nothing to do: the server no longer sends to it once the session has ended.
  }
}
