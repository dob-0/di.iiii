const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const { spawn } = require('node:child_process')
const crypto = require('node:crypto')
const { hashFileSha256, isSha256AssetId } = require('../assetHash')
const { UNSCRUBBABLE_IMAGE_ERROR, scrubImageBuffer, scrubImageMetadata } = require('../assetScrub')
const defaultGoogleDrive = require('../googleDrive')
const { getOwnSandboxSpaceId, isGuestSubject } = require('../authAccess')
const driveAccount = require('../googleDriveAccount')
const commonsStore = require('../commonsStore')
const logger = require('../logger')
const { registerBundleParts } = require('./bundleParts')
const { createKeyedLock } = require('../asyncLock')
const { SENSITIVE_SPACE_PATCH_FIELDS } = require('../approvalGate')
const { actorFromAuthState } = require('../opActor')
const { isSpaceMember } = require('../projectVisibility')
const { SPACE_BLURB_MAX, normalizeSpaceBlurb } = require('../../../shared/spaceBlurb.cjs')
const { findSimilar, newAnywayReason, spaceHint } = require('../../../shared/continueStem.cjs')

const defaultWithSpaceOpsLock = createKeyedLock()

const PRIVATE_PUBLISH_ERROR = 'That project is private, so it cannot be the space\'s published front door. Make it public first (project settings), then publish it.'

function registerSpaceRoutes(router, {
  proposals = null,
  applySceneOps,
  blankScene,
  broadcastLiveEvent,
  broadcastProjectLiveEvent = null,
  buildMeta,
  collectSceneAssetRefs = null,
  config = {},
  findPrimaryHostForSpace = null,
  mapPrimaryHosts = null,
  countSpacesOwnedBy = null,
  spaceLimit = 3,
  grantSpaceToSessionUser = null,
  deleteSpace,
  trashSpace = null,
  restoreSpace = null,
  listTrashedSpaces = null,
  loadTrashedSpaceMeta = null,
  spaceFootprint = null,
  purgeTrashedSpace = null,
  protectedReason = () => null,
  spaceTrashTtlMs = 30 * 24 * 60 * 60 * 1000,
  isSpaceOwnerOrAdminState = () => true,
  requireTrashedSpaceOwnerOrAdminWrite = (req, res, next) => next(),
  ensureSpaceScene,
  ensureSpaceWritable,
  findProjectById,
  findSpaceBySlug,
  findUserById = null,
  setUserSpaces = null,
  getLiveBucket,
  getPublicAuthState = () => ({ spaces: null }),
  isAllowedUpload = () => true,
  googleDrive = defaultGoogleDrive,
  // The scene write lock (sceneWrite.js withSceneWriteLock in index.js: this
  // server's keyed lock plus the data folder's cross-process lock). The bare
  // in-process lock is only the default for unit tests that build the routes.
  withSpaceOpsLock = defaultWithSpaceOpsLock,
  // sceneWrite.js commitSceneWrite: stage scene.json, commit ops + version in
  // one transaction, put the scene in place. The only way a route here writes
  // a scene; absent, a scene write fails loudly instead of falling back to
  // the old three separate steps.
  commitSceneWrite = async () => { throw new Error('commitSceneWrite is not wired (index.js createSceneWriter)') },
  getSandboxStats = null,
  getSpacePaths,
  hydrateSceneAssetManifest,
  canAccessSpace = () => true,
  isReservedSpaceSlug = () => false,
  isValidAssetId,
  loadSpaceMeta,
  listSpaces,
  listProjectsInSpace = null,
  countProjectsBySpace = null,
  maxOpHistory,
  maxOpAgeMs = 0,
  normalizeIncomingOps,
  normalizeProjectId,
  normalizeSpaceId,
  normalizeSpaceSlug = () => null,
  readProjectDocument = null,
  requireAdminWrite = (req, res, next) => next(),
  requireSpaceOwnerOrAdminWrite = (req, res, next) => next(),
  readJson,
  readLatestSpaceSnapshot = null,
  readSpaceSnapshot = null,
  listSpaceSnapshots = null,
  // spaceHistory.js — restore points before changes, change summaries, the
  // inner-bot notice. Absent (older wiring, unit tests) means none of those.
  spaceHistory = null,
  // Stamps the author on op rows an out-of-process tool wrote (bundle import).
  stampImportedOpsActor = null,
  readOpsHistory,
  readOpsHistorySince,
  removeAssetThumbnails,
  restoreSpaceProjectDocuments = null,
  saveSpaceMeta,
  serveAsset,
  spacesDir,
  spaceExists,
  upsertSpaceMeta,
  upload,
  bundleUpload,
  writeJson,
  // writeOpsHistory is deliberately NOT injected here. It is delete-all-then-
  // insert, and a route that reaches for it destroys a space's history (see
  // replaceSceneAndBroadcast). Leaving it out means such a route fails loudly
  // at the call site instead of quietly succeeding.
  onDeleteSpace = null,
  approvalGate = null
}) {
  // SENSITIVE_SPACE_PATCH_FIELDS (imported above) is the same list the
  // fail-loud net matches against (approvalGate.js) — one source, so the net
  // and this route can never disagree on WHEN a PATCH gates. Ordinary
  // label/allowEdits/previewImageAssetId edits never touch it and always
  // apply immediately — gating is for what a visitor sees or who can reach a
  // space, not routine editing.

  // A follower of this space compares its settings (label, visibility, front
  // door) and holds its read open on the space's change mark: end that wait, and
  // wake a follow running here. Called on every path that lands a PATCH.
  const announceSpaceSettingsChange = (spaceId) => {
    try { require('../follow').nudgeFollow(spaceId) } catch { /* no follows here */ }
    try { require('../follow/waiters').noteChange(spaceId) } catch { /* nobody waiting */ }
  }

  if (approvalGate) {
    approvalGate.registerExecutor('spaces.patch', async ({ spaceId, patch, nextOwnerUserId }) => {
      // Re-checked at execution: an approval can wait an hour, and the project
      // may have been made private in the meantime.
      if (patch?.publishedProjectId) {
        const project = await findProjectById(spacesDir, patch.publishedProjectId)
        if (project?.meta?.visibility === 'private') {
          throw Object.assign(new Error(PRIVATE_PUBLISH_ERROR), { status: 409 })
        }
      }
      const meta = await upsertSpaceMeta(spaceId, patch)
      announceSpaceSettingsChange(spaceId)
      if (nextOwnerUserId && findUserById && setUserSpaces) {
        try {
          const user = findUserById(nextOwnerUserId)
          if (user && Array.isArray(user.spaces) && !user.spaces.includes(spaceId)) {
            setUserSpaces(nextOwnerUserId, [...user.spaces, spaceId])
          }
        } catch { /* scope is a convenience grant here; ownership already landed */ }
      }
      return { space: meta }
    })
    // Delete is the SOFT delete now: the space and its projects go to the trash
    // and come back with POST /restore for 30 days. Only the purge removes bytes.
    approvalGate.registerExecutor('spaces.delete', async ({ spaceId }) => {
      const receipt = await trashSpace(spaceId)
      return { ok: true, trashed: true, ...(receipt || {}) }
    })
    approvalGate.registerExecutor('spaces.purge', async ({ spaceId }) => {
      if (typeof onDeleteSpace === 'function') await onDeleteSpace(spaceId)
      const purged = await purgeTrashedSpace(spaceId)
      return { ok: true, purged }
    })
    approvalGate.registerExecutor('commons.asset.delete', ({ assetId }) => ({ ok: true, removed: commonsStore.unshareAsset(assetId) }))
  }

  // GET /scene is unauthenticated (PUBLIC_CORS_ROUTES) and hit on every
  // public-space page view -- filterAvailableSceneAssets used to do one
  // fs.access syscall per asset on EVERY such request, uncached. The asset
  // set only actually changes when the scene does, so cache the resolved
  // "available asset ids" per (spaceId, sceneVersion) -- a cheap, correct
  // cache key since sceneVersion already bumps on every scene write
  // (2026-07-17 perf audit). Bounded FIFO so long-running processes with
  // many spaces/versions don't grow this unboundedly.
  const AVAILABLE_ASSETS_CACHE_MAX = 500
  const availableAssetsCache = new Map()
  const filterAvailableSceneAssets = async (spaceId, scene, sceneVersion = 0) => {
    if (!scene || typeof scene !== 'object' || !Array.isArray(scene.assets) || !scene.assets.length) {
      return scene
    }
    const cacheKey = `${spaceId}:${sceneVersion}`
    let availableIds = availableAssetsCache.get(cacheKey)
    if (!availableIds) {
      const { assetsDir } = getSpacePaths(spaceId)
      const checked = await Promise.all(scene.assets.map(async (asset) => {
        if (!asset?.id) return null
        try {
          await fsp.access(path.join(assetsDir, asset.id))
          return asset.id
        } catch {
          // Skip manifest entries whose asset file is missing on disk.
          return null
        }
      }))
      availableIds = new Set(checked.filter(Boolean))
      if (availableAssetsCache.size >= AVAILABLE_ASSETS_CACHE_MAX) {
        availableAssetsCache.delete(availableAssetsCache.keys().next().value)
      }
      availableAssetsCache.set(cacheKey, availableIds)
    }
    const availableAssets = scene.assets.filter((asset) => asset?.id && availableIds.has(asset.id))
    if (availableAssets.length === scene.assets.length) {
      return scene
    }
    return {
      ...scene,
      assets: availableAssets
    }
  }

  // isOwner is computed per requester so clients can gate management UI
  // without comparing raw ownerUserId themselves. With auth disabled the
  // whole surface is open, so everything reports owned.
  const withIsOwner = (state, space) => {
    const isOwner = !config.requireAuth ||
      (state?.type === 'session' && Boolean(space?.ownerUserId) && space.ownerUserId === state.subject)
    const mayManage = isOwner || state?.role === 'admin' || Boolean(state?.isUnrestricted)
    // Who the owner trusts is the owner's business: shown to the owner and to
    // admins, never listed to a visitor who merely reaches the space.
    const { trustedUserIds, ...rest } = space || {}
    return { ...rest, ...(mayManage ? { trustedUserIds: trustedUserIds || [] } : {}), isOwner }
  }

  // The address a public space's share links should use: its live own domain
  // (docs/architecture/SPEC_space_own_domain.md), else null. Private spaces never
  // advertise one. Optional dependency: without it the field is simply null.
  const withDomain = (space, hostOf) => {
    let domain = null
    if (space?.isPublic && space.kind !== 'sandbox') {
      try { domain = hostOf(space.id) || null } catch { domain = null }
    }
    return { ...space, domain }
  }

  const hostOfSpace = (id) => (typeof findPrimaryHostForSpace === 'function' ? findPrimaryHostForSpace(id) : null)

  router.get('/api/spaces', async (req, res, next) => {
    try {
      const spaces = await listSpaces()
      const state = req.authState || getPublicAuthState(req)
      const ownSpaces = Array.isArray(state.spaces) ? state.spaces : []
      const isGuest = state.type === 'guest' || isGuestSubject(state.subject)
      // One sandbox per identity: guests carry theirs in the cookie scope,
      // accounts derive it from the subject.
      const ownSandboxId = isGuest
        ? (ownSpaces.find((id) => id.startsWith('sandbox-')) || null)
        : (state.type === 'session' ? normalizeSpaceId(getOwnSandboxSpaceId(state.subject) || '') : null)
      // Sandboxes are private per-identity scratch space — they never belong
      // in anyone else's directory, including the admin's (admins get the
      // collapsed sandboxSummary below instead).
      let visible = spaces.filter((space) =>
        space.kind !== 'sandbox' || space.id === ownSandboxId
      )
      if (config.requireAuth) {
        visible = visible.filter((space) =>
          space.isPublic || (state.authenticated && canAccessSpace(state, space.id))
        )
      }
      // A sandbox is provisioned lazily on first access; until then,
      // synthesize its card so the hub still shows the session's own space.
      if (ownSandboxId && !visible.some((space) => space.id === ownSandboxId)) {
        visible.push(buildMeta(ownSandboxId, {
          label: isGuest ? 'Guest Sandbox' : 'Sandbox',
          kind: 'sandbox',
          allowEdits: true,
          permanent: !isGuest
        }))
      }
      const sandboxSummary = state.isUnrestricted && typeof getSandboxStats === 'function'
        ? getSandboxStats()
        : null
      // What each space HOLDS: "26 projects · 2 published". A card could only
      // name the project its door opens on, so a space without one read as
      // empty (the Open Space most of all). Only for a space this session may
      // enter — a stranger looking at a public space learns nothing about its
      // drafts. Optional dependency: a caller that does not supply it gets the
      // old response shape exactly, and a failed count never fails the list.
      let projectCounts = null
      if (typeof countProjectsBySpace === 'function') {
        try {
          projectCounts = await countProjectsBySpace()
        } catch {
          projectCounts = null
        }
      }
      let hosts = null
      if (typeof mapPrimaryHosts === 'function') {
        try { hosts = mapPrimaryHosts() } catch { hosts = null }
      }
      const mapped = visible.map((space) => {
        const meta = withDomain(withIsOwner(state, space), (id) => hosts?.get(id))
        if (!projectCounts || !(state.authenticated && canAccessSpace(state, space.id))) return meta
        const held = projectCounts[space.id] || { projects: 0, published: 0 }
        return { ...meta, projectCount: held.projects, publishedCount: held.published }
      })

      // Pagination is opt-in via ?limit= (and optional ?offset=): omitting it
      // preserves the original full-list response so existing callers (the
      // Space Hub currently renders the whole set in-memory) are unaffected.
      // Bounds server-side cost as the space/sandbox population grows without
      // forcing a frontend change until one actually needs "load more" UI.
      const limit = Number.parseInt(req.query.limit, 10)
      const hasPaging = Number.isInteger(limit) && limit > 0
      const offsetParam = Number.parseInt(req.query.offset, 10)
      const offset = hasPaging && Number.isInteger(offsetParam) && offsetParam > 0 ? offsetParam : 0
      const spacesOut = hasPaging ? mapped.slice(offset, offset + limit) : mapped

      res.json({
        spaces: spacesOut,
        ...(hasPaging ? { total: mapped.length, offset, limit, hasMore: offset + limit < mapped.length } : {}),
        ...(sandboxSummary ? { sandboxSummary } : {})
      })
    } catch (error) {
      next(error)
    }
  })

  // Continue, never recreate (owner 2026-11-02, N1880): a space whose id or label
  // shares a stem with the new one (-3d, -test, -vN, -N, a date stripped) is the
  // same place again. The caller is told which one and may only go on with
  // `newAnyway: "<reason>"`. Only spaces the caller can see are named. A caller that
  // names the id itself (`slug`, `as`: scripts, follows, tests) is not stem-compared at all
  // (the exact-id rule still refuses a taken id); a
  // person who typed just a label is compared by id and label.
  const similarSpaceFor = async (req, names) => {
    const state = req.authState || {}
    const sees = !config.requireAuth || state.isUnrestricted || state.role === 'admin'
    const all = (await listSpaces()) || []
    const visible = all.filter((space) =>
      space.kind !== 'sandbox' &&
      (sees || space.isPublic || (state.authenticated && canAccessSpace(state, space.id))))
    return findSimilar(names, visible)
  }
  const refuseSimilarSpace = async (req, res, names) => {
    if (newAnywayReason(req.body?.newAnyway)) {
      logger.warn(`[continue-guard] new space allowed anyway for ${names.join(' / ')}: ${newAnywayReason(req.body.newAnyway)}`)
      return false
    }
    const similar = await similarSpaceFor(req, names)
    if (!similar) return false
    res.status(409).json({ error: 'space_exists_similar', existing: similar.id, label: similar.label || similar.id, hint: spaceHint(similar.id) })
    return true
  }

  router.post('/api/spaces', async (req, res, next) => {
    try {
      const { label = '', slug, permanent = false, allowEdits } = req.body || {}
      const desired = slug || label || ''
      const spaceId = normalizeSpaceId(desired)
      if (!spaceId) {
        return res.status(400).json({ error: 'Invalid slug. Use lowercase letters, numbers, or dashes (min 3 characters).' })
      }
      // PATCH has rejected reserved words as slugs since the slug-hijack fix,
      // but creation never did — so the same words were still claimable as a
      // space *id*, which resolves on the same URL segment. The space is then
      // permanently unreachable (the app route wins) and the word is burned.
      if (isReservedSpaceSlug(spaceId)) {
        return res.status(400).json({ error: `"${spaceId}" is a reserved word and can't be used as a space id.` })
      }
      if (await spaceExists(spaceId)) {
        return res.status(409).json({ error: 'Space already exists.' })
      }
      if (loadTrashedSpaceMeta && await loadTrashedSpaceMeta(spaceId)) {
        return res.status(409).json({ error: `"${spaceId}" is in the trash. Restore it from the Trash, or purge it, to use the name again.`, code: 'space_in_trash' })
      }

      if (!slug && await refuseSimilarSpace(req, res, [spaceId, label])) return

      const state = req.authState || {}
      // Returning guests carry session cookies with a guest: subject — they
      // are not owning accounts and cannot create named spaces.
      const sessionUserId = state.type === 'session' && !isGuestSubject(state.subject) ? state.subject : null
      // Admins / unrestricted accounts create freely; the free-tier quota only
      // applies when auth is on and the creator is a regular signed-in account.
      const exempt = state.isUnrestricted || state.role === 'admin'
      if (config.requireAuth && !exempt) {
        if (!sessionUserId) {
          return res.status(403).json({ error: 'Sign in with an account to create a space.', code: 'auth_required' })
        }
        const owned = countSpacesOwnedBy ? countSpacesOwnedBy(sessionUserId) : 0
        if (owned >= spaceLimit) {
          return res.status(403).json({
            error: `You've reached your free limit of ${spaceLimit} spaces. Delete one to make room.`,
            code: 'space_limit',
            limit: spaceLimit,
            owned
          })
        }
      }

      const meta = buildMeta(spaceId, { label, permanent, allowEdits, ownerUserId: sessionUserId })
      await saveSpaceMeta(spaceId, meta)
      await ensureSpaceScene(spaceId)

      if (sessionUserId && grantSpaceToSessionUser) {
        grantSpaceToSessionUser(req, res, sessionUserId, spaceId)
      }

      res.status(201).json({ space: meta })
    } catch (error) {
      next(error)
    }
  })

  router.get('/api/spaces/:spaceId', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const meta = await loadSpaceMeta(spaceId)
      if (!meta) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      res.json({
        space: withDomain(withIsOwner(req.authState || getPublicAuthState(req), meta),
          hostOfSpace)
      })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/api/spaces/:spaceId', requireSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      const { label, permanent, allowEdits, isPublic, kind, publishedProjectId, previewImageAssetId, openInscriptions, slug, ownerUserId, trustedUserIds, archived, blurb } = req.body || {}
      // The one line for visitors (shared/spaceBlurb.cjs). Refused, never
      // trimmed to fit: a line cut mid-word on a share card is worse than a
      // 400 the owner can read.
      let nextBlurb
      if (blurb !== undefined) {
        nextBlurb = normalizeSpaceBlurb(blurb)
        if (nextBlurb === undefined) {
          return res.status(400).json({ error: `blurb must be one line of at most ${SPACE_BLURB_MAX} characters.` })
        }
      }
      if (kind !== undefined && !['normal', 'global', 'sandbox'].includes(kind)) {
        return res.status(400).json({ error: 'kind must be one of: normal, global, sandbox.' })
      }
      // Public handle, independently renameable from id — see
      // docs/architecture/SPEC_space_urls_and_portability.md. null/'' clears
      // it back to id-only addressing; a reserved word or format mismatch is
      // rejected outright (never silently coerced/dropped); a taken slug 409s
      // rather than something else's link quietly resolving to this space.
      let nextSlug
      if (slug !== undefined) {
        const normalized = normalizeSpaceSlug(slug)
        if (normalized === undefined) {
          return res.status(400).json({ error: 'Invalid slug. Use lowercase letters, numbers, or dashes (min 3 characters).' })
        }
        if (normalized !== null) {
          if (isReservedSpaceSlug(normalized)) {
            return res.status(400).json({ error: `"${normalized}" is a reserved word and can't be used as a slug.` })
          }
          if (normalized !== spaceId) {
            const existing = await findSpaceBySlug(normalized)
            if (existing && existing.id !== spaceId) {
              return res.status(409).json({ error: 'That slug is already taken.' })
            }
            // Slug resolution wins over id (index.js resolves segment via
            // findSpaceBySlug first), so a slug equal to ANOTHER space's id
            // would hijack that space's public link.
            const shadowedSpace = await loadSpaceMeta(normalized)
            if (shadowedSpace) {
              return res.status(409).json({ error: 'That slug is already taken.' })
            }
          }
        }
        nextSlug = normalized
      }
      // Owners self-serve label/visibility/publish target; kind and permanent
      // change platform behavior (guest entry, retention) and stay admin-only.
      const isAdminCaller = !config.requireAuth || (req.authState?.role === 'admin')
      // The owner may let go of his own space's keep (permanent -> false; owner 2026-12-07, N8799 "clear all test scan"),
      // so it can go to the trash; after creation only an admin makes a space permanent.
      if (!isAdminCaller && (kind !== undefined || (permanent !== undefined && permanent !== false))) {
        return res.status(403).json({ error: 'Only an admin can change kind or permanent.' })
      }
      // Ownership was write-once: set from the session that created the space
      // and reachable by no other path. Every space provisioned by an API token
      // (which is how the linked repos sync theirs) was therefore born ownerless
      // and stayed that way, so every owner-gated action fell through to global
      // admin. Admin-only, because handing someone a space is a grant, not a
      // preference.
      let nextOwnerUserId
      if (ownerUserId !== undefined) {
        if (!isAdminCaller) {
          return res.status(403).json({ error: 'Only an admin can change the owner of a space.' })
        }
        if (ownerUserId === null || ownerUserId === '') {
          nextOwnerUserId = null
        } else {
          const requested = String(ownerUserId).trim()
          // A guest subject is a cookie, not an account — it cannot hold a space.
          if (isGuestSubject(requested)) {
            return res.status(400).json({ error: 'A guest identity cannot own a space.' })
          }
          const user = findUserById ? findUserById(requested) : null
          if (!user) {
            return res.status(404).json({ error: 'Owner account not found.' })
          }
          nextOwnerUserId = requested
        }
      }
      // The trusted list (owner's decision 2026-09-16): people who apply content
      // to THIS space directly, with author + undo, instead of proposing. The
      // guard above already limits this route to the owner or an admin, so the
      // only questions are shape and existence: an array of real account ids,
      // never a guest cookie, never the owner (already trusted by definition).
      let nextTrustedUserIds
      if (trustedUserIds !== undefined) {
        if (trustedUserIds !== null && !Array.isArray(trustedUserIds)) {
          return res.status(400).json({ error: 'trustedUserIds must be an array of account ids.' })
        }
        const requested = Array.from(new Set((trustedUserIds || []).map((v) => String(v || '').trim()).filter(Boolean)))
        for (const id of requested) {
          if (isGuestSubject(id)) {
            return res.status(400).json({ error: 'A guest identity cannot be trusted with a space.' })
          }
          if (findUserById && !findUserById(id)) {
            return res.status(404).json({ error: `Trusted account not found: ${id}` })
          }
        }
        nextTrustedUserIds = requested
      }
      let nextPublishedProjectId
      if (publishedProjectId !== undefined) {
        if (publishedProjectId === null || publishedProjectId === '') {
          nextPublishedProjectId = null
        } else {
          nextPublishedProjectId = normalizeProjectId(publishedProjectId)
          if (!nextPublishedProjectId) {
            return res.status(400).json({ error: 'Invalid published project id.' })
          }
          const project = await findProjectById(spacesDir, nextPublishedProjectId)
          if (!project || project.spaceId !== spaceId) {
            return res.status(404).json({ error: 'Published project not found in this space.' })
          }
          // The published project is the space's front door — what every
          // visitor is sent to. A private one would be a door that 404s.
          if (project.meta?.visibility === 'private') {
            return res.status(409).json({ error: PRIVATE_PUBLISH_ERROR, code: 'published_project_private' })
          }
        }
      }
      // Card-preview image override: must be an asset that exists in this
      // space so cards never point at a broken image. null/'' clears it back
      // to the default live embed.
      let nextPreviewImageAssetId
      if (previewImageAssetId !== undefined) {
        if (previewImageAssetId === null || previewImageAssetId === '') {
          nextPreviewImageAssetId = null
        } else {
          const requested = String(previewImageAssetId).trim()
          if (!isValidAssetId(requested)) {
            return res.status(400).json({ error: 'Invalid preview image asset id.' })
          }
          const { assetsDir } = getSpacePaths(spaceId)
          try {
            await fsp.access(path.join(assetsDir, requested))
          } catch {
            return res.status(404).json({ error: 'Preview image asset not found in this space.' })
          }
          nextPreviewImageAssetId = requested
        }
      }
      const patch = {
        ...(label !== undefined ? { label } : {}),
        ...(permanent !== undefined ? { permanent } : {}),
        ...(allowEdits !== undefined ? { allowEdits } : {}),
        ...(isPublic !== undefined ? { isPublic: Boolean(isPublic) } : {}),
        ...(kind !== undefined ? { kind } : {}),
        ...(publishedProjectId !== undefined ? { publishedProjectId: nextPublishedProjectId } : {}),
        ...(previewImageAssetId !== undefined ? { previewImageAssetId: nextPreviewImageAssetId } : {}),
        ...(openInscriptions !== undefined ? { openInscriptions: Boolean(openInscriptions) } : {}),
        ...(archived !== undefined ? { archived: Boolean(archived) } : {}),
        ...(blurb !== undefined ? { blurb: nextBlurb } : {}),
        ...(slug !== undefined ? { slug: nextSlug } : {}),
        ...(ownerUserId !== undefined ? { ownerUserId: nextOwnerUserId } : {}),
        ...(trustedUserIds !== undefined ? { trustedUserIds: nextTrustedUserIds } : {})
      }
      // An owner who cannot reach the space is not an owner. Scope and
      // ownership were separate grants, so assigning one without the other left
      // the new owner staring at a space they were not allowed to open. (The
      // grant itself runs inside the executor, so it happens exactly once —
      // immediately when the gate is off, or on approval when it's on.)
      const args = { spaceId, patch, nextOwnerUserId: nextOwnerUserId || null }
      const touchesSensitive = SENSITIVE_SPACE_PATCH_FIELDS.some((f) => Object.prototype.hasOwnProperty.call(req.body || {}, f))
      if (!touchesSensitive || !approvalGate) {
        const meta = await upsertSpaceMeta(spaceId, patch)
        announceSpaceSettingsChange(spaceId)
        // A person who cannot reach the space cannot be its owner or be trusted
        // with it: ownership and trust carry scope with them.
        if (findUserById && setUserSpaces) {
          for (const userId of [nextOwnerUserId, ...(nextTrustedUserIds || [])].filter(Boolean)) {
            try {
              const user = findUserById(userId)
              if (user && Array.isArray(user.spaces) && !user.spaces.includes(spaceId)) {
                setUserSpaces(userId, [...user.spaces, spaceId])
              }
            } catch { /* scope is a convenience grant here; the row already landed */ }
          }
        }
        return res.json({ space: withDomain(withIsOwner(req.authState, meta), hostOfSpace) })
      }
      const changeDesc = Object.keys(patch).map((k) => `${k}→${JSON.stringify(patch[k])}`).join(', ')
      const outcome = await approvalGate.gateOrApply({
        kind: 'spaces.patch',
        args,
        actorState: req.authState,
        summary: `patch space "${spaceId}": ${changeDesc}`,
        req
      })
      if (outcome.pending) {
        return res.status(202).json({ status: 'pending_approval', approvalId: outcome.id, expiresAt: outcome.expiresAt })
      }
      res.json(outcome.result)
    } catch (error) {
      next(error)
    }
  })

  // ── work as files ─────────────────────────────────────────────────────────
  //
  // The same document the CLI writes with `di save` and reads with `di open`:
  // one file holding everything a space is made of, portable to any install.
  // These two routes are the browser's half of that, so a file can be saved and
  // opened without a terminal.
  //
  // Both SPAWN scripts/space-bundle.mjs rather than reimplementing it. There is
  // exactly one implementation of the format, and a second one living in the
  // server would drift from it — quietly, and in a file format, which is the
  // worst place for a drift to hide. The cost is a second connection to the
  // same SQLite: fine for export, which only reads, and safe for import, which
  // does its inserts in one transaction (SQLite allows a single writer at a
  // time and the server holds no cache of space metadata — listSpaces hits the
  // database on every call, so an imported space is visible immediately).

  const bundleToolPath = () => {
    // Beside the server in an installed runtime, one level up in a checkout.
    const candidates = [
      path.join(__dirname, '..', '..', '..', 'scripts', 'space-bundle.mjs'),
      path.join(__dirname, '..', '..', 'scripts', 'space-bundle.mjs')
    ]
    return candidates.find((candidate) => fs.existsSync(candidate)) || null
  }

  const runBundleTool = (args) => new Promise((resolve) => {
    const tool = bundleToolPath()
    if (!tool) { resolve({ code: 1, output: 'the bundle tool is not part of this build' }); return }
    const child = spawn(process.execPath, [tool, ...args], {
      env: { ...process.env, DATA_ROOT: path.resolve(spacesDir, '..') },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('error', (error) => resolve({ code: 1, output: String(error?.message || error) }))
    child.on('exit', (code) => resolve({ code: code ?? 1, output }))
  })

  // Saving is reading, so it needs no more permission than looking at the space
  // does — the router's own scope check has already run by the time we are here.
  router.get('/api/spaces/:spaceId/bundle', async (req, res, next) => {
    let workDir = null
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!(await spaceExists(spaceId))) return res.status(404).json({ error: 'Space not found.' })

      workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'di-bundle-'))
      const file = path.join(workDir, `${spaceId}.diiii`)
      // A visitor who reached a public space is not one of its members: their
      // file leaves out every private project and the blobs only those name.
      const member = isSpaceMember(req.authState || getPublicAuthState(req), spaceId, { requireAuth: Boolean(config.requireAuth) })
      const { code, output } = await runBundleTool(['export', spaceId, '--out', file, ...(member ? [] : ['--public-only'])])
      if (code !== 0 || !fs.existsSync(file)) {
        logger.warn(`[bundle] export of ${spaceId} failed: ${output}`)
        return res.status(500).json({ error: 'Could not save this space to a file.' })
      }
      // The callback runs after this handler has let go of `workDir`, so it
      // keeps the path itself. Reading `workDir` there removed nothing, and
      // every save left a whole copy of the space in the temp folder.
      const handedOver = workDir
      workDir = null
      res.download(file, `${spaceId}.diiii`, (error) => {
        fsp.rm(handedOver, { recursive: true, force: true }).catch(() => {})
        // Refused before a byte went out (a range the file does not have, a
        // file that is gone): nobody else answers the browser then. A browser
        // that went away by itself is no fault, and nobody is there to answer.
        if (error && !res.headersSent && error.code !== 'ECONNABORTED') next(error)
      })
    } catch (error) {
      next(error)
    } finally {
      if (workDir) await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  })

  // multer rejects a wrong file type by THROWING, which the generic error
  // handler turns into a 500 "Server error" — so the one sentence that tells
  // someone what to do instead never reaches them. Caught here and answered as
  // what it is: a bad request, with the reason.
  const acceptBundleFile = (req, res, next) => bundleUpload.single('bundle')(req, res, (error) => {
    if (!error) return next()
    if (error.code === 'LIMIT_FILE_SIZE') {
      const mb = Math.floor((config.maxUploadBytes || 0) / (1024 * 1024))
      return res.status(413).json({
        error: `That file is larger than this di.iiii accepts${mb ? ` (${mb} MB)` : ''}. Open it with \`di open\` instead — the command has no such limit.`
      })
    }
    return res.status(400).json({ error: String(error.message || 'That file could not be read.') })
  })

  // Opening a file CREATES a space, so it answers to the same rule as creating
  // one: an owning account, an admin, or a local install where auth is off.
  const mayOpenAFile = (req, res) => {
    const state = req.authState || {}
    const exempt = state.isUnrestricted || state.role === 'admin'
    const sessionUserId = state.type === 'session' && !isGuestSubject(state.subject) ? state.subject : null
    if (config.requireAuth && !exempt && !sessionUserId) {
      res.status(403).json({ error: 'Sign in with an account to open a file here.', code: 'auth_required' })
      return false
    }
    return true
  }

  // The import itself, from a file already on disk: one path for the single
  // POST below and for a file that arrived in parts (routes/bundleParts.js), so
  // every refusal (space_exists, the similar-name guard, the role check) is the
  // same for both. The caller removes `uploaded`.
  const importBundleFile = async (req, res, uploaded, { as: asRaw = '', label = '' } = {}) => {
      const state = req.authState || {}
      const sessionUserId = state.type === 'session' && !isGuestSubject(state.subject) ? state.subject : null
      const args = ['import', uploaded]
      const as = normalizeSpaceId(String(asRaw || '').trim())
      // The id inside the file is only known after the tool has run, so the guard
      // sees what the caller names: `as` and `label`.
      if (!as && await refuseSimilarSpace(req, res, [String(label || '')])) return
      if (as) args.push('--as', as)
      // This route never passes --force, so the tool refuses an id that is
      // already here and nothing is replaced. Should that ever change, the
      // space it lands on keeps a way back.
      if (as && spaceHistory && (await spaceExists(as))) {
        await spaceHistory.beforeChange(as, actorFromAuthState(state), { reason: 'before-bundle-import' })
      }

      const { code, output } = await runBundleTool(args)
      if (code !== 0) {
        // The tool's own words: "this file was written by a newer di.iiii", and
        // the like. Better than a summary of them — but the tool talks to a
        // terminal, so two things have to be translated on the way out.
        const said = output
          // Node prints an ExperimentalWarning the first time node:sqlite
          // loads. In a terminal it is noise; in a browser dialog it is the
          // first thing someone reads.
          .split('\n')
          .filter((line) => !/^\(node:\d+\)|^\(Use `node/.test(line.trim()))
          .join('\n')
          .replace(/^\[space-bundle\] (ERROR: )?/gm, '')
          .trim()
        logger.warn(`[bundle] import failed: ${said}`)

        // "use --force or --as <newId>" is good advice in a terminal and
        // meaningless in a page with no flags in it. The browser gets the fact
        // and decides what to offer.
        const clash = /space "([a-z0-9-]+)" already exists/i.exec(said)
        if (clash) {
          return res.status(409).json({
            error: `A space called "${clash[1]}" is already here.`,
            code: 'space_exists',
            spaceId: clash[1]
          })
        }
        return res.status(400).json({ error: said || 'That file could not be opened.' })
      }

      // The tool says `imported "src" as "target"` — quoted. The pattern used
      // to expect a bare id, so without `as` (which is how the Spaces page
      // opens a file) it matched nothing: the space was made, the answer said
      // spaceId null, and nobody was granted it.
      const opened = as || /imported "?[^"\s]*"? as "?([a-z0-9-]+)"?/i.exec(output)?.[1] || null
      const meta = opened ? await loadSpaceMeta(opened) : null
      // The tool wrote the op rows from another process, with no author. The
      // person who opened the file is the author of what arrived here.
      if (opened && meta && typeof stampImportedOpsActor === 'function') {
        try { stampImportedOpsActor(opened, actorFromAuthState(state)) } catch (error) { logger.warn(`[bundle] could not stamp the importer on "${opened}": ${error.message}`) }
      }
      if (opened && meta && sessionUserId && grantSpaceToSessionUser) {
        // Whoever opened it can reach it. A space nobody is scoped to is a
        // space that vanishes from its own owner's list — the exact trap
        // ownership does not solve, since scope is what grants access.
        // (req, res, userId, spaceId) — the same call the create route makes.
        // It was called as (req, opened), so userId arrived undefined and the
        // grant returned before doing anything: the importer was locked out of
        // the space they had just made.
        grantSpaceToSessionUser(req, res, sessionUserId, opened)
      }
      res.status(201).json({ spaceId: opened, space: meta })
  }

  router.post('/api/spaces/bundle', acceptBundleFile, async (req, res, next) => {
    const uploaded = req.file?.path || null
    try {
      if (!mayOpenAFile(req, res)) return
      if (!uploaded) return res.status(400).json({ error: 'No file was sent.' })
      await importBundleFile(req, res, uploaded, { as: req.body?.as, label: req.body?.label })
    } catch (error) {
      next(error)
    } finally {
      if (uploaded) await fsp.rm(uploaded, { force: true }).catch(() => {})
    }
  })

  registerBundleParts(router, { config, mayOpenAFile, importBundleFile, normalizeSpaceId, proposals })

  // Sends a refusal the store raised on purpose (protected space, name in the
  // trash) as its own status and code instead of a bare 500.
  const sendRefusal = (res, error) => {
    if (error?.code === 'space_protected' || error?.code === 'space_in_trash') {
      return res.status(error.status || 409).json({ error: error.message, code: error.code, ...(error.reason ? { reason: error.reason } : {}) })
    }
    return false
  }

  router.delete('/api/spaces/:spaceId', requireSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      const meta = req.spaceMeta || await loadSpaceMeta(spaceId)
      // The shared guest-entry space must survive its owner; admins only.
      if (config.requireAuth && req.authState?.role !== 'admin') {
        if (meta?.kind === 'global') {
          return res.status(403).json({ error: 'Only an admin can delete the shared global space.' })
        }
      }
      // The front room, the shared space, a sandbox and anything marked
      // permanent are refused up front — an admin who really means it clears
      // `permanent` first (PATCH), on the record.
      const reason = protectedReason(meta)
      if (reason) {
        return res.status(409).json({ error: `"${spaceId}" is a ${reason} space and cannot be deleted.`, code: 'space_protected', reason })
      }
      if (!approvalGate) {
        const receipt = await trashSpace(spaceId)
        return res.json({ ok: true, trashed: true, ...(receipt || {}) })
      }
      const outcome = await approvalGate.gateOrApply({
        kind: 'spaces.delete',
        args: { spaceId },
        actorState: req.authState,
        summary: `move space "${spaceId}" to the trash`,
        req
      })
      if (outcome.pending) {
        return res.status(202).json({ status: 'pending_approval', approvalId: outcome.id, expiresAt: outcome.expiresAt })
      }
      res.json(outcome.result)
    } catch (error) {
      if (sendRefusal(res, error) === false) next(error)
    }
  })

  // What deleting would take — read before the click, so the confirm can name it.
  router.get('/api/spaces/:spaceId/footprint', requireSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const meta = req.spaceMeta || await loadSpaceMeta(spaceId)
      if (!meta) return res.status(404).json({ error: 'Space not found.' })
      const held = await spaceFootprint(spaceId)
      res.json({ spaceId, label: meta.label, ...held, protected: protectedReason(meta), holdMs: spaceTrashTtlMs })
    } catch (error) {
      next(error)
    }
  })

  // The trash view: spaces the caller may manage (owner, or admin).
  router.get('/api/trash/spaces', async (req, res, next) => {
    try {
      const state = req.authState || getPublicAuthState(req)
      let spaces = await listTrashedSpaces()
      if (config.requireAuth) {
        spaces = state.authenticated ? spaces.filter((space) => isSpaceOwnerOrAdminState(state, space)) : []
      }
      res.json({ spaces, ttlMs: spaceTrashTtlMs })
    } catch (error) {
      next(error)
    }
  })

  router.post('/api/spaces/:spaceId/restore', requireTrashedSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const result = await restoreSpace(spaceId)
      if (!result) return res.status(404).json({ error: 'Nothing by that name is in the trash.' })
      announceSpaceSettingsChange(spaceId)
      res.json({ ok: true, ...result })
    } catch (error) {
      next(error)
    }
  })

  // The explicit, irreversible one: only for a space already in the trash.
  router.delete('/api/spaces/:spaceId/purge', requireTrashedSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const meta = await loadTrashedSpaceMeta(spaceId)
      if (!meta) {
        return res.status(409).json({ error: 'Only a space already in the trash can be purged. Delete it first.', code: 'not_in_trash' })
      }
      if (!approvalGate) {
        if (typeof onDeleteSpace === 'function') await onDeleteSpace(spaceId)
        await purgeTrashedSpace(spaceId)
        return res.json({ ok: true, purged: true })
      }
      const outcome = await approvalGate.gateOrApply({
        kind: 'spaces.purge',
        args: { spaceId },
        actorState: req.authState,
        summary: `permanently remove space "${spaceId}" from the trash`,
        req
      })
      if (outcome.pending) {
        return res.status(202).json({ status: 'pending_approval', approvalId: outcome.id, expiresAt: outcome.expiresAt })
      }
      res.json(outcome.result)
    } catch (error) {
      next(error)
    }
  })

  router.post('/api/spaces/:spaceId/touch', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      const meta = await upsertSpaceMeta(spaceId, { touch: true })
      res.json({ space: meta })
    } catch (error) {
      next(error)
    }
  })

  router.get('/api/spaces/:spaceId/scene', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      // A read never provisions. This used to ensureSpaceScene first, so a
      // GET for an id nobody created wrote a directory and a blank scene.json
      // into the real data tier — with auth off (a `di up` install)
      // requireReadRole's own 404 never runs, and seven stub folders turned
      // up during the 2026-09-06 festival-machine test. The spaces that do
      // come into being on first access (a session's own sandbox, the
      // boot-ensured open space) are provisioned before this handler, so
      // they already exist here; a row without a scene.json yet reads as
      // the blank scene, which is what the first write starts from anyway.
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      const { scenePath } = getSpacePaths(spaceId)
      const scene = await readJson(scenePath, blankScene)
      const assetBaseUrl = `${req.baseUrl || ''}/api/spaces/${spaceId}/assets`
      const meta = await loadSpaceMeta(spaceId)
      const sceneVersion = meta?.sceneVersion || 0

      // ?verbatim=1 — what is actually STORED, for callers that intend to
      // write it somewhere else.
      //
      // The normal response is a rendering, not the truth: hydrate rewrites
      // every asset.url to THIS host, and the filter drops manifest entries
      // whose file is missing here. Both are right for a viewer and wrong for
      // a copy — PUT that response to another instance and you have deleted
      // the entries this machine merely hadn't downloaded, and hardcoded this
      // origin into someone else's scene. `missingAssetIds` reports what the
      // filter WOULD have dropped, so a sync can refuse instead of guessing.
      if (req.query?.verbatim === '1' || req.query?.verbatim === 'true') {
        const filtered = await filterAvailableSceneAssets(spaceId, scene, sceneVersion)
        const keptIds = new Set((filtered?.assets || []).map((asset) => asset?.id).filter(Boolean))
        const missingAssetIds = (scene?.assets || [])
          .map((asset) => asset?.id)
          .filter((id) => id && !keptIds.has(id))
        return res.json({
          scene,
          version: sceneVersion,
          verbatim: true,
          // Informational only — deliberately NOT written into the scene.
          assetsBaseUrl: assetBaseUrl,
          missingAssetIds
        })
      }

      const hydratedScene = hydrateSceneAssetManifest(scene, assetBaseUrl)
      const filteredScene = await filterAvailableSceneAssets(spaceId, hydratedScene, sceneVersion)
      res.json({
        scene: filteredScene,
        version: sceneVersion
      })
    } catch (error) {
      next(error)
    }
  })

  router.get('/api/spaces/:spaceId/ops', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const since = Number(req.query.since)
      // Pushed into SQL via the existing (space_id, version) index instead
      // of reading+parsing the whole retained history and filtering in JS
      // (2026-07-17 perf audit) -- this is the most frequent read of this
      // table (every catch-up/reconnect hits it).
      let filtered = Number.isFinite(since)
        ? await readOpsHistorySince(spaceId, since)
        : await readOpsHistory(spaceId)
      let meta = await loadSpaceMeta(spaceId)

      // `?wait=<seconds>` — hold the request open until this space changes.
      //
      // For a di.iiii following this one across the room or across the
      // internet. Polling on a timer is either wasteful or slow; a held request
      // is neither, needs no socket (a per-space sync key cannot open one), and
      // costs one idle connection. Capped, and only ever entered when there is
      // nothing to send: a caller that is behind gets its ops immediately.
      //
      // `?mark=` is the `changeMark` an earlier answer carried (follow/
      // waiters.js): if the space — its scene OR any project in it — has been
      // written since, the wait ends at once. A follower reads the projects
      // first and parks here last; a write that fell between the two used to
      // find nobody parked and was held for the whole wait.
      const wait = Math.min(Number(req.query.wait) || 0, 30)
      const { waitForChange, changeMark } = require('../follow/waiters')
      if (wait > 0 && !filtered.length) {
        const closed = new AbortController()
        req.on('close', () => closed.abort())
        const mark = typeof req.query.mark === 'string' ? req.query.mark.slice(0, 64) : null
        const changed = await waitForChange(spaceId, wait * 1000, { signal: closed.signal, mark })
        if (changed) {
          filtered = Number.isFinite(since)
            ? await readOpsHistorySince(spaceId, since)
            : await readOpsHistory(spaceId)
          meta = await loadSpaceMeta(spaceId)
        }
      }

      const latestVersion = meta?.sceneVersion || 0
      res.json({
        ops: filtered,
        latestVersion,
        // Taken after the log was read: a write that lands after this moment
        // moves the mark, and anything before it is already readable. Only for
        // a space that exists — see changeMark.
        ...(meta ? { changeMark: changeMark(spaceId) } : {})
      })
    } catch (error) {
      next(error)
    }
  })

  router.post('/api/spaces/:spaceId/ops', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const { baseVersion, ops } = req.body || {}
      const parsedBaseVersion = Number(baseVersion)
      if (!Number.isInteger(parsedBaseVersion) || parsedBaseVersion < 0) {
        return res.status(400).json({ error: 'baseVersion must be an integer' })
      }
      const normalizedOps = normalizeIncomingOps(ops)
      if (!normalizedOps.length) {
        return res.status(400).json({ error: 'No operations provided.' })
      }

      // A write to a space nobody created is a 404, not a 500. `ensureSpaceScene`
      // writes the scene file but no row, so the op history's foreign key threw
      // deep inside and answered "Server error" — which a di.iiii following this
      // one reads as "keep trying", forever. Same refusal, and the same
      // reasoning, as the scene read above.
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }

      await ensureSpaceScene(spaceId)

      // Who is doing this, as the server knows it. The op body cannot say:
      // normalizeIncomingOps keeps only opId/clientId/type/payload.
      const actor = actorFromAuthState(req.authState)
      // The first change of a new burst takes a restore point first.
      // A whole-work op (a follow's `take-host` / `take-mine`, a restore sent as
      // ops) always gets its own restore point, burst or not — the same rule as
      // every other whole replace (spaceHistory.beforeChange).
      const wholeReplace = normalizedOps.some(op => op.type === 'replaceScene' || op.type === 'replaceDocument')
      if (spaceHistory) await spaceHistory.beforeChange(spaceId, actor, wholeReplace ? { reason: 'before-whole-replace-op' } : {})

      // Serialized per space: the version check and the read-modify-write it
      // guards must be one atomic step, or two concurrent requests at the
      // same baseVersion both pass the check and both write, one silently
      // clobbering the other.
      const result = await withSpaceOpsLock(spaceId, async () => {
        const meta = await ensureSpaceWritable(spaceId)
        const currentVersion = meta?.sceneVersion || 0
        if (parsedBaseVersion !== currentVersion) {
          const history = await readOpsHistory(spaceId)
          const pendingOps = history.filter(entry => (entry.version || 0) > parsedBaseVersion)
          return { conflict: true, latestVersion: currentVersion, pendingOps }
        }

        // Idempotency guard: a client retry (request timed out but the
        // server actually committed) resends the same batch by opId. Without
        // this, the retry's ops get treated as brand new — reapplied and
        // given a fresh version number, inflating the op-log with duplicate
        // history entries for the same edit every time a retry happens.
        const existingHistory = await readOpsHistory(spaceId)
        const existingOpIds = new Set(existingHistory.map((op) => op.opId).filter(Boolean))
        const newOps = normalizedOps.filter((op) => !op.opId || !existingOpIds.has(op.opId))
        if (!newOps.length) {
          // Every op in this batch was already applied — nothing to do, but
          // this isn't a conflict either; respond with the current state so
          // the client's retry completes cleanly instead of erroring.
          return { nextVersion: currentVersion, opsWithVersion: [] }
        }

        const { scenePath } = getSpacePaths(spaceId)
        const scene = await readJson(scenePath, blankScene)
        let nextVersion = currentVersion
        const timestamp = Date.now()
        const opsWithVersion = newOps.map((op) => ({
          ...op,
          version: ++nextVersion,
          timestamp
        }))
        const updatedScene = applySceneOps(scene, opsWithVersion)
        // One write that a crash at any point leaves whole, and that another
        // server on this data folder cannot interleave (sceneWrite.js).
        const committed = await commitSceneWrite({
          spaceId, baseVersion: currentVersion, ops: opsWithVersion, scene: updatedScene,
          maxHistory: maxOpHistory, maxAgeMs: maxOpAgeMs, actor
        })
        if (committed.notFound) throw Object.assign(new Error('Space not found.'), { status: 404 })
        if (committed.conflict) {
          const history = await readOpsHistory(spaceId)
          const pendingOps = history.filter(entry => (entry.version || 0) > parsedBaseVersion)
          return { conflict: true, latestVersion: committed.latestVersion, pendingOps }
        }
        return { nextVersion, opsWithVersion }
      })

      if (result.conflict) {
        return res.status(409).json({ latestVersion: result.latestVersion, pendingOps: result.pendingOps })
      }
      const { nextVersion, opsWithVersion } = result
      if (opsWithVersion.length) {
        // A follower on this install carries what just landed to the other
        // machine. Nudged rather than polled: the wait is otherwise whatever
        // backoff the quiet had earned, which a person reads as "their screen
        // is broken". Never fatal — an install that follows nothing has no
        // follower to wake.
        try { require('../follow').nudgeFollow(spaceId) } catch { /* no follows here */ }
        // and release any di.iiii holding a request open on this space
        try { require('../follow/waiters').noteChange(spaceId) } catch { /* nobody waiting */ }
        broadcastLiveEvent(spaceId, 'scene-op', {
          version: nextVersion,
          ops: opsWithVersion
        })
      }
      res.json({
        newVersion: nextVersion,
        ops: opsWithVersion
      })
    } catch (error) {
      next(error)
    }
  })

  // Full scene replacement as a single replaceScene op — used by PUT scene
  // and by snapshot restore, so connected clients pick either up live.
  // Serialized per space (same lock as POST /ops) so this can't interleave
  // its read-modify-write with a concurrent ops write and silently clobber it.
  //
  // `expectedVersion` is optional and, when given, is the same optimistic
  // concurrency check POST /ops has always had: the caller states the version
  // it based this scene on, and a mismatch refuses rather than overwrites.
  // Without it this is still last-write-wins, which is why a `di` install
  // turns config.sceneReplace.requirePrecondition on (see PUT /scene).
  //
  // `actor` is who asked (opActor.js). `restoreReason` names the restore point
  // taken just before the replace; null skips it, for a caller that already
  // took its own (sync pull, restore-snapshot).
  const replaceSceneAndBroadcast = async (spaceId, sceneData, {
    expectedVersion = null,
    actor = null,
    restoreReason = 'before-scene-replace'
  } = {}) => withSpaceOpsLock(spaceId, async () => {
    await ensureSpaceWritable(spaceId)
    const meta = await loadSpaceMeta(spaceId)
    const currentVersion = meta?.sceneVersion || 0

    if (expectedVersion !== null && expectedVersion !== currentVersion) {
      // Same shape as POST /ops's 409 on purpose: useLiveSync and
      // useServerPublishing already know how to apply pendingOps or reload,
      // so a conditional replace costs no new client code.
      const history = await readOpsHistory(spaceId)
      const pendingOps = history.filter(entry => (entry.version || 0) > expectedVersion)
      return { conflict: true, latestVersion: currentVersion, pendingOps }
    }

    // After the version check, so a refused replace leaves no restore point.
    const restorePoint = restoreReason && spaceHistory
      ? await spaceHistory.beforeChange(spaceId, actor, { reason: restoreReason })
      : null

    const { spaceDir, scenePath, assetsDir } = getSpacePaths(spaceId)
    await fsp.mkdir(spaceDir, { recursive: true })
    await fsp.mkdir(assetsDir, { recursive: true })
    const previousScene = await readJson(scenePath, blankScene)
    const nextVersion = currentVersion + 1
    const resetOp = {
      opId: crypto.randomUUID?.() || `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      clientId: 'server',
      type: 'replaceScene',
      payload: { scene: sceneData },
      version: nextVersion,
      timestamp: Date.now()
    }
    // APPEND, never write-over. This used to call writeOpsHistory, which is
    // delete-all-then-insert, so one full-scene replace threw away every op
    // the space had — and `POST /api/sync/spaces/:id/pull` does exactly that
    // on the artist's own machine. The history is what a catching-up client
    // replays and what gc-space-blobs.mjs reads to decide a blob is still
    // referenced, so wiping it strands both. applySceneOps already treats a
    // replaceScene op mid-log as a full reset, so replay from any earlier
    // version still converges on the same scene.
    // Same one write as POST /ops (sceneWrite.js): the scene and its version
    // land together or not at all.
    const committed = await commitSceneWrite({
      spaceId, baseVersion: currentVersion, ops: [resetOp], scene: sceneData,
      maxHistory: maxOpHistory, maxAgeMs: maxOpAgeMs, actor
    })
    if (committed.notFound) throw Object.assign(new Error('Space not found.'), { status: 404 })
    if (committed.conflict) {
      const history = await readOpsHistory(spaceId)
      const since = expectedVersion ?? currentVersion
      const pendingOps = history.filter(entry => (entry.version || 0) > since)
      return { conflict: true, latestVersion: committed.latestVersion, pendingOps }
    }
    broadcastLiveEvent(spaceId, 'scene-op', {
      version: nextVersion,
      ops: [resetOp]
    })
    return {
      ...(restorePoint ? { restorePoint: restorePoint.id } : {}),
      newVersion: nextVersion,
      previousVersion: currentVersion,
      // So a caller can SEE that it just replaced 40 objects with 3, rather
      // than finding out from a person looking at an empty space.
      objectsBefore: Array.isArray(previousScene?.objects) ? previousScene.objects.length : 0,
      objectsAfter: Array.isArray(sceneData?.objects) ? sceneData.objects.length : 0
    }
  })

  // ── space settings ───────────────────────────────────────────────────────
  //
  // One small JSON object per space, beside its scene. It exists for CODE
  // spaces: their piece is React in src/, so they have no project document,
  // and anything their author tunes had nowhere on the server to live. The
  // algovrithm Director is the first case — it could write its edit list only
  // through a Vite dev-server middleware, so the timeline was openable on the
  // live site and could not be saved from it.
  //
  // Deliberately opaque: the server stores and returns whatever object it is
  // given. What the keys mean belongs to the piece, not to the platform, and
  // a schema here would have to be edited every time a piece grew a knob.
  // Bounded instead by size, because "arbitrary JSON" without a ceiling is a
  // way to fill a disk. Gating is the space's own — reads follow the space's
  // visibility, writes need editor + scope, both applied upstream via
  // req.requiredSpaceId, exactly as the scene routes are.
  const MAX_SPACE_SETTINGS_BYTES = 64 * 1024

  router.get('/api/spaces/:spaceId/settings', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      const { settingsPath } = getSpacePaths(spaceId)
      // Absent is a normal state, not an error: a space that has never been
      // tuned reads as {} so callers need no special case for "not yet".
      const settings = await readJson(settingsPath, {})
      res.json({ settings: settings && typeof settings === 'object' ? settings : {} })
    } catch (error) {
      next(error)
    }
  })

  router.put('/api/spaces/:spaceId/settings', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) {
        return res.status(404).json({ error: 'Space not found.' })
      }
      const settings = req.body?.settings
      // Arrays are objects to typeof and would round-trip as a shape no
      // reader expects; reject rather than coerce.
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return res.status(400).json({ error: 'settings must be an object.' })
      }
      const serialized = JSON.stringify(settings)
      if (Buffer.byteLength(serialized, 'utf8') > MAX_SPACE_SETTINGS_BYTES) {
        return res.status(413).json({
          error: `Settings are limited to ${MAX_SPACE_SETTINGS_BYTES} bytes.`
        })
      }
      await ensureSpaceWritable(spaceId)
      const { spaceDir, settingsPath } = getSpacePaths(spaceId)
      await fsp.mkdir(spaceDir, { recursive: true })
      await writeJson(settingsPath, settings)
      res.json({ ok: true, settings })
    } catch (error) {
      next(error)
    }
  })

  // The precondition a caller may state before replacing a whole scene:
  // `If-Match: "12"` or `?baseVersion=12`. Absent is allowed (see below);
  // PRESENT-BUT-UNPARSEABLE IS NOT. A malformed precondition that quietly
  // degrades to "no precondition" is the same silent-fallback class this repo
  // keeps paying for — the caller asked to be protected and would be told it
  // succeeded.
  const readScenePrecondition = (req) => {
    const raw = req.get?.('If-Match') ?? req.headers?.['if-match']
    const source = raw !== undefined && raw !== null && String(raw).trim() !== ''
      ? String(raw).trim().replace(/^W\//, '').replace(/^"|"$/g, '')
      : (req.query?.baseVersion !== undefined ? String(req.query.baseVersion).trim() : null)
    if (source === null) return { expectedVersion: null }
    if (source === '*') return { expectedVersion: null } // If-Match: * — "any version", i.e. unconditional
    const parsed = Number(source)
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { error: 'If-Match/baseVersion must be a non-negative integer scene version.' }
    }
    return { expectedVersion: parsed }
  }

  router.put('/api/spaces/:spaceId/scene', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const sceneData = req.body
      if (!sceneData || typeof sceneData !== 'object') {
        return res.status(400).json({ error: 'Scene payload required.' })
      }

      const { expectedVersion, error: preconditionError } = readScenePrecondition(req)
      if (preconditionError) return res.status(400).json({ error: preconditionError })

      // Unconditional replaces stay legal by default: this route has many
      // callers we cannot enumerate (scripts, vendored sync engines, whatever
      // is running online). A `di` install sets the flag, because a fresh
      // local install has no legacy callers by construction.
      if (expectedVersion === null && config.sceneReplace?.requirePrecondition) {
        return res.status(428).json({
          error: 'This server requires a scene precondition. Send If-Match: "<version>" (or ?baseVersion=<version>) with the version you based this scene on.'
        })
      }

      const result = await replaceSceneAndBroadcast(spaceId, sceneData, {
        expectedVersion,
        actor: actorFromAuthState(req.authState)
      })
      if (result.conflict) {
        return res.status(409).json({ latestVersion: result.latestVersion, pendingOps: result.pendingOps })
      }

      if (expectedVersion === null && result.objectsBefore > result.objectsAfter) {
        // Not an error — but an unconditional replace that shrank the scene is
        // the exact shape of a lost update, and when these lines stop appearing
        // in the online logs the flag above can be turned on there too.
        logger.warn(
          `[scene] unconditional replace on "${spaceId}" v${result.previousVersion}→v${result.newVersion} ` +
          `went from ${result.objectsBefore} to ${result.objectsAfter} objects`
        )
      }

      res.json({ ok: true, ...result })
    } catch (error) {
      next(error)
    }
  })

  // Put a restore point back — the scene AND the project documents it
  // carries, since most of a room's work lives in a project document.
  // `snapshotId` picks one from GET /snapshots; without it, the newest.
  //
  // Deliberately unconditional: restoring IS the act of discarding what is
  // there now — which is why it takes a restore point of its own first, so a
  // restore to the wrong point is one more restore away from undone. Reports
  // the deltas so an accidental restore is visible rather than silent.
  //
  // Shared by the owner's route below and the inner bot's signed Undo
  // (index.js, /api/content-changes/undo). Returns null when there is no such
  // snapshot, and throws a 501-shaped error when snapshots are not wired.
  const restoreSnapshotAndBroadcast = async (spaceId, snapshotId, actor) => {
    if (typeof readLatestSpaceSnapshot !== 'function') {
      const error = new Error('Snapshots are not available.')
      error.status = 501
      throw error
    }
    // Read BEFORE the new restore point is taken, or "latest" would be it.
    const snapshot = snapshotId
      ? (typeof readSpaceSnapshot === 'function' ? await readSpaceSnapshot(spaceId, snapshotId) : null)
      : await readLatestSpaceSnapshot(spaceId)
    if (!snapshot) return null
    await ensureSpaceWritable(spaceId)
    const restorePoint = spaceHistory
      ? await spaceHistory.beforeChange(spaceId, actor, { reason: 'before-restore' })
      : null
    const result = snapshot.scene
      ? await replaceSceneAndBroadcast(spaceId, snapshot.scene, { actor, restoreReason: null })
      : {}
    // The other half of the room. Each restored document is announced to
    // its own project channel the same way PUT .../document announces a
    // full replace, so an editor holding the wiped copy resyncs live.
    let projects = []
    if (snapshot.projects?.length && typeof restoreSpaceProjectDocuments === 'function') {
      const restored = await restoreSpaceProjectDocuments(spaceId, snapshot.projects, { maxOpHistory, maxOpAgeMs, actor })
      for (const entry of restored) {
        if (typeof broadcastProjectLiveEvent === 'function') {
          await broadcastProjectLiveEvent(entry.projectId, 'project-op', { version: entry.version, ops: entry.ops })
        }
      }
      projects = restored.map(entry => ({ id: entry.projectId, version: entry.version }))
    }
    return {
      ok: true,
      restoredFrom: snapshot.takenAt,
      snapshotId: snapshot.id || snapshot.takenAt,
      projects,
      ...result,
      restorePoint: restorePoint?.id || null
    }
  }

  // Owner-or-admin; the open space has no owner, so there it is effectively
  // admin-only.
  router.post('/api/spaces/:spaceId/restore-snapshot', requireSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const raw = req.body?.snapshotId
      const snapshotId = raw === undefined || raw === null || raw === '' ? null : String(raw)
      const outcome = await restoreSnapshotAndBroadcast(spaceId, snapshotId, actorFromAuthState(req.authState))
      if (!outcome) {
        return res.status(404).json({
          error: snapshotId ? 'That restore point is not here (it may have aged out).' : 'No snapshot available for this space.'
        })
      }
      res.json(outcome)
    } catch (error) {
      if (error?.status === 501) return res.status(501).json({ error: error.message })
      next(error)
    }
  })

  // The history a space's owner sees: every restore point kept, newest
  // first, with why it was taken and whose change caused it.
  router.get('/api/spaces/:spaceId/snapshots', requireSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) return res.status(404).json({ error: 'Space not found.' })
      if (typeof listSpaceSnapshots !== 'function') return res.json({ snapshots: [] })
      res.json({ snapshots: await listSpaceSnapshots(spaceId) })
    } catch (error) {
      next(error)
    }
  })

  // Who changed what since `since` (ms since epoch; default the last 7 days),
  // grouped by author and burst into plain summaries.
  router.get('/api/spaces/:spaceId/changes', requireSpaceOwnerOrAdminWrite, async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!(await spaceExists(spaceId))) return res.status(404).json({ error: 'Space not found.' })
      let since = null
      if (req.query?.since !== undefined && req.query.since !== '') {
        const parsed = Number(req.query.since)
        const ms = Number.isFinite(parsed) ? parsed : Date.parse(String(req.query.since))
        if (!Number.isFinite(ms)) return res.status(400).json({ error: 'since must be a time (ms since epoch or an ISO date).' })
        since = ms
      }
      if (!spaceHistory) return res.json({ changes: [] })
      res.json({ changes: spaceHistory.summarizeChanges(spaceId, { since }) })
    } catch (error) {
      next(error)
    }
  })

  router.post('/api/spaces/:spaceId/assets', upload.single('asset'), async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      if (!req.file) {
        return res.status(400).json({ error: 'Missing asset file.' })
      }
      await ensureSpaceWritable(spaceId)
      const { assetsDir } = getSpacePaths(spaceId)
      await fsp.mkdir(assetsDir, { recursive: true })
      // Strip EXIF/GPS before anything hashes the file — the id must address
      // the bytes we actually store and serve.
      const scrub = await scrubImageMetadata(req.file.path)
      // An image we could not scrub must not be stored — the whole point of
      // the scrubber is that nothing reaches a public URL still carrying the
      // photographer's GPS position. Refusing loudly beats storing quietly.
      if (!scrub.safeToStore) {
        await fsp.rm(req.file.path, { force: true }).catch(() => {})
        return res.status(415).json({ error: UNSCRUBBABLE_IMAGE_ERROR, format: scrub.format || null })
      }
      let assetId = ''
      // A scrubbed file no longer hashes to the id the client computed from the
      // original, so its requested id is moot — the content address is
      // recomputed below and returned. Callers already remap ids from the
      // response (bundle import in StudioEditor/StudioHub does exactly this).
      // Anything we did NOT rewrite keeps the strict check unchanged.
      if (req.body?.assetId && !scrub.scrubbed) {
        const requested = String(req.body.assetId).trim()
        if (!isValidAssetId(requested)) {
          await fsp.rm(req.file.path, { force: true }).catch(() => {})
          return res.status(400).json({ error: 'Invalid asset id.' })
        }
        // sha256-shaped ids are content addresses — served immutable, so the
        // bytes must actually hash to the id or a cached asset can be replaced
        if (isSha256AssetId(requested)) {
          if (requested.toLowerCase() !== await hashFileSha256(req.file.path)) {
            await fsp.rm(req.file.path, { force: true }).catch(() => {})
            return res.status(400).json({ error: 'Asset id does not match file content.' })
          }
          assetId = requested.toLowerCase()
        } else {
          // Non-sha256 (legacy uuid-style) ids have no content address to
          // verify against, so a first-time id is accepted as-is — but if
          // one already exists at this id, only an identical re-upload may
          // pass; anything else would silently overwrite content anyone
          // else could already be referencing/caching under that same id.
          const existingPath = path.join(assetsDir, requested)
          const existingHash = await hashFileSha256(existingPath).catch(() => null)
          if (existingHash !== null && existingHash !== await hashFileSha256(req.file.path)) {
            await fsp.rm(req.file.path, { force: true }).catch(() => {})
            return res.status(409).json({ error: 'An asset already exists at this id with different content.' })
          }
          assetId = requested
        }
      } else {
        assetId = await hashFileSha256(req.file.path)
      }
      const finalPath = path.join(assetsDir, assetId)
      const metaPath = path.join(assetsDir, `${assetId}.json`)
      await fsp.rm(finalPath, { force: true })
      await fsp.rm(metaPath, { force: true })
      await fsp.rename(req.file.path, finalPath)
      const meta = {
        id: assetId,
        name: req.file.originalname || assetId,
        mimeType: req.file.mimetype || 'application/octet-stream',
        // re-stat rather than trusting req.file.size — scrubbing rewrites the
        // file, so multer's recorded size is stale for every scrubbed image
        size: (await fsp.stat(finalPath).then((s) => s.size).catch(() => req.file.size)) || 0,
        createdAt: Date.now()
      }
      await writeJson(metaPath, meta)
      await upsertSpaceMeta(spaceId, { touch: true })
      const url = `${req.baseUrl || ''}/api/spaces/${spaceId}/assets/${assetId}`
      res.json({
        assetId,
        mimeType: meta.mimeType,
        size: meta.size,
        url
      })
    } catch (error) {
      if (req.file?.path) {
        await fsp.rm(req.file.path, { force: true }).catch(() => {})
      }
      next(error)
    }
  })

  // Import assets straight from a Google Drive share link into a space. A single
  // shared file needs no server secrets; a shared folder (or richer metadata)
  // needs GOOGLE_API_KEY. Imported bytes land in the same per-space asset store
  // as uploads, so the rest of the pipeline treats them identically.
  router.post('/api/spaces/:spaceId/assets/import-drive', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const url = String(req.body?.url || '').trim()
      if (!url) return res.status(400).json({ error: 'Missing Drive url.' })
      if (!googleDrive.parseDriveUrl(url)) {
        return res.status(400).json({ error: 'Not a recognizable Google Drive link.' })
      }
      await ensureSpaceWritable(spaceId)

      const apiKey = config.googleDrive?.apiKey || ''
      // A caller with a connected Drive can resolve folders and richer metadata
      // through their own OAuth token, so folder links work without a server
      // API key. Best-effort: an unconnected/expired account just falls back
      // to keyless behavior.
      let accessToken = ''
      const userId = req.authState?.subject
      if (userId) {
        try {
          const auth = await driveAccount.getValidAccessToken(userId)
          accessToken = auth?.accessToken || ''
        } catch { /* fall back to keyless */ }
      }
      const maxBytes = config.maxUploadBytes
      let items
      try {
        items = await googleDrive.resolveItems(url, { apiKey, accessToken })
      } catch (err) {
        return res.status(400).json({ error: err.message || 'Could not resolve Drive link.' })
      }
      if (!items.length) return res.status(400).json({ error: 'Nothing importable at that link.' })
      if (items.length > 50) items = items.slice(0, 50)

      const { assetsDir } = getSpacePaths(spaceId)
      await fsp.mkdir(assetsDir, { recursive: true })

      const imported = []
      const failed = []
      for (const item of items) {
        try {
          const file = await googleDrive.downloadFile(item, { apiKey, accessToken, maxBytes })
          // Direct uploads go through multer's fileFilter (isAllowedUpload) —
          // this path writes external bytes straight to disk and previously
          // skipped that check entirely, trusting whatever MIME type Drive
          // reported (audit 2026-07-17).
          if (!isAllowedUpload({ mimetype: file.mimeType, originalname: file.name })) {
            throw new Error('Unsupported asset type.')
          }
          // Imported bytes reach the same public URLs as an upload, so they get
          // the same EXIF scrub — and the same refusal if it cannot be done.
          const scrub = await scrubImageBuffer(file.buffer)
          if (!scrub.safeToStore) throw new Error(UNSCRUBBABLE_IMAGE_ERROR)
          const bytes = scrub.buffer
          const assetId = crypto.createHash('sha256').update(bytes).digest('hex')
          const finalPath = path.join(assetsDir, assetId)
          const metaPath = path.join(assetsDir, `${assetId}.json`)
          await fsp.writeFile(finalPath, bytes)
          const meta = {
            id: assetId,
            name: file.name || assetId,
            mimeType: file.mimeType || 'application/octet-stream',
            size: bytes.length,
            createdAt: Date.now(),
            source: 'google-drive'
          }
          await writeJson(metaPath, meta)
          imported.push({ ...meta, assetId, url: `${req.baseUrl || ''}/api/spaces/${spaceId}/assets/${assetId}` })
        } catch (err) {
          failed.push({ id: item.id, error: err.message || 'download failed' })
        }
      }

      if (!imported.length) {
        return res.status(400).json({ error: failed[0]?.error || 'Import failed.', failed })
      }
      await upsertSpaceMeta(spaceId, { touch: true })
      res.json({ ok: true, assets: imported, failed })
    } catch (error) {
      next(error)
    }
  })

  // Import from the caller's *own* connected Drive (private files). Accepts a
  // list of Drive file ids (from the picker) and/or a share url. Uses the user's
  // OAuth token, so it reaches files that aren't publicly shared.
  router.post('/api/spaces/:spaceId/assets/import-drive-account', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const userId = req.authState?.subject
      if (!userId) return res.status(401).json({ error: 'Sign in first.' })
      const auth = await driveAccount.getValidAccessToken(userId)
      if (!auth) return res.status(403).json({ error: 'Drive not connected.' })
      await ensureSpaceWritable(spaceId)

      const accessToken = auth.accessToken
      const maxBytes = config.maxUploadBytes
      let items = []
      const fileIds = Array.isArray(req.body?.fileIds) ? req.body.fileIds.filter(Boolean).slice(0, 50) : []
      const url = String(req.body?.url || '').trim()
      try {
        if (url) {
          items = await googleDrive.resolveItems(url, { accessToken })
        } else if (fileIds.length) {
          items = await Promise.all(fileIds.map((id) => googleDrive.getFileMeta(String(id), { accessToken })))
        }
      } catch (err) {
        return res.status(400).json({ error: err.message || 'Could not resolve Drive selection.' })
      }
      if (!items.length) return res.status(400).json({ error: 'Select at least one file to import.' })

      const { assetsDir } = getSpacePaths(spaceId)
      await fsp.mkdir(assetsDir, { recursive: true })

      const imported = []
      const failed = []
      for (const item of items) {
        try {
          const file = await googleDrive.downloadFile(item, { accessToken, maxBytes })
          if (!isAllowedUpload({ mimetype: file.mimeType, originalname: file.name })) {
            throw new Error('Unsupported asset type.')
          }
          const scrub = await scrubImageBuffer(file.buffer)
          if (!scrub.safeToStore) throw new Error(UNSCRUBBABLE_IMAGE_ERROR)
          const bytes = scrub.buffer
          const assetId = crypto.createHash('sha256').update(bytes).digest('hex')
          await fsp.writeFile(path.join(assetsDir, assetId), bytes)
          const meta = {
            id: assetId,
            name: file.name || assetId,
            mimeType: file.mimeType || 'application/octet-stream',
            size: bytes.length,
            createdAt: Date.now(),
            source: 'google-drive'
          }
          await writeJson(path.join(assetsDir, `${assetId}.json`), meta)
          imported.push({ ...meta, assetId, url: `${req.baseUrl || ''}/api/spaces/${spaceId}/assets/${assetId}` })
        } catch (err) {
          failed.push({ id: item.id, error: err.message || 'download failed' })
        }
      }

      if (!imported.length) return res.status(400).json({ error: failed[0]?.error || 'Import failed.', failed })
      await upsertSpaceMeta(spaceId, { touch: true })
      res.json({ ok: true, assets: imported, failed })
    } catch (error) {
      next(error)
    }
  })

  router.get('/api/spaces/:spaceId/assets', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const { assetsDir } = getSpacePaths(spaceId)
      const assetBaseUrl = `${req.baseUrl || ''}/api/spaces/${spaceId}/assets`
      const files = await fsp.readdir(assetsDir).catch(() => [])
      const assets = (
        await Promise.all(
          files
            .filter(f => f.endsWith('.json'))
            .map(async f => {
              try {
                const meta = JSON.parse(await fsp.readFile(path.join(assetsDir, f), 'utf-8'))
                return { ...meta, url: `${assetBaseUrl}/${meta.id}` }
              } catch { return null }
            })
        )
      )
        .filter(Boolean)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      const sharedIds = commonsStore.getSharedIdSet(assets.map(a => a.id))
      res.json({ assets: assets.map(a => ({ ...a, shared: sharedIds.has(a.id) })) })
    } catch (error) { next(error) }
  })

  // Toggle an asset in/out of the public commons. Sharing requires write access
  // to the owning space; the commons row references this space as the origin,
  // so the bytes stay where they are and get served through the commons route.
  router.post('/api/spaces/:spaceId/assets/:assetId/share', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      const assetId = req.params.assetId
      if (!spaceId || !isValidAssetId(assetId)) {
        return res.status(400).json({ error: 'Invalid request.' })
      }
      await ensureSpaceWritable(spaceId)

      const makePublic = req.body?.public !== false
      if (!makePublic) {
        const row = commonsStore.getAsset(assetId)
        if (row && row.spaceId !== spaceId) {
          return res.status(403).json({ error: 'Asset was shared from another space.' })
        }
        commonsStore.unshareAsset(assetId)
        return res.json({ ok: true, shared: false })
      }

      // Publishing to the commons needs an accountable account. Guests carry
      // ordinary session cookies (internal type 'session', subject 'guest:…')
      // and anonymous visitors are { type: 'session', authenticated: false },
      // so type alone identifies nobody — the old type-only check let both
      // publish to the public index.
      const sharerState = req.authState || {}
      const isAccountSharer = sharerState.type === 'session'
        && sharerState.authenticated === true
        && sharerState.subject
        && !isGuestSubject(sharerState.subject)
      if (config.requireAuth && !isAccountSharer) {
        return res.status(403).json({ error: 'Sign in with an account to share assets publicly.', code: 'auth_required' })
      }

      const { assetsDir } = getSpacePaths(spaceId)
      let meta
      try {
        meta = JSON.parse(await fsp.readFile(path.join(assetsDir, `${assetId}.json`), 'utf-8'))
      } catch {
        return res.status(404).json({ error: 'Asset not found in this space.' })
      }
      const license = String(req.body?.license || '').trim().slice(0, 120) || null
      const entry = commonsStore.shareAsset({
        assetId,
        spaceId,
        name: meta.name || assetId,
        mimeType: meta.mimeType || '',
        size: meta.size || 0,
        license,
        sharedBy: req.authState?.subject || null,
        sharedByLabel: req.authState?.label || null
      })
      res.json({ ok: true, shared: true, asset: entry })
    } catch (error) {
      next(error)
    }
  })

  // Browse the commons — public read, it is the point.
  router.get('/api/commons/assets', async (req, res, next) => {
    try {
      const q = String(req.query?.q || '').trim().slice(0, 120)
      const items = commonsStore.listAssets({ q, limit: req.query?.limit })
      const base = `${req.baseUrl || ''}/api/commons/assets`
      res.json({ assets: items.map(item => ({ ...item, id: item.assetId, url: `${base}/${item.assetId}` })) })
    } catch (error) { next(error) }
  })

  router.get('/api/commons/assets/:assetId', async (req, res, next) => {
    try {
      const assetId = req.params.assetId
      if (!isValidAssetId(assetId)) return res.status(400).json({ error: 'Invalid request.' })
      const row = commonsStore.getAsset(assetId)
      if (!row) return res.status(404).json({ error: 'Not a public asset.' })
      await serveAsset(row.spaceId, assetId, res, { req })
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({ error: 'Asset not found.' })
      }
      next(error)
    }
  })

  // Moderation: admins can pull any entry out of the commons regardless of
  // which space it was shared from (the owner path stays the share toggle).
  router.delete('/api/commons/assets/:assetId', requireAdminWrite, async (req, res, next) => {
    try {
      const assetId = req.params.assetId
      if (!isValidAssetId(assetId)) return res.status(400).json({ error: 'Invalid request.' })
      if (!approvalGate) {
        return res.json({ ok: true, removed: commonsStore.unshareAsset(assetId) })
      }
      const outcome = await approvalGate.gateOrApply({
        kind: 'commons.asset.delete',
        args: { assetId },
        actorState: req.authState,
        summary: `remove commons asset ${assetId}`,
        req
      })
      if (outcome.pending) {
        return res.status(202).json({ status: 'pending_approval', approvalId: outcome.id, expiresAt: outcome.expiresAt })
      }
      res.json(outcome.result)
    } catch (error) { next(error) }
  })

  // Copy commons assets into a space. Assets are content-addressed, so an
  // import is a local file copy under the same hash id — no re-upload, and
  // importing the same asset twice is a no-op.
  router.post('/api/spaces/:spaceId/assets/import-commons', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const assetIds = (Array.isArray(req.body?.assetIds) ? req.body.assetIds : [])
        .filter((id) => isValidAssetId(id))
        .slice(0, 50)
      if (!assetIds.length) return res.status(400).json({ error: 'Select at least one asset.' })
      await ensureSpaceWritable(spaceId)

      const { assetsDir } = getSpacePaths(spaceId)
      await fsp.mkdir(assetsDir, { recursive: true })
      const assetBaseUrl = `${req.baseUrl || ''}/api/spaces/${spaceId}/assets`

      const imported = []
      const failed = []
      for (const assetId of assetIds) {
        try {
          const row = commonsStore.getAsset(assetId)
          if (!row) throw new Error('Not a public asset.')
          const sourcePath = path.join(getSpacePaths(row.spaceId).assetsDir, assetId)
          const finalPath = path.join(assetsDir, assetId)
          const metaPath = path.join(assetsDir, `${assetId}.json`)
          await fsp.copyFile(sourcePath, finalPath)
          const meta = {
            id: assetId,
            name: row.name || assetId,
            mimeType: row.mimeType || 'application/octet-stream',
            size: row.size || 0,
            createdAt: Date.now(),
            source: 'commons',
            license: row.license || undefined,
            sharedByLabel: row.sharedByLabel || undefined
          }
          await writeJson(metaPath, meta)
          imported.push({ ...meta, assetId, url: `${assetBaseUrl}/${assetId}` })
        } catch (err) {
          failed.push({ id: assetId, error: err.code === 'ENOENT' ? 'Source asset is gone.' : (err.message || 'import failed') })
        }
      }

      if (!imported.length) {
        return res.status(400).json({ error: failed[0]?.error || 'Import failed.', failed })
      }
      await upsertSpaceMeta(spaceId, { touch: true })
      res.json({ ok: true, assets: imported, failed })
    } catch (error) {
      next(error)
    }
  })

  router.get('/api/spaces/:spaceId/assets/:assetId', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      const assetId = req.params.assetId
      if (!spaceId || !isValidAssetId(assetId)) {
        return res.status(400).json({ error: 'Invalid request.' })
      }
      await serveAsset(spaceId, assetId, res, { width: req.query.w, req })
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({ error: 'Asset not found.' })
      }
      next(error)
    }
  })

  // Delete a space file. Refuses with 409 + usedBy while any project document
  // in the space still references the asset (override with ?force=1). Commons
  // entries serve bytes from the origin space, so drop the entry first.
  router.delete('/api/spaces/:spaceId/assets/:assetId', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      const assetId = req.params.assetId
      if (!spaceId || !isValidAssetId(assetId)) {
        return res.status(400).json({ error: 'Invalid request.' })
      }
      await ensureSpaceWritable(spaceId)
      const { assetsDir } = getSpacePaths(spaceId)
      const filePath = path.join(assetsDir, assetId)
      try {
        await fsp.access(filePath)
      } catch {
        return res.status(404).json({ error: 'Asset not found.' })
      }

      const force = req.query?.force === '1' || req.query?.force === 'true'
      if (!force) {
        const usedBy = []
        if (listProjectsInSpace && readProjectDocument) {
          const projects = await listProjectsInSpace(spacesDir, spaceId)
          const usages = await Promise.all(projects.map(async (project) => {
            const doc = await readProjectDocument(spacesDir, spaceId, project.id).catch(() => null)
            const entities = (doc?.entities || []).filter((e) => e?.components?.media?.assetId === assetId)
            if (!entities.length) return null
            return {
              projectId: project.id,
              title: project.title || project.id,
              entities: entities.map((e) => e.name || e.id)
            }
          }))
          usedBy.push(...usages.filter(Boolean))
        }
        // Legacy V1 scenes reference assets directly on their objects, not via
        // project documents — without this pass, deleting an asset used only by
        // scene.json succeeded silently and broke the scene's rendering.
        if (collectSceneAssetRefs) {
          const { scenePath } = getSpacePaths(spaceId)
          const scene = await readJson(scenePath, null)
          const objects = Array.isArray(scene?.objects) ? scene.objects : []
          const referencing = objects.filter((obj) =>
            collectSceneAssetRefs([obj]).some((asset) => asset.id === assetId))
          if (referencing.length) {
            usedBy.push({
              projectId: null,
              title: 'Space scene (V1)',
              entities: referencing.map((obj) => obj.name || obj.id || obj.type || 'object')
            })
          }
        }
        if (usedBy.length) {
          return res.status(409).json({ error: 'Asset is used by entities in this space.', code: 'asset_in_use', usedBy })
        }
      }

      const commonsRow = commonsStore.getAsset(assetId)
      if (commonsRow && commonsRow.spaceId === spaceId) {
        commonsStore.unshareAsset(assetId)
      }
      await fsp.rm(filePath, { force: true })
      await fsp.rm(path.join(assetsDir, `${assetId}.json`), { force: true })
      await removeAssetThumbnails(assetsDir, assetId)
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  router.get('/api/spaces/:spaceId/events', (req, res) => {
    const entry = getLiveBucket(req.params.spaceId)
    if (!entry) {
      res.status(400).end('Invalid space id')
      return
    }
    res.setHeader('Content-Type', 'text/event-stream')
    // nginx proxies this through the generic /serverXR/ block with
    // proxy_buffering on, which is free to hold small SSE writes — the
    // same class of miss as the mesh websocket upgrade. This header
    // disables buffering per-response, so collaborators' events arrive
    // immediately on the Docker/VPS deploy, not just under the Vite proxy.
    res.setHeader('X-Accel-Buffering', 'no')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.flushHeaders?.()
    const clientId = crypto.randomUUID()
    entry.bucket.set(clientId, { res })
    res.write(`event: ready\ndata: ${JSON.stringify({ clientId })}\n\n`)
    const keepAlive = setInterval(() => {
      try {
        res.write(':keep-alive\n\n')
      } catch {
        clearInterval(keepAlive)
      }
    }, 25000)
    req.on('close', () => {
      clearInterval(keepAlive)
      entry.bucket.delete(clientId)
    })
  })

  router.post('/api/spaces/:spaceId/live', async (req, res, next) => {
    try {
      const entry = getLiveBucket(req.params.spaceId)
      if (!entry) {
        return res.status(400).json({ error: 'Invalid space id.' })
      }
      await ensureSpaceWritable(entry.normalized)
      const body = req.body || {}
      if (!body.payload && !body.cursor) {
        return res.status(400).json({ error: 'payload or cursor required' })
      }
      if (body.payload) {
        broadcastLiveEvent(entry.normalized, 'scene-patch', { payload: body.payload }, body.clientId)
      }
      if (body.cursor) {
        broadcastLiveEvent(entry.normalized, 'cursor-update', { cursor: body.cursor, clientId: body.clientId }, body.clientId)
      }
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  // Exposed so other route modules (syncRoutes' pull, which also replaces a
  // whole scene) go through the same locked, versioned, broadcast write path
  // instead of hand-rolling their own version bump that can desync from the
  // real op-log (see docs/ai/known-fixes.md, audit #2026-07-17).
  return { replaceSceneAndBroadcast, restoreSnapshotAndBroadcast }
}

module.exports = {
  registerSpaceRoutes
}
