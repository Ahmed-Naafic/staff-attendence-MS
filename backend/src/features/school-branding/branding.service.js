import { createHash } from 'node:crypto';
import { badRequest, conflict, HttpError, notFound } from '../../common/httpError.js';
import { readFileDescriptor, sniffType } from '../../common/storage/fileTypes.js';
import { newObjectKey } from '../../common/storage/storageKeys.js';
import { createDownloadUrl, createUploadUrl, readObject, storageBucket, storageConfigured } from '../../common/storage/storageService.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';
import { ASSET_RULES, ASSET_SLOTS, FONTS, IDENTITY_LIMITS, LANGUAGES, normalizeDraft, publishProblems } from './brandingInput.js';
import { imageInfo } from './imageInfo.js';
import { contrastFailures, generatePalettes, paletteShapeProblems, PALETTE_KEYS } from './palette.js';

/*
 * School branding (docs/branding/branding.md). Only the Super Admin changes it (the platform router
 * requires SUPER_ADMIN); schools only read the published branding of their own school, and visitors
 * of a school's domain only its public display information. Every query names the school.
 *
 *   status   DEFAULT (nothing published) → ACTIVE on the first publish; ACTIVE ⇄ DISABLED by hand.
 *   draft    the Super Admin's work in progress, with a revision number for optimistic concurrency.
 *   versions immutable (a database trigger refuses updates); rollback copies one into a new version.
 */

const SLOT_RELATIONS = { logoLight: 'logoLight', logoDark: 'logoDark', logoPdf: 'logoPdf', favicon: 'favicon', appIcon: 'appIcon' };
const VERSION_INCLUDE = Object.fromEntries(Object.values(SLOT_RELATIONS).map((r) => [r, true]));
const actorOf = (user) => ({ id: user.id, name: user.name, role: user.role });
const lockSchool = (tx, schoolId) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`school-branding:${schoolId}`}))`;

async function schoolOrThrow(client, schoolId) {
  const school = await client.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, code: true, slug: true } });
  if (!school) throw notFound('School not found.');
  return school;
}

async function brandingRow(client, schoolId) {
  return (
    (await client.schoolBranding.findUnique({ where: { schoolId } })) ??
    (await client.schoolBranding.upsert({ where: { schoolId }, create: { schoolId }, update: {} }))
  );
}

// ---- views ------------------------------------------------------------------------------------------------

/** The public URL of a published asset: content-addressed, so it can be cached forever. */
export const publicAssetUrl = (asset) => (asset?.sha256 ? `/api/branding/assets/${asset.id}/${asset.sha256}.${asset.extension}` : null);

const assetView = (a, url = null) => (a ? { id: a.id, kind: a.kind, fileName: a.fileName, contentType: a.contentType, size: a.size, width: a.width, height: a.height, status: a.status.toLowerCase(), statusReason: a.statusReason, url, uploadedAt: a.createdAt.toISOString() } : null);

/** A version as schools and visitors see it (public URLs; no ids of people, no storage keys). */
export function publicVersionView(v) {
  if (!v) return null;
  const config = normalizeDraft(v.config);
  return {
    id: v.id,
    version: v.version,
    identity: config.identity,
    font: config.font,
    colors: config.colors,
    palettes: config.palettes,
    // appIcon: the installable web app's icon (PWA manifest, apple-touch-icon).
    assets: { logoLight: publicAssetUrl(v.logoLight), logoDark: publicAssetUrl(v.logoDark), favicon: publicAssetUrl(v.favicon), appIcon: publicAssetUrl(v.appIcon) },
    publishedAt: v.publishedAt.toISOString(),
  };
}

async function signedUrl(schoolId, asset) {
  if (!asset || asset.status !== 'READY' || !storageConfigured()) return null;
  try {
    return (await createDownloadUrl({ schoolId, key: asset.storageKey, seconds: 300, bucket: asset.bucket })).url;
  } catch {
    return null;
  }
}

/** A version for the Super Admin: everything, with short-lived links to its images. */
async function adminVersionView(schoolId, v, { withAssets = true } = {}) {
  if (!v) return null;
  const config = normalizeDraft(v.config);
  const assets = {};
  for (const [slot, rel] of Object.entries(SLOT_RELATIONS)) assets[slot] = withAssets ? assetView(v[rel], await signedUrl(schoolId, v[rel])) : v[rel] ? { id: v[rel].id } : null;
  return { id: v.id, version: v.version, ...config, assets, summary: v.summary, restoredFromVersion: v.restoredFromVersion, publishedAt: v.publishedAt.toISOString(), publishedBy: v.publishedByName };
}

/** GET /api/platform/schools/:id/branding → everything the editor needs. */
export async function getSchoolBranding(schoolId) {
  const prisma = getPrisma();
  const school = await schoolOrThrow(prisma, schoolId);
  const row = await brandingRow(prisma, schoolId);
  const [active, versions] = await Promise.all([
    row.activeVersionId ? prisma.schoolBrandingVersion.findUnique({ where: { id: row.activeVersionId }, include: VERSION_INCLUDE }) : null,
    prisma.schoolBrandingVersion.findMany({ where: { schoolId }, orderBy: { version: 'desc' }, select: { id: true, version: true, summary: true, restoredFromVersion: true, publishedAt: true, publishedByName: true } }),
  ]);
  const draft = normalizeDraft(Object.keys(row.draft ?? {}).length ? row.draft : active?.config);
  if (!Object.keys(row.draft ?? {}).length && active) for (const slot of Object.keys(SLOT_RELATIONS)) draft.assets[slot] = active[`${slot}Id`] ?? null;
  const ids = Object.values(draft.assets).filter(Boolean);
  const draftAssets = ids.length ? await prisma.brandingAsset.findMany({ where: { id: { in: ids }, schoolId } }) : [];
  const byId = new Map(draftAssets.map((a) => [a.id, a]));
  const draftAssetViews = {};
  for (const [slot, id] of Object.entries(draft.assets)) draftAssetViews[slot] = id && byId.has(id) ? assetView(byId.get(id), await signedUrl(schoolId, byId.get(id))) : null;
  const palettes = draft.palettes ?? generatePalettes(draft.colors);
  return {
    school: { id: school.id, name: school.name, code: school.code, slug: school.slug },
    status: row.status,
    draft,
    draftAssets: draftAssetViews,
    draftRevision: row.draftRevision,
    draftUpdatedAt: row.draftUpdatedAt?.toISOString() ?? null,
    draftUpdatedBy: row.draftUpdatedByName,
    contrast: contrastFailures(palettes),
    generated: generatePalettes(draft.colors),
    active: await adminVersionView(schoolId, active),
    versions: versions.map((v) => ({ id: v.id, version: v.version, summary: v.summary, restoredFromVersion: v.restoredFromVersion, publishedAt: v.publishedAt.toISOString(), publishedBy: v.publishedByName, active: v.id === row.activeVersionId })),
    statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
    statusChangedBy: row.statusChangedByName,
    fonts: Object.entries(FONTS).map(([key, f]) => ({ key, ...f })),
    assetRules: Object.fromEntries(Object.entries(ASSET_RULES).map(([k, r]) => [k, { ext: r.ext, maxBytes: r.maxBytes, min: r.min ?? null, max: r.max ?? null, exact: r.exact ?? null, square: Boolean(r.square), label: r.label }])),
    limits: IDENTITY_LIMITS,
    paletteKeys: PALETTE_KEYS,
    storageReady: storageConfigured(),
  };
}

/** GET /api/platform/schools/:id/branding/versions/:version → one version in full. */
export async function getBrandingVersion(schoolId, version) {
  const prisma = getPrisma();
  await schoolOrThrow(prisma, schoolId);
  const v = await prisma.schoolBrandingVersion.findUnique({ where: { schoolId_version: { schoolId, version } }, include: VERSION_INCLUDE });
  if (!v) throw notFound('Version not found.');
  return { version: await adminVersionView(schoolId, v) };
}

// ---- draft ------------------------------------------------------------------------------------------------

async function checkDraftAssets(client, schoolId, assets) {
  const ids = Object.values(assets).filter(Boolean);
  if (!ids.length) return;
  const found = await client.brandingAsset.findMany({ where: { id: { in: ids }, schoolId }, select: { id: true, kind: true, status: true } });
  const byId = new Map(found.map((a) => [a.id, a]));
  const errors = {};
  for (const [slot, id] of Object.entries(assets)) {
    if (!id) continue;
    const a = byId.get(id);
    if (!a) errors[`assets.${slot}`] = 'File not found. Upload it again.';
    else if (a.status !== 'READY') errors[`assets.${slot}`] = 'The upload is not confirmed.';
    else if (a.kind !== ASSET_SLOTS[slot]) errors[`assets.${slot}`] = 'This file was uploaded for another purpose.';
  }
  if (Object.keys(errors).length) throw badRequest('Check the highlighted fields.', errors);
}

function changedParts(before, after) {
  const parts = [];
  for (const field of Object.keys(IDENTITY_LIMITS)) for (const lang of LANGUAGES) if ((before.identity[field][lang] ?? '') !== (after.identity[field][lang] ?? '')) parts.push(`${field} (${lang})`);
  if (before.font !== after.font) parts.push('font');
  for (const k of ['primary', 'secondary', 'accent']) if (before.colors[k] !== after.colors[k]) parts.push(`${k} colour`);
  if (JSON.stringify(before.palettes) !== JSON.stringify(after.palettes)) parts.push('palettes');
  for (const slot of Object.keys(ASSET_SLOTS)) if ((before.assets[slot] ?? null) !== (after.assets[slot] ?? null)) parts.push(slot);
  return parts;
}

/** PUT …/branding/draft: saves the draft when `revision` is the current one (409 STALE_DRAFT otherwise). */
export async function saveDraft(schoolId, { revision, draft }, user, req) {
  const prisma = getPrisma();
  const school = await schoolOrThrow(prisma, schoolId);
  await prisma.$transaction(async (tx) => {
    await lockSchool(tx, schoolId);
    const row = await brandingRow(tx, schoolId);
    if (row.draftRevision !== revision) throw conflict('STALE_DRAFT', 'The branding was changed since you loaded it. Reload it and try again.', { revision: row.draftRevision });
    await checkDraftAssets(tx, schoolId, draft.assets);
    const before = normalizeDraft(row.draft);
    const parts = changedParts(before, draft);
    if (!parts.length && Object.keys(row.draft ?? {}).length) return;
    await tx.schoolBranding.update({ where: { id: row.id }, data: { draft, draftRevision: { increment: 1 }, draftUpdatedAt: new Date(), draftUpdatedById: user.id, draftUpdatedByName: user.name } });
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.SCHOOL_BRANDING_DRAFT_SAVED,
      actor: actorOf(user),
      target: { type: 'school', id: school.id, name: school.name },
      schoolId,
      description: `Branding draft of ${school.name} saved: ${parts.join(', ') || 'first draft'}.`,
      change: { fields: parts },
      req,
    });
  });
  return getSchoolBranding(schoolId);
}

// ---- publish, rollback, status ----------------------------------------------------------------------------

/** The palettes a draft publishes (generated from its colours unless adjusted by hand). */
const palettesOf = (draft) => draft.palettes ?? generatePalettes(draft.colors);

/** A JPEG data URL of the document logo (copied into the version so documents never need storage). */
async function pdfLogoOf(client, schoolId, assetId) {
  if (!assetId) return null;
  const asset = await client.brandingAsset.findFirst({ where: { id: assetId, schoolId, kind: 'LOGO_PDF', status: 'READY' } });
  if (!asset) return null;
  const bytes = await readObject({ schoolId, key: asset.storageKey, maxBytes: ASSET_RULES.LOGO_PDF.maxBytes, bucket: asset.bucket });
  if (!sniffType(bytes.subarray(0, 16), 'jpg')) throw badRequest('The logo for documents is not a JPEG image. Upload the light mode logo again.');
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}

function summaryOf(previous, next) {
  if (!previous) return 'First published branding.';
  const parts = changedParts(normalizeDraft({ ...previous.config, assets: Object.fromEntries(Object.keys(SLOT_RELATIONS).map((s) => [s, previous[`${s}Id`] ?? null])) }), next);
  return parts.length ? `Changed: ${parts.join(', ')}.` : 'Published again without changes.';
}

const versionData = (schoolId, number, draft, palettes, pdfLogo, summary, user, restoredFromVersion = null) => ({
  schoolId,
  version: number,
  config: { identity: draft.identity, font: draft.font, colors: draft.colors, palettes },
  logoLightId: draft.assets.logoLight,
  logoDarkId: draft.assets.logoDark,
  logoPdfId: draft.assets.logoPdf,
  faviconId: draft.assets.favicon,
  appIconId: draft.assets.appIcon,
  pdfLogo,
  summary,
  restoredFromVersion,
  publishedById: user.id,
  publishedByName: user.name,
});

/**
 * POST …/branding/publish { revision }: publishes the draft that was previewed (409 STALE_DRAFT when it
 * changed since), refusing an incomplete draft (400) or an unreadable palette (409 CONTRAST_FAILED,
 * naming each failed combination). The first publish turns the branding ACTIVE; a DISABLED branding
 * stays disabled (enable it to show it).
 */
export async function publishBranding(schoolId, { revision }, user, req) {
  const prisma = getPrisma();
  const school = await schoolOrThrow(prisma, schoolId);
  const pre = await brandingRow(prisma, schoolId);
  const draft = normalizeDraft(pre.draft);
  const problems = publishProblems(draft);
  if (Object.keys(problems).length) throw badRequest('The branding is not complete.', problems);
  const palettes = palettesOf(draft);
  for (const mode of ['light', 'dark']) if (Object.keys(paletteShapeProblems(palettes[mode])).length) throw badRequest('The palettes are not complete. Restore the generated palette and try again.');
  const failures = contrastFailures(palettes);
  if (failures.length) throw conflict('CONTRAST_FAILED', `${failures.length} colour combination${failures.length === 1 ? ' is' : 's are'} not readable enough to publish.`, { failures });
  const pdfLogo = await pdfLogoOf(prisma, schoolId, draft.assets.logoPdf);

  await prisma.$transaction(async (tx) => {
    await lockSchool(tx, schoolId);
    const row = await brandingRow(tx, schoolId);
    if (row.draftRevision !== revision) throw conflict('STALE_DRAFT', 'The draft changed after you previewed it. Preview it again before publishing.', { revision: row.draftRevision });
    await checkDraftAssets(tx, schoolId, draft.assets);
    const previous = await tx.schoolBrandingVersion.findFirst({ where: { schoolId }, orderBy: { version: 'desc' } });
    const number = (previous?.version ?? 0) + 1;
    const summary = summaryOf(previous, { ...draft, palettes });
    const created = await tx.schoolBrandingVersion.create({ data: versionData(schoolId, number, draft, palettes, pdfLogo, summary, user) });
    const status = row.status === 'DEFAULT' ? 'ACTIVE' : row.status;
    await tx.schoolBranding.update({ where: { id: row.id }, data: { activeVersionId: created.id, status, ...(status !== row.status && { statusChangedAt: new Date(), statusChangedByName: user.name }) } });
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.SCHOOL_BRANDING_PUBLISHED,
      actor: actorOf(user),
      target: { type: 'school', id: school.id, name: school.name },
      schoolId,
      description: `Branding version ${number} of ${school.name} published. ${summary}`,
      change: { field: 'brandingVersion', from: previous?.version ?? null, to: number, status },
      req,
    });
  });
  return getSchoolBranding(schoolId);
}

/** POST …/branding/rollback { version, reason }: publishes a copy of an earlier version as a new version. */
export async function rollbackBranding(schoolId, { version, reason }, user, req) {
  const prisma = getPrisma();
  const school = await schoolOrThrow(prisma, schoolId);
  await prisma.$transaction(async (tx) => {
    await lockSchool(tx, schoolId);
    const row = await brandingRow(tx, schoolId);
    const source = await tx.schoolBrandingVersion.findUnique({ where: { schoolId_version: { schoolId, version } } });
    if (!source) throw notFound('Version not found.');
    const latest = await tx.schoolBrandingVersion.findFirst({ where: { schoolId }, orderBy: { version: 'desc' } });
    if (latest.id === source.id && row.activeVersionId === source.id) throw conflict('ALREADY_CURRENT', `Version ${version} is already the published branding.`);
    const number = latest.version + 1;
    const copied = normalizeDraft({ ...source.config, assets: Object.fromEntries(Object.keys(SLOT_RELATIONS).map((s) => [s, source[`${s}Id`] ?? null])) });
    const created = await tx.schoolBrandingVersion.create({ data: versionData(schoolId, number, copied, normalizeDraft(source.config).palettes ?? generatePalettes(copied.colors), source.pdfLogo, `Restored from version ${version}: ${reason}`, user, version) });
    // The draft continues from the restored branding.
    await tx.schoolBranding.update({ where: { id: row.id }, data: { activeVersionId: created.id, draft: { ...copied, palettes: created.config.palettes }, draftRevision: { increment: 1 }, draftUpdatedAt: new Date(), draftUpdatedById: user.id, draftUpdatedByName: user.name } });
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.SCHOOL_BRANDING_ROLLED_BACK,
      actor: actorOf(user),
      target: { type: 'school', id: school.id, name: school.name },
      schoolId,
      description: `Branding of ${school.name} restored from version ${version} as version ${number}. Reason: ${reason}`,
      change: { field: 'brandingVersion', from: latest.version, to: number, restoredFrom: version },
      req,
    });
  });
  return getSchoolBranding(schoolId);
}

/** PUT …/branding/status { status }: ACTIVE (needs a published version) or DISABLED (everything kept). */
export async function setBrandingStatus(schoolId, { status }, user, req) {
  const prisma = getPrisma();
  const school = await schoolOrThrow(prisma, schoolId);
  await prisma.$transaction(async (tx) => {
    await lockSchool(tx, schoolId);
    const row = await brandingRow(tx, schoolId);
    if (status === 'ACTIVE' && !row.activeVersionId) throw conflict('NOTHING_PUBLISHED', 'Publish the branding before enabling it.');
    if (row.status === status) return;
    await tx.schoolBranding.update({ where: { id: row.id }, data: { status, statusChangedAt: new Date(), statusChangedByName: user.name } });
    await recordAuditEvent({
      client: tx,
      action: status === 'ACTIVE' ? AUDIT_ACTIONS.SCHOOL_BRANDING_ENABLED : AUDIT_ACTIONS.SCHOOL_BRANDING_DISABLED,
      actor: actorOf(user),
      target: { type: 'school', id: school.id, name: school.name },
      schoolId,
      description: status === 'ACTIVE' ? `School branding of ${school.name} enabled.` : `School branding of ${school.name} disabled: Kormeer platform's branding is shown; the school's branding is kept.`,
      change: { field: 'brandingStatus', from: row.status, to: status },
      req,
    });
  });
  return getSchoolBranding(schoolId);
}

// ---- assets -----------------------------------------------------------------------------------------------

/** POST …/branding/assets: a PENDING asset and a one-time upload link (PUT the file there, then confirm). */
export async function createAssetUpload(schoolId, { kind, rule, body }, user) {
  const prisma = getPrisma();
  await schoolOrThrow(prisma, schoolId);
  const { fileName, type, size } = readFileDescriptor(body, { allowed: rule.ext, maxBytes: rule.maxBytes });
  const { fileId, key } = newObjectKey(rule.area, { schoolId, ext: type.ext });
  const upload = await createUploadUrl({ schoolId, key, contentType: type.mime });
  const asset = await prisma.brandingAsset.create({ data: { id: fileId, schoolId, kind, fileName, contentType: type.mime, extension: type.ext, size, bucket: storageBucket(), storageKey: key, uploadedById: user.id, uploadedByName: user.name } });
  return { asset: assetView(asset), upload };
}

function dimensionProblem(rule, info) {
  if (!info || !info.width || !info.height) return 'The image could not be read.';
  if (rule.exact && (info.width !== rule.exact || info.height !== rule.exact)) return `It must be exactly ${rule.exact} × ${rule.exact} pixels (it is ${info.width} × ${info.height}).`;
  if (rule.square && info.width !== info.height) return `It must be square (it is ${info.width} × ${info.height}).`;
  if (rule.min && (info.width < rule.min || info.height < rule.min)) return `It must be at least ${rule.min} pixels on each side (it is ${info.width} × ${info.height}).`;
  if (rule.max && (info.width > rule.max || info.height > rule.max)) return `It must be at most ${rule.max} pixels on each side (it is ${info.width} × ${info.height}).`;
  return null;
}

/**
 * POST …/branding/assets/:assetId/confirm: checks the uploaded object (exists, exact size, real type
 * from its bytes, pixel size) and marks it READY, or REJECTED with the reason (audited).
 */
export async function confirmAsset(schoolId, assetId, user, req) {
  const prisma = getPrisma();
  const school = await schoolOrThrow(prisma, schoolId);
  const asset = await prisma.brandingAsset.findFirst({ where: { id: assetId, schoolId } });
  if (!asset) throw notFound('File not found.');
  if (asset.status !== 'PENDING') return { asset: assetView(asset, await signedUrl(schoolId, asset)) };
  const rule = ASSET_RULES[asset.kind];
  let reason = null;
  let bytes = null;
  try {
    bytes = await readObject({ schoolId, key: asset.storageKey, maxBytes: rule.maxBytes, bucket: asset.bucket });
  } catch (error) {
    if (error instanceof HttpError && error.code === 'FILE_MISSING') throw conflict('UPLOAD_MISSING', 'The file has not arrived yet. Upload it again.');
    if (error instanceof HttpError && error.status === 400) reason = 'The file is too large.';
    else throw error;
  }
  let info = null;
  if (!reason && bytes.length !== asset.size) reason = 'The uploaded file does not have the size announced.';
  if (!reason && !sniffType(bytes.subarray(0, 16), asset.extension)) reason = `The file is not a real ${asset.extension.toUpperCase()} image.`;
  if (!reason) {
    info = imageInfo(bytes, asset.extension);
    reason = dimensionProblem(rule, info);
  }
  const updated = await prisma.$transaction(async (tx) => {
    const a = await tx.brandingAsset.update({
      where: { id: asset.id },
      data: reason ? { status: 'REJECTED', statusReason: reason } : { status: 'READY', width: info.width, height: info.height, sha256: createHash('sha256').update(bytes).digest('hex'), confirmedAt: new Date() },
    });
    await recordAuditEvent({
      client: tx,
      action: reason ? AUDIT_ACTIONS.BRANDING_ASSET_REJECTED : AUDIT_ACTIONS.BRANDING_ASSET_UPLOADED,
      result: reason ? 'FAILURE' : 'SUCCESS',
      actor: actorOf(user),
      target: { type: 'school', id: school.id, name: school.name },
      schoolId,
      description: reason ? `${rule.label} for ${school.name} rejected: ${reason}` : `${rule.label} uploaded for ${school.name} (${info.width} × ${info.height}).`,
      change: { kind: asset.kind, assetId: asset.id },
      req,
    });
    return a;
  });
  if (reason) throw badRequest(reason, { file: reason });
  return { asset: assetView(updated, await signedUrl(schoolId, updated)) };
}

// ---- reading the published branding -----------------------------------------------------------------------

/** The branding a school shows now: its active version while ACTIVE, else null (EduTrack's). */
export async function effectiveBranding(schoolId, client = getPrisma()) {
  if (!schoolId) return null;
  const row = await client.schoolBranding.findUnique({ where: { schoolId }, include: { activeVersion: { include: VERSION_INCLUDE } } });
  if (!row || row.status !== 'ACTIVE' || !row.activeVersion) return null;
  return row.activeVersion;
}

/**
 * GET /api/branding/assets/:assetId/:sha.:ext (public): the bytes of an image of a school's ACTIVE
 * published version (logos, favicon, app icon) — nothing else (drafts, history, the PDF logo and
 * disabled brandings answer 404).
 */
export async function publishedAssetBytes(assetId, sha, ext) {
  const prisma = getPrisma();
  const asset = await prisma.brandingAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== 'READY' || asset.sha256 !== sha || asset.extension !== ext || !['LOGO_LIGHT', 'LOGO_DARK', 'FAVICON', 'APP_ICON'].includes(asset.kind)) throw notFound();
  const active = await effectiveBranding(asset.schoolId, prisma);
  if (!active || ![active.logoLightId, active.logoDarkId, active.faviconId, active.appIconId].includes(asset.id)) throw notFound();
  const bytes = await readObject({ schoolId: asset.schoolId, key: asset.storageKey, maxBytes: ASSET_RULES[asset.kind].maxBytes, bucket: asset.bucket });
  if (createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw notFound();
  return { bytes, contentType: asset.contentType };
}

/** Branding of the signed-in user's own school (the school always comes from the account). */
export async function brandingOfSchool(schoolId) {
  return publicVersionView(await effectiveBranding(schoolId));
}
