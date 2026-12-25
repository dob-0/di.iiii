const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const crypto = require('node:crypto')
const sharp = require('sharp')
const { ensureDir, readJson, writeJson } = require('./jsonStore')
const { getDb } = require('./db')
const commonsStore = require('./commonsStore')
const { countOrders, moveOrders } = require('./orders/orderStore')
const logger = require('./logger')
const { isValidAssetId } = require('./assetHash')
const { withTextCharset } = require('./assetCharset')
const { serverActor } = require('./opActor')
const {
  ensureProject,
  getProjectPaths,
  listProjectsInSpace,
  loadProjectMeta,
  normalizeProjectId
} = require('./projectStore')

// One rule for both: a space waits out the same 30 days a project does.
const SPACE_TRASH_TTL_MS = require('./projectStore').TRASH_TTL_MS

const SLUG_REGEX = /^[a-z0-9-]{3,48}$/

// A space's public `slug` (independently renameable, distinct from its
// immutable `id`) must never shadow a reserved top-level route segment. The
// list used to be typed out here and drifted from the client's; it is one
// shared list now — shared/reservedSegments.cjs, guarded by
// reservedSegments.test.js. docs/architecture/SPEC_space_urls_and_portability.md.
const { RESERVED_SPACE_SLUGS } = require('../../shared/reservedSegments.cjs')

// Thumbnail variants for image assets — the space hub grid used to pull the
// full-resolution original for every card's preview image. Resized once per
// (asset, width) and cached to disk next to the original; only images (never
// SVG, which sharp would rasterize pointlessly) get a variant.
const THUMBNAIL_MAX_WIDTH = 640
const THUMBNAILABLE_MIME_PREFIX = 'image/'
const NON_THUMBNAILABLE_MIME_TYPES = new Set(['image/svg+xml'])
const isThumbnailableImage = (mimeType) =>
  typeof mimeType === 'string' &&
  mimeType.startsWith(THUMBNAILABLE_MIME_PREFIX) &&
  !NON_THUMBNAILABLE_MIME_TYPES.has(mimeType)
const thumbnailPath = (filePath, width) => `${filePath}.thumb-${width}.webp`

// Uploaded assets are served from the app's own origin with a client-supplied
// mimeType, so any type the browser renders as a *document* is stored XSS: an
// SVG carrying inline <script> executes against the logged-in session that
// opens its URL. The bytes can't be rewritten (SVG is a legitimate texture
// format, see mediaAssetTypes.js), so the document context is taken away
// instead. Subresource loads (<img>, TextureLoader) ignore Content-Disposition,
// so scenes still render; only top-level navigation changes, and it downloads.
// Nothing legitimately renders an uploaded text/html or xml asset, so those
// also lose their content type.
const NEVER_RENDERED_MIME_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'text/xml',
  'application/xml'
])
const applyAssetSafetyHeaders = (res, mimeType) => {
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim()
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (NEVER_RENDERED_MIME_TYPES.has(mime)) {
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Disposition', 'attachment')
    return
  }
  if (mime === 'image/svg+xml') {
    res.setHeader('Content-Disposition', 'attachment')
  }
}

// Project assets that are single-file HTML pages (a map "visual") are the one
// document type served inline. The protection is the CSP `sandbox` directive
// WITHOUT allow-same-origin: even opened directly in a tab the page gets an
// opaque origin, so it cannot read this origin's cookies/storage or make
// credentialed API calls. No default-src etc. — visuals load fonts, CDNs and
// talk to local tools on loopback.
const isHtmlAssetMime = (mimeType) =>
  String(mimeType || '').toLowerCase().split(';')[0].trim() === 'text/html'
const applyHtmlAssetHeaders = (res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Content-Disposition', 'inline')
  res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-pointer-lock')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
}

// Parses a `Range` header for a single byte range against a known file size.
// Returns:
//   - { start, end } (inclusive) for a satisfiable single range
//   - 'unsatisfiable' when the requested range doesn't fit the file (-> 416)
//   - null when the header is absent, malformed, a non-"bytes" unit, or a
//     multi-range request (`bytes=0-10,20-30`) — callers fall back to a full
//     200 response in every one of those cases. A `<video>` element only ever
//     asks for one range at a time, so the multipart/byteranges response a
//     real multi-range reply would need isn't worth building; this is the
//     documented, deliberate choice the task asked to record.
const parseByteRange = (header, size) => {
  const match = /^bytes=([^,]+)$/.exec(header || '')
  if (!match) return null
  const spec = match[1]

  const suffixMatch = /^-(\d+)$/.exec(spec)
  if (suffixMatch) {
    const suffixLength = Number(suffixMatch[1])
    if (suffixLength <= 0) return null
    if (size <= 0) return 'unsatisfiable'
    const start = Math.max(size - suffixLength, 0)
    return { start, end: size - 1 }
  }

  const rangeMatch = /^(\d+)-(\d*)$/.exec(spec)
  if (!rangeMatch) return null
  const start = Number(rangeMatch[1])
  const end = rangeMatch[2] ? Number(rangeMatch[2]) : size - 1
  if (start >= size || end < start) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

const SPACE_KINDS = ['normal', 'global', 'sandbox']
const normalizeSpaceKind = (value) => SPACE_KINDS.includes(value) ? value : 'normal'

function createSpaceStore({
  spacesDir,
  defaultSpaceId = 'main',
  defaultTtlMs = 0,
  sandboxTtlMs = 0,
  accountSandboxTtlMs = 0,
  // Spaces the sweep must never remove however long they sit idle — the ones
  // this machine follows. A follow says "keep this here in step with the hub";
  // a quiet hub month is not the owner letting the space go.
  keptSpaceIds = () => [],
  // Spaces the site itself links to (the landing's /support, FUNDING.yml).
  // Idle or not, a link someone follows must not land on nothing.
  linkedSpaceIds = () => [],
  // Where the sweep's one-line reports go (tests pass their own).
  log = logger,
  blankScene
} = {}) {
  const safeSlug = (value = '') => String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

  const normalizeSpaceId = (value) => {
    const slug = safeSlug(value)
    return (slug && SLUG_REGEX.test(slug)) ? slug : null
  }

  // Same format as normalizeSpaceId, but for the separate, independently
  // renameable public `slug` field — no fallback-to-default, since an unset
  // slug (null) is the normal case (reads fall back to id via COALESCE).
  const normalizeSpaceSlug = (value) => {
    if (value === null || value === undefined || value === '') return null
    const slug = safeSlug(value)
    return (slug && SLUG_REGEX.test(slug)) ? slug : undefined
  }

  const isReservedSpaceSlug = (slug) => RESERVED_SPACE_SLUGS.has(slug)

  const getSpacePaths = (spaceId) => {
    const spaceDir = path.join(spacesDir, spaceId)
    return {
      spaceDir,
      scenePath: path.join(spaceDir, 'scene.json'),
      // Small JSON blob a space carries alongside its scene. A CODE space —
      // one whose piece is React in src/, not a project document — has no
      // other place to keep the settings its author tunes, so before this it
      // could only be tuned on a laptop running the dev server.
      settingsPath: path.join(spaceDir, 'settings.json'),
      assetsDir: path.join(spaceDir, 'assets'),
      metaPath: path.join(spaceDir, 'meta.json'),
      opsPath: path.join(spaceDir, 'ops.json')
    }
  }

  // trusted_user_ids: JSON array of account ids. Unreadable → [] rather than a throw.
  const parseTrusted = (raw) => {
    if (!raw) return []
    try {
      const list = JSON.parse(raw)
      return Array.isArray(list) ? Array.from(new Set(list.map((v) => String(v || '').trim()).filter(Boolean))) : []
    } catch { return [] }
  }
  const serializeTrusted = (list) => {
    const clean = Array.isArray(list) ? Array.from(new Set(list.map((v) => String(v || '').trim()).filter(Boolean))) : []
    return clean.length ? JSON.stringify(clean) : null
  }

  const rowToMeta = (row) => !row ? null : ({
    id: row.id,
    // Public handle for links — independently renameable, unlike id. null
    // means "not set yet"; readers/link-builders fall back to id themselves.
    slug: row.slug || null,
    label: row.label,
    permanent: Boolean(row.permanent),
    allowEdits: Boolean(row.allow_edits),
    isPublic: Boolean(row.is_public),
    kind: normalizeSpaceKind(row.kind),
    publishedProjectId: row.published_project_id || null,
    // Card-preview override: when set, hub cards show this space asset image
    // instead of the live embed. null = default live preview.
    previewImageAssetId: row.preview_image_asset_id || null,
    ownerUserId: row.owner_user_id || null,
    trustedUserIds: parseTrusted(row.trusted_user_ids),
    // Owner opt-in: anonymous append-only inscriptions (see inscriptionRoutes).
    openInscriptions: Boolean(row.open_inscriptions),
    // One line for visitors: the card on /spaces and the share card's
    // description (shared/spaceBlurb.cjs). null = the space has not said yet.
    blurb: row.blurb || null,
    sceneVersion: row.scene_version || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastTouchedAt: row.last_touched_at,
    // Only an archived space carries this: kept whole, hidden from the default list.
    ...(row.archived_at ? { archivedAt: row.archived_at } : {}),
    // Only a trashed space carries these (the trash reads, nothing else does).
    ...(row.deleted_at ? { deletedAt: row.deleted_at, restorableUntil: row.deleted_at + SPACE_TRASH_TTL_MS } : {})
  })

  const buildMeta = (spaceId, overrides = {}) => {
    const now = Date.now()
    return {
      id: spaceId,
      slug: overrides.slug || null,
      label: (overrides.label && String(overrides.label).trim()) || spaceId,
      permanent: Boolean(overrides.permanent),
      allowEdits: overrides.allowEdits !== false,
      isPublic: Boolean(overrides.isPublic),
      kind: normalizeSpaceKind(overrides.kind),
      publishedProjectId: overrides.publishedProjectId || null,
      previewImageAssetId: overrides.previewImageAssetId || null,
      ownerUserId: overrides.ownerUserId || null,
      trustedUserIds: parseTrusted(serializeTrusted(overrides.trustedUserIds)),
      openInscriptions: Boolean(overrides.openInscriptions),
      createdAt: overrides.createdAt || now,
      updatedAt: now,
      lastTouchedAt: now,
      sceneVersion: Number.isFinite(overrides.sceneVersion) ? Number(overrides.sceneVersion) : 0
    }
  }

  // Prepared statements cached per DB instance (auto-resets when DB is replaced, e.g. in tests)
  let _s = null
  let _dbRef = null
  const s = () => {
    const db = getDb()
    if (_s && _dbRef === db) return _s
    _dbRef = db
    _s = {
      // The trash: every ordinary lookup excludes a trashed space, so its url,
      // its slug and its card stop working at once (same rule as projects).
      selectById:    db.prepare('SELECT * FROM spaces WHERE id = ? AND deleted_at IS NULL'),
      selectAnyById: db.prepare('SELECT * FROM spaces WHERE id = ?'),
      selectTrashedSpaces: db.prepare('SELECT * FROM spaces WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'),
      selectPurgeableSpaces: db.prepare('SELECT id FROM spaces WHERE deleted_at IS NOT NULL AND deleted_at < ?'),
      softDeleteSpace: db.prepare('UPDATE spaces SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL'),
      restoreSpaceRow: db.prepare('UPDATE spaces SET deleted_at = NULL, updated_at = ?, last_touched_at = ? WHERE id = ?'),
      trashProjectsOf: db.prepare('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE space_id = ? AND deleted_at IS NULL'),
      restoreProjectsOf: db.prepare('UPDATE projects SET deleted_at = NULL, updated_at = ? WHERE space_id = ? AND deleted_at = ?'),
      countLiveProjects: db.prepare('SELECT COUNT(*) as cnt FROM projects WHERE space_id = ? AND deleted_at IS NULL'),
      countProjectsTrashedWith: db.prepare('SELECT COUNT(*) as cnt FROM projects WHERE space_id = ? AND deleted_at = ?'),
      selectExists:  db.prepare('SELECT 1 FROM spaces WHERE id = ? AND deleted_at IS NULL'),
      selectBySlug:  db.prepare('SELECT * FROM spaces WHERE slug = ? AND deleted_at IS NULL'),
      selectAll:     db.prepare('SELECT * FROM spaces WHERE deleted_at IS NULL ORDER BY updated_at DESC'),
      // Every space the idle sweep can reach, with what it holds and what
      // points at it — the facts sweepKeepReason reads. A project "has
      // content" once it was saved at least once (document_version > 0).
      selectSweepable: db.prepare(`SELECT s.*,
          (SELECT COUNT(*) FROM projects p WHERE p.space_id = s.id AND p.deleted_at IS NULL AND p.document_version > 0) AS content_projects,
          (SELECT COUNT(*) FROM space_orders o WHERE o.space_id = s.id) AS orders,
          EXISTS (SELECT 1 FROM space_domains d WHERE d.space_id = s.id) AS has_domain,
          EXISTS (SELECT 1 FROM space_links l WHERE l.space_id = s.id) AS has_repo_link
        FROM spaces s WHERE s.deleted_at IS NULL AND s.permanent = 0 AND s.kind != 'global' AND s.last_touched_at < ?`),
      insertSweepLog: db.prepare('INSERT INTO sweep_log (at, space_id, action, reason, owner) VALUES (?, ?, ?, ?, ?)'),
      lastSweepLogFor: db.prepare('SELECT at FROM sweep_log WHERE space_id = ? AND action = ? AND reason = ? ORDER BY at DESC LIMIT 1'),
      selectSweepLog: db.prepare('SELECT * FROM sweep_log ORDER BY seq DESC LIMIT ?'),
      selectStaleSandbox: db.prepare("SELECT id FROM spaces WHERE deleted_at IS NULL AND permanent = 0 AND kind = 'sandbox' AND last_touched_at < ?"),
      countByOwner:  db.prepare('SELECT COUNT(*) as cnt FROM spaces WHERE owner_user_id = ? AND deleted_at IS NULL'),
      countSandboxes: db.prepare("SELECT COUNT(*) as cnt FROM spaces WHERE kind = 'sandbox'"),
      selectIdleAccountSandbox: db.prepare("SELECT id, scene_version FROM spaces WHERE permanent = 1 AND kind = 'sandbox' AND last_touched_at < ?"),
      countProjectsInSpace: db.prepare('SELECT COUNT(*) as cnt FROM projects WHERE space_id = ?'),
      // UPSERT, not INSERT OR REPLACE: REPLACE deletes the old row first, and
      // with foreign_keys ON the cascade takes the space's projects, op logs,
      // shelves, links and domains along (sqlite.org/lang_conflict.html). A
      // slug held by another space also counted as a conflict and deleted THAT
      // space. ON CONFLICT(id) updates in place and lets any other uniqueness
      // clash fail (sqlite.org/lang_upsert.html). created_at, archived_at and
      // position are not in the list, so an existing row keeps them.
      upsert:        db.prepare(`INSERT INTO spaces (id, slug, label, permanent, allow_edits, is_public, kind, published_project_id, preview_image_asset_id, scene_version, created_at, updated_at, last_touched_at, owner_user_id, open_inscriptions, trusted_user_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, label=excluded.label, permanent=excluded.permanent, allow_edits=excluded.allow_edits, is_public=excluded.is_public, kind=excluded.kind, published_project_id=excluded.published_project_id, preview_image_asset_id=excluded.preview_image_asset_id, scene_version=excluded.scene_version, updated_at=excluded.updated_at, last_touched_at=excluded.last_touched_at, owner_user_id=excluded.owner_user_id, open_inscriptions=excluded.open_inscriptions, trusted_user_ids=excluded.trusted_user_ids`),
      insert:        db.prepare('INSERT INTO spaces (id, slug, label, permanent, allow_edits, is_public, kind, published_project_id, preview_image_asset_id, scene_version, created_at, updated_at, last_touched_at, owner_user_id, open_inscriptions, trusted_user_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      update:        db.prepare('UPDATE spaces SET slug=?, label=?, permanent=?, allow_edits=?, is_public=?, kind=?, published_project_id=?, preview_image_asset_id=?, scene_version=?, updated_at=?, last_touched_at=?, owner_user_id=?, open_inscriptions=?, trusted_user_ids=? WHERE id=?'),
      deleteById:    db.prepare('DELETE FROM spaces WHERE id = ?'),
      opsSelect:     db.prepare('SELECT data FROM space_ops WHERE space_id = ? ORDER BY version ASC, seq ASC'),
      opsSelectSince: db.prepare('SELECT data FROM space_ops WHERE space_id = ? AND version > ? ORDER BY version ASC, seq ASC'),
      opsDeleteAll:  db.prepare('DELETE FROM space_ops WHERE space_id = ?'),
      opsInsert:     db.prepare('INSERT INTO space_ops (space_id, version, data, created_at, actor, actor_type, actor_label) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      opsCount:      db.prepare('SELECT COUNT(*) as cnt FROM space_ops WHERE space_id = ?'),
      opsTrim:       db.prepare('DELETE FROM space_ops WHERE space_id = ? AND seq IN (SELECT seq FROM space_ops WHERE space_id = ? ORDER BY seq ASC LIMIT ?)'),
      opsTrimAged:   db.prepare('DELETE FROM space_ops WHERE space_id = ? AND created_at < ?'),
    }
    return _s
  }

  const loadSpaceMeta = async (spaceId) => rowToMeta(s().selectById.get(spaceId))

  // A trashed space still owns its id: the name is not free again until the
  // space is restored or purged, so writing meta over it is refused.
  const refuseIfTrashed = (spaceId) => {
    if (s().selectAnyById.get(spaceId)?.deleted_at) {
      throw Object.assign(new Error(`"${spaceId}" is in the trash. Restore it, or purge it, before using the name again.`), { status: 409, code: 'space_in_trash' })
    }
  }

  const saveSpaceMeta = async (spaceId, meta) => {
    refuseIfTrashed(spaceId)
    s().upsert.run(
      spaceId,
      meta.slug ?? null,
      meta.label ?? '',
      meta.permanent ? 1 : 0,
      meta.allowEdits !== false ? 1 : 0,
      meta.isPublic ? 1 : 0,
      normalizeSpaceKind(meta.kind),
      meta.publishedProjectId ?? null,
      meta.previewImageAssetId ?? null,
      meta.sceneVersion ?? 0,
      meta.createdAt ?? Date.now(),
      meta.updatedAt ?? Date.now(),
      meta.lastTouchedAt ?? Date.now(),
      meta.ownerUserId ?? null,
      meta.openInscriptions ? 1 : 0,
      serializeTrusted(meta.trustedUserIds)
    )
    const { spaceDir } = getSpacePaths(spaceId)
    await ensureDir(spaceDir)
  }

  const spaceExists = async (spaceId) => Boolean(s().selectExists.get(spaceId))

  const findSpaceBySlug = async (slug) => rowToMeta(s().selectBySlug.get(slug))

  const upsertSpaceMeta = async (spaceId, updates = {}) => {
    const db = getDb()
    const { insert, update, selectById } = s()
    const now = Date.now()
    return db.transaction(() => {
      const row = selectById.get(spaceId)
      if (!row) {
        refuseIfTrashed(spaceId)
        const meta = buildMeta(spaceId, updates)
        insert.run(spaceId, meta.slug ?? null, meta.label, meta.permanent ? 1 : 0, meta.allowEdits !== false ? 1 : 0, meta.isPublic ? 1 : 0, meta.kind, meta.publishedProjectId ?? null, meta.previewImageAssetId ?? null, meta.sceneVersion ?? 0, meta.createdAt, meta.updatedAt, meta.lastTouchedAt, meta.ownerUserId ?? null, meta.openInscriptions ? 1 : 0, serializeTrusted(meta.trustedUserIds))
        return meta
      }
      const nextSlug      = 'slug'             in updates ? (updates.slug ?? null)                                                                    : row.slug
      const nextLabel     = 'label'            in updates ? (updates.label ?? '')                                                                    : row.label
      const nextPermanent = 'permanent'        in updates ? (updates.permanent ? 1 : 0)                                                             : row.permanent
      const nextEdits     = 'allowEdits'       in updates ? (updates.allowEdits !== false ? 1 : 0)                                                  : row.allow_edits
      const nextPublic    = 'isPublic'         in updates ? (updates.isPublic ? 1 : 0)                                                               : row.is_public
      const nextKind      = 'kind'             in updates ? normalizeSpaceKind(updates.kind)                                                          : normalizeSpaceKind(row.kind)
      const nextPublished = 'publishedProjectId' in updates ? (updates.publishedProjectId ?? null)                                                   : row.published_project_id
      const nextPreview   = 'previewImageAssetId' in updates ? (updates.previewImageAssetId ?? null)                                                 : row.preview_image_asset_id
      const nextVersion   = 'sceneVersion'     in updates ? (Number.isFinite(Number(updates.sceneVersion)) ? Number(updates.sceneVersion) : row.scene_version) : row.scene_version
      const nextTouched   = updates.touch !== false ? now : row.last_touched_at
      const nextOwner     = 'ownerUserId'      in updates ? (updates.ownerUserId ?? null)                                                            : row.owner_user_id
      const nextInscribe  = 'openInscriptions' in updates ? (updates.openInscriptions ? 1 : 0)                                                       : row.open_inscriptions
      const nextArchived  = 'archived'         in updates ? (updates.archived ? (row.archived_at || now) : null)                                       : (row.archived_at ?? null)
      const nextTrusted   = 'trustedUserIds'   in updates ? serializeTrusted(updates.trustedUserIds)                                                       : (row.trusted_user_ids ?? null)
      const nextBlurb     = 'blurb'            in updates ? (updates.blurb ?? null)                                                                  : (row.blurb ?? null)
      db.prepare('UPDATE spaces SET archived_at=?, blurb=? WHERE id=?').run(nextArchived, nextBlurb, spaceId)
      update.run(nextSlug, nextLabel, nextPermanent, nextEdits, nextPublic, nextKind, nextPublished, nextPreview, nextVersion, now, nextTouched, nextOwner, nextInscribe, nextTrusted, spaceId)
      return rowToMeta({ ...row, slug: nextSlug, label: nextLabel, permanent: nextPermanent, allow_edits: nextEdits, is_public: nextPublic, kind: nextKind, published_project_id: nextPublished, preview_image_asset_id: nextPreview, scene_version: nextVersion, updated_at: now, last_touched_at: nextTouched, owner_user_id: nextOwner, open_inscriptions: nextInscribe, trusted_user_ids: nextTrusted, archived_at: nextArchived, blurb: nextBlurb })
    })()
  }

  const ensureDefaultSpace = async () => {
    const id = normalizeSpaceId(defaultSpaceId) || defaultSpaceId
    if (!await loadSpaceMeta(id)) {
      await saveSpaceMeta(id, buildMeta(id, { label: 'Main Space', permanent: true }))
    }
    const { spaceDir, assetsDir } = getSpacePaths(id)
    await ensureDir(spaceDir)
    await ensureDir(assetsDir)
  }

  const ensureSpaceScene = async (spaceId) => {
    const { scenePath, assetsDir } = getSpacePaths(spaceId)
    await ensureDir(path.dirname(scenePath))
    await ensureDir(assetsDir)
    try {
      await fsp.access(scenePath)
    } catch (error) {
      if (error.code === 'ENOENT') await writeJson(scenePath, blankScene)
      else throw error
    }
  }

  const ensureSpaceWritable = async (spaceId) => {
    const meta = await loadSpaceMeta(spaceId)
    if (meta?.allowEdits === false) {
      const error = new Error('Space is read-only.')
      error.status = 403
      throw error
    }
    return meta
  }

  const listSpaces = async () => s().selectAll.all().map(rowToMeta)

  const countSpacesOwnedBy = (userId) => {
    if (!userId) return 0
    return s().countByOwner.get(userId)?.cnt || 0
  }

  const deleteSpace = async (spaceId) => {
    s().deleteById.run(spaceId)
    commonsStore.deleteBySpace(spaceId)
    const { spaceDir } = getSpacePaths(spaceId)
    await fsp.rm(spaceDir, { recursive: true, force: true })
  }

  // ── The space trash ──────────────────────────────────────────────────────
  // Same promise as a project's: delete marks, it does not shred. The space AND
  // its projects share ONE timestamp, which is what lets a restore bring back
  // exactly the work that went with the space — a project the owner trashed
  // on its own, earlier, stays in the project trash.
  const protectedReason = (meta) => {
    if (!meta) return null
    if (meta.permanent) return 'permanent'
    if (meta.kind === 'global') return 'global'
    if (meta.kind === 'sandbox') return 'sandbox'
    if (meta.id === (normalizeSpaceId(defaultSpaceId) || defaultSpaceId)) return 'front-room'
    return null
  }

  const trashSpace = async (spaceId) => {
    const meta = rowToMeta(s().selectById.get(spaceId))
    if (!meta) return null
    const reason = protectedReason(meta)
    if (reason) {
      throw Object.assign(new Error(`"${spaceId}" is a ${reason} space and cannot be deleted.`), { status: 409, code: 'space_protected', reason })
    }
    return moveToTrash(spaceId)
  }

  // The trash itself, with no protection check: trashSpace (a person's delete)
  // checks first; the idle sweep has its own rules (sweepKeepReason) and may
  // trash a guest sandbox, which no person can delete by hand.
  const moveToTrash = (spaceId) => {
    const db = getDb()
    // The stamp is what ties a project to THIS trashing, so it must differ from
    // any stamp already on the space's projects (one trashed on its own in the
    // same millisecond would otherwise come back with the space).
    let now = Date.now()
    while (s().countProjectsTrashedWith.get(spaceId, now)?.cnt) now += 1
    let projects = 0
    db.transaction(() => {
      projects = s().trashProjectsOf.run(now, now, spaceId).changes
      s().softDeleteSpace.run(now, now, spaceId)
    })()
    return { deletedAt: now, restorableUntil: now + SPACE_TRASH_TTL_MS, projects }
  }

  const restoreSpace = async (spaceId) => {
    const db = getDb()
    const row = s().selectAnyById.get(spaceId)
    if (!row || !row.deleted_at) return null
    const now = Date.now()
    let projects = 0
    db.transaction(() => {
      projects = s().restoreProjectsOf.run(now, spaceId, row.deleted_at).changes
      s().restoreSpaceRow.run(now, now, spaceId)
    })()
    return { space: rowToMeta(s().selectAnyById.get(spaceId)), projects }
  }

  // Trashed spaces, each with the number of projects that went with it, and of the orders in it.
  const listTrashedSpaces = async () =>
    s().selectTrashedSpaces.all().map((row) => ({
      ...rowToMeta(row),
      projectCount: s().countProjectsTrashedWith.get(row.id, row.deleted_at)?.cnt || 0,
      orderCount: countOrders(row.id)
    }))

  const loadTrashedSpaceMeta = async (spaceId) => {
    const row = s().selectAnyById.get(spaceId)
    return row?.deleted_at ? rowToMeta(row) : null
  }

  // What a delete would take: shown in the confirm so the owner reads it
  // before the click. Bytes are the space's own directory (scene, assets,
  // project documents); blobs shared by content hash live outside it.
  const spaceFootprint = async (spaceId) => {
    const { spaceDir } = getSpacePaths(spaceId)
    let bytes = 0
    const walk = async (dir) => {
      let entries
      try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.isFile()) {
          try { bytes += (await fsp.stat(full)).size } catch { /* vanished mid-walk */ }
        }
      }
    }
    await walk(spaceDir)
    return { projects: s().countLiveProjects.get(spaceId)?.cnt || 0, orders: countOrders(spaceId), bytes }
  }

  // The only path that removes a space's bytes. The sweep calls it for spaces
  // past the hold; the purge route calls it for one the owner names.
  const purgeTrashedSpace = async (spaceId) => {
    const row = s().selectAnyById.get(spaceId)
    if (!row?.deleted_at) return false
    await deleteSpace(spaceId)
    return true
  }

  const purgeSpaceTrash = async ({ now = Date.now(), ttlMs = SPACE_TRASH_TTL_MS } = {}) => {
    const rows = s().selectPurgeableSpaces.all(now - ttlMs)
    for (const { id } of rows) {
      const owner = sweepOwner(s().selectAnyById.get(id))
      await deleteSpace(id)
      sweepReport({ at: now, spaceId: id, action: 'purged', reason: 'trash hold over', owner })
    }
    return rows.map((r) => r.id)
  }

  // ── The idle sweep ───────────────────────────────────────────────────────
  // Its purpose is clearing abandoned guest spaces. Until 2026-10-21 it
  // hard-deleted every non-permanent space idle past SPACE_TTL_MS, and on
  // 2026-10-20 that took the published donation page the landing links to.
  // Now: a space someone can reach or that holds work is skipped and
  // reported; everything else goes to the space trash (same restore as a
  // manual delete) and only purgeSpaceTrash removes bytes, 30 days later.
  const SWEEP_DAY_MS = 24 * 60 * 60 * 1000
  const sweepOwner = (row) => row?.owner_user_id || (row?.kind === 'sandbox' ? 'guest' : 'none')

  // Why the sweep keeps this space however idle it is, or null.
  const sweepKeepReason = (row, linked) => {
    if (row.id === (normalizeSpaceId(defaultSpaceId) || defaultSpaceId)) return 'front room'
    if (row.published_project_id) return 'published'
    if (row.is_public) return 'publicly listed'
    if (linked.has(row.id)) return 'linked from the site'
    if (row.has_domain) return 'linked: own domain'
    if (row.has_repo_link) return 'linked: repository'
    if (row.slug) return 'linked: named address'
    if (row.content_projects > 0) return `holds ${row.content_projects} project(s) with content`
    if (row.orders > 0) return `holds ${row.orders} order(s)`
    return null
  }

  // When the sweep reaches a row: the sandbox TTL for a sandbox (the shorter
  // of the two when both are set), the default TTL for any other space.
  const sweepTtlFor = (row) => {
    const ttls = [defaultTtlMs]
    if (row.kind === 'sandbox') ttls.push(sandboxTtlMs)
    const set = ttls.filter((ms) => ms > 0)
    return set.length ? Math.min(...set) : 0
  }

  // Every space the sweep reaches before now + horizonMs, and what it will do
  // to each: one function feeds both the sweep and the admin's "due" list, so
  // the list cannot say something the sweep then does differently.
  const sweepPlan = ({ now = Date.now(), horizonMs = 0, sandboxesOnly = false } = {}) => {
    const shortest = [defaultTtlMs, sandboxTtlMs].filter((ms) => ms > 0)
    if (!shortest.length) return []
    const kept = new Set(keptSpaceIds())
    const linked = new Set(linkedSpaceIds())
    const horizon = now + Math.max(0, horizonMs)
    return s().selectSweepable.all(horizon - Math.min(...shortest))
      .filter((row) => !kept.has(row.id) && (!sandboxesOnly || row.kind === 'sandbox'))
      .map((row) => {
        const ttl = sweepTtlFor(row)
        if (!ttl) return null
        const dueAt = row.last_touched_at + ttl
        if (!(dueAt < horizon)) return null
        const keep = sweepKeepReason(row, linked)
        return {
          spaceId: row.id,
          label: row.label || row.id,
          kind: normalizeSpaceKind(row.kind),
          owner: sweepOwner(row),
          lastTouchedAt: row.last_touched_at,
          dueAt,
          action: keep ? 'skip' : 'trash',
          reason: keep || `idle ${Math.floor((now - row.last_touched_at) / SWEEP_DAY_MS)} days`
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.dueAt - b.dueAt || a.spaceId.localeCompare(b.spaceId))
  }

  // One line per act, in the server log and in sweep_log (the admin's list).
  const sweepReport = ({ at, spaceId, action, reason, owner }) => {
    s().insertSweepLog.run(at, spaceId, action, reason, owner)
    log.info(`[sweep] ${action} space=${spaceId} reason="${reason}" owner=${owner}`)
  }

  // A kept space is reported again only once a day: the sweep runs every half
  // hour and would otherwise write the same line 48 times.
  const SKIP_REPORT_EVERY_MS = SWEEP_DAY_MS

  const pruneSpaces = async ({ now = Date.now(), sandboxesOnly = false } = {}) => {
    const trashed = []
    for (const entry of sweepPlan({ now, sandboxesOnly })) {
      if (entry.action === 'skip') {
        const last = s().lastSweepLogFor.get(entry.spaceId, 'skipped', entry.reason)?.at
        if (last && now - last < SKIP_REPORT_EVERY_MS) continue
        sweepReport({ at: now, spaceId: entry.spaceId, action: 'skipped', reason: entry.reason, owner: entry.owner })
        continue
      }
      moveToTrash(entry.spaceId)
      sweepReport({ at: now, spaceId: entry.spaceId, action: 'trashed', reason: entry.reason, owner: entry.owner })
      trashed.push(entry.spaceId)
    }
    return trashed
  }

  const listSweepLog = ({ limit = 200 } = {}) =>
    s().selectSweepLog.all(Math.max(1, Math.min(1000, Number(limit) || 200))).map((row) => ({
      at: row.at, spaceId: row.space_id, action: row.action, reason: row.reason, owner: row.owner
    }))

  // Re-home a space under a new id — row, children (ops, projects), and the
  // whole directory (scene, assets, project dirs). Powers guest→account
  // sandbox promotion; the target id must not exist (caller deletes first).
  const moveSpace = async (fromId, toId, overrides = {}) => {
    const db = getDb()
    const row = s().selectById.get(fromId)
    if (!row || fromId === toId) return null
    if (s().selectExists.get(toId)) {
      throw new Error(`Cannot move space: target "${toId}" already exists.`)
    }
    const meta = { ...rowToMeta(row), ...overrides, id: toId }
    const now = Date.now()
    db.transaction(() => {
      s().insert.run(toId, meta.slug ?? null, meta.label, meta.permanent ? 1 : 0, meta.allowEdits !== false ? 1 : 0,
        meta.isPublic ? 1 : 0, normalizeSpaceKind(meta.kind), meta.publishedProjectId ?? null,
        meta.previewImageAssetId ?? null, meta.sceneVersion ?? 0, row.created_at, now, now,
        meta.ownerUserId ?? null, meta.openInscriptions ? 1 : 0, serializeTrusted(meta.trustedUserIds))
      db.prepare('UPDATE space_ops SET space_id = ? WHERE space_id = ?').run(toId, fromId)
      db.prepare('UPDATE projects SET space_id = ? WHERE space_id = ?').run(toId, fromId)
      commonsStore.updateSpaceId(fromId, toId)
      moveOrders(fromId, toId)
      s().deleteById.run(fromId)
    })()
    const { spaceDir: fromDir } = getSpacePaths(fromId)
    const { spaceDir: toDir } = getSpacePaths(toId)
    try {
      await fsp.rm(toDir, { recursive: true, force: true })
      await fsp.rename(fromDir, toDir)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      // No directory yet (row-only space) — nothing on disk to carry over.
    }
    return loadSpaceMeta(toId)
  }

  // Powers the admin hub's collapsed sandbox row: how many exist, how many
  // the TTL sweep would remove right now.
  const getSandboxStats = () => {
    const total = s().countSandboxes.get()?.cnt || 0
    const stale = sandboxTtlMs ? s().selectStaleSandbox.all(Date.now() - sandboxTtlMs).length : 0
    return { total, stale }
  }

  // The admin's "purge stale sandboxes" button: the same sweep, sandboxes only,
  // so it trashes and reports exactly as the timer does.
  const pruneStaleSandboxes = async () => {
    if (!sandboxTtlMs) return []
    return pruneSpaces({ sandboxesOnly: true })
  }

  // Archive + revive: long-idle account sandboxes fold down to a scene
  // snapshot instead of occupying a space row forever — ensureOwnSandbox
  // restores the snapshot when the owner comes back. Sandboxes holding Studio
  // projects are still left alone: a snapshot does now carry their documents,
  // but folding somebody's real work down to a backup is a bigger call than a
  // TTL sweep gets to make on its own.
  const archiveIdleAccountSandboxes = async () => {
    if (!accountSandboxTtlMs) return []
    const rows = s().selectIdleAccountSandbox.all(Date.now() - accountSandboxTtlMs)
    const archived = []
    for (const row of rows) {
      if ((s().countProjectsInSpace.get(row.id)?.cnt || 0) > 0) continue
      if ((row.scene_version || 0) > 0) await takeRestorePoint(row.id, { reason: 'sandbox-archived', actor: serverActor('sandbox-archive'), keep: 1 })
      await deleteSpace(row.id)
      archived.push(row.id)
    }
    return archived
  }

  // Snapshots — restore points for every space. They began as vandalism
  // insurance for the communal open space; since 2026-09-16 every space gets
  // one before each whole replace (PUT scene/document, sync pull, restore)
  // and before the first change of each new burst of editing (spaceHistory.js),
  // so any change anyone makes can be undone.
  //
  // A snapshot holds the scene AND every project document in the space: what
  // people make (photos, text, placed objects) lives in a PROJECT document,
  // not in scene.json, so a scene-only snapshot restored an empty room.
  //
  // Asset BYTES stay out on purpose: they are content-addressed files in the
  // space's own store, and copying them into every snapshot would multiply
  // the heaviest bytes on disk. Restored JSON names the same asset ids, and
  // scripts/gc-space-blobs.mjs keeps every blob a kept snapshot mentions. The
  // small per-project asset manifests (assets/<sha>.json) DO go in: a project
  // asset is only served while its manifest exists, so an image whose
  // manifest was deleted would come back as a broken picture.
  //
  // Growth: a scene snapshot is a few KB, a project document runs to ~30 KB,
  // so a five-project space costs ~150 KB per snapshot; retention (below)
  // caps a space at ~60 of them.
  //
  // The files live outside spacesDir so they never look like spaces.
  const snapshotsDir = path.resolve(spacesDir, '..', 'snapshots')

  // v2 snapshot files are an envelope: { snapshotVersion, id, takenAt, reason,
  // actor, counts, scene, projects: [{ id, meta, document, assets }] }.
  // Everything written before v2 is a bare scene object — still readable (v1).
  // `id`, `reason`, `actor`, `counts` and `assets` are additions an older
  // build simply ignores, so the envelope version did not move.
  const SNAPSHOT_VERSION = 2

  // The id is the file name: an ISO time with the separators a file name
  // cannot hold swapped for '-', plus a short suffix when two land in one
  // millisecond. Checked before it is ever joined into a path.
  const SNAPSHOT_ID_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(?:-[a-z0-9]{1,12})?$/
  const isValidSnapshotId = (value) => typeof value === 'string' && SNAPSHOT_ID_REGEX.test(value)
  const snapshotIdToMs = (id) => {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(String(id || ''))
    if (!match) return null
    const ms = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`)
    return Number.isFinite(ms) ? ms : null
  }

  // Retention: the newest 30, plus the newest of each UTC day for the last 30
  // days. A busy afternoon cannot push yesterday out, and a quiet month still
  // keeps a point per day it was touched. An explicit `keep` (the idle-sandbox
  // archive, keep: 1) is a plain count instead.
  const SNAPSHOT_KEEP_RECENT = 30
  const SNAPSHOT_KEEP_DAYS = 30
  const DAY_MS = 24 * 60 * 60 * 1000
  const selectSnapshotsToKeep = (ids, { keep = null, now = Date.now() } = {}) => {
    const sorted = [...ids].sort()
    if (Number.isInteger(keep) && keep >= 0) return new Set(sorted.slice(Math.max(0, sorted.length - keep)))
    const kept = new Set(sorted.slice(Math.max(0, sorted.length - SNAPSHOT_KEEP_RECENT)))
    const newestPerDay = new Map()
    for (const id of sorted) {
      const ms = snapshotIdToMs(id)
      // An unreadable name is not ours to judge — keep it rather than guess.
      if (ms === null) { kept.add(id); continue }
      if (now - ms > SNAPSHOT_KEEP_DAYS * DAY_MS) continue
      newestPerDay.set(id.slice(0, 10), id)
    }
    for (const id of newestPerDay.values()) kept.add(id)
    return kept
  }

  const listSnapshotFileIds = async (spaceId) => {
    try {
      return (await fsp.readdir(path.join(snapshotsDir, spaceId)))
        .filter(name => name.endsWith('.json'))
        .map(name => name.slice(0, -5))
        .sort()
    } catch {
      return []
    }
  }

  const pruneSpaceSnapshots = async (spaceId, { keep = null, now = Date.now() } = {}) => {
    const ids = await listSnapshotFileIds(spaceId)
    const kept = selectSnapshotsToKeep(ids, { keep, now })
    const removed = ids.filter(id => !kept.has(id))
    await Promise.all(removed.map(id => fsp.rm(path.join(snapshotsDir, spaceId, `${id}.json`), { force: true })))
    for (const id of removed) snapshotSummaryCache.delete(`${spaceId}/${id}`)
    return removed
  }

  // The per-project asset manifests, keyed by asset id. Small JSON, read raw.
  const readProjectAssetManifests = async (spaceId, projectId) => {
    const { assetsDir } = getProjectPaths(spacesDir, spaceId, projectId)
    const manifests = {}
    let names = []
    try { names = await fsp.readdir(assetsDir) } catch { return manifests }
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const assetId = name.slice(0, -5)
      if (!isValidAssetId(assetId)) continue
      const meta = await readJson(path.join(assetsDir, name), null)
      if (meta && typeof meta === 'object') manifests[assetId] = meta
    }
    return manifests
  }

  // Read the documents RAW, not through readProjectDocument: a backup keeps
  // the file exactly as it is on disk, not this build's normalised view of it.
  const readSpaceProjectDocuments = async (spaceId) => {
    const entries = []
    for (const meta of await listProjectsInSpace(spacesDir, spaceId)) {
      const { documentPath } = getProjectPaths(spacesDir, spaceId, meta.id)
      const document = await readJson(documentPath, null)
      if (!document) continue
      const assets = await readProjectAssetManifests(spaceId, meta.id)
      entries.push({ id: meta.id, meta, document, ...(Object.keys(assets).length ? { assets } : {}) })
    }
    return entries
  }

  const countDocumentItems = (document) => {
    const size = (value) => Array.isArray(value) ? value.length : (value && typeof value === 'object' ? Object.keys(value).length : 0)
    return size(document?.entities) + size(document?.nodes)
  }

  const summarizeSnapshotPayload = (id, payload) => {
    const v2 = payload?.snapshotVersion === SNAPSHOT_VERSION
    const scene = v2 ? payload.scene : payload
    const projects = v2 && Array.isArray(payload.projects) ? payload.projects : []
    const ms = snapshotIdToMs(id)
    return {
      id,
      takenAt: ms !== null ? new Date(ms).toISOString() : null,
      reason: (v2 && payload.reason) || (v2 ? 'snapshot' : 'snapshot (old format)'),
      actor: (v2 && payload.actor) || null,
      objects: Array.isArray(scene?.objects) ? scene.objects.length : 0,
      projects: projects.map(entry => ({
        id: entry?.id || entry?.meta?.id || null,
        title: entry?.meta?.title || entry?.document?.projectMeta?.title || null,
        items: countDocumentItems(entry?.document)
      }))
    }
  }

  // Snapshot files never change once written, so a list request parses each
  // one once per process. Bounded, because a long-running server sees many.
  const SNAPSHOT_SUMMARY_CACHE_MAX = 2000
  const snapshotSummaryCache = new Map()

  // Take a restore point. `reason` says why (before-scene-replace,
  // before-change, daily, …) and `actor` who caused it (opActor.js shape).
  // Returns the summary — id, takenAt, reason, actor, counts — plus `file`,
  // or null when the space holds nothing to save yet.
  const takeRestorePoint = async (spaceId, { reason = 'snapshot', actor = null, keep = null, now = Date.now() } = {}) => {
    const { scenePath } = getSpacePaths(spaceId)
    const scene = await readJson(scenePath, null)
    const projects = await readSpaceProjectDocuments(spaceId)
    if (!scene && !projects.length) return null
    const dir = path.join(snapshotsDir, spaceId)
    await ensureDir(dir)
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-')
    let id = stamp
    if (fs.existsSync(path.join(dir, `${id}.json`))) id = `${stamp}-${crypto.randomBytes(3).toString('hex')}`
    const file = path.join(dir, `${id}.json`)
    const publicActor = actor ? { subject: actor.actor || actor.subject || null, type: actor.type || null, label: actor.label || null } : null
    const payload = {
      snapshotVersion: SNAPSHOT_VERSION,
      id,
      takenAt: stamp,
      reason: String(reason || 'snapshot').slice(0, 80),
      actor: publicActor,
      scene,
      projects
    }
    await writeJson(file, payload)
    await pruneSpaceSnapshots(spaceId, { keep, now })
    const summary = summarizeSnapshotPayload(id, payload)
    return { ...summary, file }
  }

  // Kept for its callers: returns the file path it wrote, or null.
  const snapshotSpaceScene = async (spaceId, options = {}) => {
    const point = await takeRestorePoint(spaceId, { reason: 'snapshot', ...options })
    return point ? point.file : null
  }

  // Newest first — the order a person reads a history in.
  const listSpaceSnapshots = async (spaceId) => {
    const ids = await listSnapshotFileIds(spaceId)
    const out = []
    for (const id of ids.reverse()) {
      const key = `${spaceId}/${id}`
      let summary = snapshotSummaryCache.get(key)
      if (!summary) {
        const payload = await readJson(path.join(snapshotsDir, spaceId, `${id}.json`), null)
        if (!payload) continue
        summary = summarizeSnapshotPayload(id, payload)
        if (snapshotSummaryCache.size >= SNAPSHOT_SUMMARY_CACHE_MAX) {
          snapshotSummaryCache.delete(snapshotSummaryCache.keys().next().value)
        }
        snapshotSummaryCache.set(key, summary)
      }
      out.push(summary)
    }
    return out
  }

  const readSnapshotFile = async (spaceId, id) => {
    const payload = await readJson(path.join(snapshotsDir, spaceId, `${id}.json`), null)
    if (!payload) return null
    // A v1 file IS the scene; it never carried projects.
    if (payload.snapshotVersion !== SNAPSHOT_VERSION) {
      return { id, scene: payload, projects: [], takenAt: id, reason: null, actor: null }
    }
    const projects = Array.isArray(payload.projects) ? payload.projects : []
    if (!payload.scene && !projects.length) return null
    return {
      id,
      scene: payload.scene || null,
      projects,
      takenAt: id,
      reason: payload.reason || null,
      actor: payload.actor || null
    }
  }

  // One restore point by id, or null. An id that is not the shape we write is
  // refused before it is joined into a path.
  const readSpaceSnapshot = async (spaceId, snapshotId) => {
    if (!isValidSnapshotId(snapshotId)) return null
    return readSnapshotFile(spaceId, snapshotId)
  }

  const readLatestSpaceSnapshot = async (spaceId) => {
    const ids = await listSnapshotFileIds(spaceId)
    const latest = ids[ids.length - 1]
    if (!latest) return null
    return readSnapshotFile(spaceId, latest)
  }

  // A manifest comes back only when its bytes are still here — a manifest
  // naming a missing blob would turn a clean 404 into a broken read.
  const restoreProjectAssetManifests = async (spaceId, projectId, assets) => {
    if (!assets || typeof assets !== 'object') return 0
    const { assetsDir } = getProjectPaths(spacesDir, spaceId, projectId)
    const blobsDir = path.join(spacesDir, spaceId, 'blobs')
    let restored = 0
    for (const [assetId, meta] of Object.entries(assets)) {
      if (!isValidAssetId(assetId) || !meta || typeof meta !== 'object') continue
      const manifestPath = path.join(assetsDir, `${assetId}.json`)
      if (fs.existsSync(manifestPath)) continue
      if (!fs.existsSync(path.join(blobsDir, assetId)) && !fs.existsSync(path.join(assetsDir, assetId))) continue
      await ensureDir(assetsDir)
      await writeJson(manifestPath, meta)
      restored += 1
    }
    return restored
  }

  // The restore half, symmetric with replaceSceneAndBroadcast and shaped like
  // PUT /api/projects/:id/document: the document goes back to disk, a
  // `replaceDocument` reset op is appended, and documentVersion is bumped so a
  // client that is still holding the wiped copy resyncs instead of believing
  // it is current. Returns what the caller needs to broadcast — the SSE emit
  // belongs to the route (spaceRoutes' restore-snapshot), not to the store.
  const restoreSpaceProjectDocuments = async (spaceId, projects = [], { maxOpHistory = 500, maxOpAgeMs = 0, actor = null } = {}) => {
    const restored = []
    for (const entry of (Array.isArray(projects) ? projects : [])) {
      const projectId = normalizeProjectId(entry?.id || entry?.meta?.id || '')
      const document = entry?.document
      if (!projectId || !document || typeof document !== 'object') continue
      const meta = entry.meta || {}
      await ensureProject(spacesDir, spaceId, projectId, {
        slug: meta.slug ?? null,
        title: meta.title,
        source: meta.source,
        // Only lands on a project created here (ensureProject never rewrites
        // an existing row's visibility) — a private project restored from a
        // snapshot or arriving from a file must come back private.
        ...(meta.visibility === 'private' ? { visibility: 'private' } : {})
      })
      // The same guarded write as PUT /api/projects/:id/document
      // (projectWrite.js): the version is read, and the reset op and the new
      // version committed, while no other server on this data folder can
      // write the project.
      const { withProjectWriteLock, commitProjectWrite } = require('./projectWrite')
      const landed = await withProjectWriteLock({ spacesDir, spaceId, projectId, log: logger }, async () => {
        const current = await loadProjectMeta(spacesDir, spaceId, projectId)
        const baseVersion = Number(current?.documentVersion) || 0
        const version = baseVersion + 1
        await restoreProjectAssetManifests(spaceId, projectId, entry.assets)
        const resetOp = {
          opId: crypto.randomUUID?.() || `project-op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          clientId: 'server',
          type: 'replaceDocument',
          payload: { document },
          version,
          timestamp: Date.now()
        }
        const committed = await commitProjectWrite({
          spacesDir, spaceId, projectId, baseVersion, ops: [resetOp], document,
          maxHistory: maxOpHistory, maxAgeMs: maxOpAgeMs, actor, log: logger
        })
        if (!committed.ok) {
          throw Object.assign(new Error(`Project ${projectId} changed while it was being restored. Restore again.`), { status: 409 })
        }
        return { version, resetOp }
      })
      restored.push({ projectId, version: landed.version, ops: [landed.resetOp] })
    }
    return restored
  }

  const readOpsHistory = async (spaceId) =>
    s().opsSelect.all(spaceId).map(row => JSON.parse(row.data))

  // Pushes the version filter into SQL via the existing (space_id, version)
  // index instead of reading+parsing the whole retained history and
  // filtering in JS -- used by GET /ops?since=, the most frequent read of
  // this table (2026-07-17 perf audit).
  const readOpsHistorySince = async (spaceId, since) =>
    s().opsSelectSince.all(spaceId, since).map(row => JSON.parse(row.data))

  const writeOpsHistory = async (spaceId, ops) => {
    const { opsDeleteAll, opsInsert } = s()
    const now = Date.now()
    getDb().transaction(() => {
      opsDeleteAll.run(spaceId)
      for (const op of (Array.isArray(ops) ? ops : [])) {
        opsInsert.run(spaceId, op.version ?? 0, JSON.stringify(op), op.timestamp ?? now, null, null, null)
      }
    })()
  }

  // maxAgeMs bounds the window by age as well as count; 0 disables it. Same
  // reasoning as appendProjectOps in projectStore.js — counting alone ties how
  // long history (and every asset it mentions) survives to how busy the space
  // is, so a dormant space keeps its last ops forever.
  // `actor` is who the server says made these ops (opActor.js) — a column
  // beside the op, never a field inside it, so what a client reads back from
  // GET /ops is exactly the shape it always was.
  const appendOpsHistory = async (spaceId, newOps = [], maxHistory = 500, maxAgeMs = 0, actor = null) => {
    if (!Array.isArray(newOps) || newOps.length === 0) return
    const { opsInsert, opsCount, opsTrim, opsTrimAged } = s()
    const now = Date.now()
    getDb().transaction(() => {
      for (const op of newOps) {
        opsInsert.run(spaceId, op.version ?? 0, JSON.stringify(op), op.timestamp ?? now,
          actor?.actor ?? null, actor?.type ?? null, actor?.label ?? null)
      }
      const { cnt } = opsCount.get(spaceId)
      if (cnt > maxHistory) opsTrim.run(spaceId, spaceId, cnt - maxHistory)
      if (maxAgeMs > 0) opsTrimAged.run(spaceId, now - maxAgeMs)
    })()
  }

  /*
   * Ops beyond the version their space's scene stands at — the scene twin of
   * projectStore.js "Ops beyond the version" (same rule, same reasons).
   *
   * spaces.scene_version is the truth: it is what every reader and follower
   * was told. Rows in space_ops above it were never part of the scene anyone
   * was shown, so they are moved whole into space_ops_quarantine with the
   * version the space stood at and the reason, and logged. Nothing is deleted.
   * The old scene write (scene.json, then ops, then version, as three
   * commits) left such rows when it was cut off between its steps or when two
   * servers wrote one space at once (audit 2026-10-09, data F1); every later
   * write then failed the UNIQUE (space_id, version) index with a 500.
   */
  const SCENE_ORPHAN_REASON = 'ops above the version the scene stands at (two writers on one data folder, or a scene write cut off between its steps)'

  let _sq = null
  let _sqDb = null
  const sq = () => {
    const db = getDb()
    if (_sq && _sqDb === db) return _sq
    _sqDb = db
    _sq = {
      orphans:        db.prepare('SELECT * FROM space_ops WHERE space_id = ? AND version > ? ORDER BY version ASC, seq ASC'),
      quarantine:     db.prepare('INSERT INTO space_ops_quarantine (space_id, version, data, created_at, actor, actor_type, actor_label, original_seq, document_version, reason, quarantined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      dropOrphans:    db.prepare('DELETE FROM space_ops WHERE space_id = ? AND version > ?'),
      orphanedSpaces: db.prepare('SELECT s.id AS id FROM spaces s JOIN space_ops o ON o.space_id = s.id AND o.version > s.scene_version GROUP BY s.id'),
      versionOf:      db.prepare('SELECT scene_version, deleted_at FROM spaces WHERE id = ?'),
      bumpVersion:    db.prepare('UPDATE spaces SET scene_version = ?, updated_at = ?, last_touched_at = ? WHERE id = ?'),
      listQuarantined: db.prepare('SELECT * FROM space_ops_quarantine WHERE space_id = ? ORDER BY version ASC, seq ASC')
    }
    return _sq
  }

  // Inside a transaction only (two statements that make sense together).
  const quarantineOrphanSceneOpsInTx = (spaceId, sceneVersion, reason = SCENE_ORPHAN_REASON) => {
    const rows = sq().orphans.all(spaceId, sceneVersion)
    if (!rows.length) return null
    const at = Date.now()
    for (const row of rows) {
      sq().quarantine.run(spaceId, row.version, row.data, row.created_at, row.actor ?? null, row.actor_type ?? null, row.actor_label ?? null, row.seq, sceneVersion, reason, at)
    }
    sq().dropOrphans.run(spaceId, sceneVersion)
    return { spaceId, sceneVersion, moved: rows.length, from: rows[0].version, to: rows[rows.length - 1].version, reason }
  }

  const describeSceneQuarantine = (healed) =>
    `[spaces] ${healed.spaceId}: ${healed.moved} op(s) v${healed.from}–v${healed.to} were above the version its scene stands at (v${healed.sceneVersion}) — moved to space_ops_quarantine, scene kept as it is. Reason: ${healed.reason}`

  /** At startup: every space with ops above its scene version, healed and said. */
  const healOrphanSpaceOps = ({ log = null } = {}) => {
    const healed = []
    for (const row of sq().orphanedSpaces.all()) {
      const result = getDb().transaction(() => {
        const current = sq().versionOf.get(row.id)
        return current ? quarantineOrphanSceneOpsInTx(row.id, Number(current.scene_version) || 0) : null
      }, { immediate: true })()
      if (result) {
        healed.push(result)
        log?.warn?.(describeSceneQuarantine(result))
      }
    }
    return healed
  }

  const listQuarantinedSceneOps = (spaceId) => sq().listQuarantined.all(spaceId)

  const readSceneVersion = (spaceId) => Number(sq().versionOf.get(spaceId)?.scene_version) || 0

  /**
   * The one database step of a scene write: the version check, the op append
   * and the version bump in ONE transaction that holds SQLite's write lock
   * from its first read (BEGIN IMMEDIATE, https://sqlite.org/lang_transaction.html).
   * Two processes cannot both pass the check: the loser gets { conflict } —
   * the ordinary 409 — and writes nothing. Ops above the current version are
   * quarantined first, so a space left in that state takes this write.
   *
   * `ops` must already carry versions baseVersion+1 … nextVersion.
   */
  const commitSceneOps = ({ spaceId, baseVersion, ops, nextVersion, maxHistory = 500, maxAgeMs = 0, actor = null }) => {
    const { opsInsert, opsCount, opsTrim, opsTrimAged } = s()
    return getDb().transaction(() => {
      const row = sq().versionOf.get(spaceId)
      if (!row || row.deleted_at) return { notFound: true }
      const current = Number(row.scene_version) || 0
      if (current !== baseVersion) return { conflict: true, latestVersion: current }
      const healed = quarantineOrphanSceneOpsInTx(spaceId, current)
      const now = Date.now()
      for (const op of ops) {
        opsInsert.run(spaceId, op.version ?? 0, JSON.stringify(op), op.timestamp ?? now,
          actor?.actor ?? null, actor?.type ?? null, actor?.label ?? null)
      }
      const { cnt } = opsCount.get(spaceId)
      if (cnt > maxHistory) opsTrim.run(spaceId, spaceId, cnt - maxHistory)
      if (maxAgeMs > 0) opsTrimAged.run(spaceId, now - maxAgeMs)
      sq().bumpVersion.run(nextVersion, now, now, spaceId)
      return { ok: true, healed }
    }, { immediate: true })()
  }

  const collectSceneAssetRefs = (objects = []) => {
    const refs = new Map()
    const addRef = (asset) => {
      if (asset?.id && !refs.has(asset.id)) refs.set(asset.id, asset)
    }
    objects.forEach((obj) => {
      addRef(obj?.asset)
      addRef(obj?.assetRef)
      addRef(obj?.materialsAssetRef)
      if (Array.isArray(obj?.assets)) obj.assets.forEach(addRef)
      if (obj?.mediaVariants && typeof obj.mediaVariants === 'object') {
        Object.values(obj.mediaVariants).forEach(addRef)
      }
    })
    return Array.from(refs.values())
  }

  const hydrateSceneAssetManifest = (scene, assetBaseUrl = '') => {
    if (!scene || typeof scene !== 'object') return scene
    const baseUrl = String(assetBaseUrl || '').replace(/\/+$/g, '')
    const merged = new Map()
    const addAsset = (asset) => {
      if (!asset?.id) return
      merged.set(asset.id, {
        ...(merged.get(asset.id) || {}),
        ...asset,
        ...(baseUrl ? { url: `${baseUrl}/${asset.id}` } : {})
      })
    }
    if (Array.isArray(scene.assets)) scene.assets.forEach(addAsset)
    collectSceneAssetRefs(Array.isArray(scene.objects) ? scene.objects : []).forEach(addAsset)
    if (!merged.size) return scene
    return {
      ...scene,
      assets: Array.from(merged.values()),
      ...(baseUrl ? { assetsBaseUrl: scene.assetsBaseUrl || baseUrl } : {})
    }
  }

  // `req` is optional (tests exercising thumbnail generation call serveFile
  // with a bare fake response and never send a Range header) — without it,
  // this behaves exactly as before: a plain 200 with the full body.
  // An asset is a regular file this server wrote. Anything else — above all a
  // symlink a bundle smuggled in — answers as missing (ENOENT → 404), and
  // sharp never opens it for a thumbnail either.
  const assertRegularFile = async (filePath) => {
    const stat = await fsp.lstat(filePath)
    if (!stat.isFile()) throw Object.assign(new Error(`not a regular file: ${path.basename(filePath)}`), { code: 'ENOENT' })
    return stat
  }

  const serveFile = (res, filePath, contentType, req) => {
    let stat
    try {
      // lstat, never stat: a symlink under the data root was not written by
      // this server and must not be followed (security audit 2026-09-29, C1).
      stat = fs.lstatSync(filePath)
      if (!stat.isFile()) throw Object.assign(new Error(`not a regular file: ${path.basename(filePath)}`), { code: 'ENOENT' })
    } catch (error) {
      logger.error(error)
      res.status(500).end('Failed to read asset')
      return
    }
    const size = stat.size
    const isHead = req?.method === 'HEAD'

    // A UTF-8 text asset names its charset (./assetCharset.js), or a browser
    // shows its letters as windows-1252 mojibake.
    res.setHeader('Content-Type', withTextCharset(contentType, filePath) || 'application/octet-stream')
    applyAssetSafetyHeaders(res, contentType)
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    // Advertised unconditionally — even a HEAD or a plain 200 response tells
    // the client range requests are supported, which is how a <video>
    // element decides whether scrubbing/seeking is possible at all.
    res.setHeader('Accept-Ranges', 'bytes')

    const range = parseByteRange(req?.headers?.range, size)

    if (range === 'unsatisfiable') {
      res.status(416)
      res.setHeader('Content-Range', `bytes */${size}`)
      res.end()
      return
    }

    const streamError = (error) => {
      logger.error(error)
      // Headers (and possibly bytes) may already be on the wire once the
      // stream has started — a 500 written after that point would either
      // throw or silently corrupt the response, so just tear the connection
      // down instead.
      if (res.headersSent) {
        res.destroy()
      } else {
        res.status(500).end('Failed to read asset')
      }
    }

    if (range) {
      const { start, end } = range
      res.status(206)
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
      res.setHeader('Content-Length', end - start + 1)
      if (isHead) {
        res.end()
        return
      }
      const stream = fs.createReadStream(filePath, { start, end })
      stream.on('error', streamError)
      stream.pipe(res)
      return
    }

    res.setHeader('Content-Length', size)
    if (isHead) {
      res.end()
      return
    }
    const stream = fs.createReadStream(filePath)
    stream.on('error', streamError)
    stream.pipe(res)
  }

  // Deleting the source asset must also drop any cached thumbnail variants
  // (one file per requested width) or they'd leak on disk forever.
  const removeAssetThumbnails = async (assetsDir, assetId) => {
    const prefix = `${assetId}.thumb-`
    let entries
    try {
      entries = await fsp.readdir(assetsDir)
    } catch {
      return
    }
    await Promise.all(
      entries
        .filter((name) => name.startsWith(prefix))
        .map((name) => fsp.rm(path.join(assetsDir, name), { force: true }))
    )
  }

  const serveAsset = async (spaceId, assetId, res, { width, req } = {}) => {
    const { assetsDir } = getSpacePaths(spaceId)
    const filePath = path.join(assetsDir, assetId)
    const meta = await readJson(path.join(assetsDir, `${assetId}.json`), null)
    await assertRegularFile(filePath)

    const requestedWidth = Math.trunc(Number(width))
    if (requestedWidth > 0 && isThumbnailableImage(meta?.mimeType)) {
      const clampedWidth = Math.min(requestedWidth, THUMBNAIL_MAX_WIDTH)
      const thumbPath = thumbnailPath(filePath, clampedWidth)
      try {
        await fsp.access(thumbPath)
      } catch {
        // Write to a unique temp path and rename into place atomically —
        // two concurrent requests for the same (assetId, width) can both
        // reach here (both saw the thumbnail missing), and sharp's
        // .toFile() isn't atomic on its own: two writers to the same path
        // can interleave, so a third reader can get served a truncated/
        // corrupt file, cached `immutable` under that name for as long as
        // the cache holds it. Each writer now finishes into its own temp
        // file first; whichever rename lands last simply wins, but every
        // rename target is always a complete file, never a partial one.
        const tempThumbPath = `${thumbPath}.${process.pid}.${crypto.randomUUID()}.tmp`
        try {
          await sharp(filePath)
            .resize({ width: clampedWidth, withoutEnlargement: true })
            .webp({ quality: 80 })
            .toFile(tempThumbPath)
          await fsp.rename(tempThumbPath, thumbPath)
        } catch (error) {
          await fsp.rm(tempThumbPath, { force: true }).catch(() => {})
          logger.warn(`[serveAsset] thumbnail generation failed for ${spaceId}/${assetId}: ${error.message}`)
        }
      }
      const hasThumb = await fsp.access(thumbPath).then(() => true, () => false)
      if (hasThumb) {
        return serveFile(res, thumbPath, 'image/webp', req)
      }
      // Fall through to the original on any generation failure (corrupt
      // image, unsupported subformat, etc.) — a slow thumbnail is better
      // than a broken preview.
    }

    serveFile(res, filePath, meta?.mimeType, req)
  }

  return {
    appendOpsHistory,
    commitSceneOps,
    healOrphanSpaceOps,
    listQuarantinedSceneOps,
    readSceneVersion,
    archiveIdleAccountSandboxes,
    buildMeta,
    collectSceneAssetRefs,
    countSpacesOwnedBy,
    deleteSpace,
    trashSpace,
    protectedReason,
    restoreSpace,
    listTrashedSpaces,
    loadTrashedSpaceMeta,
    spaceFootprint,
    purgeTrashedSpace,
    purgeSpaceTrash,
    SPACE_TRASH_TTL_MS,
    ensureDefaultSpace,
    ensureSpaceScene,
    ensureSpaceWritable,
    findSpaceBySlug,
    getSandboxStats,
    getSpacePaths,
    hydrateSceneAssetManifest,
    isReservedSpaceSlug,
    isValidAssetId,
    listSpaces,
    loadSpaceMeta,
    moveSpace,
    normalizeSpaceId,
    normalizeSpaceSlug,
    pruneSpaces,
    pruneStaleSandboxes,
    sweepPlan,
    listSweepLog,
    isValidSnapshotId,
    listSpaceSnapshots,
    pruneSpaceSnapshots,
    readLatestSpaceSnapshot,
    readSpaceSnapshot,
    readOpsHistory,
    readOpsHistorySince,
    readSpaceProjectDocuments,
    removeAssetThumbnails,
    restoreSpaceProjectDocuments,
    snapshotSpaceScene,
    takeRestorePoint,
    saveSpaceMeta,
    serveAsset,
    spaceExists,
    upsertSpaceMeta,
    writeOpsHistory
  }
}

module.exports = { createSpaceStore, applyAssetSafetyHeaders, applyHtmlAssetHeaders, isHtmlAssetMime, parseByteRange }
