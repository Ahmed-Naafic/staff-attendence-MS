# Installable web app (PWA)

The EduTrack web app (`apps/web`) can be installed from the browser on computers and phones. Installing
adds an icon and a standalone window; it never grants access. Every request is still authorised by the
signed-in session and the role and school/branch rules on the server. The Expo Staff app (`apps/mobile`)
is separate and unchanged.

## Who can install

Every signed-in user: Super Admin, School Owner, Manager, Accountant and staff. Staff (teachers) can
install it too, but their workspace stays in the Staff app (the web app shows them the same "Staff use the
EduTrack mobile app" page, now with an Install button).

The **Install app** action is in the user menu of every signed-in account of every school (and on the staff
page). It opens two choices: the **Web app** (below) and the **Phone app** — "Naafic APP" for Android,
downloaded from the link the Super Admin sets in Platform Settings → General → Android app link (not
offered while the link is empty). The web app uses the browser's own install dialog where the browser
offers one (Chrome, Edge, Android browsers), and otherwise shows short steps:

| Browser | How |
|---|---|
| Chrome, Edge (computer and Android) | The browser's dialog; or the browser menu → Install app |
| Safari on iPhone / iPad | Share → Add to Home Screen |
| Safari on a Mac (Sonoma or later) | File → Add to Dock |
| Firefox on a computer | No installation (the dialog says so) |

There is no automatic install banner: the browser's own mini-banner is suppressed and the action is
offered only in the menu.

## One branded app per school address

The manifest is generated for the address it is requested on: `GET /api/pwa/manifest.webmanifest`
(`backend/src/features/school-branding/pwaManifest.js`).

| Address | Branding status | Installs as |
|---|---|---|
| Central portal, signed in with a school account (Owner, Manager, Accountant, staff) | that school's | As for the school's own address below |
| Central portal signed out or as Super Admin, or an address that is not a school's | — | EduTrack (the platform name from Platform Settings) with EduTrack's icons |
| A school's subdomain or ACTIVE custom domain | `ACTIVE` | The school: display name and short name (reader's language: Accept-Language, then English), tagline as description, primary colour as theme colour, its published **App icon** (1024 × 1024 PNG) |
| A school's address | `DEFAULT` or `DISABLED` | EduTrack |

- At the central portal the manifest is requested with the session cookie (`crossorigin="use-credentials"`), so it can name the signed-in account's school (`schoolIdOf`, server-side). The page re-reads the manifest when the shown school changes (the link gets a `?v=` cache key, which the server ignores). Install after signing in; on a shared device the installed app keeps the name of the account it was installed from.
- On a school's own address, the school comes only from the address: the request's `Referer` (the manifest is requested by the page
  itself), then the proxy's `X-Forwarded-Host`, then `Host` — resolved by the existing `resolveHost`
  (the same rule as public branding and allowed origins). A query parameter or a school id sent by the
  client is never used. Whatever the headers say, the answer is only that address's public display
  branding.
- The manifest is `no-store` and varies by host: it is never shared between addresses.
- Icons come only from published, public, content-addressed branding images
  (`/api/branding/assets/:id/:sha.png`). The App icon was added to the images served there (only the
  ACTIVE version's; drafts, history, the PDF logo and disabled brandings stay unavailable). Private
  storage objects are never linked.
- Icon order: the school's published App icon (the icon of its mobile app); without one, its favicon when it is a square PNG of at least 144 px (browsers install only with such an icon); otherwise EduTrack's icons (never another school's).
- In the page, `BrandingProvider` also points `apple-touch-icon` at the school's App icon and sets
  `theme-color` to its primary colour.

### Installed app at the central address

A school's installed app works best from the school's own address (subdomain or custom domain), where
signed-out pages are the school's. As a safety net for apps installed from the central address:

- After a school account signs in **inside the installed app**, the server gives the device a token
  naming that school, signed by the server (`GET /api/pwa/device-token`; `deviceSchool.js`; HMAC with
  `DEVICE_SCHOOL_SECRET`, else a key derived from `DATABASE_URL`; valid for a year).
- Signed out in the installed app, the central address then shows **that school's sign-in page** (not the
  landing page), refreshed from `GET /api/pwa/device-branding?device=<token>`, and the manifest is
  requested with the token so the installed app keeps the school's name and icon.
- **Not your school? Use the … sign-in** forgets it on the device. A Super Admin (or an account whose
  school branding is off) signing in on the device also clears it; another school's account replaces it.
- The token only selects public display branding; an altered token or a plain school id is ignored. The
  address and the signed-in account always come first. A normal browser tab is unchanged (EduTrack's
  landing page when signed out).

**Branding changes**: a new manifest is served at once, but browsers refresh an installed app's name and
icon on their own schedule (Chrome checks the manifest periodically and may ask the user to confirm an
icon change; iOS keeps the home-screen icon chosen when it was added — re-adding updates it). The app's
colours inside the window follow the published branding immediately.

### EduTrack icons

`apps/web/public/icons/` holds EduTrack's icons, resized from the approved EduTrack app icon of the Staff
app (`apps/mobile/assets/icon.png`, 1024 × 1024; the mobile file was only read): `icon-192.png`,
`icon-512.png`, `maskable-512.png` (the artwork is full-bleed with the mark inside the maskable safe zone),
`apple-touch-icon.png` (180), `favicon-32.png`, `favicon-48.png`. No new logo was made.

## Service worker and offline

The worker is built from `apps/web/src/pwa/swRules.js` (the rules, unit-tested) and `src/pwa/sw.js` (the
runtime) by `src/pwa/serviceWorkerPlugin.js` into `dist/sw.js` on `vite build`. It is registered in
production builds only (`src/pwa/pwaState.js`), with scope `/`.

**Strict allowlist.** The worker serves from its cache only the files of its own build that it precached:
the entry JavaScript and CSS (the app shell), the icons and the offline page. Everything else goes to the
network as if there were no worker:

- **`/api/*` is never intercepted** — any method, any path: no caching, no fallback. Sessions, student,
  attendance, examination and financial data, receipts and invoices, profiles and permissions never enter
  the worker's cache.
- Page navigations always go to the network. Offline, the **offline page** answers instead of any page:
  no stale school or financial information is ever shown. The sign-in hand-off (`/auth/continue#code`) is
  never replayed from a cache.
- Pages loaded later (lazy chunks) and fonts are not precached (offline the app shows the offline page,
  so they would only cost phone data at install); they load from the network and the browser's HTTP cache
  as before. Other origins, non-GET requests and URLs with query strings are never cached.

**Offline page** (`apps/web/public/offline.html`): self-contained (no network resources), in the reader's
language (Somali, English, Arabic), with the school name and button colour this browser already keeps for
the first paint (`localStorage["edutrack-branding"]`, display data only). It explains that school work needs
the internet, offers **Try again**, and reloads by itself when the connection returns. There are no
offline transactions and no offline school data in this release.

**Sign-out and account switching.** The worker holds no private data, so there is nothing to clear for
another account or school. Sign-out keeps using the existing session behaviour (the server deletes the
session); the worker never manages sessions.

## Updates

- The worker's version is a hash of every precached file's name and content: each new build is a new
  version; caches are named per version (`edutrack-static-<version>`).
- A new version installs in the background and **waits**. The app shows "A new version of EduTrack is
  ready. Save your work, then reload." with **Reload** and **Later**; nothing reloads on its own, so a form
  being filled in is never lost. **Reload** activates the new version and reloads once it controls the page.
- On activation the earlier versions' caches are deleted (other caches of the origin are left alone).
- A failed install (a file could not be downloaded) leaves the current version in place and the banner is
  not shown. If the user never reloads, the new version takes over when all EduTrack windows are closed.
- The browser checks for a new worker on every page load (`updateViaCache: 'none'`, `/sw.js` served with
  `Cache-Control: no-cache`), when the app returns to the foreground, and every hour.

## Web Push

Web Push is one more channel of the existing notification queue (`backend/src/features/notifications/`):
the same `Notification` rows, preferences, `PushMessage` queue with claims, retries and back-off, and
`PushDelivery` records as the Staff app's Expo push. Expo push is unchanged.

- **Configuration**: `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` in the
  backend environment (see `.env.example`). Without all three, web push is off and the web app does not
  offer it. Generate a pair per environment with `npx web-push generate-vapid-keys`. The private key stays
  on the server (never a `VITE_` variable); the public key is served to signed-in users.
- **Subscriptions** (`WebPushSubscription`): one per signed-in session (`sessionId` unique, deleted with the
  session: sign-out, expiry, idle timeout, suspension and password resets all delete sessions). The user
  and school come from the session; the request body may hold only the browser's `PushSubscription`
  (`endpoint` (https) and `keys`). A browser subscription that another account registers moves to that
  account. Stored: user, session, school (null for Super Admins), endpoint, keys, user agent, created and
  last-used times.
- **API** (signed in; `/api/notifications`, open to Owners, Managers, Accountants, Staff and Super Admins):
  `GET /web-push` → `{ available, publicKey, subscribed, since }`; `POST /web-push` (the subscription) →
  201; `DELETE /web-push` → `{ removed }`.
- **Queueing**: a notification queues a push for active Staff (Staff app) and for active users with a web
  subscription who have not turned push off; announcements likewise for their roles and schools.
- **Delivery**: `sendPendingPush` sends Expo messages as before and web pushes through `web-push`
  (`webPush.js`): 201 → the delivery is `ACCEPTED` (Web Push has no receipts); 404/410 → the subscription
  is removed and never used again; network errors, 429 and 5xx → the message is retried with the queue's
  back-off; other errors → failed. Subscriptions of expired sessions are never used.
- **Privacy (N21)**: the browser shows only a generic title and text ("You have a new EduTrack
  notification.", or the attendance/examination variant) in the reader's language. The payload holds that
  text, `/notifications?item=<source>:<id>` and an opaque reference — never a name, amount, result,
  payment or record. Opening it loads the notification with the user's own session; the server checks
  access again. The worker opens only paths of the app's own origin.
- **In the app**: Notifications → Preferences → **Notifications on this device** (on/off for this browser
  and sign-in; permission is asked only when the user turns it on). Sign-out ends the browser's
  subscription; the server removes it with the session. After a sign-in, a browser subscription left by an
  account that never signed out on this browser is ended, so a shared computer never shows another
  account's alerts.
- **If sign-out cannot reach the server** (offline), the browser subscription is still ended locally; the
  server stops sending when the session expires or is ended, because subscriptions of expired sessions are
  skipped and deleted with the session. The app never claims a server-side removal it did not get.

### Super Admin notifications

Super Admins now have a notification centre (bell and Notifications page) with **platform alerts only**
(category `PLATFORM`, mandatory): never a school's attendance, fees, examinations or students.

| Type | Who | When |
|---|---|---|
| `SCHOOL_REGISTERED` | The other Super Admins | A school was registered on the platform |
| `BACKUP_FAILED` | Every Super Admin | A backup or a backup deletion failed (including timeouts at Neon) |
| `RESTORE_FAILED` | Every Super Admin | A restore failed |
| `SUPER_ADMIN_PASSWORD_RESET` | Every Super Admin | A Super Admin password was reset from the command line (security alert) |

Alerts are sent after the event (they never block or undo it) and are de-duplicated per event. This
replaces decision N16 ("no Super Admin notification centre") for these platform events.

## Browser limitations

- **iOS/iPadOS**: Web Push works only for the installed home-screen app (iOS 16.4+), after the user turns
  it on inside it; there is no install dialog (Share → Add to Home Screen); storage of an unused installed
  app may be cleared by the system.
- **Safari on a Mac**: Add to Dock (macOS Sonoma+); push supported from Safari 16.
- **Firefox on a computer**: no installation; web push works in the browser tab while Firefox runs.
- **Installed app updates**: name and icon changes may take time or need confirmation (see above).
- **Chrome/Edge** offer installation only after the worker is active and the manifest is valid (both
  checked: Chrome's own installability check reports no errors on a production preview).

## Manual testing

1. Build and preview: `npm run build --workspace apps/web`, then `vite preview` with `API_PROXY_TARGET`
   pointing at a dev API started with `WEB_ORIGIN` set to the preview's address.
2. Chrome DevTools → Application: Manifest (no errors, icons), Service workers (activated, scope `/`),
   Cache storage (only `edutrack-static-…`, no `/api`).
3. Install from the user menu; open the installed window; sign in; sign out.
4. Offline: stop the server (or DevTools → Service workers → Offline) and load a page → the offline page;
   restore the connection → the page loads.
5. Update: rebuild, reload the page once → the update banner → Reload.
6. Push (with VAPID keys set): Notifications → Preferences → turn on; trigger a notification; click it;
   sign out → nothing more arrives on that browser.
7. School address: add an ACTIVE domain or subdomain for a school with ACTIVE branding and an App icon,
   open the app there and check the manifest's name, colour and icon.

## Deployment preparation (not done automatically)

1. Apply the migration `20261205090000_web_push` to production (adds `WebPushSubscription` and the
   `PLATFORM` category; no existing data changes).
2. Generate VAPID keys for production and set `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`,
   `WEB_PUSH_SUBJECT` on the backend project only. Keep the key pair stable: a new pair invalidates every
   existing browser subscription.
3. Deploy backend and web as usual. `apps/web/vercel.json` serves `/sw.js` with `no-cache` and
   `Service-Worker-Allowed: /`.
4. On a preview deployment, verify: Chrome installability (DevTools), `/sw.js` and the icons are served as
   files (not rewritten to `index.html`), the manifest names the right school on a school address (the
   `Referer`/`X-Forwarded-Host` reach the API through the web project's `/api` rewrite), and a real push
   arrives on Chrome/Android and an installed iPhone app.
