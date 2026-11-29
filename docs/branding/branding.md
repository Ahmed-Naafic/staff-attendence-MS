# School branding

Each school can have its own name in three languages, logos, colours and font, shown in the web app,
the mobile app, sign-in pages, notifications and new receipts and invoices. Only the Super Admin manages
it (Platform → Schools → a school → Branding, `/schools/:schoolId/branding`).

## States

| Status | What people see |
|---|---|
| `DEFAULT` | EduTrack branding. Nothing has been published yet. |
| `ACTIVE` | The school's latest published version. |
| `DISABLED` | EduTrack branding. The versions are kept; enabling shows the latest published version again. |

## Draft, versions, rollback

- One draft per school. Saving sends the draft's `revision`; a save based on an older revision is refused
  (`409`, "The branding was changed since you loaded it"), so two Super Admins never overwrite each other.
- Publishing copies the draft into a new **immutable** `SchoolBrandingVersion` (a database trigger refuses
  updates). The first publish turns the status to `ACTIVE`.
- Rollback publishes a **copy** of an earlier version as a new version. History is never rewritten.
- Publishing is refused while the draft has an unreadable colour combination, no English display name or
  no light-mode logo.

## Colours

- Three brand colours (primary, secondary, accent) are suggested from the logo in the browser
  (`colorExtraction.js`); the Super Admin can change any of them.
- Light and dark palettes are generated from them (`palette.js`, the same file in backend and web). They
  can be adjusted by hand; "Restore generated palette" follows the brand colours again.
- WCAG AA is checked on every essential pair (`CONTRAST_CHECKS`): text 4.5:1, focus rings and chart marks
  3:1. A failing pair blocks publishing.
- The live preview renders the sign-in page, the app shell and a receipt in an isolated container, in
  both modes and all three languages, without touching the real app's theme.

## Images

- Kinds and size rules are in `brandingInput.js` (`ASSET_RULES`). PNG, JPEG and WebP only; SVG is refused.
  The server reads the file's real type and pixel size (`imageInfo.js`), not its name.
- Uploads go to the private storage bucket. Published images are served from
  `/api/branding/assets/:assetId/:file` with a content-hashed file name, so they can be cached forever.
- Documents (PDF) use the light-mode logo, which must be a JPEG for the PDF engine.

## Fonts

Only approved fonts that cover Somali, English and Arabic: `inter-noto-arabic` (default), `noto`,
`plex-arabic`. Fonts cannot be uploaded.

## Where branding comes from at runtime

- Web: `GET /api/branding?host=` for the sign-in page of a school host; after sign-in the session
  response carries the account's branding. `BrandingProvider` applies the CSS variables and caches the
  last branding so the next load paints without a flash.
- Mobile: the session response carries the branding; it is cached for offline use.
- Receipts and invoices store `schoolBrandingVersionId` when issued, so a document printed again later keeps
  the branding it was issued with. Documents issued before branding existed use the fee settings' legacy
  logo.

## Audit

Every change is audited: `SCHOOL_BRANDING_DRAFT_SAVED`, `_PUBLISHED`, `_ROLLED_BACK`, `_STATUS_CHANGED`,
`BRANDING_ASSET_UPLOADED`, `SCHOOL_SLUG_CHANGED`, `SCHOOL_DOMAIN_*`.

## API (Super Admin, under `/api/platform/schools/:schoolId`)

`GET /branding` · `PUT /branding/draft` · `POST /branding/publish` · `POST /branding/rollback` ·
`PUT /branding/status` · `GET /branding/versions/:version` · `POST /branding/palettes` ·
`POST /branding/assets` · `POST /branding/assets/:assetId/confirm` — and the domain routes in
[domains.md](domains.md).
