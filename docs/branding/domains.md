# School addresses: subdomains, custom domains, central sign-in

## Subdomain

- Each school can reserve a slug (3–40 lower-case letters, digits or hyphens). Reserved words (`www`,
  `api`, `admin`, `login`, `app`, …) are refused (`RESERVED_SLUGS` in `brandingInput.js`).
- The school is then served at `https://<slug>.<BRAND_BASE_DOMAIN>`.
- **Without `BRAND_BASE_DOMAIN` set on the server, subdomains do not work.** The slug can still be
  reserved; the page says so.
- A wildcard DNS record `*.<BRAND_BASE_DOMAIN>` pointing at the web host, and the wildcard domain added to
  the Vercel project, are needed. Neither is configured yet.

## Custom domain

One per school, e.g. `portal.yourschool.edu.so`:

1. **Add** it on the Branding → Domains tab. EduTrack shows two DNS records: a CNAME to
   `CUSTOM_DOMAIN_CNAME_TARGET` (default `cname.vercel-dns.com`), or an A record for an apex domain, plus a
   TXT record that proves ownership.
2. **Verify**: the server looks the records up. A domain used by another school, or one of EduTrack's own
   domains, is refused.
3. **Activate**: the server adds the domain to the Vercel project through the Vercel API. HTTPS is issued
   by Vercel once DNS has spread.

With `VERCEL_API_TOKEN` and `VERCEL_WEB_PROJECT_ID` (and `VERCEL_TEAM_ID` for a team project) the server
adds the domain to Vercel itself. **Without them (the current setup) the domain is added by hand:**

1. In Vercel: the web project → Settings → Domains → Add `tigaad.example.com`. Create the DNS record Vercel
   asks for (its project-specific CNAME such as `31bfa55ed9220195.vercel-dns-017.com`; the DNS check
   accepts it as well as `cname.vercel-dns.com`; at Cloudflare set it to DNS only, not proxied) and wait until Vercel shows it as valid.
2. In EduTrack: Verify DNS records, then **Activate**. The server checks that
   `https://<domain>/api/health` answers as EduTrack (the web app proxies `/api` here); otherwise
   409 `DOMAIN_NOT_SERVED` and nothing changes.

Removing a domain stops it at once and keeps the record in the history. A domain added by hand is removed
from Vercel by hand too.

## Allowed origins

`sameOrigin` accepts the web app's own origin, each school's subdomain and its active custom domain
(`isAllowedOrigin`, cached for 60 seconds).

## Central sign-in and the hand-off

People can sign in at the central address or at their school's address. When the account's school has its
own address (`homeOrigin`), the central sign-in moves them there without a second sign-in:

1. The central app asks `POST /api/auth/handoff` for a one-time code.
2. It opens `https://<school address>/auth/continue#code` (a fragment, so the code is never sent in a
   URL query or a log).
3. The school address exchanges it: `POST /api/auth/handoff/exchange`.

The code lasts 60 seconds, is stored hashed, and works once. After any sign-in the app compares the
account's `homeOrigin` with the address in use and moves the person to their own school's address.

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `BRAND_BASE_DOMAIN` | base domain for school subdomains | none: subdomains off |
| `CUSTOM_DOMAIN_CNAME_TARGET` | CNAME target shown for custom domains | `cname.vercel-dns.com` |
| `VERCEL_API_TOKEN` | activates custom domains | none: activation off |
| `VERCEL_WEB_PROJECT_ID` | the web project domains are added to | none |
| `VERCEL_TEAM_ID` | team scope, when the project belongs to a team | none |
| `VERCEL_API_URL` | Vercel API | `https://api.vercel.com` |

## API (Super Admin, under `/api/platform/schools/:schoolId`)

`GET /domains` · `PUT /slug` · `POST /domains` · `POST /domains/:domainId/verify` ·
`POST /domains/:domainId/activate` · `DELETE /domains/:domainId`. Public: `GET /api/branding?host=`.
