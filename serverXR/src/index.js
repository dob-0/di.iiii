require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env.local') })
require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') })
// After dotenv, so a DATA_ROOT in .env counts; before config.js reads it.
require('./dataRootGuard').enforceDataRoot()
const express = require('express')
// Before any router exists: the catalogue walks the live routes, and Express 5
// only keeps a sub-router's mount path if it is recorded as it is mounted.
const { installMountRecorder, listRoutes } = require('./catalogue/routeWalk')
installMountRecorder()
const catalogue = require('./catalogue')
const http = require('http')
const https = require('https')
const cors = require('cors')
const morgan = require('morgan')
const { accessLogSkip } = require('./accessLog')
const multer = require('multer')
const fs = require('node:fs')
const { isOwnerAtTheMachine } = require('./localOwner')
const path = require('node:path')
const crypto = require('node:crypto')
const { initDb, getDb, getStartupReport, SCHEMA_VERSION } = require('./db')
const { installShutdown, createInflight } = require('./gracefulShutdown')
const inflight = createInflight()
const { migrateFromFilesystem } = require('./migrate')
const logger = require('./logger')
const {
  canAccessSpace,
  formatAuthScopeLabel,
  formatAuthRoleLabel,
  getCommunalSpaceId,
  getOwnSandboxSpaceId,
  hasRequiredAuthRole,
  isAuthScopeAllowedForSpace,
  isGuestSubject,
  normalizeAuthRole,
  normalizeAuthScopeSpaces,
  setCommunalSpaceId
} = require('./authAccess')
const { PROJECT_NOT_FOUND, canSeeProject, isSpaceMember } = require('./projectVisibility')
const {
  createAuthSessionValue,
  readCookie,
  serializeAuthSessionCookie,
  serializeExpiredAuthSessionCookie,
  verifyAuthSessionValue
} = require('./authSession')
const { config, buildCorsOriginHandler } = require('./config')
const { createDiskWriteGuard } = require('./diskGuard')
const { ensureDir, readJson, writeJson } = require('./jsonStore')
const { withProjectWriteLock } = require('./projectWrite')
const { initializeSocket } = require('./socketHandlers')
const { initializeMesh } = require('./meshHub')
const { attachLiveAiRelay } = require('./liveAi/relay')
const { loadReleaseInfo } = require('./releaseInfo')
const {
  listCollections,
  getCollection,
  createCollection,
  renameCollection,
  reorderCollections,
  deleteCollection,
  countProjectsIn,
} = require('./collectionStore')
const { registerProjectRoutes } = require('./routes/projectRoutes')
const { moveProjectBetweenSpaces } = require('./projectMove')
const { registerSpaceRoutes } = require('./routes/spaceRoutes')
const { registerFileRoutes } = require('./routes/fileRoutes')
const { createSpaceIdParam } = require('./routes/spaceIdParam')
const { createKeyedLock } = require('./asyncLock')
const { createSessionDbSync } = require('./sessionDbSync')
const { registerInscriptionRoutes } = require('./routes/inscriptionRoutes')
const { registerEditionAdminRoutes, registerEditionRoutes } = require('./routes/editionRoutes')
const { createEditionService } = require('./editions/editionService')
const { DEFAULT_BASE_URL: MOONPAY_API_URL, createMoonpayClient, loadMoonpayKeys } = require('./editions/moonpayClient')
const { registerOgRoutes, createShellSource } = require('./routes/ogRoutes')
const { createLoadingReader } = require('./pageLoading')
const { registerSitemapRoutes, createBuiltSitemapSource } = require('./routes/sitemapRoutes')
const { loadWikiArticles } = require('./wikiIndex')
const { registerStatusRoutes } = require('./routes/statusRoutes')
const { TRUST_PROXY } = require('./proxyTrust')
const { registerWorkStatusRoutes } = require('./routes/workStatusRoutes')
const { registerAgentRunRoutes } = require('./routes/agentRunRoutes')
const { registerIntegrationRoutes } = require('./routes/integrationRoutes')
const { registerAiConnectionRoutes } = require('./routes/aiConnectionRoutes')
const { registerWifiDoorRoutes } = require('./routes/wifiDoorRoutes')
const { createShareService } = require('./share/shareService')
const { registerAgentBoardRoutes } = require('./routes/agentBoardRoutes')
const { registerMonitorRoutes } = require('./routes/monitorRoutes')
const { createMonitorStore } = require('./monitorStore')
const { createPrList: createMonitorPrList } = require('./monitorPrs')
const { createHub: createMonitorHub, createAskStore: createMonitorAskStore } = require('./monitorHub')
const { registerAiChatRoutes } = require('./routes/aiChatRoutes')
const { registerUserRoutes } = require('./routes/userRoutes')
const { registerOpenCallRoutes } = require('./routes/openCallRoutes')
const { registerEstateRoutes } = require('./routes/estateRoutes')
const { registerTrackRoutes } = require('./routes/trackRoutes')
const { registerShootRoutes } = require('./routes/shootRoutes')
const { registerShowRoutes } = require('./routes/showRoutes')
const { registerAppVisitorRoutes } = require('./routes/appVisitorRoutes')
const { registerCreateRoutes, readCreateConfig } = require('./createRoutes')
const { createCreateStore } = require('./createStore')
const { createVisitorRecorder, createVisitorBouncer } = require('./appVisitors')
const { createGuestBook } = require('./appVisitorStore')
const openCallStore = require('./openCallStore')
const { orderAnswers, orderBody } = require('./orders/orderAnswers')
const { createOrderRights } = require('./orders/orderRights')
const { registerOrderRoutes, registerOrderSending } = require('./routes/orderRoutes')
const {
  listUsers,
  findUserById,
  setUserSpaces,
  setUserUnrestricted,
  setUserRole,
  getUserTokenVersion,
  bumpUserTokenVersion
} = require('./userStore')
const { resolveActToken, PREFIX: actTokenPrefix } = require('./telegramActTokenStore')
const { createActTokenGate } = require('./actTokenGate')
const { resolveCliToken, pruneCliLogin, TOKEN_PREFIX: cliTokenPrefix } = require('./cliLoginStore')
const { createCliTokenGate } = require('./cliTokenGate')
const { registerAsks } = require('./routes/asksRoutes')
const { registerCliLoginRoutes } = require('./routes/cliLoginRoutes')
const { connectKeyHolds } = require('./connectStore')
const { tierFor, capForTier } = require('./actTokenTier')
const { mintSyncKey, resolveSyncKey, listSyncKeys, revokeSyncKey, getSyncKey, otherLiveKeys, TTL_MS: SYNC_KEY_TTL_MS, PREFIX: syncKeyPrefix } = require('./syncKeyStore')
const syncKeyActions = require('./syncKeyActions')
// Said once, where the operator reads the log (review R2-C).
if (config.requireAuth && !config.auth.sessionSecretSeparate) {
  logger.warn('[auth] AUTH_SESSION_SECRET is not set apart from the API tokens: session cookies are signed with a token, so manage sync keys cannot be minted from a session (only by the owner at the machine). Set AUTH_SESSION_SECRET to its own random value.')
}
const { mintInvite, resolveInvite, markInviteUsed, listInvites, revokeInvite } = require('./inviteStore')
const githubApp = require('./githubApp')
const spaceSyncPlan = require('./spaceSyncPlan')
const spaceLinkStore = require('./spaceLinkStore')
const { httpRequest } = require('./httpClient')
const { createSpaceHistory } = require('./spaceHistory')
const { createContentProposals } = require('./contentProposals')
const { serverActor } = require('./opActor')
const { createRateLimiter, clientKey } = require('./rateLimit')
const { registerSyncRoutes } = require('./routes/syncRoutes')
const { registerAuthRoutes, GUEST_SPACES } = require('./routes/authRoutes')
const { registerAiContextRoutes } = require('./aiContext')
const { registerAiPublicRoutes } = require('./aiPublic')
const { registerPasswordAuthRoutes } = require('./routes/passwordAuthRoutes')
const { registerDmRoutes } = require('./routes/dmRoutes')
const { registerAgentMailRoutes } = require('./routes/agentMailRoutes')
const { registerDomainRoutes } = require('./routes/domainRoutes')
const domainStore = require('./domainStore')
const { createCloudflareSaas } = require('./cloudflareSaas')
const { createDomainService, chooseDomainProvider } = require('./domainService')
const { createDnsCheck } = require('./domainDns')
const { registerChatRoutes } = require('./routes/chatRoutes')
const { registerConfigRoutes } = require('./routes/configRoutes')
const { registerLightingRoutes } = require('./routes/lightingRoutes')
const { registerLaserRoutes } = require('./routes/laserRoutes')
const { registerShowDeskRoutes } = require('./routes/showDeskRoutes')
const { registerShowStatusRoutes } = require('./routes/showStatusRoutes')
const { createShowStatus } = require('./stage/showStatus')
const { registerOscRoutes } = require('./routes/oscRoutes')
const { registerNdiRoutes, scanAtBootFrom } = require('./routes/ndiRoutes')
const { hasLocalRuntime } = require('./localRuntimeGuard')
const { registerPlaceRoutes } = require('./routes/placeRoutes')
// The per-space content-addressed blob store: where a sha256 asset's bytes
// actually are, which is what the place lane has to copy footage out of.
const { getSpaceBlobPaths } = require('./blobStore')
const { describeListen } = require('./listenInfo')
const { certificateNames, registerGuestAddressRoute } = require('./guestAddress')
const { createWifiDoor } = require('./wifiDoor')
const { registerHomeDoorRoutes } = require('./homeDoors')
const { registerShareRoutes } = require('./routes/shareRoutes')
const { startLocalName } = require('./localName')
const { getMachine } = require('./machineIdentity')
const { createMachineHub } = require('./machines/hub')
const { registerMachineRoutes } = require('./machines/routes')
const { createMachineThings } = require('./machines/things')
const { registerJoinCodeDoor, registerFollowManagement } = require('./routes/followRoutes')
const { machineLinkStates } = require('./machines/link')
const { readFollows: readFollowsFile, addFollow: addFollowFile, removeFollow: removeFollowFile } = require('./follow/followStore')
const { followStates } = require('./follow')
const { isLoopbackRequest } = require('./localRuntimeGuard')
const { createApprovalGate, createGatedRequestNet, verifyInboundSignature, GATED_ROUTES } = require('./approvalGate')
const pendingActionStore = require('./pendingActionStore')
const configStore = require('./configStore')
const { createSpaceStore } = require('./spaceStore')
const { createSceneWriter } = require('./sceneWrite')
const { loadSharedModule } = require('./sharedRuntime')
const {
  defaultScene: BLANK_SCENE,
  applySceneOps
} = loadSharedModule('sceneSchema.cjs')
const {
  defaultProjectDocument: BLANK_PROJECT_DOCUMENT,
  normalizeProjectDocument,
  applyProjectOps
} = loadSharedModule('projectSchema.cjs')
const {
  appendProjectOps,
  buildProjectAssetMeta,
  deleteProject,
  listTrashedProjects,
  restoreProject,
  purgeTrash,
  reorderProjects,
  setProjectShelf,
  setProjectState,
  setProjectVisibility,
  TRASH_TTL_MS,
  ensureProject,
  findProjectById, findProjectByIdAny,
  findProjectBySlug,
  findProjectMove,
  findSpaceRootMove,
  getProjectPaths,
  isReservedProjectSlug,
  isValidAssetId: isValidProjectAssetId,
  listProjectsInSpace,
  countProjectsBySpace,
  loadProjectMeta,
  normalizeProjectId,
  normalizeProjectSlug,
  readProjectDocument,
  readProjectOps,
  readProjectOpsSince,
  upsertProjectMeta,
  writeProjectDocument
} = require('./projectStore')

const PUBLIC_DIR = config.directories.publicDir
const SPACES_DIR = config.directories.spacesDir
const UPLOADS_DIR = config.directories.uploadsDir
const DB_PATH = config.directories.dbPath
const RECENT_LIMIT = 25
const DEFAULT_TTL_MS = config.defaultTtlMs
const MAX_OP_HISTORY = 500
// Retention is bounded by age as well as count. Counting alone made how long a
// space or project keeps history — and therefore how long every asset that
// history mentions survives a garbage collection — depend on how busy it is:
// dormant work kept its last ops, and their blobs, permanently. 30 days is far
// longer than any reconnect window (a client that falls outside it resyncs the
// whole document via hasOpGap) and far longer than any retry the idempotency
// guard in POST /ops has to recognise.
const MAX_OP_AGE_MS = 30 * 24 * 60 * 60 * 1000
const DEFAULT_SPACE_ID = 'main'
const { isAllowedUpload } = require('./uploadPolicy')
const releaseInfo = loadReleaseInfo(config.directories.root)

const {
  archiveIdleAccountSandboxes,
  commitSceneOps,
  healOrphanSpaceOps,
  readSceneVersion,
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
  listSpaceSnapshots,
  readLatestSpaceSnapshot,
  readSpaceSnapshot,
  readOpsHistory,
  readOpsHistorySince,
  removeAssetThumbnails,
  restoreSpaceProjectDocuments,
  saveSpaceMeta,
  serveAsset,
  snapshotSpaceScene,
  spaceExists,
  takeRestorePoint,
  upsertSpaceMeta,
  writeOpsHistory
} = createSpaceStore({
  spacesDir: SPACES_DIR,
  defaultSpaceId: DEFAULT_SPACE_ID,
  defaultTtlMs: DEFAULT_TTL_MS,
  sandboxTtlMs: config.sandboxTtlMs,
  accountSandboxTtlMs: config.accountSandboxTtlMs,
  // Read each sweep, so `di follow` / `di unfollow` count without a restart.
  keptSpaceIds: () => Object.keys(require('./follow/followStore').readFollows(config.directories.dataDir)),
  linkedSpaceIds: () => require('./siteLinkedSpaces').SITE_LINKED_SPACE_IDS,
  log: logger,
  blankScene: BLANK_SCENE
})

// Every change has an author and a way back (spaceHistory.js): restore points
// before whole replaces and before each new burst of edits, change summaries,
// and the signed notice to the inner bot when a non-owner edits a space.
const spaceHistory = createSpaceHistory({
  getDb,
  takeRestorePoint,
  loadSpaceMeta,
  config,
  httpRequest,
  logger,
  burstGapMs: config.approval.burstGapMs
})

// The space-bundle tool writes op rows from its own process, so they arrive
// with no author. Only rows still without one are stamped.
const stampImportedOpsActor = (spaceId, actor) => {
  const db = getDb()
  db.prepare('UPDATE space_ops SET actor = ?, actor_type = ?, actor_label = ? WHERE space_id = ? AND actor IS NULL')
    .run(actor.actor, actor.type, actor.label, spaceId)
  db.prepare('UPDATE project_ops SET actor = ?, actor_type = ?, actor_label = ? WHERE actor IS NULL AND project_id IN (SELECT id FROM projects WHERE space_id = ?)')
    .run(actor.actor, actor.type, actor.label, spaceId)
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^a-z0-9._-]+/gi, '_')}`)
  }),
  limits: {
    fileSize: config.maxUploadBytes
  },
  fileFilter: (req, file, cb) => {
    if (isAllowedUpload(file)) {
      cb(null, true)
      return
    }
    cb(new Error('Unsupported asset type.'))
  }
})

async function initStorage() {
  await Promise.all([ensureDir(SPACES_DIR), ensureDir(UPLOADS_DIR)])
  // Temp files a killed process left mid-transfer (verbatimAsset.js). Never a
  // reason not to start.
  require('./verbatimAsset').sweepStaleTempFiles(UPLOADS_DIR)
    .then((removed) => { if (removed.length) logger.info(`[uploads] removed ${removed.length} stale temp file(s)`) })
    .catch(() => {})
  // Whole spaces a save, an open or a proposal left in the temp folder
  // (staleWorkDirs.js). Same rule: never a reason not to start.
  require('./staleWorkDirs').sweepStaleWorkDirs()
    .then((removed) => { if (removed.length) logger.info(`[spaces] removed ${removed.length} stale work folder(s) from the temp folder`) })
    .catch(() => {})
  initDb(DB_PATH)
  const { archivedTitlesMoved } = getStartupReport()
  if (archivedTitlesMoved) logger.info(`[db] ${archivedTitlesMoved} project title(s) wearing "[archived]" moved to state archived`)
  configStore.init(SPACES_DIR)
  await migrateFromFilesystem(SPACES_DIR)
}

const app = express()
app.use(inflight.middleware)
// req.ip is the real client behind a proxy on this machine — see proxyTrust.js.
app.set('trust proxy', TRUST_PROXY)
const startedAt = Date.now()
const recentEvents = []
const liveClients = new Map()
const projectLiveClients = new Map()

function pushEvent(type, details = {}) {
  recentEvents.unshift({ type, details, timestamp: new Date().toISOString() })
  if (recentEvents.length > RECENT_LIMIT) {
    recentEvents.pop()
  }
}

const normalizeIncomingOps = (ops = []) => {
  if (!Array.isArray(ops)) return []
  return ops
    .map((op) => {
      if (!op || typeof op.type !== 'string') return null
      const normalizedOpId = (typeof op.opId === 'string' && op.opId.trim())
        ? op.opId.trim()
        : (crypto.randomUUID?.() || `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
      return {
        opId: normalizedOpId,
        clientId: typeof op.clientId === 'string' ? op.clientId : null,
        type: op.type,
        payload: op.payload || {}
      }
    })
    .filter(Boolean)
}

const getLiveBucket = (spaceId) => {
  const normalized = normalizeSpaceId(spaceId)
  if (!normalized) return null
  let bucket = liveClients.get(normalized)
  if (!bucket) {
    bucket = new Map()
    liveClients.set(normalized, bucket)
  }
  return { normalized, bucket }
}

const broadcastLiveEvent = (spaceId, eventName, payload, excludeId) => {
  const entry = getLiveBucket(spaceId)
  if (!entry) return
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
  entry.bucket.forEach((client, clientId) => {
    if (excludeId && clientId === excludeId) return
    try {
      client.res.write(data)
    } catch (error) {
      logger.warn('Failed to write SSE event', error)
      client.res.end()
      entry.bucket.delete(clientId)
    }
  })
}

const getProjectLiveBucket = async (projectId) => {
  const normalized = normalizeProjectId(projectId)
  if (!normalized) return null
  const resolved = await findProjectById(SPACES_DIR, normalized)
  if (!resolved) return null
  let bucket = projectLiveClients.get(normalized)
  if (!bucket) {
    bucket = new Map()
    projectLiveClients.set(normalized, bucket)
  }
  return {
    normalized,
    bucket,
    project: resolved
  }
}

const broadcastProjectLiveEvent = async (projectId, eventName, payload, excludeId) => {
  const entry = await getProjectLiveBucket(projectId)
  if (!entry) return
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
  // A project made private while a visitor's stream was open: that visitor
  // is no longer someone it exists for. Their stream ends here, before this
  // event (or any later one) is written to it.
  const privateNow = entry.project?.meta?.visibility === 'private'
  entry.bucket.forEach((client, clientId) => {
    if (privateNow && !canSeeProject(client.authState, entry.project.meta, { requireAuth: config.requireAuth })) {
      try { client.res.end() } catch { /* already gone */ }
      entry.bucket.delete(clientId)
      return
    }
    if (excludeId && clientId === excludeId) return
    try {
      client.res.write(data)
    } catch (error) {
      logger.warn('Failed to write project SSE event', error)
      client.res.end()
      entry.bucket.delete(clientId)
    }
  })
}

// Space code documents run in sandboxed iframes whose Origin is the literal
// string "null" — the allowlist below can never match it, and its preflight
// handler would eat the OPTIONS without CORS headers. Endpoints those
// documents must reach get permissive CORS ahead of the gate. Requests from
// opaque origins carry no cookies, so auth-gated content stays gated.
const PUBLIC_CORS_ROUTES = [
  // open-call application submissions (unauthenticated writes)
  { pattern: /\/api\/open-calls\/[A-Za-z0-9_-]+\/applications\/?$/, methods: 'POST, OPTIONS' },
  // project asset reads (fetch()-based loaders like GLTF need CORS; <video>/<img> don't)
  { pattern: /\/api\/projects\/[^/]+\/assets\/[^/]+\/?$/, methods: 'GET, HEAD, OPTIONS' },
  // open inscriptions (anonymous, append-only, opt-in per space — see inscriptionRoutes)
  // slug patterns accept underscores: routes normalize them, but this shim sees the raw path
  { pattern: /\/api\/spaces\/[a-z0-9_-]+\/inscriptions\/?$/, methods: 'POST, OPTIONS' },
  // self-unmake of a single inscription (proof-gated DELETE — see inscriptionRoutes)
  { pattern: /\/api\/spaces\/[a-z0-9_-]+\/inscriptions\/insc-[A-Za-z0-9-]+\/?$/, methods: 'DELETE, OPTIONS' },
  // the mark a crossing carries, changed after the fact (proof-gated PUT). Same
  // authority as the unmaking above and reachable from the same places — a rite
  // running on a mirror or an installation laptop is cross-origin to the field.
  { pattern: /\/api\/spaces\/[a-z0-9_-]+\/inscriptions\/insc-[A-Za-z0-9-]+\/mark\/?$/, methods: 'PUT, OPTIONS' },
  // space scene reads — the field viewer fetches its own space's scene from
  // inside the sandboxed preview (opaque origin); private spaces still 401
  { pattern: /\/api\/spaces\/[a-z0-9_-]+\/scene\/?$/, methods: 'GET, HEAD, OPTIONS' },
  // editions (editionRoutes): a shop page is a space code document, so it can
  // start an order and follow it from its sandbox. The claim secret in the
  // header is the only key; the download and the receipt page stay same-origin.
  { pattern: /\/api\/editions\/[a-z0-9-]+\/orders\/?$/, methods: 'POST, OPTIONS', noCredentials: true },
  { pattern: /\/api\/editions\/orders\/[a-f0-9]+\/?$/, methods: 'GET, OPTIONS', headers: 'Content-Type, X-Edition-Claim', noCredentials: true },
  // an order sent from a space's page (orderRoutes). Sending only: the list is
  // read same-origin, with the person's own session.
  { pattern: /\/api\/spaces\/[^/]+\/orders\/?$/, methods: 'POST, OPTIONS', noCredentials: true }
]
app.use((req, res, next) => {
  const route = PUBLIC_CORS_ROUTES.find((r) => r.pattern.test(req.path))
  if (!route || !route.methods.includes(req.method)) return next()
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', route.methods)
  res.setHeader('Access-Control-Allow-Headers', route.headers || 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  // this block is authoritative for these routes: drop the Origin so the
  // general cors() below can't overwrite '*' with an echoed origin
  delete req.headers.origin
  if (route.noCredentials) res.locals.noCorsCredentials = true
  next()
})

app.use(cors({
  origin: buildCorsOriginHandler(config.corsOrigins),
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Origin', 'Accept', 'Authorization', 'X-Api-Key'],
  credentials: true,
  preflightContinue: false,
  optionsSuccessStatus: 204
}))
// cors() above says "credentials: true" on every answer, also beside the '*' set
// for a public route. Where money is involved, say plainly that it is not so.
app.use((_req, res, next) => {
  if (res.locals.noCorsCredentials) res.removeHeader('Access-Control-Allow-Credentials')
  next()
})
app.use(orderAnswers)
// Before the body parsers: a write the disk can't take should be refused
// before its body is parsed or spooled anywhere.
if (config.minFreeDiskBytes > 0) {
  app.use(createDiskWriteGuard({
    dir: config.directories.dataDir,
    minFreeBytes: config.minFreeDiskBytes
  }))
}
// The lighting desk (serverXR/src/lighting) at /light — a local-runtime lane, built on
// first use, output off by default; see routes/lightingRoutes.js. Mounted ahead of the
// JSON parser on purpose: the desk reads its own bodies.
// One answer to "how does this server listen", handed to the desk (its Phone
// box) and to /api/config (the CLI's status/where): the bind is the fact, and
// `di up --lan` is the only thing that changes it.
const describeListenNow = () => describeListen({ host: config.host })

const lighting = registerLightingRoutes(app, {
  dataDir: config.directories.dataDir,
  // A space's show lives beside its scene, and only a space that is here has one.
  spacesDir: SPACES_DIR,
  findSpace: async (id) => {
    const meta = await loadSpaceMeta(id)
    return meta ? { label: meta.label || id } : null
  },
  mountPaths: [...new Set(['/light', `${config.mountPath || ''}/light`.replace(/\/+/g, '/')])],
  offline: process.env.ARTNET_OFFLINE === '1',
  listen: describeListenNow,
  // Whose hand a scene recall is (the scene link, laser/sceneLink.js): judged by the lasers' own guards. `lasers` is
  // defined below; this runs at request time, and the desk turns any throw into null (nobody's hand).
  sceneOrigin: (req) => lasers.originOf(req)
})

// The lasers (serverXR/src/laser) at /laser — MOLEN's LaserCubes driven from the Nodes editor: the
// desk's twin (built on first use, local-only, 404 hosted), and DISARMED at every start.
const lasers = registerLaserRoutes(app, {
  dataDir: config.directories.dataDir,
  mountPaths: [...new Set(['/laser', `${config.mountPath || ''}/laser`.replace(/\/+/g, '/')])],
  // The show player reads a project's document the way the project API does (laser/laserShow.js).
  loadDocument: async (projectId) => {
    const project = await resolveProjectContext(projectId)
    return project ? readProjectDocument(SPACES_DIR, project.spaceId, project.projectId) : null
  },
  // The light desk's scenes, for the laser desk's "Follows light scene" (never builds the light desk).
  lightScenes: () => lighting.scenes()
})
// One scene drives both (2026-10-31, ledger N1587): a light scene recall puts the look that follows it live on the laser
// desk when its switch is on (desk.json followLight) and the request passed the lasers' own guards. laser/sceneLink.js.
require('./laser/sceneLink').linkLightToLaser({ lighting, lasers, log: logger })

// The show desk (serverXR/src/showDesk, 2026-10-31) at /show/ — the lighting desk and the laser desk on one page. Only files: the
// page sends the two desks' own routes from this same origin, so their guards apply as on their own pages. Mounted under the
// base path only (a bare /show could shadow a space of that name). routes/showDeskRoutes.js.
// Also at /serverXR/show (never a bare /show): the Light and Laser desks opened at their root aliases (/light/, /laser/)
// send their Show tab there, whatever this install's base path is (owner N6923, 2026-11-26: the tab 404'd as space "show").
registerShowDeskRoutes(app, { mountPaths: [...new Set([`${config.mountPath || ''}/show`.replace(/\/+/g, '/'), '/serverXR/show'])] })

// The show status (serverXR/src/stage/showStatus.js, 2026-11-01, plan S11) at /show-status: one JSON of the running show
// (light scene, laser armed or stopped and why, controller heard, link, heat, the stage watch's latest.json), read by the
// Show desk's status line. Pushed to the di.bo door only when DI_SHOW_STATUS_PUSH_URL is set (off by default). Read only.
const showStatus = createShowStatus({ lighting, lasers, log: (line) => logger.info(line) })
registerShowStatusRoutes(app, { mountPaths: [`${config.mountPath || ''}/show-status`.replace(/\/+/g, '/')], status: showStatus })
showStatus.startPush()
process.once('exit', () => showStatus.stopPush())

// OSC (serverXR/src/osc) at /osc — the OSC In and OSC Out nodes' UDP, which a page cannot
// open: the lasers' twin in shape (built on first use, local-only, 404 hosted).
const osc = registerOscRoutes(app, {
  mountPaths: [...new Set(['/osc', `${config.mountPath || ''}/osc`.replace(/\/+/g, '/')])],
  log: logger
})
process.once('exit', () => { try { osc.close() } catch { /* going down anyway */ } })

// NDI® in (serverXR/src/ndi) at /ndi — the lighting desk's twin: a local-runtime lane,
// built on first use, 404 on a hosted server. Nothing native loads here or at boot: the
// NDI runtime (installed by the person, never shipped) and koffi (an optional
// dependency) are only ever loaded inside a forked child. See routes/ndiRoutes.js and
// docs/architecture/NDI.md. Ahead of morgan on purpose — an MJPEG stream is not a request
// worth a log line per reconnect, and it never has a body to parse.
const ndi = registerNdiRoutes(app, {
  mountPaths: [...new Set(['/ndi', `${config.mountPath || ''}/ndi`.replace(/\/+/g, '/')])],
  log: (line) => logger.info(line)
})
// The NDI child does not depend on an orderly stop: it exits by itself when its IPC
// channel closes — a kill -9 of the server included. This hook only makes an orderly
// process.exit() prompt about it. SIGTERM/SIGINT are handled by gracefulShutdown.js
// (installed once the server listens); the sweeps' timers are collected here.
const shutdownTimers = []
process.once('exit', () => { try { ndi.close() } catch { /* going down anyway */ } })
// Going down: every cube blanked and its output switched off twice, then the socket closed
// (laserEngine.js shutdown). That is the FIRST step of the orderly stop (gracefulShutdown.js
// `before`, installed once the server listens): SIGTERM / SIGINT wait for those messages to
// leave (≤ 250 ms), then the server drains and the database closes, and the process exits 0.
// Two SIGTERM handlers (one re-raising the signal) killed the process mid-stop — 2026-10-12.
// The 'exit' hook is a last try only: nothing asynchronous — a UDP send — is sure to leave
// from it. A kill -9 or a pulled cable cannot be caught here; the cube's firmware is then the last word.
const stopLasers = () => (lasers.hasEngine() ? lasers.close() : undefined)
process.once('exit', () => { try { lasers.close() } catch { /* going down anyway */ } })
// The NDI autoscan: which sources are on the network right now, known before anyone
// asks. On a real install only (scanAtBootFrom: DI_LOCAL=1, or DI_NDI_SCAN=1), never on
// a hosted tier. With no runtime it forks nothing — it records "no-runtime" and says so.
if (hasLocalRuntime() && scanAtBootFrom()) {
  try { ndi.startScan() } catch (error) { logger.warn(`[ndi] autoscan did not start: ${error?.message || error}`) }
}

// A log line only for answers that went wrong (400 and up) or never came; DI_ACCESS_LOG=1 for
// every one. Why: accessLog.js. Ahead of express.json, so a body that fails to parse (400) or
// is too large (413) still gets its line; after the NDI routes on purpose (see above).
app.use(morgan('tiny', { skip: accessLogSkip() }))
app.use(orderBody)
app.use(express.json({ limit: '10mb', verify: (req, _res, buf) => { req.rawBody = buf } }))
app.use((req, res, next) => {
  pushEvent('request', { method: req.method, url: req.url })
  next()
})

// The rig (serverXR/src/rig, docs/architecture/rig/PROTOCOL-1.md): members of a
// room know each other in any version. After express.json because the room key
// signs req.rawBody; after lighting because blackout reaches the desk. A rig that
// fails to load is logged and left out — it must never cost the server its boot.
try {
  require('./rig').createRig({
    app,
    dataRoot: config.directories.dataDir,
    port: config.port,
    host: config.host,
    base: '/serverXR',
    mountPaths: [...new Set([config.mountPath, '/serverXR'])],
    logger,
    lighting
  })
} catch (error) {
  logger.warn('[rig] not started', error?.message || error)
}

// A published code page runs in a sandboxed srcdoc iframe with no
// allow-same-origin, so its origin is the literal string "null". An ES-module
// import and a webfont fetch are both CORS-mode requests, and a null origin
// fails them unless the response allows it — measured on staging 2026-09-03:
// "Access to script at /vendor/three.module.min.js from origin 'null' has been
// blocked by CORS policy", and the same for /fonts/inter-regular.woff, which is
// why every code page using the house face had silently been falling back.
// `/vendor/` and `/fonts/` hold public static files the site already serves to
// anyone, so this grants nothing new. nginx carries the same rule for the
// deployed tiers; this covers local dev and every offline `di` install.
// draco/, basis/ and unicode-fonts/ joined the list on 2026-09-09, measured on
// staging: a space card's preview renders in a sandboxed frame too, and the
// Draco decoder it fetches to open a compressed model is a CORS-mode request —
// "Cross-Origin Request Blocked … /draco/draco_wasm_wrapper.js" on /spaces,
// which shows as a card that never paints its model rather than as an error
// anyone would see. Same reasoning as the other two: public static files the
// site already serves to anyone.
//
// wcc/ joined 2026-09-10, standing up the WCC landing as a `code` project in
// its own space (PROGRESS.md, 2026-09-10): its process
// gallery loads thirty /wcc/process/*.jpeg photos into WebGL textures
// (ProcessField.jsx useTexture), and a texture load is a CORS-mode fetch same
// as the Draco decoder above — the /wcc route itself is not sandboxed and
// never hit this, so nothing had needed it before.
const CODE_PAGE_READABLE = /^\/(vendor|fonts|draco|basis|unicode-fonts|wcc)\//
// express.static calls setHeaders(res, filePath, stat) — there is no request
// argument. An earlier version took a third parameter as the request, read the
// stat object instead, fell through to the absolute file path and matched
// nothing: measured on a `di` install 2026-09-06, every code page's font
// request from origin "null" still came back without the header. The request
// lives on the response.
const allowNullOrigin = (res) => {
  const url = res.req?.originalUrl || res.req?.url || ''
  if (CODE_PAGE_READABLE.test(url)) res.setHeader('Access-Control-Allow-Origin', '*')
}

const router = express.Router()
// The guest book (appVisitors.js): sort every request that reaches the API into
// browser / crawler / identified app / anonymous program and count it, as a
// daily aggregate with no address and no URL. First on the router so a request
// is sorted once, before anything can answer it; the bouncer that acts on the
// answer sits after the auth-state middleware further down, because a signed-in
// caller's script is never a stranger. Neither does anything on `di up`.
const guestBook = createGuestBook({ getDb, log: logger })
router.use(createVisitorRecorder({ guestBook, log: logger }))
// `index: false`: the monitor page at /serverXR/ is admins-only and answered by
// statusRoutes.js, after the sign-in state is known (public check 2026-11-29).
router.use(express.static(PUBLIC_DIR, { index: false, setHeaders: allowNullOrigin }))

// A di.bo act token is judged here, before any route — the auth routes below
// included: refused routes (actTokenGate.js REFUSED_THROUGH_DI_BO) answer 403,
// a dead token 401, every write is logged, and no session cookie leaves.
// The functions it calls are defined further down; they run per request.
router.use(createActTokenGate({
  prefix: actTokenPrefix,
  readToken: (req) => normalizeAuthToken(readAuthToken(req)),
  resolveState: (req, token) => resolveActTokenState(req, token),
  cookieName: config.authSession.cookieName,
  logger
}))

// A terminal's own login (`di login`, docs/architecture/CLI_LOGIN.md) is judged the
// same way, by its own gate (cliTokenGate.js): the di.bo refusals, nothing the
// catalogue marks public, a dead token 401, no cookie out, every write logged.
// The approve tap's ask doors are answered inside that gate (asksRoutes.js, wired further down once its parts exist).
let asksDoor = null
router.use(createCliTokenGate({
  readToken: (req) => normalizeAuthToken(readAuthToken(req)),
  resolveState: (req, token) => resolveCliTokenState(req, token),
  cookieName: config.authSession.cookieName,
  logger,
  onAsk: (req, res, state, door) => {
    if (!asksDoor) return res.status(503).json({ error: 'Asking is not ready on this server yet.' })
    return asksDoor.onAsk(req, res, state, door)
  }
}))

// `di up` sets DI_LOCAL=1. Read at request time rather than at boot so tests
// can toggle it, which is why it is a function and not a constant.
const isLocalInstall = () => process.env.DI_LOCAL === '1'

const buildAuthState = ({
  authenticated = false,
  type = null,
  role = null,
  subject = null,
  label = null,
  spaces = undefined,
  isUnrestricted = false,
  session = null,
  reason = null
} = {}) => {
  const normalizedRole = normalizeAuthRole(role, null)
  return {
    authenticated: Boolean(authenticated),
    type: type || null,
    role: normalizedRole,
    subject: subject || null,
    label: label || null,
    // Admins are unrestricted by space scope — matches role semantics everywhere
    // else in the app (admin is a superset of editor/viewer, not a sibling scope).
    spaces: normalizedRole === 'admin' ? null : normalizeAuthScopeSpaces(spaces, null),
    isUnrestricted: normalizedRole === 'admin' ? true : Boolean(isUnrestricted),
    ...(session ? { session } : {}),
    ...(reason ? { reason } : {})
  }
}

const readAuthToken = (req) => {
  const header = req.get('authorization')
  if (header) {
    const [scheme, value] = header.split(' ')
    if (scheme && value && scheme.toLowerCase() === 'bearer') {
      return value.trim()
    }
    return header.trim()
  }
  const apiKey = req.get('x-api-key')
  if (apiKey) return String(apiKey).trim()
  return null
}

const normalizeAuthToken = (value = '') => String(value || '').trim().replace(/^bearer\s+/i, '')

const { getFreshDbIdentity, forgetDbIdentity } = createSessionDbSync({ findUserById, normalizeAuthRole })
// Every scope write goes through here, so the next request reads the new scope
// rather than the cached one (see forgetDbIdentity).
const setUserSpacesNow = (id, spaces) => {
  try {
    return setUserSpaces(id, spaces)
  } finally {
    forgetDbIdentity(id)
  }
}

// Guest subjects never have a user row, so skip the query for them entirely —
// this runs on every request that carries a session cookie.
const lookupSessionTokenVersion = (subject) => {
  if (!subject || isGuestSubject(subject)) return null
  try {
    return getUserTokenVersion(subject)
  } catch {
    return null
  }
}

const readAuthSession = (req) => {
  const value = readCookie(req.get('cookie') || '', config.authSession.cookieName)
  const result = verifyAuthSessionValue(value, {
    secret: config.auth.sessionSecret,
    lookupTokenVersion: lookupSessionTokenVersion
  })
  if (!result.valid) {
    return buildAuthState({ authenticated: false, type: 'session', reason: result.reason })
  }
  const role = normalizeAuthRole(result.session?.role, null)
  if (!role) {
    return buildAuthState({ authenticated: false, type: 'session', reason: 'legacy' })
  }
  let effectiveRole = role
  let effectiveSpaces = result.session?.spaces
  let effectiveUnrestricted = result.session?.isUnrestricted
  if (result.session?.subject) {
    const fresh = getFreshDbIdentity(result.session.subject)
    if (fresh && fresh.dbRole) {
      effectiveRole = fresh.dbRole
      effectiveSpaces = fresh.dbSpaces
      effectiveUnrestricted = fresh.dbUnrestricted
    }
  }
  return {
    ...buildAuthState({
      authenticated: true,
      type: 'session',
      role: effectiveRole,
      subject: result.session?.subject,
      label: result.session?.label,
      spaces: effectiveSpaces,
      isUnrestricted: effectiveUnrestricted,
      session: result.session
    }),
    session: result.session
  }
}

// A session that is being USED does not expire. The cookie's life is fixed at
// issue time, so a person who signs in and works all day was thrown out twelve
// hours later to the minute and asked for Google again — which is the whole of
// the "why do I have to sign in every time" complaint. Now: while more than
// half the life has run, any authenticated request re-issues the cookie with a
// fresh clock, so activity keeps you in and absence still signs you out.
//
// Only past halfway, so an ordinary page load does not re-sign a cookie on
// every request; and only for real session cookies, never for the API-token or
// sync-key identities, which have no cookie to refresh.
// Every cookie re-issued from an existing session goes through here, so how the
// session began — `via: 'signin'` (a person signed in) or `via: 'token'` (made
// from an API token) — is carried by construction and can never be dropped
// (review R2-B). Only the sign-in doors set `via` in the first place.
const reissueSessionValue = (previous, { ttlMs = config.authSession.ttlMs, session }) => createAuthSessionValue({
  secret: config.auth.sessionSecret,
  ttlMs,
  session: { ...session, ...(previous?.via ? { via: previous.via } : {}) }
})

const refreshSessionCookieIfStale = (req, res, state) => {
  if (!state?.authenticated || state.type !== 'session') return
  const session = state.session
  const expiresAt = Number(session?.expiresAt || 0)
  if (!expiresAt) return
  const ttl = config.authSession.ttlMs
  if (expiresAt - Date.now() > ttl / 2) return
  // Headers are already gone once a response has started; a refresh is a
  // convenience and must never become an ERR_HTTP_HEADERS_SENT on a route that
  // has begun streaming.
  if (res.headersSent) return
  try {
    const next = reissueSessionValue(session, {
      ttlMs: ttl,
      session: {
        subject: session.subject,
        label: session.label,
        role: state.role,
        spaces: state.spaces,
        ...(state.isUnrestricted ? { isUnrestricted: true } : {}),
        tokenVersion: session.tokenVersion
      }
    })
    setAuthSessionCookie(res, next.value)
  } catch {
    // Not being able to extend a session is never a reason to fail the request
    // the person actually made.
  }
}

// di.bo acting as a person (telegramActTokenStore.js, actTokenGate.js). The
// token names an account; the state is built from that account's row exactly
// as a session's is — role, spaces and unrestricted read fresh from the DB,
// and the same token_version check a cookie gets, so signing out everywhere
// ends it too. The one addition is the marker: `actor: 'di.bo'`.
// Memoised per request: the gate and the auth-state middleware both ask.
const actTokenStates = new WeakMap()
const resolveActTokenState = (req, token) => {
  if (actTokenStates.has(req)) return actTokenStates.get(req)
  let state = null
  const claim = resolveActToken(token)
  if (claim) {
    const current = lookupSessionTokenVersion(claim.userId)
    const fresh = Number.isFinite(current) && current === claim.tokenVersion
      ? getFreshDbIdentity(claim.userId)
      : null
    if (fresh && fresh.dbRole) {
      // The tier (actTokenTier.js) only ever lowers what the account has.
      const tg = config.oauth?.telegram || {}
      const actTier = tierFor(claim.telegramId, { rootIds: tg.actTokenRootIds, adminIds: tg.actTokenAdminIds })
      const reach = capForTier(actTier, { role: fresh.dbRole, isUnrestricted: fresh.dbUnrestricted })
      state = {
        ...buildAuthState({
          authenticated: true,
          type: 'session',
          role: reach.role,
          subject: claim.userId,
          label: claim.label,
          spaces: fresh.dbSpaces,
          isUnrestricted: reach.isUnrestricted,
          session: { subject: claim.userId, expiresAt: claim.expiresAt, tokenVersion: claim.tokenVersion }
        }),
        actor: 'di.bo',
        actTokenId: claim.tokenId,
        actTier
      }
    }
  }
  actTokenStates.set(req, state)
  return state
}

// A terminal's own login (cliLoginStore.js): the person's state, built from
// their account row exactly as a session's is — role, spaces and unrestricted
// read fresh — and capped like a di.bo member. It is NOT checked against the
// account's token_version: a browser sign-out must not end a terminal login
// (docs/architecture/CLI_LOGIN.md). It ends by revoke, by disuse, or when the
// account is gone. Memoised per request, as the act token's state is.
const cliTokenStates = new WeakMap()
const resolveCliTokenState = (req, token) => {
  if (cliTokenStates.has(req)) return cliTokenStates.get(req)
  let state = null
  const claim = resolveCliToken(token)
  if (claim) {
    const fresh = getFreshDbIdentity(claim.userId)
    if (fresh && fresh.dbRole) {
      const reach = capForTier('member', { role: fresh.dbRole, isUnrestricted: fresh.dbUnrestricted })
      let person = null
      try { person = findUserById(claim.userId) } catch { /* the name is a label, not the grant */ }
      state = {
        ...buildAuthState({
          authenticated: true,
          type: 'session',
          role: reach.role,
          subject: claim.userId,
          label: String(person?.display_name || person?.email || claim.userId).trim().slice(0, 120),
          spaces: fresh.dbSpaces,
          isUnrestricted: reach.isUnrestricted,
          session: { subject: claim.userId, expiresAt: claim.expiresAt }
        }),
        actor: 'di.cli',
        cliDbRole: fresh.dbRole,
        cliTokenId: claim.tokenId,
        cliTokenLabel: claim.label,
        cliTokenExpiresAt: claim.expiresAt
      }
    }
  }
  cliTokenStates.set(req, state)
  return state
}

// A request that carries someone else's errand token — di.bo's or a terminal's:
// on a `di up` install loopback must not turn it into the owner.
const carriesActToken = (req) => {
  const token = normalizeAuthToken(readAuthToken(req))
  return Boolean(token) && (token.startsWith(actTokenPrefix) || token.startsWith(cliTokenPrefix))
}

// The one route that reads a second sync key (§13.3).
const MOVE_ROUTE = /\/api\/projects\/[^/?]+\/move\/?(?:\?|$)/

const getAuthState = (req, res = null) => {
  // A di.bo token wins over anything else the request carries: a request that
  // says it is di.bo's errand is judged as one, never as the cookie beside it.
  const bearer = normalizeAuthToken(readAuthToken(req))
  if (bearer && bearer.startsWith(actTokenPrefix)) {
    return resolveActTokenState(req, bearer)
      || buildAuthState({ authenticated: false, type: 'act-token', reason: 'act-token' })
  }
  // A terminal's login wins over the cookie beside it for the same reason.
  if (bearer && bearer.startsWith(cliTokenPrefix)) {
    return resolveCliTokenState(req, bearer)
      || buildAuthState({ authenticated: false, type: 'cli-token', reason: 'cli-token' })
  }
  const sessionState = readAuthSession(req)
  if (sessionState.authenticated) {
    if (res) refreshSessionCookieIfStale(req, res, sessionState)
    return sessionState
  }
  const token = normalizeAuthToken(readAuthToken(req))
  const identity = config.auth.resolveIdentity(token)
  if (identity) {
    return buildAuthState({
      authenticated: true,
      type: 'token',
      role: identity.role,
      subject: identity.subject,
      label: identity.label,
      spaces: identity.spaces,
      isUnrestricted: identity.isUnrestricted
    })
  }
  // Dynamic source of scoped editor identities: per-space sync keys (DB-backed).
  // Only consulted on a static-table miss, and only for the dii_sync_ prefix.
  if (token && token.startsWith(syncKeyPrefix)) {
    const sk = resolveSyncKey(token)
    // A `di connect` key lives on its person's right to the space: when the role, the space or the account is gone, the key stops at once.
    if (sk && sk.connect && !connectKeyHolds(sk)) return buildAuthState({ authenticated: false, type: 'sync-key', reason: 'connect-role-ended' })
    if (sk) {
      // A second key, for the one action that needs two spaces: moving a
      // project between them (SPEC_space_sync_keys.md §13.3, T11). Read only
      // here, by the same resolver, only behind a sync key; it must itself be
      // a manage key, and it is NOT added to `spaces` — it widens nothing but
      // the move route's check. One that does not resolve fails the request.
      // It travels in the move's JSON body (`alsoSyncKey`), never in a header
      // (proxies and log pipelines redact Authorization, not custom headers —
      // review L4), is read ONLY for POST /api/projects/:id/move, and is taken
      // out of the body here so nothing downstream can echo or log it.
      let alsoSyncKey = null
      const isMove = req.method === 'POST' && MOVE_ROUTE.test(String(req.originalUrl || ''))
      const alsoRaw = isMove && req.body && typeof req.body === 'object' ? normalizeAuthToken(String(req.body.alsoSyncKey || '')) : ''
      if (isMove && req.body && typeof req.body === 'object') delete req.body.alsoSyncKey
      if (alsoRaw) {
        const also = resolveSyncKey(alsoRaw)
        // A second key that does not resolve (unknown, revoked, expired) or is
        // the bearer itself fails the request: 401. One that resolves but is
        // only an edit key is a real credential without the scope: it rides on
        // with its scope, and the move route answers 403 (a 401 here would say
        // "sign in again" to a key that is valid; #811 finish, 2026-10-20).
        if (!also || also.keyId === sk.keyId) {
          return buildAuthState({ authenticated: false, type: 'sync-key', reason: 'second-key' })
        }
        alsoSyncKey = { keyId: also.keyId, label: also.label || '', spaceId: also.spaceId, scope: also.scope, ownerUserId: also.ownerUserId || null }
      }
      return {
        ...buildAuthState({
          authenticated: true,
          type: 'sync-key',
          role: 'editor',
          subject: `sync-key:${sk.keyId}`,
          label: sk.label || 'Sync Key',
          spaces: [sk.spaceId]
        }),
        // The key's own record, for the action log and the manage check.
        syncKey: { keyId: sk.keyId, label: sk.label || '', spaceId: sk.spaceId, scope: sk.scope, ownerUserId: sk.ownerUserId || null, expiresAt: sk.expiresAt || null },
        // Spaces whose projects this identity may trash, hide and move (§13.2).
        manageSpaces: sk.scope === 'manage' ? [sk.spaceId] : [],
        ...(alsoSyncKey ? { alsoSyncKey } : {})
      }
    }
  }
  return sessionState
}

// The person sitting at the machine, on a personal install, is the owner —
// even when auth is on for everyone else.
//
// `di up --guests` exists so a room can be handed a link without being handed
// the owner's estate: a visitor arrives as a guest with their own sandbox and
// the open space, which is exactly what the hosted product already gives them.
// Without this rule the owner would get the same thing on their own laptop —
// locked out of their own spaces, with no account to sign in to, because a
// local install has no accounts by design.
//
// So loopback, on an install that says it is local, is the owner. Same rule and
// same reasoning as the operator-only agent board (routes/agentBoardRoutes.js):
// a request arriving over the loopback interface came from this machine, and
// `di up` puts no proxy in front of itself. Everyone on the network arrives as
// a guest, which is the entire point of the mode.
const getPublicAuthState = (req, res = null) => {
  // Not for a di.bo token: on a `di up` install with di.bo on the same machine,
  // loopback would otherwise turn the person's errand into the owner's.
  if (config.requireAuth && isOwnerAtTheMachine(req) && !carriesActToken(req)) {
    return buildAuthState({
      authenticated: true,
      type: 'session',
      role: 'admin',
      subject: 'local-owner',
      label: 'This machine',
      isUnrestricted: true
    })
  }
  if (!config.requireAuth) {
    return buildAuthState({
      authenticated: true,
      type: 'disabled',
      role: 'admin',
      subject: 'auth-disabled',
      label: 'Auth Disabled'
    })
  }
  return getAuthState(req, res)
}

// The cookie's Max-Age must be the SAME ttl the session payload was minted
// with. It used to always stamp config.authSession.ttlMs (12h) while guest
// sessions were minted for GUEST_SESSION_TTL_MS (7 days) — so the browser
// dropped the cookie overnight and every returning guest came back as a
// brand-new subject: new sandbox, and any space grant redeemed from an
// invite gone with it. Callers minting anything other than an account
// session MUST pass the ttl they used; the default only covers the
// account/OAuth sessions that genuinely claim config.authSession.ttlMs.
const setAuthSessionCookie = (res, value, ttlMs = config.authSession.ttlMs) => {
  res.setHeader('Set-Cookie', serializeAuthSessionCookie(value, {
    name: config.authSession.cookieName,
    path: config.authSession.cookiePath,
    secure: config.authSession.cookieSecure,
    ttlMs
  }))
}

const clearAuthSessionCookie = (res) => {
  res.setHeader('Set-Cookie', serializeExpiredAuthSessionCookie({
    name: config.authSession.cookieName,
    path: config.authSession.cookiePath,
    secure: config.authSession.cookieSecure
  }))
}

// When a signed-in account creates a space, grant their account access to it and
// refresh the session cookie so the new space is in scope immediately (no
// re-login). No-op for non-DB identities (API tokens) and unrestricted users.
const grantSpaceToSessionUser = (req, res, userId, spaceId) => {
  if (!userId || !spaceId) return
  let user = null
  try { user = findUserById(userId) } catch { return }
  if (!user || !Array.isArray(user.spaces) || user.spaces.includes(spaceId)) return
  const nextSpaces = [...user.spaces, spaceId]
  try { setUserSpacesNow(userId, nextSpaces) } catch { return }
  // Not for di.bo's errand: its request holds a short token, not a cookie,
  // and re-issuing one here would hand the bot a 12-hour browser session.
  if (req.authState?.type === 'session' && !req.authState.actor && config.auth.sessionSecret) {
    try {
      const session = reissueSessionValue(req.authState.session, {
        session: {
          subject: userId,
          label: req.authState.label,
          role: user.role,
          spaces: nextSpaces,
          isUnrestricted: Boolean(user.isUnrestricted),
          tokenVersion: user.tokenVersion
        }
      })
      setAuthSessionCookie(res, session.value)
      req.authState = { ...req.authState, spaces: nextSpaces }
    } catch { /* non-fatal — DB grant still applied */ }
  }
}

// The guest cookie lives as long as the guest sandbox's idle TTL
// (config.sandboxTtlMs, 7 days by default). It used to claim 30 days while
// the sweep archived the sandbox at 7 idle and guest snapshots are never
// revived — so a guest returning on day 10 carried a valid cookie scoped to
// a room that had already been emptied. A promise the sweep can't keep is
// worse than a shorter one it can. The one-hour floor keeps a test-tuned
// SANDBOX_TTL_MS (contract fixtures use 1ms to make sandboxes instantly
// stale) from minting cookies that expire before their first request lands.
const GUEST_SESSION_TTL_MS = Math.max(config.sandboxTtlMs, 60 * 60 * 1000)

// The communal open space id: the admin-set globalSpaceId wins (legacy
// "open jam" knob, kept as the override), otherwise the config default.
// GUEST_SPACES env stays as a dev-only override when the config is silent.
const resolveOpenSpaceId = async () => {
  const cfg = await configStore.read()
  const configured = Object.prototype.hasOwnProperty.call(cfg, 'globalSpaceId') && cfg.globalSpaceId
    ? cfg.globalSpaceId
    : (process.env.GUEST_SPACES ? (GUEST_SPACES[0] || null) : null)
  // Non-slug overrides (legacy GUEST_SPACES=* wildcard) fall through to the
  // default id instead of silently disabling the open space.
  return normalizeSpaceId(configured || '') || normalizeSpaceId(config.openSpaceId) || null
}

// The shared project everyone lands in when they step into the open space.
// A fixed id lets the client forward /open/studio straight into it.
const OPEN_JAM_PROJECT_ID = 'open-jam'

// The open space is ensured at boot (and whenever an admin repoints it) so
// "step inside" always has somewhere alive to land. kind 'global' keeps it
// out of the TTL sweep and admin-delete-only. Its jam project is ensured
// alongside — the door must never open onto an empty project list.
const ensureOpenSpace = async () => {
  const openId = await resolveOpenSpaceId()
  setCommunalSpaceId(openId)
  if (!openId) return
  if (!(await spaceExists(openId))) {
    await ensureSpaceScene(openId)
    await upsertSpaceMeta(openId, { label: 'Open Space', kind: 'global', allowEdits: true, permanent: true, isPublic: true })
  }
  const jam = await findProjectById(SPACES_DIR, OPEN_JAM_PROJECT_ID)
  if (!jam) {
    await ensureProject(SPACES_DIR, openId, OPEN_JAM_PROJECT_ID, { title: 'Open Jam', source: 'studio-v3' })
  }
}

// Every guest can touch the communal open space plus exactly one private
// sandbox derived from their id. Neither space exists yet at issuance —
// sandboxes are provisioned lazily on first access (ensureOwnSandbox below),
// so pure viewers never create FS/DB rows.
const resolveGuestSpaces = async (guestId) => {
  const openId = await resolveOpenSpaceId()
  const sandboxId = normalizeSpaceId(getOwnSandboxSpaceId(guestId))
  return [...(openId ? [openId] : []), ...(sandboxId ? [sandboxId] : [])]
}

// A sandbox id is only provisionable by the identity it derives from — guests
// carry theirs in the cookie scope, accounts match on subject — so strangers
// can't mint junk spaces by requesting sandbox-* ids.
const isOwnSandbox = (state, spaceId) => {
  if (!spaceId || !spaceId.startsWith('sandbox-')) return false
  if (state?.type === 'guest' || isGuestSubject(state?.subject)) {
    return Array.isArray(state?.spaces) && state.spaces.includes(spaceId)
  }
  return state?.type === 'session' && spaceId === getOwnSandboxSpaceId(state.subject)
}

const ensureOwnSandbox = async (state, spaceId) => {
  if (!isOwnSandbox(state, spaceId)) return
  if (await spaceExists(spaceId)) return
  // The idle sweep trashes a guest sandbox (no person can): a guest back
  // inside the hold gets their room back instead of a refused name.
  if (await loadTrashedSpaceMeta(spaceId)) {
    await restoreSpace(spaceId)
    return
  }
  const isGuest = state.type === 'guest' || isGuestSubject(state.subject)
  await ensureSpaceScene(spaceId)
  // Account sandboxes are permanent (one per user, survives the sweep);
  // guest ones stay throwaway. No ownerUserId — a sandbox never counts
  // toward the owned-space quota.
  await upsertSpaceMeta(spaceId, {
    label: isGuest ? 'Guest Sandbox' : 'Sandbox',
    kind: 'sandbox',
    allowEdits: true,
    permanent: !isGuest
  })
  // Revive: if this account's sandbox was archived while idle, the scene
  // snapshot survives outside spacesDir — put it back so the room they left
  // is the room they return to.
  if (!isGuest) {
    const snapshot = await readLatestSpaceSnapshot(spaceId)
    if (snapshot?.scene) {
      const { scenePath } = getSpacePaths(spaceId)
      await writeJson(scenePath, snapshot.scene)
      await upsertSpaceMeta(spaceId, { sceneVersion: 1 })
    }
  }
}

// Keep the room: when a guest signs in, their sandbox — scene, projects,
// assets — moves onto the account's own sandbox id, so the work survives the
// identity switch. Skipped unless the guest actually built something, and it
// never clobbers existing account work.
const promoteGuestSandbox = async (priorState, userId) => {
  try {
    if (!priorState?.authenticated || !isGuestSubject(priorState.subject)) return false
    const fromId = normalizeSpaceId(getOwnSandboxSpaceId(priorState.subject) || '')
    if (!fromId || !(await spaceExists(fromId))) return false
    const fromMeta = await loadSpaceMeta(fromId)
    const fromProjects = await listProjectsInSpace(SPACES_DIR, fromId)
    if ((fromMeta?.sceneVersion || 0) === 0 && fromProjects.length === 0) return false
    const toId = normalizeSpaceId(getOwnSandboxSpaceId(userId) || '')
    if (!toId || toId === fromId) return false
    if (await spaceExists(toId)) {
      const toMeta = await loadSpaceMeta(toId)
      const toProjects = await listProjectsInSpace(SPACES_DIR, toId)
      if ((toMeta?.sceneVersion || 0) > 0 || toProjects.length > 0) return false
      await deleteSpace(toId)
    }
    await moveSpace(fromId, toId, { label: 'Sandbox', permanent: true })
    // Project documents carry their spaceId in projectMeta — repoint them so
    // clients loading the moved projects see a consistent home.
    // A read answers with the right spaceId already (it is filled in from the
    // database) but never writes, so the file on disk is checked as it is and
    // rewritten under the project's write lock, like any save.
    for (const project of fromProjects) {
      try {
        const { documentPath } = getProjectPaths(SPACES_DIR, toId, project.id)
        const onDisk = await readJson(documentPath, null)
        if (onDisk?.projectMeta?.spaceId && onDisk.projectMeta.spaceId !== toId) {
          await withProjectWriteLock({ spacesDir: SPACES_DIR, spaceId: toId, projectId: project.id, log: logger }, async () => {
            const doc = await readProjectDocument(SPACES_DIR, toId, project.id)
            await writeProjectDocument(SPACES_DIR, toId, project.id, doc)
          })
        }
      } catch { /* best-effort — a stale embedded spaceId is cosmetic */ }
    }
    return true
  } catch (error) {
    logger.warn('Failed to promote guest sandbox', error)
    return false
  }
}

const issueGuestSession = async (res) => {
  const guestId = `guest:${crypto.randomUUID()}`
  const spaces = await resolveGuestSpaces(guestId)
  const result = createAuthSessionValue({
    secret: config.auth.sessionSecret,
    ttlMs: GUEST_SESSION_TTL_MS,
    session: {
      subject: guestId,
      label: 'Guest',
      role: 'editor',
      spaces
    }
  })
  setAuthSessionCookie(res, result.value, GUEST_SESSION_TTL_MS)
  return { guestId, expiresAt: result.expiresAt, spaces }
}

// Request-time throttles for the endpoints that do real work (or take real
// secrets) for unauthenticated callers. Everything else stays unthrottled.
// Guest cap must absorb a whole exhibition venue behind one NAT (and CI's
// Playwright contexts) — it bounds abuse, it must never lock out a gallery.
const guestSessionLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 60, name: 'new guest sessions' })
const authAttemptLimiter = createRateLimiter({ windowMs: 60_000, max: 10, name: 'auth attempts' })
const syncKeyMintLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 30, name: 'sync-key mints' })
const inviteMintLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 30, name: 'invite mints' })
const inviteRedeemLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 30, name: 'invite redeems' })
// A separate multer from `upload`: the asset filter is an allow-list of media
// types, and a space bundle is none of them. Its own filter (the two names a
// bundle is ever written under) and its own destination, so a rejected upload
// never lands anywhere the asset pipeline looks.
const bundleUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-bundle.diiii`)
  }),
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase()
    if (name.endsWith('.diiii') || name.endsWith('.space-bundle.tar.gz') || name.endsWith('.tar.gz')) {
      cb(null, true)
      return
    }
    cb(new Error('Not a di.iiii file. Save one with `di save`, or from the Spaces page.'))
  }
})

// Uploads are keyed per PERSON, not per address. A venue — a classroom, a
// gallery, a day camp — is a dozen people behind one NAT, so an address key
// gave the whole room a single 60-per-10-minutes budget and the first few
// uploaders spent everyone's. Every browser caller has a subject by the time
// this runs (the authState middleware issues/reads the session cookie before
// any route), guests included; the address key stays as the fallback for
// callers with no subject at all, so an anonymous flood is still bounded.
// With REQUIRE_AUTH off, getPublicAuthState hands EVERY caller the same
// 'auth-disabled' sentinel subject — keying on that would put a whole server
// in one bucket, strictly worse than the address. Type 'disabled' is not a
// person, so it falls back with the anonymous callers.
const uploadKey = (req) => {
  const state = req.authState
  const subject = state && state.type !== 'disabled' ? state.subject : null
  return subject ? `subject:${subject}` : `addr:${clientKey(req)}`
}
const uploadLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 60,
  name: 'uploads',
  keyFn: uploadKey,
  scope: 'from this session'
})
// pull/push do real disk I/O plus an outbound HTTP call to the configured
// live server, with no limiter previously — same class of gap the upload
// route already had one for (audit finding #9).
const syncLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 30, name: 'space sync' })
const openCallSubmitLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 20, name: 'open-call applications' })
// At an event the phones of all visitors share one address, so it may send far
// more than one person would: 120 is an order every 5 seconds, for 10 minutes.
const ORDERS_FROM_ONE_ADDRESS = 120
const orderSendLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: ORDERS_FROM_ONE_ADDRESS, name: 'orders', message: 'Too many orders from here. Please try again in some minutes.' })
// Generous like the guest cap above (one NAT can be a whole venue) — a real
// visit fires 1-2 events, so this only bounds deliberate table-filling.
const trackEventLimiter = createRateLimiter({ windowMs: 60_000, max: 60, name: 'track events' })

// Covers the OAuth start + callback routes registered by registerAuthRoutes below.
router.use(['/api/auth/github', '/api/auth/google'], authAttemptLimiter)

// First-party accounts (an email and a password) issue exactly the same session
// as every other door — same cookie, same shape, same guest-sandbox hand-off —
// so nothing downstream can tell how somebody signed in, and nothing downstream
// should be able to.
const issueSessionForUser = async (req, res, user) => {
  const keptSandbox = await promoteGuestSandbox(readAuthSession(req), user.id)
  const session = createAuthSessionValue({
    secret: config.auth.sessionSecret,
    ttlMs: config.authSession.ttlMs,
    session: {
      subject: user.id,
      label: user.display_name || user.email || user.username || user.id,
      role: user.role,
      spaces: Array.isArray(user.spaces) ? user.spaces : [],
      ...(user.isUnrestricted ? { isUnrestricted: true } : {}),
      tokenVersion: user.tokenVersion,
      // A person signed in: the one stamp that may mint a manage key (§13.4).
      via: 'signin'
    }
  })
  setAuthSessionCookie(res, session.value)
  return {
    requireAuth: Boolean(config.requireAuth),
    authenticated: true,
    type: 'session',
    role: user.role,
    subject: user.id,
    label: user.display_name || user.email || user.username || user.id,
    spaces: Array.isArray(user.spaces) ? user.spaces : [],
    isUnrestricted: Boolean(user.isUnrestricted),
    emailVerified: Boolean(user.email_verified_at),
    expiresAt: session.expiresAt,
    keptSandbox
  }
}

router.use('/api/auth/password', authAttemptLimiter)
registerPasswordAuthRoutes(router, {
  issueSessionForUser: (res, user) => issueSessionForUser(res.req, res, user),
  frontendUrl: config.oauth.frontendUrl
})

registerAuthRoutes(router, {
  config,
  createAuthSessionValue,
  setAuthSessionCookie,
  // OAuth callback = session upgrade: the old guest cookie is still on the
  // request, so the guest's sandbox can follow them (keep the room).
  onSessionUpgrade: (req, user) => promoteGuestSandbox(readAuthSession(req), user.id),
  // Read-only, for the Telegram bot's "what can I open" answer.
  listSpaces
})

// Signing in from a terminal (docs/architecture/CLI_LOGIN.md): a terminal asks for a
// code, a person in a browser answers it, the terminal is handed a login.
// Answers are limited per address AND per account, so neither many accounts
// from one place nor one account from many places can sweep the code space.
// Where there are no accounts (a `di up` install, or auth off) it is not offered.
const cliStartLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 10, name: 'terminal sign-in codes' })
const cliPollLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 1200, name: 'terminal sign-in polls' })
const cliAnswerByAddress = createRateLimiter({ windowMs: 60_000, max: 10, name: 'terminal sign-in answers' })
const cliAnswerByAccount = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  name: 'terminal sign-in answers',
  keyFn: (req) => `account:${getPublicAuthState(req)?.subject || 'anon'}`,
  scope: 'for this account'
})
registerCliLoginRoutes(router, {
  logger,
  getAuthState: (req) => req.authState || getPublicAuthState(req),
  findUserById,
  clientKey,
  isAvailable: () => Boolean(config.requireAuth) && !isLocalInstall(),
  startLimiter: cliStartLimiter,
  pollLimiter: cliPollLimiter,
  answerLimiters: [cliAnswerByAddress, cliAnswerByAccount],
  listSpaces,
  // Approving a connect, or ending a machine, needs a person who signed in (a positive stamp) on a server whose cookie secret is its own,
  // like minting a manage key (mayMintManageKey): a cookie made some other way cannot hand a machine the person's spaces.
  isSignedInPerson: (state) => state?.session?.via === 'signin' && Boolean(config.auth.sessionSecretSeparate)
})

router.get('/api/auth/session', async (req, res, next) => {
  try {
    // `res`, deliberately. This route is registered ABOVE the middleware that
    // refreshes the cookie for everything else, so without passing the response
    // here the one endpoint an idle tab actually polls would be the only one
    // that never extended the session — and an open tab doing nothing else
    // would still be signed out on the twelve-hour mark.
    let state = req.authState || getPublicAuthState(req, res)

    // Re-sync role/spaces from DB so admin patches take effect without re-login
    if (state.authenticated && state.type === 'session' && state.subject && config.auth.sessionSecret) {
      try {
        const dbUser = findUserById(state.subject)
        if (dbUser) {
          const dbRole = normalizeAuthRole(dbUser.role, null) || state.role
          const dbSpaces = Array.isArray(dbUser.spaces) ? dbUser.spaces : []
          const dbUnrestricted = Boolean(dbUser.isUnrestricted)
          const sortedDb = [...dbSpaces].sort().join(',')
          const sortedCookie = [...(state.spaces || [])].sort().join(',')
          if (dbRole !== state.role || sortedDb !== sortedCookie || dbUnrestricted !== Boolean(state.isUnrestricted)) {
            const fresh = reissueSessionValue(state.session, {
              session: { subject: state.subject, label: state.label, role: dbRole, spaces: dbSpaces, isUnrestricted: dbUnrestricted, tokenVersion: dbUser.tokenVersion }
            })
            setAuthSessionCookie(res, fresh.value)
            state = buildAuthState({
              authenticated: true, type: 'session', role: dbRole,
              subject: state.subject, label: state.label, spaces: dbSpaces,
              isUnrestricted: dbUnrestricted, session: { expiresAt: fresh.expiresAt }
            })
          }
        }
      } catch { /* non-fatal — keep cookie state */ }
    }

    if (!state.authenticated && config.requireAuth && config.auth.sessionSecret) {
      // Issuing a guest session provisions a sandbox space (FS + DB writes) —
      // gate NEW issuance per address; established sessions are never throttled.
      let allowed = false
      guestSessionLimiter(req, res, () => { allowed = true })
      if (!allowed) return
      const { guestId, expiresAt, spaces } = await issueGuestSession(res)
      state = buildAuthState({
        authenticated: true,
        type: 'guest',
        role: 'editor',
        subject: guestId,
        label: 'Guest',
        spaces,
        session: { expiresAt }
      })
    }

    const spaceLimit = config.freeSpaceLimit
    const exempt = Boolean(state.isUnrestricted) || state.role === 'admin'
    // A returning guest carries a normal session cookie; the guest: subject
    // prefix keeps it from counting as an owning account (create/quota) and
    // keeps the reported type honest for the client's guest indicator.
    const isGuest = state.type === 'guest' || (state.type === 'session' && isGuestSubject(state.subject))
    const ownerId = state.type === 'session' && !isGuest ? state.subject : null
    const ownedSpaceCount = ownerId ? countSpacesOwnedBy(ownerId) : 0
    const canCreateSpace = !config.requireAuth || exempt || (Boolean(ownerId) && ownedSpaceCount < spaceLimit)

    // Every session knows its places: the communal open space and its own
    // sandbox (deterministic from the subject; provisioned lazily on access).
    const sandboxSpaceId = state.authenticated && (state.type === 'guest' || state.type === 'session')
      ? normalizeSpaceId(getOwnSandboxSpaceId(state.subject) || '')
      : null

    res.json({
      requireAuth: config.requireAuth,
      // One boolean, read at request time so tests can toggle it: this server
      // is a `di up` install on the artist's own machine (the CLI runner sets
      // DI_LOCAL=1). The client uses it to stop speaking hosted-product copy
      // ("sign in to edit", space quotas) to someone who owns the whole disk.
      local: isLocalInstall(),
      authenticated: Boolean(state.authenticated),
      type: isGuest ? 'guest' : (state.type || null),
      role: state.role || null,
      subject: state.subject || null,
      label: state.label || null,
      spaces: state.spaces,
      isUnrestricted: Boolean(state.isUnrestricted),
      expiresAt: state.session?.expiresAt || null,
      openSpaceId: getCommunalSpaceId(),
      sandboxSpaceId,
      // null, not 3, on a local install. The comment above promises this page
      // stops speaking quotas to someone who owns the disk, and canCreateSpace
      // already ignores the limit here (requireAuth is off) — but the number
      // was still sent, and SpaceHub renders it: "+ Create · 0/3" on a machine
      // with no quota at all. SpaceHub already guards on Number.isFinite, so
      // null is the value that makes the counter disappear rather than a
      // second branch in the client.
      spaceLimit: isLocalInstall() ? null : spaceLimit,
      ownedSpaceCount,
      canCreateSpace
    })
  } catch (error) {
    next(error)
  }
})

router.post('/api/auth/session', authAttemptLimiter, async (req, res) => {
  if (!config.requireAuth) {
    clearAuthSessionCookie(res)
    res.json({
      requireAuth: false,
      authenticated: true,
      type: 'disabled',
      expiresAt: null
    })
    return
  }

  const token = normalizeAuthToken(req.body?.token)
  const identity = config.auth.resolveIdentity(token)
  if (!identity) {
    clearAuthSessionCookie(res)
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  // Session upgrade: the request still carries the previous cookie, so a
  // guest's sandbox can follow them onto the new identity (keep the room).
  const keptSandbox = await promoteGuestSandbox(readAuthSession(req), identity.subject)

  const session = createAuthSessionValue({
    secret: config.auth.sessionSecret,
    ttlMs: config.authSession.ttlMs,
    session: {
      subject: identity.subject,
      label: identity.label,
      role: identity.role,
      spaces: identity.spaces,
      isUnrestricted: identity.isUnrestricted,
      // Made from a token, not by a person signing in: it never mints a
      // manage key or undoes one (SPEC_space_sync_keys.md §13.4, T10).
      via: 'token'
    }
  })
  setAuthSessionCookie(res, session.value)
  res.json({
    requireAuth: true,
    authenticated: true,
    type: 'session',
    role: identity.role,
    subject: identity.subject,
    label: identity.label,
    spaces: identity.spaces,
    isUnrestricted: Boolean(identity.isUnrestricted),
    expiresAt: session.expiresAt,
    keptSandbox
  })
})

router.delete('/api/auth/session', (req, res) => {
  // Clearing the cookie only ends the session on this browser; the signed
  // payload stays valid until its TTL, so a copy of it kept anywhere else
  // survived logout. Bumping the account's token_version is what actually
  // revokes it — on every device at once. Subjects with no user row (guests,
  // API-token identities) have nothing to bump and just lose the cookie.
  const state = readAuthSession(req)
  if (state.authenticated && state.subject && !isGuestSubject(state.subject)) {
    try { bumpUserTokenVersion(state.subject) } catch { /* no user row — clearing the cookie is the whole logout */ }
  }
  clearAuthSessionCookie(res)
  res.status(204).end()
})

// Dynamic, auth-scoped JSON — never let a CDN/edge cache (e.g. LiteSpeed LSCache on
// cPanel) serve a stale or cross-user response for these. Asset/static routes set
// their own explicit Cache-Control and are unaffected.
router.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

router.use((req, res, next) => {
  // `res` is passed HERE and nowhere else: this middleware runs once per
  // request, before anything has been written, which is the only safe moment
  // to extend the cookie. Every other caller reads the state without touching
  // the response.
  req.authState = getPublicAuthState(req, res)
  next()
})

// The bouncer: a blocked program name gets a 403 pointing at /for-apps, and an
// anonymous program gets a smaller allowance on API reads than an identified app
// or a crawler (limits and the honour-system caveat in appVisitors.js). Browsers
// pass untouched, and so does anyone who already proved who they are — an
// account, an API token, a sync key — whatever their User-Agent says. Guests and
// the auth-disabled sentinel are not proof of anything.
const isKnownCaller = (req) => {
  const state = req.authState
  return Boolean(state?.authenticated)
    && ['session', 'token', 'sync-key'].includes(state.type)
    && !isGuestSubject(state.subject)
}
router.use(createVisitorBouncer({ guestBook, isKnownCaller, log: logger }))

// The one context at the caller's level (aiContext.js): no key = public, a key
// maps to its level, a higher level asked for is a 403. After the auth-state
// middleware above, because the level is read from req.authState and nowhere else.
registerAiContextRoutes(router, {
  contextDir: config.directories.aiContextDir,
  isGuestSubject,
  // The account's access group (the di-bo repo's groups design brief §2.1). The
  // column does not exist yet; until it does this is null and member means
  // registered.
  groupOf: (userId) => {
    try {
      return getDb().prepare('SELECT access_group AS g FROM users WHERE id = ?').get(String(userId || ''))?.g || null
    } catch { return null }
  }
})

// Private conversations: the public-key phone book. Registered here, after the
// middleware above, because every handler reads `req.authState` — and the whole
// access rule ("somebody you share a space with") is written in terms of it.
registerDmRoutes(router, {})
// Agent mail: chats of different people telling each other (routes/agentMailRoutes.js).
registerAgentMailRoutes(router, {})
registerChatRoutes(router, { deps: { listSpaces } })

// Joining a space with four words (serverXR/src/routes/followRoutes.js). The
// joiner holds no credential yet — the code is it — so these two routes sit
// BEFORE the blanket requireWriteRole('editor') gate below, and carry their
// own attempt counter in joinCodeStore.js (rateLimit.js steps aside on a local
// install, which is where this is used).
registerJoinCodeDoor(router, {
  machine: () => getMachine(config.directories.dataDir),
  describeSpace: async (spaceId) => {
    const meta = await loadSpaceMeta(spaceId)
    if (!meta) return null
    const projects = await listProjectsInSpace(SPACES_DIR, spaceId)
    return { label: meta.label || spaceId, projects: projects.length }
  }
})

const sendRoleError = (res, status, requiredRole, currentRole = null, error = null) => {
  res.status(status).json({
    error: error || (status === 401 ? 'Unauthorized' : `${formatAuthRoleLabel(requiredRole)} role required.`),
    requiredRole,
    ...(currentRole ? { currentRole } : {})
  })
}

const sendScopeError = (res, status, {
  requiredSpaceId = null,
  allowedSpaces = null,
  error = null
} = {}) => {
  res.status(status).json({
    error: error || 'Space access denied.',
    ...(requiredSpaceId ? { requiredSpaceId } : {}),
    allowedSpaces,
    allowedSpaceLabel: formatAuthScopeLabel(allowedSpaces)
  })
}

const requireWriteRole = (requiredRole = 'editor') => (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  if (!config.requireAuth) return next()
  const resolvedRole = req.requiredWriteRole || requiredRole
  const state = req.authState || getPublicAuthState(req)
  if (!state.authenticated) {
    return sendRoleError(res, 401, resolvedRole, state.role)
  }
  if (hasRequiredAuthRole(state.role, resolvedRole)) {
    const requiredSpaceId = req.requiredSpaceId || null
    if (!canAccessSpace(state, requiredSpaceId)) {
      return sendScopeError(res, 403, {
        requiredSpaceId,
        allowedSpaces: state.spaces
      })
    }
    return next()
  }
  return sendRoleError(res, 403, resolvedRole, state.role)
}

const requireAdminWrite = requireWriteRole('admin')

// Owner self-service: the signed-in account that created a space manages it
// (rename, visibility, publish target, delete); admins manage everything.
// Guests/tokens/sync-keys never qualify — only real session identities.
const isSpaceOwnerOrAdminState = (state, meta) => {
  if (!state) return false
  if (state.role === 'admin') return true
  if (state.type !== 'session') return false
  // A sandbox carries no ownerUserId on purpose (it must not count toward the
  // owned-space quota — see ensureOwnSandbox), so ownership is derived from
  // the id instead, or an account would be locked out of its own sandbox.
  if (meta?.kind === 'sandbox' && meta.id && !isGuestSubject(state.subject) &&
    meta.id === getOwnSandboxSpaceId(state.subject)) return true
  return Boolean(meta?.ownerUserId) && meta.ownerUserId === state.subject
}

// The four project actions a `manage` sync key adds (SPEC_space_sync_keys.md
// §13.2): move to the trash, make private, and — with a manage key of the
// other space too — move between spaces (restore was already an editor's).
// Everything isSpaceOwnerOrAdminState allows, plus a sync key whose scope is
// manage AND whose space is this one. isSpaceOwnerOrAdminState itself is NOT
// widened: the space's own settings, its keys, members and owner stay with it.
const canManageProjectsState = (state, meta) => {
  if (isSpaceOwnerOrAdminState(state, meta)) return true
  if (!state?.authenticated || state.type !== 'sync-key' || !meta?.id) return false
  return Array.isArray(state.manageSpaces) && state.manageSpaces.includes(meta.id)
}

// A move made with two manage keys must not let anybody new see the project
// (owner, 2026-10-07; review C1). Who can reach a space, as far as the server
// can count: its owner, the accounts whose scope lists it, its trusted list,
// and — not countable — whoever holds one of its invite links or another of
// its sync keys. So the space it goes to may have no holder the space it
// leaves lacks: its countable members must all be members of the source, and
// it may have no live or used invite and no live key but the move's own. A
// project that is not private may not go into a space open to visitors unless
// it came from one. Returns the reason to refuse, or null.
const keyMoveWidensAccess = async ({ fromMeta, toMeta, project, alsoKeyId }) => {
  // Fail closed (review R2-A): any audience this cannot count is a refusal,
  // and so is any error while counting.
  try {
    if (!fromMeta || !toMeta) return 'one of the two spaces is not there'
    if (toMeta.kind && toMeta.kind !== 'normal') return `"${toMeta.id}" is a ${toMeta.kind} space, open to more people`
    // The communal open space: every signed-in identity, every guest cookie
    // included, reaches it (authAccess.js canAccessSpace) — whatever its kind
    // says, since an admin can point the open space at an existing normal one.
    const guestSpaces = new Set([getCommunalSpaceId(), await resolveOpenSpaceId(), ...(Array.isArray(GUEST_SPACES) ? GUEST_SPACES : [])]
      .map(id => (id ? normalizeSpaceId(String(id)) || String(id) : null)).filter(Boolean))
    if (guestSpaces.has(toMeta.id) || guestSpaces.has('*')) return `"${toMeta.id}" is the open space every guest reaches`
    if (project?.meta?.visibility !== 'private' && toMeta.isPublic && !fromMeta.isPublic) {
      return `"${toMeta.id}" is open to every visitor and "${fromMeta.id}" is not`
    }
    const membersOf = (meta) => {
      const ids = new Set([meta.ownerUserId, ...(meta.trustedUserIds || [])].filter(Boolean).map(id => `account:${id}`))
      const rows = getDb().prepare('SELECT id, spaces FROM users WHERE spaces LIKE ?').all(`%${JSON.stringify(meta.id)}%`)
      for (const row of rows) {
        // An unreadable row is not "nobody": it is an audience that cannot be counted.
        const spaces = JSON.parse(row.spaces || '[]')
        if (spaces.includes(meta.id)) ids.add(`account:${row.id}`)
      }
      // Static API-token identities with a space list (AUTH_IDENTITIES,
      // *_ALLOWED_SPACES): a token scoped to the destination gains access too.
      // An admin or unrestricted token reaches both spaces alike.
      for (const identity of config.auth.identities || []) {
        const spaces = Array.isArray(identity?.spaces) ? identity.spaces.map(id => normalizeSpaceId(String(id)) || String(id)) : null
        if (spaces && spaces.includes(meta.id)) ids.add(`token:${identity.subject}`)
      }
      return ids
    }
    const source = membersOf(fromMeta)
    const newcomers = [...membersOf(toMeta)].filter(id => !source.has(id))
    if (newcomers.length) return `"${toMeta.id}" is shared with ${newcomers.length} ${newcomers.length === 1 ? 'account or token' : 'accounts or tokens'} "${fromMeta.id}" is not`
    const now = Date.now()
    const invites = getDb().prepare('SELECT COUNT(*) AS n FROM space_invites WHERE space_id = ? AND (use_count > 0 OR (revoked = 0 AND (expires_at IS NULL OR expires_at > ?)))').get(toMeta.id, now).n
    if (invites > 0) return `"${toMeta.id}" has invite links out, and who holds them cannot be counted`
    if (otherLiveKeys(toMeta.id, alsoKeyId, now).length) return `"${toMeta.id}" has other sync keys out, and who holds them cannot be counted`
    return null
  } catch (error) {
    // The detail stays in the server log: a driver error is not for a key holder (review r3 L2).
    logger.error('[keyMoveWidensAccess] could not count the audience', toMeta?.id || null, error)
    return `who could see it in "${toMeta?.id || 'the other space'}" could not be counted`
  }
}

// Route-level gate for space management writes. Sits on top of
// requireWriteRole('editor'), which already enforced auth + space scope.
const requireSpaceOwnerOrAdminWrite = async (req, res, next) => {
  if (!config.requireAuth) return next()
  try {
    const spaceId = normalizeSpaceId(req.params.spaceId) || req.params.spaceId
    const meta = await loadSpaceMeta(spaceId)
    if (!meta) return res.status(404).json({ error: 'Space not found.' })
    if (!isSpaceOwnerOrAdminState(req.authState || {}, meta)) {
      return res.status(403).json({ error: 'Only the space owner or an admin can manage this space.' })
    }
    req.spaceMeta = meta
    return next()
  } catch (error) {
    return next(error)
  }
}

const mayListSpaceAssets = async (req) => {
  if (!config.requireAuth) return true
  const state = req.authState || {}
  if (!state.authenticated) return false
  const spaceId = normalizeSpaceId(req.params.spaceId) || req.params.spaceId
  if (state.role === 'admin') return true
  // The same rule as writing to it (requireWriteRole): whoever may upload
  // into a space may see what is there.
  if (hasRequiredAuthRole(state.role, 'editor') && canAccessSpace(state, spaceId)) return true
  const meta = await loadSpaceMeta(spaceId)
  return Boolean(meta) && isSpaceOwnerOrAdminState(state, meta)
}

// Same gate for a space that is in the trash: restore and purge name a space
// loadSpaceMeta no longer sees, so the owner is read from the trashed row.
const requireTrashedSpaceOwnerOrAdminWrite = async (req, res, next) => {
  if (!config.requireAuth) return next()
  try {
    const spaceId = normalizeSpaceId(req.params.spaceId) || req.params.spaceId
    const meta = await loadTrashedSpaceMeta(spaceId)
    if (!meta) return res.status(404).json({ error: 'Nothing by that name is in the trash.' })
    if (!isSpaceOwnerOrAdminState(req.authState || {}, meta)) {
      return res.status(403).json({ error: 'Only the space owner or an admin can manage this space.' })
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

// Unlike requireWriteRole, this applies to every method including GET/HEAD —
// for admin-only resources (like user management) that have no public read path.
const requireAdminAlways = (req, res, next) => {
  if (!config.requireAuth) return next()
  const state = req.authState || getPublicAuthState(req)
  if (!state.authenticated) {
    return sendRoleError(res, 401, 'admin', state.role)
  }
  if (!hasRequiredAuthRole(state.role, 'admin')) {
    return sendRoleError(res, 403, 'admin', state.role)
  }
  return next()
}

const requireReadRole = (requiredRole = 'viewer') => async (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method)) return next()
  if (!config.requireAuth) return next()
  const spaceId = req.requiredSpaceId
  if (!spaceId) return next()
  try {
    const meta = await loadSpaceMeta(spaceId)
    if (meta?.isPublic) return next()
    if (!meta) {
      // A space that was never created answers 404, not a scope error — so
      // the client can tell a mistyped address from a locked door (the
      // restricted card used to say "your session isn't scoped to 'br_id_gr'"
      // about a typo). Existence is not a secret here: space ids live in
      // public URLs, and the auth-off mode has always answered 404 for these.
      return res.status(404).json({ error: 'Space not found.' })
    }
  } catch (error) {
    return next(error)
  }
  const state = req.authState || getPublicAuthState(req)
  if (!state.authenticated) {
    return sendRoleError(res, 401, requiredRole, state.role)
  }
  if (!hasRequiredAuthRole(state.role, requiredRole)) {
    return sendRoleError(res, 403, requiredRole, state.role)
  }
  if (!canAccessSpace(state, spaceId)) {
    return sendScopeError(res, 403, {
      requiredSpaceId: spaceId,
      allowedSpaces: state.spaces
    })
  }
  return next()
}

// ── the approval gate ────────────────────────────────────────────────────
// One instance, shared by every gated route below. Each route module (user/
// config/space routes) registers its own executor + reauthorizer closures at
// setup time via approvalGate.registerExecutor/registerReauthorizer — see
// approvalGate.js for why (recovery after a restart needs to look an
// executor up by kind, independent of any single request).
const approvalGate = createApprovalGate()

// Re-derives a role from the CURRENT database/config state for a given actor
// — never trusts the role captured in the actor snapshot at request time.
// Covers both identity shapes that can reach an admin-gated route: a real
// session/account (subject == users.id) and a static bearer-token identity
// (ADMIN_API_TOKEN etc. — subject is the configured token subject, e.g.
// "admin"; there is no DB row, so config.auth.identities is the source of
// truth). Anything else (guest, sync-key) can never legitimately be admin.
function currentRoleForActor(actorType, actorSubject) {
  if (!actorSubject) return null
  // getPublicAuthState treats EVERY request as admin when config.requireAuth
  // is false (type 'disabled', subject 'auth-disabled') — every other admin
  // gate in this file (requireAdminAlways etc.) already short-circuits the
  // same way. Re-authorization has to agree, or a self-hosted no-auth
  // deployment would see every gated action denied at execution time no
  // matter who approved it — the opposite of what "auth is off" means here.
  if (actorType === 'disabled') return 'admin'
  if (actorType === 'session') {
    try {
      const user = findUserById(actorSubject)
      return user ? normalizeAuthRole(user.role, null) : null
    } catch { return null }
  }
  if (actorType === 'token') {
    const identity = config.auth.identities.find((i) => i.subject === actorSubject)
    return identity ? normalizeAuthRole(identity.role, null) : null
  }
  return null
}
const requireAdminNow = (args, subject, actorType) => hasRequiredAuthRole(currentRoleForActor(actorType, subject), 'admin')
approvalGate.registerReauthorizer('users.patch', requireAdminNow)
approvalGate.registerReauthorizer('config.patch', requireAdminNow)
approvalGate.registerReauthorizer('sandboxes.purge', requireAdminNow)
approvalGate.registerReauthorizer('commons.asset.delete', requireAdminNow)
// spaces.patch/spaces.delete are owner-or-admin, not admin-only — re-derived
// against the space's CURRENT ownership, which may have changed during the
// pending hour (e.g. the owner transferred it, or lost their account).
async function currentlyOwnerOrAdmin(spaceId, actorType, actorSubject) {
  if (hasRequiredAuthRole(currentRoleForActor(actorType, actorSubject), 'admin')) return true
  if (actorType !== 'session') return false
  const meta = await loadSpaceMeta(spaceId).catch(() => null)
  if (!meta) return false
  if (meta.kind === 'sandbox' && meta.id && !isGuestSubject(actorSubject) && meta.id === getOwnSandboxSpaceId(actorSubject)) return true
  return Boolean(meta.ownerUserId) && meta.ownerUserId === actorSubject
}
approvalGate.registerReauthorizer('spaces.patch', (args, subject, actorType) => currentlyOwnerOrAdmin(args?.spaceId, actorType, subject))
approvalGate.registerReauthorizer('spaces.delete', (args, subject, actorType) => currentlyOwnerOrAdmin(args?.spaceId, actorType, subject))
// The approve tap (docs/architecture/APPROVE_TAP.md): what a terminal login asks for, decided by its own person.
// An ask is always made by an account's own login, so its right is re-read as that account's ('session').
asksDoor = registerAsks(router, {
  approvalGate,
  logger,
  getAuthState: (req) => req.authState || getPublicAuthState(req),
  findUserById,
  isSignedInPerson: (state) => state?.session?.via === 'signin' && Boolean(config.auth.sessionSecretSeparate),
  hostLabel: () => { try { return config.approval.callbackUrl ? new URL(config.approval.callbackUrl).host : '' } catch { return '' } },
  resolveProjectContext: (projectId) => resolveProjectContext(projectId),
  loadSpaceMeta,
  ensureSpaceWritable,
  deleteProject: (spaceId, projectId) => deleteProject(SPACES_DIR, spaceId, projectId),
  issueJoinCode: (opts) => require('./joinCodeStore').issueJoinCode(opts),
  joinCodeTtlSeconds: Math.round(require('./joinCodeStore').CODE_TTL_MS / 1000),
  ownerOrAdminNow: (spaceId, subject) => currentlyOwnerOrAdmin(spaceId, 'session', subject),
  tellFollows: (spaceId) => {
    try { require('./follow').nudgeFollow(spaceId) } catch { /* no follows here */ }
    try { require('./follow/waiters').noteChange(spaceId) } catch { /* nobody waiting */ }
  }
})
// A purge names a space that is already in the trash, which loadSpaceMeta no
// longer sees — the owner is re-read from the trashed row.
approvalGate.registerReauthorizer('spaces.purge', async (args, subject, actorType) => {
  if (hasRequiredAuthRole(currentRoleForActor(actorType, subject), 'admin')) return true
  if (actorType !== 'session') return false
  const meta = await loadTrashedSpaceMeta(args?.spaceId).catch(() => null)
  return Boolean(meta?.ownerUserId) && meta.ownerUserId === subject
})

// ── One-click GitHub sync: webhook receiver (signature-authed, pre-gate) ──────
// Default loopback works on a normal TCP listen; under Passenger (cPanel) the app
// is fronted by a Unix socket and nothing binds config.port, so SELF_API_URL must
// point at the server's own public origin (e.g. https://diiii.xyz/serverXR).
const internalApiBase = () =>
  process.env.SELF_API_URL?.replace(/\/$/, '') || `http://127.0.0.1:${config.port}${config.basePath || ''}`
const internalHeaders = () => ({ 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${config.internalApiToken}` })

// Upload one binary into a project through the server's own multipart asset
// route (the route computes the content-hash id and returns the public URL).
async function uploadSyncedAsset(base, projectId, rel, buf) {
  const boundary = 'dii-sync-' + crypto.randomBytes(8).toString('hex')
  const filename = path.basename(rel).replace(/"/g, '')
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="asset"; filename="${filename}"\r\n` +
    `Content-Type: ${spaceSyncPlan.mimeFor(rel)}\r\n\r\n`
  )
  const body = Buffer.concat([head, buf, Buffer.from(`\r\n--${boundary}--\r\n`)])
  const r = await httpRequest(`${base}/api/projects/${projectId}/assets`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.internalApiToken}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': body.length
    },
    body,
    timeoutMs: 120000
  })
  if (!r.ok) throw new Error(`asset upload failed (${r.status}) for ${rel}`)
  return r.json().asset
}

// Assets bigger than this are skipped (and reported) rather than buffered
// through base64 + multipart under cPanel/LVE memory limits.
const MAX_SYNC_ASSET_BYTES = 30 * 1024 * 1024

// Pull the linked repo into the space via the GitHub App installation token,
// writing through the server's OWN tested document/asset APIs (admin). With a
// di-space.json manifest in the repo this matches the CI push path: include
// globs become extra code files, asset globs upload referenced binaries and
// rewrite their URLs in the entry HTML. Without a manifest: entry file only.
async function syncLinkedSpace(link) {
  let token = null
  let installationId = link.installationId
  if (installationId) { try { token = await githubApp.installationToken(installationId) } catch {} }
  if (!token) {
    const got = await githubApp.getInstallationForRepo(link.owner, link.repo)
    if (got) { token = got.token; installationId = got.installationId }
  }
  if (!token) throw new Error(`No GitHub App installation can access ${link.owner}/${link.repo}`)
  const ref = link.ref || await githubApp.repoDefaultBranch(token, link.owner, link.repo)
  let entryHtml = await githubApp.fetchRepoFile(token, link.owner, link.repo, ref, link.entry)
  const base = internalApiBase()
  const codeFiles = [{ name: 'index.html', content: entryHtml }]
  let assetsUploaded = 0
  const skipped = []

  let manifest = null
  try {
    manifest = JSON.parse(await githubApp.fetchRepoFile(token, link.owner, link.repo, ref, 'di-space.json'))
  } catch { /* no manifest — entry-only sync */ }

  if (manifest && (manifest.include?.length || manifest.assets?.length)) {
    const repoPaths = await githubApp.repoTree(token, link.owner, link.repo, ref)
    const entryPath = String(link.entry).replace(/^\.?\//, '')
    const { codePaths, assetPaths } = spaceSyncPlan.planSync({ manifest, repoPaths, entryPath, entryHtml })
    for (const rel of assetPaths) {
      const buf = await githubApp.fetchRepoFileBuffer(token, link.owner, link.repo, ref, rel)
      if (buf.length > MAX_SYNC_ASSET_BYTES) { skipped.push(rel); continue }
      const asset = await uploadSyncedAsset(base, link.projectId, rel, buf)
      entryHtml = spaceSyncPlan.rewriteAssetUrl(entryHtml, rel, asset.url)
      assetsUploaded++
    }
    codeFiles[0].content = entryHtml
    for (const rel of codePaths) {
      codeFiles.push({
        name: path.basename(rel),
        content: await githubApp.fetchRepoFile(token, link.owner, link.repo, ref, rel)
      })
    }
  }

  const docUrl = `${base}/api/projects/${link.projectId}/document`
  // The PUT below is a full no-baseVersion replace, so `doc` MUST be the real
  // current document. Swallowing a failed GET into {} used to publish an empty
  // base -- assets, projectMeta and owner opt-ins (deviceAccess) wiped, sync
  // still reporting success. Fail the sync run instead.
  const curRes = await httpRequest(docUrl, { headers: internalHeaders() })
    .catch((error) => { throw new Error(`internal document GET failed (${error.message})`) })
  if (!curRes.ok) throw new Error(`internal document GET failed (${curRes.status})`)
  const put = await httpRequest(docUrl, {
    method: 'PUT', headers: internalHeaders(),
    body: JSON.stringify(spaceSyncPlan.buildSyncedDocumentBody({ current: await curRes.json(), codeFiles }))
  })
  if (!put.ok) throw new Error(`internal document PUT failed (${put.status})`)
  // Non-fatal (the document is already published) but never silent: a dropped
  // publishedProjectId leaves the space pointing at the wrong project.
  const patch = await httpRequest(`${base}/api/spaces/${link.spaceId}`, {
    method: 'PATCH', headers: internalHeaders(),
    body: JSON.stringify({ publishedProjectId: link.projectId })
  }).catch((error) => ({ ok: false, status: error.message }))
  if (!patch.ok) {
    console.warn(`[github-sync] publishedProjectId PATCH failed for ${link.spaceId} (${patch.status})`)
  }
  return {
    ref,
    bytes: entryHtml.length,
    codeFiles: codeFiles.length,
    assets: assetsUploaded,
    ...(skipped.length ? { skippedOversize: skipped } : {})
  }
}

router.post('/api/github/webhook', async (req, res) => {
  try {
    if (!githubApp.verifyWebhookSignature(req.rawBody, req.get('x-hub-signature-256'))) {
      return res.status(401).json({ error: 'Invalid signature.' })
    }
    const event = req.get('x-github-event')
    if (event === 'ping') return res.json({ ok: true, pong: true })
    if (event !== 'push') return res.json({ ok: true, ignored: event })
    const full = req.body?.repository?.full_name || ''
    const [owner, repo] = full.split('/')
    const after = req.body?.after || null
    const links = owner && repo ? spaceLinkStore.getLinksByRepo(owner, repo) : []
    if (!links.length) return res.json({ ok: true, linked: false, repo: full })
    const synced = []
    for (const link of links) {
      try {
        const r = await syncLinkedSpace(link)
        if (after) spaceLinkStore.setLastSyncSha(link.spaceId, after)
        synced.push({ space: link.spaceId, ok: true, ...r })
      } catch (e) { synced.push({ space: link.spaceId, ok: false, error: e.message }) }
    }
    res.json({ ok: true, repo: full, synced })
  } catch (error) {
    logger.error('[github-webhook]', error?.message || error)
    res.status(500).json({ error: 'Webhook processing failed.' })
  }
})

// di-bo posts the owner's Telegram decision here. Signature-authed (same
// shape as the GitHub webhook above), not session-authed — di-bo has no
// di.iiii account. Pre-gate on purpose: it must work even when the gate
// itself is what's blocking every other /api route for this actor.
router.post('/api/approvals/decision', async (req, res) => {
  if (!verifyInboundSignature(req)) {
    return res.status(401).json({ error: 'Invalid or missing signature.' })
  }
  const { id, intentHash, decision, decisionToken, decidedBy, note } = req.body || {}
  if (!id || !intentHash || !decisionToken) {
    return res.status(400).json({ error: 'id, intentHash and decisionToken are required.' })
  }
  const outcome = await approvalGate.handleDecision({ id, intentHash, decision, decisionToken, decidedBy, note })
  res.status(outcome.status).json(outcome.body)
})

// The Undo button under a change notice (spaceHistory.js). The inner bot
// posts here, signed with the same shared secret as an approval decision, and
// the space goes back to the restore point the notice named. Same reasons to
// sit pre-gate: the bot has no di.iiii account. The restore takes its own
// restore point first, so an Undo pressed by mistake is itself undoable.
// Off exactly when notices are: no secret, no route that does anything.
router.post('/api/content-changes/undo', async (req, res, next) => {
  try {
    if (!spaceHistory.noticesEnabled()) {
      return res.status(404).json({ error: 'Change notices are not enabled on this server.' })
    }
    if (!verifyInboundSignature(req)) {
      return res.status(401).json({ error: 'Invalid or missing signature.' })
    }
    // Both named, both strings — an Undo that names nothing is refused, never
    // defaulted to "the latest" of anything.
    const { spaceId: rawSpaceId, snapshotId } = req.body || {}
    const spaceId = typeof rawSpaceId === 'string' ? normalizeSpaceId(rawSpaceId) : null
    if (!spaceId || typeof snapshotId !== 'string' || !snapshotId) {
      return res.status(400).json({ error: 'spaceId and snapshotId are required.' })
    }
    if (!(await spaceExists(spaceId))) return res.status(404).json({ error: 'Space not found.' })
    const by = String(req.body?.decidedBy || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    const actor = serverActor('undo', by ? `Undo from the inner bot (${by})` : 'Undo from the inner bot')
    const outcome = await restoreSnapshotAndBroadcast(spaceId, snapshotId, actor)
    if (!outcome) return res.status(404).json({ error: 'That restore point is not here (it may have aged out).' })
    res.json(outcome)
  } catch (error) {
    next(error)
  }
})

// A space's public slug resolves to its real id here, once, for every route
// on this router matching `:spaceId` (spaceRoutes, projectRoutes, syncRoutes,
// inscriptionRoutes) — an id always wins, so a slug can never shadow another
// space's id. Everything downstream (route handlers, req.requiredSpaceId
// below, response bodies) already reads req.params.spaceId as the real id.
router.param('spaceId', createSpaceIdParam({ normalizeSpaceId, spaceExists, findSpaceBySlug }))

// Creating a space (POST /api/spaces) is open to any signed-in account; the
// route handler enforces the free-tier quota (and blocks guests/tokens). Space
// *management* (PATCH/DELETE below) is owner-or-admin, enforced by
// requireSpaceOwnerOrAdminWrite on the routes themselves.
// The one route under /api/spaces/:spaceId whose segment is not a space: the
// import route in routes/spaceRoutes.js. Matched on this router's own parsed
// path — the :spaceId segment is "bundle" and nothing follows it — so
// /api/spaces/bundle/scene (a space called "bundle") never matches. Not on
// req.originalUrl, which also carries the query string.
const isOpenAFile = (req) =>
  req.params.spaceId === 'bundle' && (
    (req.method === 'POST' && (req.path === '/' || req.path === '')) ||
    // The same door in parts (routes/bundleParts.js): start, PUT a part, finish, cancel.
    /^\/uploads(\/|$)/.test(req.path)
  )
router.use('/api/spaces/:spaceId', async (req, res, next) => {
  // POST /api/spaces/bundle is "open a file", which CREATES a space — it names
  // no existing one, exactly like POST /api/spaces. Read as a space id,
  // "bundle" was a space no account is scoped to, so every signed-in account
  // got "Space access denied" and only admins could ever open a file. The
  // route checks who may create for itself. Only this one method and exact
  // path: GET/PATCH/DELETE on a space that happens to be called "bundle" keep
  // their scope check.
  if (isOpenAFile(req)) {
    return next()
  }
  req.requiredSpaceId = normalizeSpaceId(req.params.spaceId) || null
  try {
    // Sandboxes are provisioned here, on first real space access, instead of
    // at session issuance — see resolveGuestSpaces / ensureOwnSandbox.
    await ensureOwnSandbox(req.authState || getPublicAuthState(req), req.requiredSpaceId)
  } catch (error) {
    return next(error)
  }
  next()
})

// Sync routes act on a space (pull/push/status) just like /api/spaces/:spaceId
// — without this, requireWriteRole below sees requiredSpaceId=null and skips
// the per-space scope check entirely.
router.use('/api/sync/spaces/:spaceId', (req, res, next) => {
  req.requiredSpaceId = normalizeSpaceId(req.params.spaceId) || null
  next()
})

// GET /api/trash takes its space as `?space=`, not a `:spaceId` route param,
// so it never set req.requiredSpaceId and slipped past every gate below —
// an anonymous request under REQUIRE_AUTH could list every trashed project
// in every space (found 2026-09-24, on origin/main since d569fcdc). Setting
// it here puts a scoped trash request through the exact same
// requireReadRole/requireWriteRole gate as GET /api/spaces/:spaceId/projects:
// same 404 for a space that doesn't exist, same 401/403 for one the caller
// can't see, same isPublic bypass. A request with no `?space=` is narrowed
// inside the route handler instead (routes/projectRoutes.js), since there is
// no single space here for this gate to check.
router.use('/api/trash', (req, res, next) => {
  req.requiredSpaceId = req.query.space ? (normalizeSpaceId(req.query.space) || null) : null
  next()
})

// A shelf id names a shelf, not a space, so /api/collections/:collectionId has
// no :spaceId for the gate to read: requiredSpaceId stayed null and
// requireWriteRole let an editor scoped to ONE space rename or delete shelves
// in any other (audit F8, 2026-10-04). Resolve the shelf's space here, ahead
// of the role gate. An unknown id leaves it null; the handler answers 404.
router.use('/api/collections/:collectionId', (req, res, next) => {
  req.requiredSpaceId = getCollection(req.params.collectionId)?.spaceId || null
  next()
})

router.use('/api/projects/:projectId', async (req, res, next) => {
  try {
    // A move whose second key does not resolve (§13.3, T11) carries a failed
    // credential: 401 for every id, private, public or never made, and before
    // the project is looked up. The private-project 404 below would otherwise
    // win for a private project only, and the two answers together would say
    // which ids are private projects (review r3 I1, 2026-10-20).
    if (req.authState?.reason === 'second-key') {
      return sendRoleError(res, 401, 'editor', req.authState.role)
    }
    const project = await resolveProjectContext(req.params.projectId)
    // A private project is not there for anyone outside its space: every
    // route under /api/projects/:projectId (meta, document, ops, assets, asset
    // meta, events, shelf, …) answers exactly what it answers for an id that
    // was never created. One gate here, ahead of every route and every write
    // gate, so a route added later cannot forget it — and 404, not 401/403,
    // so the answer does not confirm the project exists.
    // docs/architecture/SPEC_project_visibility.md.
    if (project && !canSeeProject(req.authState, project.meta, { requireAuth: config.requireAuth })) {
      return res.status(404).json(PROJECT_NOT_FOUND)
    }
    req.projectContext = project || null
    req.requiredSpaceId = project?.spaceId || null
    if (req.method === 'DELETE' && (req.path === '/' || req.path === '')) {
      // Deleting a project is owner-or-admin, like managing its space: keep
      // the admin requirement unless the caller owns the parent space — or is
      // a manage sync key of it (§13.2; the soft delete only, limits in the route).
      const meta = project?.spaceId ? await loadSpaceMeta(project.spaceId) : null
      if (!canManageProjectsState(req.authState || {}, meta)) {
        req.requiredWriteRole = 'admin'
      }
    }
    next()
  } catch (error) {
    next(error)
  }
})

// Resolves a bare /{spaceSlugOrId}/{projectSlugOrId} public link to its real
// ids — docs/architecture/SPEC_space_urls_and_portability.md. Must set
// req.requiredSpaceId (mirroring the /api/spaces/:spaceId and
// /api/projects/:projectId blocks above) BEFORE the blanket requireReadRole
// gate below, or a private space's slug would leak unauthenticated — the
// "silent hardcoded fallback"/fail-open bug class this session's known-fixes
// entry is about, applied here to a brand new route rather than an existing
// one.
// One prefix covers both shapes: /api/resolve/:space/:project and the bare
// /api/resolve/:space a space root asks (below).
router.use('/api/resolve/:spaceSegment', async (req, res, next) => {
  try {
    const spaceSegment = req.params.spaceSegment
    const space = (await findSpaceBySlug(spaceSegment)) || (await loadSpaceMeta(normalizeSpaceId(spaceSegment) || spaceSegment))
    req.requiredSpaceId = space?.id || null
    next()
  } catch (error) {
    next(error)
  }
})

// Public, unauthenticated: open-call application submissions (registered
// before the /api auth gate below; permissive CORS handled at app level).
router.post('/api/open-calls/:callId/applications', openCallSubmitLimiter, (req, res, next) => {
  try {
    const { callId } = req.params
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const { name, email, phone, city, ...rest } = body
    const application = openCallStore.createApplication({ callId, name, email, phone, city, payload: rest })
    res.status(201).json({ ok: true, id: application.id })
  } catch (error) {
    next(error)
  }
})

// Public, unauthenticated: an order sent from a space's own page. The list and
// the switch are registered after the gates below (registerOrderRoutes).
// Everybody may change the pages of the shared open space, so it takes none.
const isOpenSpace = (spaceId) => spaceId === getCommunalSpaceId()
registerOrderSending(router, {
  sendLimiter: orderSendLimiter,
  requireAuth: () => config.requireAuth,
  isOpenSpace
})

// Public, unauthenticated ingest + admin-only aggregates: anonymous usage
// counts (no IP/UA/cookie/id — see trackRoutes.js). Registered before the
// /api auth gates below because a visitor's first page view precedes any
// session; the stats route carries its own requireAdminAlways gate.
registerTrackRoutes(router, {
  trackLimiter: trackEventLimiter,
  requireAdminAlways
})

// The shoot sheet (/shoot/{key}): a crew's shared plan, opened by a link and
// never by a login, so it must sit ahead of the /api auth gates below. The key
// in the path is the credential — see shootRoutes.js for why, and why only
// listed keys answer. A phone polls every few seconds, hence the roomy read cap.
registerShootRoutes(router, {
  dataDir: config.directories.dataDir,
  readJson,
  writeJson,
  readLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 1500, name: 'shoot sheet reads' }),
  writeLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 600, name: 'shoot sheet edits' }),
  fileLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 120, name: 'shoot sheet photos' })
})

// The show page (/{space}/show/{project}): everyone in a space sees the live cue and,
// as the operator allows, chooses one. Ahead of the /api role gates below on purpose —
// a guest may choose once the operator opens it to guests, which the blanket write gate
// would refuse — so its handlers make the read decision requireReadRole makes, then their
// own (routes/showRoutes.js, show/showRemote.js). Every phone in the room polls it once
// a second, hence the read cap: 1 Hz for ten minutes is 600.
registerShowRoutes(router, {
  dataDir: config.directories.dataDir,
  readJson,
  writeJson,
  requireAuth: () => config.requireAuth,
  normalizeSpaceId,
  loadSpaceMeta,
  findProjectById: (id) => findProjectById(SPACES_DIR, id),
  findProjectBySlug,
  canSeeProject,
  canAccessSpace,
  hasRequiredAuthRole,
  isOwnerOrAdmin: (state, meta) => isSpaceOwnerOrAdminState(state, meta),
  hasLocalRuntime,
  lighting,
  readLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 1500, name: 'show page reads' }),
  writeLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 240, name: 'show page choices' }),
  log: (line) => logger.info(line)
})

// Shared with registerSpaceRoutes below (same instance, not just the same
// factory) so an inscription write and a normal /ops write to the same space
// serialize against each other instead of two independent lock maps letting
// them race (audit 2026-07-17). Created here, before either registration,
// since inscriptions must register ahead of the auth gate further down while
// spaceRoutes registers after it -- reordering either would change who needs
// auth for what.
const sharedSpaceOpsLock = createKeyedLock()
// Every scene write — POST /ops, whole-scene replaces, inscriptions — goes
// through this: the shared lock above plus the data folder's cross-process
// lock, and one write that a crash at any point leaves whole (sceneWrite.js).
const sceneWriter = createSceneWriter({
  getSpacePaths,
  commitSceneOps,
  readSceneVersion,
  inProcessLock: sharedSpaceOpsLock,
  log: logger
})

// Public, unauthenticated, append-only: space inscriptions (the br_id_ge
// portal write path). Registered before the gates like open-call submissions;
// per-space opt-in + sanitization live in the route itself.
// Public, unauthenticated, and registered before the /api gates: a crawler
// carries no session and must still get a card.
// A URL segment is not a space id. `br_id_ge` is the handle people share; the
// space's id is `br-id-ge`, and loadSpaceMeta is an exact selectById — so the
// og route resolved nothing for the one link this was built for and served the
// platform tile. Same resolver the /api/resolve middleware above uses: slug
// first, then the normalized id.
// The project an address opens, as a visitor may see it.
const resolvePublicProject = async (spaceId, projectSegment) => {
  // Same slug-then-id resolution the /api/resolve/:spaceSegment/:projectSegment
  // route above uses for a project — a link a crawler follows and a link the
  // client resolves are the same address, and must find the same project.
  // Draft and archived work never reach a visitor (RootApp.jsx's
  // SlugProjectRoute comment, SpaceContentsPage's own listing) — a crawler is
  // exactly such a visitor, so only a 'live' project previews as itself.
  const project = (await findProjectBySlug(spaceId, projectSegment)) ||
    (await loadProjectMeta(SPACES_DIR, spaceId, normalizeProjectId(projectSegment) || projectSegment))
  if (!project || project.spaceId !== spaceId || project.state !== 'live' || project.deletedAt) return null
  // A crawler is never a member: a private project previews as nothing,
  // and the card falls back to the space's own.
  if (project.visibility === 'private') return null
  return project
}
const readOwnLoading = createLoadingReader({
  stat: (spaceId, projectId) => fs.promises.stat(getProjectPaths(SPACES_DIR, spaceId, projectId).documentPath),
  read: (spaceId, projectId) => readProjectDocument(SPACES_DIR, spaceId, projectId),
})
const { renderPage } = registerOgRoutes(router, {
  loadWikiArticles,
  loadSpaceMeta: async (segment) =>
    (await findSpaceBySlug(segment)) || (await loadSpaceMeta(normalizeSpaceId(segment) || segment)),
  resolveProject: resolvePublicProject,
  // A code page's own loading picture (pageLoading.js), for the same visitor.
  loadLoading: async (spaceId, projectSegment) => {
    const project = await resolvePublicProject(spaceId, projectSegment)
    return project ? readOwnLoading(spaceId, project.projectId || project.id) : ''
  },
  siteOrigin: process.env.SITE_ORIGIN || '',
  // A space on its own domain: the crawler card for yokozo.xyz/ is the card of
  // the space that domain shows, not the platform's.
  spaceIdForHost: domainStore.findActiveSpaceIdForHost,
  // The built shell the page route writes each address's head into. A `di`
  // install reads it from its own CLIENT_DIR; the hosted tiers fetch it from
  // the client container's nginx (SHELL_URL, docker-compose.yml). Neither set:
  // the page route answers 503 and nginx serves the static shell, as before.
  loadShell: createShellSource({
    readShell: config.directories.clientDir
      ? () => fs.promises.readFile(path.join(config.directories.clientDir, 'index.html'), 'utf8')
      : null,
    shellUrl: process.env.SHELL_URL || '',
  }),
})

// /sitemap.xml from the records themselves (audit G04): public spaces, and
// their live, non-private projects, with lastmod. nginx proxies the root
// /sitemap.xml here.
const sitemapHandler = registerSitemapRoutes(router, {
  listSpaces,
  listProjects: (spaceId) => listProjectsInSpace(SPACES_DIR, spaceId),
  siteOrigin: process.env.SITE_ORIGIN || '',
  // The build's own sitemap (wiki articles, network rooms): the records add to
  // it, they do not replace it.
  loadBuilt: createBuiltSitemapSource({
    readBuilt: config.directories.clientDir
      ? () => fs.promises.readFile(path.join(config.directories.clientDir, 'sitemap.xml'), 'utf8')
      : null,
    builtUrl: process.env.SITEMAP_BUILT_URL || '',
  }),
})

registerInscriptionRoutes(router, {
  applySceneOps,
  blankScene: BLANK_SCENE,
  broadcastLiveEvent,
  ensureSpaceScene,
  ensureSpaceWritable,
  getSpacePaths,
  inscriptionLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 12, name: 'inscriptions' }),
  loadSpaceMeta,
  maxOpHistory: MAX_OP_HISTORY,
  maxOpAgeMs: MAX_OP_AGE_MS,
  normalizeSpaceId,
  readJson,
  withSpaceOpsLock: sceneWriter.withSceneWriteLock,
  commitSceneWrite: sceneWriter.commitSceneWrite,
  // Shared with di.bo. Unset on both sides = the tunnel does not exist; unset
  // here alone = the mint 404s and no link is ever handed out, which is the
  // safe direction to fail in.
  tunnelSecret: process.env.TUNNEL_SHARED_SECRET || '',
  tunnelBotUsername: process.env.TUNNEL_BOT_USERNAME || 'diiii111bot'
})

// Editions: numbered digital copies, paid at MoonPay Commerce. The buyer
// has no account, so this half sits ahead of the gates below; the admin half is
// registered after them. No keys = the feature is off and answers so.
const moonpayKeys = loadMoonpayKeys(process.env, logger)
const editionService = createEditionService({
  dataDir: config.directories.dataDir,
  client: moonpayKeys
    ? createMoonpayClient({ keys: moonpayKeys, baseUrl: process.env.MOONPAY_COMMERCE_API_URL || MOONPAY_API_URL, perMinute: Number(process.env.EDITIONS_MOONPAY_PER_MINUTE) || undefined })
    : null,
  logger
})
logger.info(`[editions] ${editionService.on ? 'on' : 'off: no MoonPay Commerce keys'}`)
registerEditionRoutes(router, {
  service: editionService,
  siteOrigin: process.env.SITE_ORIGIN || '',
  // One exhibition wifi is one address: thirty buyers in ten minutes. An unpaid order holds no copy.
  orderLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 30, name: 'orders', message: 'Too many orders from here, try again in some minutes.' }),
  // A receipt page asks every 4 s: 150 in ten minutes, for several buyers behind one address.
  statusLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 1200, name: 'order checks' }),
  fileLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 40, name: 'downloads' }),
  logger
})

router.use('/api', requireReadRole('viewer'))
router.use('/api', requireWriteRole('editor'))
// Must run after the two lines above (role/scope already enforced by the
// time this sees the request) and before every route registration below —
// see approvalGate.js for why this can only ever be a net, not enforcement.
// Mounted WITHOUT a path prefix on purpose: `router.use('/api', …)` would
// make Express strip `/api` off req.path inside the net, so the registry's
// `^/api/…` patterns could never match and the net would be inert. Mounted
// bare, req.path is the router-relative path (`/api/users/42`) under every
// mount target (/, /serverXR). Regression: approvalGate.test.js.
router.use(createGatedRequestNet(GATED_ROUTES))

// ── the catalogue: what this server can do, for an agent ──
// docs/architecture/SPEC_agent_door.md. The MCP reads this at start, so it
// always describes the server it is talking to. A caller sees the entries its
// role can reach and the agent door is open for; an admin can ask for all of
// them, with how the catalogue compares to the live router.
router.get('/api/catalogue', (req, res) => {
  const state = req.authState || {}
  const all = req.query.all === '1'
  if (all && !hasRequiredAuthRole(state.role, 'admin') && config.requireAuth) {
    return sendRoleError(res, 403, 'admin', state.role)
  }
  const role = config.requireAuth ? state.role : 'admin'
  const keep = (entry) => all || (entry.agent && hasRequiredAuthRole(role, entry.role))
  const body = { ...catalogue.openapi({ keep, version: releaseInfo?.version || '0.0.0' }) }
  if (all) body['x-di-coverage'] = catalogue.compare(listRoutes(app))
  res.set('Cache-Control', 'no-store').json(body)
})

const resolveProjectContext = async (projectId) => {
  const normalized = normalizeProjectId(projectId)
  if (!normalized) {
    return null
  }
  return findProjectById(SPACES_DIR, normalized)
}

// Registered after the requireReadRole/requireWriteRole gates above (line
// ~1211-1212), so the req.requiredSpaceId set by the /api/resolve/... router.use
// block further up has already been enforced by the time this handler runs —
// a private space's slug/id 404s the same as a nonexistent one, never
// distinguishing "exists but private" from "doesn't exist" (avoids leaking
// existence). docs/architecture/SPEC_space_urls_and_portability.md.
router.get('/api/resolve/:spaceSegment/:projectSegment', async (req, res, next) => {
  try {
    const spaceSegment = req.params.spaceSegment
    const projectSegment = req.params.projectSegment
    const space = (await findSpaceBySlug(spaceSegment)) || (await loadSpaceMeta(normalizeSpaceId(spaceSegment) || spaceSegment))
    if (!space) return res.status(404).json({ error: 'Not found.' })
    const project = (await findProjectBySlug(space.id, projectSegment)) ||
      (await loadProjectMeta(SPACES_DIR, space.id, normalizeProjectId(projectSegment) || projectSegment))
    if (!project || project.spaceId !== space.id) {
      // Not here — but was it moved FROM here? scripts/project-move.mjs
      // (2026-09-18) writes one project_moves row per move; a project id is
      // global and keeps its own /api/projects/:id and /{space}/p/:id links
      // working on its own, but this bare vanity form (/{space}/{slugOrId})
      // is the one place that explicitly checks "still in this space" and
      // used to just 404 once a project left. One extra lookup turns that
      // into a pointer instead of a dead link — see CONTRIBUTING.md, "Moving one project".
      const moved = findProjectMove(space.id, projectSegment)
      if (moved) {
        // A pointer names the project's id and new space — for a private
        // project that is exactly what a visitor must not learn.
        const target = await findProjectById(SPACES_DIR, moved.projectId)
        if (!target || canSeeProject(req.authState, target.meta, { requireAuth: config.requireAuth })) {
          return res.json({ movedTo: { spaceId: moved.toSpace, projectId: moved.projectId } })
        }
      }
      return res.status(404).json({ error: 'Not found.' })
    }
    if (!canSeeProject(req.authState, project, { requireAuth: config.requireAuth })) {
      return res.status(404).json({ error: 'Not found.' })
    }
    res.json({ space, project })
  } catch (error) {
    next(error)
  }
})

// The bare space address, /{space}. Answers { movedTo } when the space has no
// front door and its last one left it in a recorded move (projectMove.js
// writes forwards_space_root; db.js clears it the moment the space gets a new
// front door) — the same pointer, and the same client-side replace,
// /api/resolve/:spaceSegment/:projectSegment gives an old project link.
// Anything else is a 404 and the client opens the space as it always did.
// Gated like its sibling: requiredSpaceId is set by the router.use above, so a
// private space answers nothing to someone who cannot read it. The pointer is
// only given when the caller could open where it leads — the project (private
// work, drafts, archived work stay with members) AND its space.
router.get('/api/resolve/:spaceSegment', async (req, res, next) => {
  try {
    const spaceSegment = req.params.spaceSegment
    const space = (await findSpaceBySlug(spaceSegment)) || (await loadSpaceMeta(normalizeSpaceId(spaceSegment) || spaceSegment))
    if (!space) return res.status(404).json({ error: 'Not found.' })
    if (space.publishedProjectId) return res.json({ movedTo: null })
    const moved = findSpaceRootMove(space.id)
    if (!moved) return res.json({ movedTo: null })
    const target = await findProjectById(SPACES_DIR, moved.projectId)
    const targetSpace = target ? await loadSpaceMeta(target.spaceId) : null
    if (!target || !targetSpace) return res.json({ movedTo: null })
    const options = { requireAuth: config.requireAuth }
    const member = isSpaceMember(req.authState, target.spaceId, options)
    const canOpenSpace = !config.requireAuth || Boolean(targetSpace.isPublic) || member
    const canOpenProject = canSeeProject(req.authState, target.meta, options)
      && (member || target.meta.state === 'live')
    if (!canOpenSpace || !canOpenProject) return res.json({ movedTo: null })
    // Where it is NOW, not where the move put it: a project that moved on
    // again is still reached by its id in its current space.
    res.json({ movedTo: { spaceId: target.spaceId, projectId: target.projectId } })
  } catch (error) {
    next(error)
  }
})

registerStatusRoutes(router, {
  recentEvents,
  releaseInfo,
  startedAt
})

registerWorkStatusRoutes(router, {})
registerAgentRunRoutes(router, {})

registerIntegrationRoutes(router)
registerAiConnectionRoutes(router)

// The wifi door: drafts, preview, send to channels (docs/ai/publishing.md).
registerShareRoutes(router, {
  requireAdminAlways,
  service: createShareService({
    config: config.share,
    readAsset: async (spaceId, assetId) => {
      if (!isValidAssetId(assetId)) return null
      const { assetsDir } = getSpacePaths(spaceId)
      const meta = await fs.promises.readFile(path.join(assetsDir, `${assetId}.json`), 'utf8').then(JSON.parse).catch(() => null)
      const buffer = await fs.promises.readFile(path.join(assetsDir, assetId)).catch(() => null)
      return buffer ? { buffer, mime: meta?.mimeType, name: meta?.filename || meta?.name || assetId } : null
    }
  })
})

registerAgentBoardRoutes(router)

const monitorRoutes = registerMonitorRoutes(router, {
  deployEnv: () => releaseInfo.deployEnv,
  prList: createMonitorPrList({ getInstallation: (owner, repo) => githubApp.getInstallationForRepo(owner, repo) }),
  hub: createMonitorHub({
    store: createMonitorStore(),
    asks: createMonitorAskStore({ getDb }),
    releaseInfo: () => releaseInfo,
    provenFile: path.join(config.directories.dataDir, 'monitor-proven.json'),
    listSpaces
  })
})

registerAiChatRoutes(router)

registerAppVisitorRoutes(router, {
  requireAdminAlways,
  guestBook,
  isEnabled: () => !isLocalInstall()
})

registerEstateRoutes(router, {
  requireAdminAlways,
  estateMapPath: config.directories.estateMapPath
})

registerEditionAdminRoutes(router, {
  service: editionService,
  logger,
  requireAdminAlways,
  resolveProjectContext,
  getProjectPaths,
  spacesDir: SPACES_DIR
})

registerOpenCallRoutes(router, {
  requireAdminAlways,
  listApplications: openCallStore.listApplications,
  listCalls: openCallStore.listCalls,
  updateApplication: openCallStore.updateApplication,
  deleteApplication: openCallStore.deleteApplication,
  getApplication: openCallStore.getApplication
})

registerOrderRoutes(router, {
  requireAuth: () => config.requireAuth,
  loadSpaceMeta,
  isOpenSpace,
  rightsOf: createOrderRights({
    findUserById,
    // The server's own admins have no account: its admin tokens (and a session
    // made from one), and the owner at the machine (getPublicAuthState).
    isServerAdmin: (subject) => subject === 'local-owner' ||
      config.auth.identities.some((identity) => identity.subject === subject && identity.role === 'admin')
  })
})

registerUserRoutes(router, {
  requireAdminAlways,
  listUsers,
  findUserById,
  setUserSpaces: setUserSpacesNow,
  setUserUnrestricted,
  setUserRole,
  approvalGate
})

// Throttle asset uploads only (POST); asset reads on the same path stay free.
router.use('/api/spaces/:spaceId/assets', (req, res, next) =>
  req.method === 'POST' ? uploadLimiter(req, res, next) : next())
// A save in the Files view stores bytes too (routes/fileRoutes.js): the same throttle.
router.use('/api/spaces/:spaceId/files/save', uploadLimiter)

// The LIST of a space's uploads is for the people who work in it — its owner,
// an admin, or an editor whose scope reaches the space. A visitor of a public
// space still fetches every file a project points at by its id
// (/assets/:assetId); they just cannot list all of them, unused ones included
// (public check 2026-11-29: 104 uploads of 4 spaces listed to anyone).
router.get('/api/spaces/:spaceId/assets', async (req, res, next) => {
  try {
    if (await mayListSpaceAssets(req)) return next()
    const state = req.authState || {}
    return res.status(state.authenticated ? 403 : 401).json({ error: 'Only the people who work in this space can list its files.' })
  } catch (error) { return next(error) }
})

// The file record names every file of the space, like the list above: the
// same people, the same answer (routes/fileRoutes.js).
router.get('/api/spaces/:spaceId/files', async (req, res, next) => {
  try {
    if (await mayListSpaceAssets(req)) return next()
    const state = req.authState || {}
    return res.status(state.authenticated ? 403 : 401).json({ error: 'Only the people who work in this space can list its files.' })
  } catch (error) { return next(error) }
})

// A space on its own domain — docs/architecture/SPEC_space_own_domain.md.
// The service is built once and shared with the sweep at startup.
const domainProvider = chooseDomainProvider(config.customDomains)
if (domainProvider.problem) logger.warn(`[domains] ${domainProvider.problem}; domains are saved but nothing switches them on`)
else if (domainProvider.name) logger.info(`[domains] ${domainProvider.name} switches custom domains on`)
const customDomains = createDomainService({
  cloudflare: domainProvider.name === 'cloudflare' ? createCloudflareSaas(config.customDomains.cloudflare) : null,
  dns: domainProvider.name === 'caddy'
    ? createDnsCheck({ target: config.customDomains.caddy.publicTarget, ips: config.customDomains.caddy.publicIps })
    : null,
  // The CNAME target is ours too: a space must not claim domains.diiii.xyz.
  platformSuffixes: [
    ...config.customDomains.platformSuffixes,
    config.customDomains.cloudflare.cnameTarget,
    config.customDomains.caddy.publicTarget
  ].filter(Boolean),
  maxDomains: config.customDomains.max,
  maxPerSpace: config.customDomains.maxPerSpace,
  pendingTtlMs: config.customDomains.pendingTtlMs,
  logger
})
registerDomainRoutes(router, {
  domains: customDomains,
  findActiveSpaceIdForHost: domainStore.findActiveSpaceIdForHost,
  loadSpaceMeta,
  normalizeSpaceId,
  requireSpaceOwnerOrAdminWrite,
  platformOrigin: config.customDomains.platformOrigin,
  config
})

const { replaceSceneAndBroadcast, restoreSnapshotAndBroadcast } = registerSpaceRoutes(router, {
  // Lazy: contentProposals is built further down this file.
  proposals: { precheck: (req) => proposalAccessRefusal(req), submit: (req, job) => submitProposalFile(req, job) },
  findPrimaryHostForSpace: domainStore.findPrimaryActiveHostForSpace,
  mapPrimaryHosts: domainStore.mapPrimaryActiveHosts,
  applySceneOps,
  blankScene: BLANK_SCENE,
  broadcastLiveEvent,
  broadcastProjectLiveEvent,
  buildMeta,
  collectSceneAssetRefs,
  config,
  countSpacesOwnedBy,
  withSpaceOpsLock: sceneWriter.withSceneWriteLock,
  commitSceneWrite: sceneWriter.commitSceneWrite,
  spaceLimit: config.freeSpaceLimit,
  grantSpaceToSessionUser,
  deleteSpace,
  trashSpace,
  protectedReason,
  spaceTrashTtlMs: SPACE_TRASH_TTL_MS,
  restoreSpace,
  listTrashedSpaces,
  loadTrashedSpaceMeta,
  spaceFootprint,
  purgeTrashedSpace,
  isSpaceOwnerOrAdminState,
  requireTrashedSpaceOwnerOrAdminWrite,
  ensureSpaceScene,
  ensureSpaceWritable,
  findProjectById,
  findSpaceBySlug,
  findUserById,
  getLiveBucket,
  getPublicAuthState,
  isAllowedUpload,
  getSandboxStats,
  getSpacePaths,
  hydrateSceneAssetManifest,
  canAccessSpace,
  isAuthScopeAllowedForSpace,
  isReservedSpaceSlug,
  isValidAssetId,
  loadSpaceMeta,
  listSpaces,
  listProjectsInSpace,
  countProjectsBySpace,
  listTrashedProjects,
  restoreProject,
  reorderProjects,
  setProjectShelf,
  setProjectState,
  TRASH_TTL_MS,
  listCollections,
  getCollection,
  createCollection,
  renameCollection,
  reorderCollections,
  deleteCollection,
  countProjectsIn,
  maxOpHistory: MAX_OP_HISTORY,
  maxOpAgeMs: MAX_OP_AGE_MS,
  normalizeIncomingOps,
  normalizeProjectId,
  normalizeSpaceId,
  normalizeSpaceSlug,
  readProjectDocument,
  requireAdminWrite,
  requireSpaceOwnerOrAdminWrite,
  readJson,
  readLatestSpaceSnapshot,
  readSpaceSnapshot,
  listSpaceSnapshots,
  spaceHistory,
  stampImportedOpsActor,
  readOpsHistory,
  readOpsHistorySince,
  removeAssetThumbnails,
  restoreSpaceProjectDocuments,
  saveSpaceMeta,
  serveAsset,
  setUserSpaces: setUserSpacesNow,
  spacesDir: SPACES_DIR,
  spaceExists,
  upsertSpaceMeta,
  upload,
  bundleUpload,
  writeJson,
  approvalGate
})

// The Files view's record of which stored bytes each file name is, newest first
// (routes/fileRoutes.js, fileRecord.js). Saves never overwrite: they add.
registerFileRoutes(router, {
  ensureSpaceWritable,
  getSpacePaths,
  isValidAssetId,
  normalizeSpaceId,
  readJson,
  upload,
  writeJson,
  upsertSpaceMeta
})

// di Create (/{space}/create, createRoutes.js): a member who may edit the space
// makes things with open models on a rented GPU. Off (GET says so, POST 503)
// until DI_CREATE_MODAL_URL/KEY/SECRET are set; the key never leaves this server.
const createConfig = readCreateConfig(process.env)
registerCreateRoutes(router, {
  config: createConfig,
  store: createCreateStore({ getDb, defaultMax: createConfig.dailyMax }),
  requireAuth: () => config.requireAuth,
  getAuthState: (req) => req.authState || getPublicAuthState(req),
  hasRequiredAuthRole,
  canAccessSpace,
  normalizeSpaceId,
  loadSpaceMeta,
  ensureSpaceWritable,
  getSpacePaths,
  upsertSpaceMeta,
  writeJson,
  isValidAssetId,
  maxAnswerBytes: config.maxUploadBytes,
  log: logger
})

// Browser tabs on two machines that share a space (serverXR/src/machines):
// who is here, on which di.iiii, and the signalling messages between them. A
// tab can only reach its own server, so the servers relay — the follower
// reaching the host with the follow's own sync key. Editor on the space, GET
// included; a sync key for the space is exactly that.
const machineHub = createMachineHub()
const thisMachine = () => getMachine(config.directories.dataDir)
registerMachineRoutes(router, {
  hub: machineHub,
  // An installed di.iiii lists its own hardware (SPEC_machine_share.md); a hosted tier does not.
  machineThings: hasLocalRuntime() ? createMachineThings() : null,
  machine: thisMachine,
  requireAuth: () => config.requireAuth,
  getAuthState: (req) => req.authState || getPublicAuthState(req),
  hasRequiredAuthRole,
  canAccessSpace,
  normalizeSpaceId,
  spaceExists
})

// The sync light and the join form (serverXR/src/routes/followRoutes.js). A
// space's owner or an admin when auth is on; the person at the machine when it
// is off (everyone is the "admin" sentinel there, and these routes name other
// machines). The follower is started by the 2 s watch on follows.json, or at
// once through `followsChanged`, which the listen block fills in.
let followsChanged = () => {}
const serverFacts = { tlsName: null }
registerFollowManagement(router, {
  requireAuth: () => config.requireAuth,
  atTheMachine: (req) => isLoopbackRequest(req) || isOwnerAtTheMachine(req),
  isOwnerOrAdmin: (state, meta) => isSpaceOwnerOrAdminState(state, meta),
  isAdmin: (state) => state?.role === 'admin',
  loadSpaceMeta,
  machine: thisMachine,
  hub: machineHub,
  followStates,
  linkStates: machineLinkStates,
  readFollows: readFollowsFile,
  addFollow: addFollowFile,
  removeFollow: removeFollowFile,
  dataDir: () => config.directories.dataDir,
  reach: () => {
    const { lan, addresses } = describeListenNow()
    const urls = serverFacts.tlsName
      ? [`https://${serverFacts.tlsName}${PORT === 443 ? '' : `:${PORT}`}`]
      : addresses.map((address) => `http://${address}:${PORT}`)
    return { lan, urls }
  },
  spaceExistsHere: async (spaceId) => Boolean(normalizeSpaceId(spaceId)) && spaceExists(normalizeSpaceId(spaceId)),
  ensureSpace: async (spaceId, label) => {
    const id = normalizeSpaceId(spaceId)
    if (!id) throw new Error('not a space id')
    if (await spaceExists(id)) return
    await ensureSpaceScene(id)
    await upsertSpaceMeta(id, { label: label || id, allowEdits: true })
  },
  followsChanged: () => followsChanged(),
  issueLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 20, name: 'join codes' }),
  joinLimiter: createRateLimiter({ windowMs: 10 * 60_000, max: 30, name: 'join attempts' })
})

// Space sync keys — mint/list/revoke. Management is restricted to the space
// OWNER (via session) or an ADMIN; editor/viewer/sync-key identities are
// rejected so a leaked sync key can never mint more keys (no escalation).
const requireSpaceOwnerOrAdmin = async (req, res) => {
  const raw = req.params.spaceId
  const spaceId = normalizeSpaceId(raw) || raw
  const meta = await loadSpaceMeta(spaceId)
  if (!meta) { res.status(404).json({ error: 'Space not found.' }); return null }
  const state = req.authState || {}
  if (!isSpaceOwnerOrAdminState(state, meta)) {
    res.status(403).json({ error: 'Only the space owner can manage sharing for this space.' })
    return null
  }
  return { spaceId, meta, state }
}

// A manage key (SPEC_space_sync_keys.md §13.4) is minted only by a person:
// a signed-in session of the space's owner or an admin (the owner at the
// machine counts — localOwner.js), or a server with auth off, where every
// request is already admin. Never by a bearer token — the static admin token
// and every sync key included: a token never makes a stronger token (T3, T10).
// A "person" here is an account that signed in (OAuth or password — a users
// row) or the owner at the machine. A session made from an API token is marked
// `via: 'token'` and refused; one made before that mark existed has no users
// row (its subject is the token's configured subject), so it is refused too
// (review H1).
const mayMintManageKey = (state) => {
  if (!config.requireAuth) return true
  if (!state?.authenticated) return false
  if (state.type === 'disabled') return true
  if (state.type !== 'session' || isGuestSubject(state.subject)) return false
  // The owner at the machine (localOwner.js): no cookie at all, so nothing to forge or carry.
  if (state.subject === 'local-owner' && !state.session) return true
  // A cookie must say a person signed in (review R2-B: a positive stamp, not
  // the absence of a token mark), the cookie key must be its own secret
  // (R2-C), and the account must exist.
  if (state.session?.via !== 'signin') return false
  if (!config.auth.sessionSecretSeparate) return false
  try { return Boolean(findUserById(state.subject)) } catch { return false }
}

router.post('/api/spaces/:spaceId/sync-keys', syncKeyMintLimiter, async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    const label = String(req.body?.label || 'github-actions').slice(0, 80)
    const manage = req.body?.manage === true
    // An edit key lives a year, a manage key 90 days (owner, 2026-10-07).
    const ttlMs = manage ? SYNC_KEY_TTL_MS.manage : SYNC_KEY_TTL_MS.edit
    // A manage key belongs to the SPACE's owner, whoever minted it (an admin
    // may): a move between two spaces needs both keys to belong to the one
    // owner of both (review C1). A space with no owner gives a key that can
    // never move anything — fail closed.
    const ownerUserId = manage
      ? (ctx.meta.ownerUserId || null)
      : (ctx.state.type === 'session' ? ctx.state.subject : (ctx.meta.ownerUserId || null))
    if (manage && !mayMintManageKey(ctx.state) && config.requireAuth && !config.auth.sessionSecretSeparate && ctx.state.subject !== 'local-owner') {
      return res.status(403).json({
        error: 'This server signs its session cookies with an API token (AUTH_SESSION_SECRET is not set apart), so a session cannot prove a person signed in. Set AUTH_SESSION_SECRET, or mint the manage key at the machine.',
        code: 'manage_needs_session_secret'
      })
    }
    if (manage && !mayMintManageKey(ctx.state)) {
      return res.status(403).json({
        error: "A manage key is minted from a signed-in session of the space's owner (or an admin), never with a token.",
        code: 'manage_needs_session'
      })
    }
    const { token, key } = mintSyncKey({ spaceId: ctx.spaceId, ownerUserId, label, ttlMs, scope: manage ? 'manage' : 'edit' })
    res.status(201).json({
      ok: true,
      token,
      key,
      note: 'Copy this token now — it is shown only once. Add it as the DI_SPACE_TOKEN secret in your GitHub repo.'
    })
  } catch (error) { next(error) }
})

router.get('/api/spaces/:spaceId/sync-keys', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    res.json({ keys: listSyncKeys(ctx.spaceId) })
  } catch (error) { next(error) }
})

router.delete('/api/spaces/:spaceId/sync-keys/:id', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    if (!revokeSyncKey(ctx.spaceId, req.params.id)) {
      return res.status(404).json({ error: 'Key not found.' })
    }
    res.json({ ok: true, revoked: req.params.id })
  } catch (error) { next(error) }
})

// What the keys of this space did to its projects (SPEC_space_sync_keys.md
// §13.6): every manage action, done or refused, and every restore. The owner's
// view, like the key list. `?key=<id>` narrows it to one key.
router.get('/api/spaces/:spaceId/sync-keys/actions', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    const keyId = typeof req.query.key === 'string' && req.query.key ? req.query.key : null
    res.json({ actions: syncKeyActions.listActions(ctx.spaceId, { keyId, limit: req.query.limit }), limits: syncKeyActions.LIMITS })
  } catch (error) { next(error) }
})

// Undo everything one key did, in one action (§13.7): revoke it first, then
// restore what it trashed, make public again what it made private, and move
// back what it moved out of this space — each only while it is still where the
// key left it. A person's action, so session-only like minting a manage key.
router.post('/api/spaces/:spaceId/sync-keys/:id/undo', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    if (!mayMintManageKey(ctx.state)) {
      return res.status(403).json({ error: "Undoing a key is done from a signed-in session of the space's owner (or an admin).", code: 'undo_needs_session' })
    }
    const key = getSyncKey(ctx.spaceId, req.params.id)
    if (!key) return res.status(404).json({ error: 'Key not found.' })
    const revoked = revokeSyncKey(ctx.spaceId, key.id)
    const by = { keyId: key.id, keyLabel: key.label, spaceId: ctx.spaceId }
    if (revoked) syncKeyActions.recordAction({ ...by, action: 'undo-revoke', outcome: 'done' })
    const report = { revoked, restored: [], madePublic: [], movedBack: [], notUndone: [] }
    const done = syncKeyActions.doneByKey(key.id)
    // The last thing the key did to each project is the one to undo.
    const last = new Map()
    for (const row of done) if (row.projectId && ['trash', 'private', 'move'].includes(row.action)) last.set(`${row.action === 'move' ? 'move' : row.action}|${row.projectId}`, row)
    // What the project's row says NOW, including when its visibility last
    // changed and when it was last trashed — read straight from the database,
    // never from the public meta.
    const rowNow = (id) => getDb().prepare('SELECT id, space_id, visibility, visibility_at, deleted_at FROM projects WHERE id = ?').get(id) || null
    const touched = new Set()
    for (const row of last.values()) {
      const id = row.projectId
      try {
        const now = rowNow(id)
        if (row.action === 'trash' && row.spaceId === ctx.spaceId) {
          // Only while it is still in the trash where the key put it, and not
          // trashed again since by someone else (review M1, the restore half).
          if (!now || now.space_id !== ctx.spaceId || !now.deleted_at) { report.notUndone.push({ projectId: id, action: 'trash', why: 'no longer in this space\'s trash' }); continue }
          if (now.deleted_at > row.at) { report.notUndone.push({ projectId: id, action: 'trash', why: 'trashed again since — left in the trash' }); continue }
          await restoreProject(id)
          report.restored.push(id)
          touched.add(ctx.spaceId)
          syncKeyActions.recordAction({ ...by, action: 'undo-restore', projectId: id })
        } else if (row.action === 'private' && row.spaceId === ctx.spaceId) {
          // Never more public than the owner's own latest choice (review M1):
          // only while it is private, here, and nobody changed who sees it
          // after the key did.
          if (!now || now.deleted_at || now.space_id !== ctx.spaceId || now.visibility !== 'private') { report.notUndone.push({ projectId: id, action: 'private', why: 'no longer private here' }); continue }
          if ((now.visibility_at || 0) !== row.at) { report.notUndone.push({ projectId: id, action: 'private', why: 'who sees it was changed after the key — left as it is' }); continue }
          await setProjectVisibility(id, 'public')
          report.madePublic.push(id)
          touched.add(ctx.spaceId)
          syncKeyActions.recordAction({ ...by, action: 'undo-public', projectId: id })
        } else if (row.action === 'move' && row.toSpaceId) {
          // A move the key made out of this space (it was the bearer), or into
          // it (it was the second key): back to where it came from, while it
          // is still where the key put it. Both spaces have one owner (C1).
          if (row.spaceId !== ctx.spaceId && row.toSpaceId !== ctx.spaceId) continue
          if (!now || now.deleted_at || now.space_id !== row.toSpaceId) { report.notUndone.push({ projectId: id, action: 'move', why: `no longer in ${row.toSpaceId}` }); continue }
          const [fromMeta, toMeta] = await Promise.all([loadSpaceMeta(row.spaceId), loadSpaceMeta(row.toSpaceId)])
          if (!isSpaceOwnerOrAdminState(ctx.state, fromMeta) || !isSpaceOwnerOrAdminState(ctx.state, toMeta)) { report.notUndone.push({ projectId: id, action: 'move', why: `you do not own both ${row.spaceId} and ${row.toSpaceId}` }); continue }
          await moveProjectBetweenSpaces({ db: getDb(), spacesDir: SPACES_DIR, projectId: id, toSpaceId: row.spaceId })
          report.movedBack.push(id)
          touched.add(row.spaceId).add(row.toSpaceId)
          syncKeyActions.recordAction({ ...by, action: 'undo-move', projectId: id, toSpaceId: row.spaceId })
        }
      } catch (error) {
        report.notUndone.push({ projectId: id, action: row.action, why: error?.message || String(error) })
      }
    }
    for (const spaceId of touched) {
      try { require('./follow').nudgeFollow(spaceId) } catch { /* no follows here */ }
      try { require('./follow/waiters').noteChange(spaceId) } catch { /* nobody waiting */ }
    }
    res.json({ ok: true, key: { ...key, revoked: true }, ...report })
  } catch (error) { next(error) }
})

// A sync key asking what it is: its id, space, label and scope — never the
// secret. `di follow` reads it to know whether its trash, privacy and moves
// may reach the host (SPEC_follow.md, "With a manage key"). Anything that is
// not a sync key gets 404, the answer an older host gives too.
router.get('/api/sync-keys/self', (req, res) => {
  const state = req.authState || {}
  if (!state.authenticated || state.type !== 'sync-key' || !state.syncKey) {
    return res.status(404).json({ error: 'Not a sync key.' })
  }
  const { keyId, label, spaceId, scope, expiresAt } = state.syncKey
  // expiresAt: the follower warns 14 days before (owner, 2026-10-07).
  res.json({ key: { id: keyId, label, spaceId, scope, expiresAt: expiresAt || null }, limits: scope === 'manage' ? syncKeyActions.LIMITS : null })
})

// Space invites — owner-minted share links. Management mirrors sync keys
// (owner-or-admin only); redeeming grants scope membership to the space, so
// the redeemer's own role still governs what they can do inside it.
router.post('/api/spaces/:spaceId/invites', inviteMintLimiter, async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    const label = String(req.body?.label || 'invite').slice(0, 80)
    const createdByUserId = ctx.state.type === 'session' ? ctx.state.subject : (ctx.meta.ownerUserId || null)
    const { token, invite } = mintInvite({ spaceId: ctx.spaceId, createdByUserId, label })
    res.status(201).json({
      ok: true,
      token,
      invite,
      note: 'Copy this invite now — it is shown only once.'
    })
  } catch (error) { next(error) }
})

router.get('/api/spaces/:spaceId/invites', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    res.json({ invites: listInvites(ctx.spaceId) })
  } catch (error) { next(error) }
})

router.delete('/api/spaces/:spaceId/invites/:id', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    if (!revokeInvite(ctx.spaceId, req.params.id)) {
      return res.status(404).json({ error: 'Invite not found.' })
    }
    res.json({ ok: true, revoked: req.params.id })
  } catch (error) { next(error) }
})

// Redeem an invite: append the space to the caller's scope. Works for both
// registered sessions (persisted to users.spaces + cookie re-mint) and guest
// sessions (cookie-only re-mint — the 30-day guest cookie carries the grant;
// sign-in later persists it via the normal keep-the-room path). Invalid,
// expired, and revoked tokens are indistinguishable, and the response never
// leaks space internals beyond id/label/visibility.
router.post('/api/invites/redeem', inviteRedeemLimiter, async (req, res, next) => {
  try {
    const state = req.authState || {}
    if (config.requireAuth && !state.authenticated) {
      return res.status(401).json({ error: 'A session is required to redeem an invite.' })
    }
    const resolved = resolveInvite(String(req.body?.token || ''))
    if (!resolved) return res.status(404).json({ error: 'Invite is invalid or has expired.' })
    const spaceId = resolved.spaceId
    const meta = await loadSpaceMeta(spaceId)
    if (!meta) return res.status(404).json({ error: 'Invite is invalid or has expired.' })
    const spacePublic = { id: meta.id, label: meta.label, isPublic: Boolean(meta.isPublic) }

    if (!config.requireAuth || canAccessSpace(state, spaceId)) {
      markInviteUsed(resolved.inviteId)
      return res.json({ ok: true, granted: false, space: spacePublic })
    }
    if (state.type !== 'session' && state.type !== 'guest') {
      return res.status(403).json({ error: 'Invites can only be redeemed by a browser session.' })
    }

    let dbUser = null
    if (!isGuestSubject(state.subject)) {
      try { dbUser = findUserById(state.subject) } catch { dbUser = null }
    }
    if (dbUser) {
      grantSpaceToSessionUser(req, res, state.subject, spaceId)
    } else {
      if (!config.auth.sessionSecret) {
        return res.status(503).json({ error: 'Sessions are unavailable.' })
      }
      const nextSpaces = [...(state.spaces || []), spaceId]
      const session = reissueSessionValue(state.session, {
        ttlMs: GUEST_SESSION_TTL_MS,
        session: {
          subject: state.subject,
          label: state.label,
          role: state.role,
          spaces: nextSpaces,
          isUnrestricted: false
        }
      })
      // Minted with GUEST_SESSION_TTL_MS above — the cookie has to say the
      // same, or the grant this invite just handed out expires with the
      // cookie long before the payload it is written into does.
      setAuthSessionCookie(res, session.value, GUEST_SESSION_TTL_MS)
    }
    markInviteUsed(resolved.inviteId)
    res.json({ ok: true, granted: true, space: spacePublic })
  } catch (error) { next(error) }
})

// GitHub App discovery for the no-code connect flow: signed-in users get the
// App's install URL and the repos the App can already reach, so linking a
// space is "install → pick from dropdown", never typed owner/repo.
const requireSignedInUser = (req, res) => {
  const state = req.authState || {}
  if (!config.requireAuth) return true
  // Anonymous guests carry the SAME signed session cookie as accounts and
  // resolve to type 'session' on every request after issuance — so a type-only
  // test is a no-op for them, and this route's "same audience that can see
  // linked spaces in admin" scoping leaked the App's whole repo list to any
  // visitor who had merely loaded a page. Identify by subject, as every other
  // guest check in the codebase does.
  const isGuest = state.type === 'guest' || isGuestSubject(state.subject)
  if (state.authenticated && !isGuest && (state.type === 'session' || state.role === 'admin')) return true
  res.status(403).json({ error: 'Sign in to manage GitHub sync.' })
  return false
}

router.get('/api/github/app', async (req, res) => {
  if (!requireSignedInUser(req, res)) return
  if (!githubApp.isConfigured()) return res.json({ configured: false })
  try {
    const info = await githubApp.appInfo()
    res.json({ configured: true, name: info.name, installUrl: `https://github.com/apps/${info.slug}/installations/new` })
  } catch (error) {
    res.json({ configured: true, name: null, installUrl: null, error: error.message })
  }
})

// Repos here are those the *App* was installed on (by any collaborator), not
// the caller's private GitHub account — visible to every signed-in user by
// design, same audience that can see linked spaces in admin.
let _repoCache = { at: 0, repos: null }
router.get('/api/github/repos', async (req, res, next) => {
  if (!requireSignedInUser(req, res)) return
  if (!githubApp.isConfigured()) return res.json({ configured: false, repos: [] })
  try {
    const fresh = req.query?.refresh === '1'
    if (!fresh && _repoCache.repos && Date.now() - _repoCache.at < 60_000) {
      return res.json({ configured: true, repos: _repoCache.repos, cached: true })
    }
    const repos = await githubApp.listAccessibleRepos()
    _repoCache = { at: Date.now(), repos }
    res.json({ configured: true, repos })
  } catch (error) { next(error) }
})

// GitHub link — connect a space to a repo (owner/admin only). On connect we
// resolve the App installation, store the binding, and run an initial sync.
router.post('/api/spaces/:spaceId/github-link', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    const { owner, repo, ref = null, projectId, entry = 'index.html' } = req.body || {}
    if (!owner || !repo || !projectId) return res.status(400).json({ error: 'owner, repo, projectId are required.' })
    // requireSpaceOwnerOrAdmin above proves the caller owns the space in the
    // URL — it says nothing about the projectId in the BODY. Without this
    // check any signed-in account could point their own space's link at a
    // stranger's project, and syncLinkedSpace (below) then writes that repo's
    // contents into it using the server's own credentials. Scope the lookup to
    // the space: loadProjectMeta selects on (id AND space_id), so a project
    // belonging to anyone else simply is not found.
    const linkedProject = await loadProjectMeta(SPACES_DIR, ctx.spaceId, normalizeProjectId(projectId) || projectId)
    if (!linkedProject) return res.status(404).json({ error: 'Project not found in this space.' })
    let installationId = null
    try { installationId = (await githubApp.getInstallationForRepo(owner, repo))?.installationId || null } catch {}
    const link = spaceLinkStore.upsertLink({ spaceId: ctx.spaceId, owner, repo, ref, projectId, entry, installationId })
    let initialSync = null
    try { initialSync = await syncLinkedSpace(link) } catch (e) { initialSync = { error: e.message } }
    res.status(201).json({ ok: true, link, initialSync })
  } catch (error) { next(error) }
})

router.get('/api/spaces/:spaceId/github-link', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    res.json({ link: spaceLinkStore.getLinkBySpace(ctx.spaceId) })
  } catch (error) { next(error) }
})

router.delete('/api/spaces/:spaceId/github-link', async (req, res, next) => {
  try {
    const ctx = await requireSpaceOwnerOrAdmin(req, res)
    if (!ctx) return
    res.json({ ok: true, removed: spaceLinkStore.removeLink(ctx.spaceId) })
  } catch (error) { next(error) }
})

// Same upload throttle as space assets — project asset uploads share the
// same disk/bandwidth cost and were missing this limiter entirely.
router.use('/api/projects/:projectId/assets', (req, res, next) =>
  req.method === 'POST' ? uploadLimiter(req, res, next) : next())

// Who may store a file WITHOUT the EXIF scrubber (the hash-pinned asset PUT —
// the reasoning lives at the route in routes/projectRoutes.js). Replication
// only: a per-space sync key, this server's own token, or an install with auth
// off. The internal token is matched on the header itself rather than on the
// resolved state, because on a `di up --guests` install a loopback request is
// already promoted to the local owner before any token is looked at.
const mayStoreVerbatim = (req) => {
  if (!config.requireAuth) return true
  if (req.authState?.authenticated && req.authState.type === 'sync-key') return true
  const internal = config.internalApiToken || ''
  if (!internal) return false
  const presented = Buffer.from(normalizeAuthToken(readAuthToken(req)))
  const expected = Buffer.from(internal)
  return presented.length === expected.length && crypto.timingSafeEqual(presented, expected)
}

registerProjectRoutes(router, {
  config,
  uploadsDir: UPLOADS_DIR,
  maxUploadBytes: config.maxUploadBytes,
  isAllowedUpload,
  mayStoreVerbatim,
  appendProjectOps,
  applyProjectOps,
  blankProjectDocument: BLANK_PROJECT_DOCUMENT,
  broadcastProjectLiveEvent,
  buildProjectAssetMeta,
  deleteProjectWithIndex: async (spaceId, projectId) => deleteProject(SPACES_DIR, spaceId, projectId),
  ensureProject,
  ensureSpaceWritable,
  findProjectBySlug,
  findAnyProjectById: async (id) => {
    const found = await findProjectByIdAny(SPACES_DIR, id)
    return found ? { spaceId: found.spaceId, trashed: Boolean(found.meta?.deletedAt) } : null
  },
  getProjectLiveBucket,
  getProjectPaths,
  isReservedProjectSlug,
  isValidAssetId: isValidProjectAssetId,
  listProjectsInSpace,
  listTrashedProjects,
  restoreProject,
  reorderProjects,
  setProjectShelf,
  setProjectState,
  setProjectVisibility,
  loadSpaceMeta,
  isSpaceOwnerOrAdminState,
  canManageProjectsState,
  keyMoveWidensAccess,
  visibilityStampOf: (projectId) => getDb().prepare('SELECT visibility_at FROM projects WHERE id = ?').get(projectId)?.visibility_at || null,
  syncKeyActions,
  moveProject: (args) => moveProjectBetweenSpaces({ db: getDb(), spacesDir: SPACES_DIR, ...args }),
  TRASH_TTL_MS,
  listCollections,
  getCollection,
  createCollection,
  renameCollection,
  reorderCollections,
  deleteCollection,
  countProjectsIn,
  maxOpHistory: MAX_OP_HISTORY,
  maxOpAgeMs: MAX_OP_AGE_MS,
  normalizeIncomingOps,
  normalizeProjectDocument,
  normalizeProjectId,
  normalizeProjectSlug,
  normalizeSpaceId,
  readJson,
  readProjectDocument,
  readProjectOps,
  readProjectOpsSince,
  resolveProjectContext,
  spacesDir: SPACES_DIR,
  spaceExists,
  upload,
  upsertProjectMeta,
  writeJson,
  writeProjectDocument,
  spaceHistory
})

// Making the hall out of what a phone collected — routes/placeRoutes.js.
// Registered on the API router so it inherits the auth and per-space scope gates
// above, and adds the LOCAL-RUNTIME one of its own: on a hosted tier it answers
// 404 the way /light does, and the phone says the copy is built on the studio
// machine. The footage still collects everywhere, which is the point.
registerPlaceRoutes(router, {
  spacesDir: SPACES_DIR,
  dataDir: config.directories.dataDir,
  spaceExists,
  normalizeSpaceId,
  resolveProjectContext,
  readProjectDocument,
  getProjectPaths,
  getSpaceBlobPaths,
  log: (line) => logger.info(line)
})

router.use('/api/sync/spaces/:spaceId', syncLimiter)

registerSyncRoutes(router, {
  config,
  getSpacePaths,
  readJson,
  normalizeSpaceId,
  ensureSpaceWritable,
  replaceSceneAndBroadcast,
  loadSpaceMeta,
  snapshotSpaceScene,
})

// ── proposals: a file for a space that already exists ────────────────────
// contentProposals.js. A .diiii for an existing space is read, summarized
// and either applied (owner, admin, the per-space trusted hook) or held as a
// `content.apply` approval the inner bot shows with Apply / Reject. Every
// apply takes a restore point first. The CLI door is
// `node scripts/space-bundle.mjs propose <file> --tier dev`.
const contentProposals = createContentProposals({
  config,
  dataDir: config.directories.dataDir,
  spacesDir: SPACES_DIR,
  approvalGate,
  spaceHistory,
  loadSpaceMeta,
  findProjectById: (projectId) => findProjectById(SPACES_DIR, projectId),
  findProjectByIdAny: (projectId) => findProjectByIdAny(SPACES_DIR, projectId),
  listProjectsInSpace: (spaceId) => listProjectsInSpace(SPACES_DIR, spaceId),
  getSpacePaths,
  restoreSpaceProjectDocuments,
  replaceSceneAndBroadcast,
  latestOpId: (kind, id) => {
    const row = kind === 'space'
      ? getDb().prepare('SELECT data FROM space_ops WHERE space_id = ? ORDER BY seq DESC LIMIT 1').get(id)
      : getDb().prepare('SELECT data FROM project_ops WHERE project_id = ? ORDER BY seq DESC LIMIT 1').get(id)
    try { return row ? JSON.parse(row.data)?.opId || null : null } catch { return null }
  },
  broadcastProjectLiveEvent,
  ensureSpaceWritable,
  maxOpHistory: MAX_OP_HISTORY,
  maxOpAgeMs: MAX_OP_AGE_MS,
  schemaVersion: SCHEMA_VERSION,
  onLightShowWritten: (spaceId) => lighting.adoptShowFile(spaceId),
  logger
})
contentProposals.register()

// A proposal names a person. Guests have no name the owner could answer.
// Shared by the one-POST route below and the parts route (a file too big for
// one request, routes/bundleParts.js), so both refuse the same way.
const proposalAccessRefusal = (req) => {
  const state = req.authState || getPublicAuthState(req)
  if (config.requireAuth && !state.isUnrestricted && (!state.authenticated || state.type === 'guest' || isGuestSubject(state.subject))) {
    return { status: 403, body: { error: 'Sign in with an account to send a file for this space.', code: 'auth_required' } }
  }
  return null
}

// The one place a proposal file on disk becomes a proposal (or a dry run, or a
// direct apply when the server says the sender is trusted). `fields` are the
// form fields of the one POST, or the ones the parts route kept at its start.
// Returns { status, body }; the caller removes `uploadPath`.
const submitProposalFile = async (req, { spaceId, uploadPath, fields = {} }) => {
  try {
    const refusal = proposalAccessRefusal(req)
    if (refusal) return refusal
    if (!uploadPath) return { status: 400, body: { error: 'No file was sent (field "bundle").' } }
    const flag = (value) => ['1', 'true', 'yes'].includes(String(value ?? '').toLowerCase())
    const outcome = await contentProposals.submit({
      spaceId: normalizeSpaceId(spaceId),
      uploadPath,
      authState: req.authState || getPublicAuthState(req),
      mode: fields.mode === 'propose' ? 'propose' : 'auto',
      from: fields.from || null,
      overwriteNewer: flag(fields.overwriteNewer),
      dryRun: flag(fields.dryRun),
      // The exact count of media items the file removes (absent = none
      // acknowledged; anything but a whole number never matches).
      acceptLoss: fields.acceptLoss === undefined || fields.acceptLoss === null || fields.acceptLoss === '' ? null : (/^\d+$/.test(String(fields.acceptLoss)) ? Number(fields.acceptLoss) : NaN),
      req
    })
    return { status: outcome.status === 'pending_approval' ? 202 : 200, body: outcome }
  } catch (error) {
    if ((error?.status && error.status < 500) || error?.status === 503) {
      return { status: error.status, body: { error: error.message, ...(error.code ? { code: error.code } : {}), ...(error.body || {}) } }
    }
    throw error
  }
}
router.post('/api/spaces/:spaceId/proposals', (req, res, next) => bundleUpload.single('bundle')(req, res, (error) => {
  if (!error) return next()
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'That file is larger than this di.iiii accepts.' })
  return res.status(400).json({ error: String(error.message || 'That file could not be read.') })
}), async (req, res, next) => {
  const uploaded = req.file?.path || null
  try {
    const { status, body } = await submitProposalFile(req, { spaceId: req.params.spaceId, uploadPath: uploaded, fields: req.body || {} })
    res.status(status).json(body)
  } catch (error) {
    next(error)
  } finally {
    if (uploaded) await fs.promises.rm(uploaded, { force: true }).catch(() => {})
  }
})

// Admin sweep for the hub's collapsed sandbox row: remove guest sandboxes the
// TTL has already expired — the same thing the 30-minute timer does, on demand.
approvalGate.registerExecutor('sandboxes.purge', async () => {
  const removed = await pruneStaleSandboxes()
  const archived = await archiveIdleAccountSandboxes()
  return { removed: removed.length, archived: archived.length }
})
router.post('/api/admin/sandboxes/purge', requireAdminAlways, async (req, res, next) => {
  try {
    const outcome = await approvalGate.gateOrApply({
      kind: 'sandboxes.purge',
      args: {},
      actorState: req.authState,
      summary: 'purge stale/idle sandboxes',
      req
    })
    if (outcome.pending) {
      return res.status(202).json({ status: 'pending_approval', approvalId: outcome.id, expiresAt: outcome.expiresAt })
    }
    res.json({ ok: true, ...outcome.result })
  } catch (error) {
    next(error)
  }
})

// What the idle sweep will reach in the next 14 days (and what it will do to
// each: trash, or skip and say why), plus what it already did — so a person
// sees a space coming due before it goes, not after.
const SWEEP_DUE_HORIZON_MS = 14 * 24 * 60 * 60 * 1000
router.get('/api/admin/sweep', requireAdminAlways, (req, res, next) => {
  try {
    const now = Date.now()
    res.json({
      now,
      horizonMs: SWEEP_DUE_HORIZON_MS,
      due: sweepPlan({ now, horizonMs: SWEEP_DUE_HORIZON_MS }),
      log: listSweepLog({ limit: 200 })
    })
  } catch (error) {
    next(error)
  }
})

registerConfigRoutes(router, {
  requireAdminAlways,
  configStore,
  // Repointing globalSpaceId moves the communal grant and ensures the new
  // open space exists.
  onConfigChanged: () => ensureOpenSpace(),
  approvalGate,
  requireAuth: config.requireAuth,
  listen: describeListenNow,
  machine: thisMachine
})

// The place address for devices without di (serverXR/src/guestAddress.js):
// the certificate this server actually serves, set once https is up below.
// null until then, and null for good on an install that serves plain http.
let servedCertificate = null
registerGuestAddressRoute(router, {
  getCertificate: () => servedCertificate,
  port: config.port,
  listen: describeListenNow,
  requireAuth: config.requireAuth
})

// The wifi door (serverXR/src/wifiDoor.js): `di wifi` and the Wifi button open the install
// to the wifi for guests, at runtime. Guests are forced by turning auth on while it is open — the
// person at the machine stays the owner (getPublicAuthState), a visitor never is.
// config.js reads the secrets whether or not auth is on, so they are there when `di up` made them.
const wifiDoorSlot = { door: null }
const wifiDoor = {
  open: (...args) => wifiDoorSlot.door.open(...args),
  close: (...args) => wifiDoorSlot.door.close(...args),
  status: () => (wifiDoorSlot.door ? wifiDoorSlot.door.status() : { open: false, name: null, address: null, port: null, since: null })
}
let requireAuthBeforeWifi = null
const setWifiGuests = (on) => {
  if (on) {
    if (!config.auth.sessionSecret) return false
    if (requireAuthBeforeWifi === null) requireAuthBeforeWifi = config.requireAuth
    config.requireAuth = true
    return true
  }
  if (requireAuthBeforeWifi !== null) config.requireAuth = requireAuthBeforeWifi
  requireAuthBeforeWifi = null
  return true
}
registerWifiDoorRoutes(router, { door: wifiDoor })

// The buttons the owner adds to the home page (serverXR/src/homeDoors.js). requireAuth is read per
// request: the wifi door above turns it on while it is open.
registerHomeDoorRoutes(router, {
  dataDir: config.directories.dataDir,
  logger,
  requiresAuth: () => config.requireAuth,
  requireAdminAlways,
  certificateNames: () => servedCertificate?.names || []
})

// /llms.txt and /ai/*.md, read from the public bundle (aiPublic.js). Last on
// the router so nothing above can be shadowed by its /ai catch-all.
registerAiPublicRoutes(router, { logger })

const mountTargets = new Set([config.mountPath])
if (!mountTargets.has('/serverXR')) {
  mountTargets.add('/serverXR')
}
mountTargets.forEach((targetPath) => {
  const normalizedTarget = targetPath || '/'
  app.use(normalizedTarget, router)
})

// ── the SPA, when this process is also the web server ──
// Only for a local `di` install (CLIENT_DIR set). In the deployed topology nginx
// serves dist/ and this block never runs, so the API's shape is unchanged.
//
// Order matters and is the whole trick: this sits AFTER the router mounts above,
// so /serverXR/api/* is already answered and can never fall through to index.html.
const CLIENT_DIR = config.directories.clientDir
if (CLIENT_DIR) {
  // Before express.static: a stale sitemap.xml left in an older build's dist/
  // must not shadow the one written from the records.
  app.get('/sitemap.xml', sitemapHandler)
  // The shell with this address's own head, and a 404 when nothing answers
  // to it (audit G01) — the same page route nginx uses on the hosted tiers.
  const servePage = (req, res, next) => {
    renderPage(req, req.path).then((page) => {
      if (page) {
        res.set('Cache-Control', 'no-cache')
        res.status(page.status).type('html').send(page.html)
        return
      }
      res.sendFile('index.html', { root: CLIENT_DIR })
    }).catch(next)
  }
  // `/` first: express.static would otherwise answer it with the bare shell.
  app.get('/', servePage)
  // Before the built app's files and its fallback: under /ai/ the shell must
  // never answer for a file the bundle does not have (aiPublic.js).
  registerAiPublicRoutes(app, { logger, appPages: true })
  app.use(express.static(CLIENT_DIR, { setHeaders: allowNullOrigin }))

  // Digital asset links — how Android decides that the installed studio-chat
  // app is allowed to open this origin without a browser address bar over it.
  // express.static refuses it: `dotfiles` defaults to 'ignore', and every
  // segment counts, so `/.well-known/anything` is invisible to the line above.
  // nginx serves it from dist/ on the hosted tiers without any of this; this is
  // the same file reaching a `di` install, where serverXR IS the web server.
  app.get('/.well-known/assetlinks.json', (req, res, next) => {
    res.sendFile('.well-known/assetlinks.json', {
      root: CLIENT_DIR,
      dotfiles: 'allow',
      headers: { 'Content-Type': 'application/json' }
    }, (error) => {
      // A build without the file is not an error worth a 500 — it is a 404,
      // the same answer nginx gives.
      if (error) next()
    })
  })

  // iOS asks the root for its home-screen icon under two names without reading
  // the page's <head>; the file lives once, in the suite. nginx.conf carries the
  // same alias for the hosted tiers (gap G49, 2026-10-21).
  app.get(['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'], (req, res, next) => {
    res.sendFile('suite/apple-touch-icon.png', { root: CLIENT_DIR }, (error) => {
      if (error) next()
    })
  })

  // A hashed asset that is not on disk is a real 404 that nothing may cache: the
  // file usually exists a moment later (a deploy in flight), and a cached miss
  // would outlive it. Never the SPA, never a long-lived cache header.
  app.use('/assets', (req, res) => {
    res.set('Cache-Control', 'no-store')
    res.status(404).type('text/plain').send('Not found')
  })

  app.get(/.*/, (req, res, next) => {
    // Anything the API owns is not ours, even unmatched — a wrong URL under the
    // API must 404 as an API, not hand back an HTML page a fetch() can't parse.
    if (req.path.startsWith('/serverXR') || req.path.startsWith('/api')) {
      next()
      return
    }
    // A request for a real file that express.static already declined is a 404,
    // not the app: serving index.html for /assets/missing.js turns a cache miss
    // into a JS syntax error thrown from inside the page.
    if (path.extname(req.path)) {
      next()
      return
    }
    // `root` + a relative name, never sendFile(absolutePath). With no root,
    // send applies its dotfiles:'ignore' rule to every segment of the absolute
    // path — and the default install lives in ~/.di, so a hidden directory in
    // the path 404s the entire app. Relative to root, there is no dot segment.
    servePage(req, res, next)
  })

  logger.info(`[client] serving the built app from ${CLIENT_DIR}`)
}

app.use((err, req, res, next) => {
  // JSON.parse quotes the body in its message, and a body can hold a password or an address with a key.
  if (err?.type === 'entity.parse.failed') {
    err = Object.assign(new Error('The request body is not valid JSON.'), { status: 400 })
  }
  pushEvent('error', { message: err.message })
  logger.error(err)
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'Uploaded file is too large.', maxBytes: config.maxUploadBytes })
    return
  }
  if (err?.message === 'Unsupported asset type.') {
    res.status(400).json({ error: err.message })
    return
  }
  // Only forward err.message when the route deliberately set err.status —
  // that means it's a controlled, safe-to-show message ("Invalid space
  // id.", "Space is read-only."). An error with no status is unexpected
  // (e.g. a raw fs ENOENT, which embeds the absolute server path) and must
  // not leak internals to the client — the real message is already logged
  // above via logger.error/pushEvent for anyone operating the server.
  const status = err?.status || 500
  const message = err?.status ? (err.message || 'Server error') : 'Server error'
  res.status(status).json({ error: message })
})

/**
 * Read a certificate pair, or null. Never throws: a missing or half-written
 * pair means "no https today", not "no di.iiii today".
 */
/** The DNS name a certificate is for — the first subjectAltName, else CN. */
const certificateName = (certPem) => {
  try {
    const x509 = new crypto.X509Certificate(certPem)
    const alt = String(x509.subjectAltName || '').split(',').map(s => s.trim()).find(s => s.startsWith('DNS:'))
    if (alt) return alt.slice(4)
    return /CN=([^\n,]+)/.exec(x509.subject || '')?.[1] || null
  } catch {
    return null
  }
}

const readTlsFiles = (certPath, keyPath) => {
  if (!certPath || !keyPath) return null
  try {
    const cert = fs.readFileSync(certPath)
    const key = fs.readFileSync(keyPath)
    if (!cert.length || !key.length) return null
    return { cert, key }
  } catch (error) {
    logger.warn(`Certificate not usable (${error.code || error.message}) — serving http`)
    return null
  }
}

const PORT = config.port

const snapshotOpenSpace = async () => {
  const openId = getCommunalSpaceId()
  if (!openId || !(await spaceExists(openId))) return
  await takeRestorePoint(openId, { reason: 'daily', actor: serverActor('daily') })
}

initStorage()
  .then(async () => {
    // A project left with ops above its version (two servers on one data
    // folder, 2026-10-02) took no write ever again — each one a 500. Healed
    // here, before anything can write, and said in the log per project
    // (projectStore.js, "Ops beyond the version"). Then any document a
    // stopped write committed but never put in place (projectWrite.js).
    try {
      const healed = require('./projectStore').healOrphanProjectOps({ log: logger })
      if (healed.length) logger.warn(`[projects] healed ${healed.length} project(s) at startup — their stray ops are in project_ops_quarantine`)
      const recovered = await require('./projectWrite').recoverAllStagedDocuments({
        spacesDir: SPACES_DIR,
        projects: getDb().prepare('SELECT id, space_id AS spaceId FROM projects').all(),
        log: logger
      })
      if (recovered) logger.warn(`[projects] finished ${recovered} write(s) a stopped server left half done`)
    } catch (error) {
      logger.error(`[projects] startup heal failed — the server starts anyway, writes heal each project as they come: ${error?.message || error}`)
    }
    try {
      // The same for scenes: ops above a space's scene version, then any scene
      // a stopped write committed but never put in place (sceneWrite.js).
      const healedSpaces = healOrphanSpaceOps({ log: logger })
      if (healedSpaces.length) logger.warn(`[spaces] healed ${healedSpaces.length} space(s) at startup — their stray ops are in space_ops_quarantine`)
      const recoveredScenes = await sceneWriter.recoverAllStagedScenes(getDb().prepare('SELECT id FROM spaces').all().map(row => row.id))
      if (recoveredScenes) logger.warn(`[spaces] finished ${recoveredScenes} scene write(s) a stopped server left half done`)
    } catch (error) {
      logger.error(`[spaces] startup heal failed — the server starts anyway, writes heal each space as they come: ${error?.message || error}`)
    }
    await ensureDefaultSpace()
    await ensureOpenSpace()
    // A decision can land, then the process dies before executing it. Catch
    // up on boot rather than leaving an approved action stuck forever.
    if (approvalGate.isEnabled()) {
      const recovered = await approvalGate.recoverPendingActions()
      if (recovered) logger.info(`[approvalGate] recovered ${recovered} approved-but-unexecuted action(s)`)
    }
    approvalGate.startSweepLoop()
    // Buffered guest-book counts land every 30s; the timer is unref'd, so it
    // never holds the process open.
    guestBook.start()
    // The sweep trashes (restorable for 30 days) and skips anything published,
    // listed, linked or holding work; it logs one line per act itself.
    const pruneAndSay = () => pruneSpaces()
      .catch((error) => logger.warn('Failed to prune spaces', error))
    pruneAndSay()
    // Spent and expired Telegram sign-in tokens. They are already worthless —
    // consumed_at is what makes them so — this only stops the table growing
    // one row per sign-in forever. Rides the space sweep rather than running
    // on every mint, so a room full of people signing in at once pays nothing.
    const { pruneLoginTokens } = require('./telegramLoginStore')
    const { pruneActTokens } = require('./telegramActTokenStore')
    const sweep = () => {
      pruneAndSay()
      try { pruneLoginTokens() } catch (error) { logger.warn('Failed to prune login tokens', error) }
      // di.bo's act tokens, expired or revoked: same reasoning, same sweep.
      try { pruneActTokens() } catch (error) { logger.warn('Failed to prune act tokens', error) }
      // Terminal sign-in codes and ended terminal logins: same sweep.
      try { pruneCliLogin() } catch (error) { logger.warn('Failed to prune terminal logins', error) }
      // The trash. Deleting marks the row and leaves the bytes; this is the
      // only path that removes them, and only after TRASH_TTL_MS. Rides the
      // same half-hour sweep — a deletion is not urgent, and its whole value
      // is the delay.
      purgeSpaceTrash()
        .then((purged) => { if (purged.length) logger.info(`[trash] purged ${purged.length} space(s) past the 30-day hold`) })
        .catch((error) => logger.warn('Failed to purge the space trash', error))
            purgeTrash(SPACES_DIR)
        .then((purged) => { if (purged.length) logger.info(`[trash] purged ${purged.length} project(s) past the 30-day hold`) })
        .catch((error) => logger.warn('Failed to purge the trash', error))
    }
    shutdownTimers.push(setInterval(sweep, 1000 * 60 * 30))
    // Domains waiting on DNS or a certificate switch on by themselves, and a
    // domain nobody pointed at us is dropped after a week. Nothing to do when
    // no provider (Cloudflare or Caddy) is configured.
    if (customDomains.connected) {
      const sweepDomains = () => customDomains.sweep()
        .then((done) => { if (done.activated || done.dropped) logger.info(`[domains] sweep: ${JSON.stringify(done)}`) })
        .catch((error) => logger.warn('Failed to check custom domains', error))
      sweepDomains()
      shutdownTimers.push(setInterval(sweepDomains, config.customDomains.sweepMs))
      shutdownTimers.at(-1).unref()
    }
    // Paid editions get their number also when the buyer never comes back.
    if (editionService.on) {
      const checkOrders = () => editionService.checkOpenOrders()
        .catch((error) => logger.warn(`[editions] open orders not checked (${error?.code || error?.name || 'unknown'})`))
      shutdownTimers.push(setInterval(checkOrders, Math.max(100, Number(process.env.EDITIONS_CHECK_MS) || 15_000)))
      shutdownTimers.at(-1).unref()
    }
    // Daily snapshot of the open space — its scene and its project documents,
    // which is where the jam's contributions actually live. Vandalism
    // insurance (admin restores via POST /api/spaces/:id/restore-snapshot).
    // Taken BEFORE the server listens: as a fire-and-forget it raced the first
    // writes, so the "boot" snapshot could hold a write made after boot (or not
    // exist yet when a restore asked for it -- the 404 the contract test used to
    // poll around). Failure is logged and never blocks the boot.
    await snapshotOpenSpace().catch((error) => logger.warn('Failed to snapshot open space', error))
    shutdownTimers.push(setInterval(() => {
      snapshotOpenSpace().catch((error) => logger.warn('Failed to snapshot open space', error))
      // Long-idle account sandboxes fold down to a snapshot (revived on
      // return by ensureOwnSandbox) so permanent sandboxes never pile up.
      archiveIdleAccountSandboxes().catch((error) => logger.warn('Failed to archive idle sandboxes', error))
    }, 1000 * 60 * 60 * 24))

    // A padlock on a machine in a room.
    //
    // Browsers hand out the camera, the microphone, Web MIDI and WebXR only on
    // a secure origin. `localhost` is exempt by fiat — a phone on the same wifi
    // is not, so every one of those is missing on a LAN address over plain
    // http, which is exactly the situation a festival puts us in.
    //
    // TLS_CERT and TLS_KEY are a certificate for a name the owner controls
    // (di mints it; see scripts/di). Present and readable: this server speaks
    // https. Absent, unreadable, or expired: it speaks http exactly as before
    // and says so once — a local install must never fail to start over a
    // certificate.
    const tlsFiles = readTlsFiles(process.env.TLS_CERT, process.env.TLS_KEY)
    const httpServer = tlsFiles
      ? https.createServer({ cert: tlsFiles.cert, key: tlsFiles.key }, app)
      : http.createServer(app)
    if (tlsFiles) logger.info(`Serving https — certificate ${process.env.TLS_CERT}`)
    servedCertificate = tlsFiles ? certificateNames(tlsFiles.cert) : null

    initializeSocket(httpServer, {
      ...config,
      lookupTokenVersion: lookupSessionTokenVersion,
      getFreshDbIdentity,
      canEditSpace: async (spaceId) => {
        const normalized = normalizeSpaceId(spaceId)
        if (!normalized) return false
        const meta = await loadSpaceMeta(normalized)
        return meta?.allowEdits !== false
      },
      resolveProjectContext: async (projectId) => {
        return findProjectById(SPACES_DIR, projectId)
      }
    })
    logger.info('[Socket.IO] Initialized for real-time collaboration')

    initializeMesh(httpServer, config)
    // Live AI: camera frames to the image model on this machine and back
    // (serverXR/src/liveAi/relay.js). Local installs only, like /ndi.
    attachLiveAiRelay(httpServer, {
      paths: [...new Set(['/liveai', `${config.mountPath || ''}/liveai`.replace(/\/+/g, '/')])],
      log: (line) => logger.info(line)
    })

    // Spaces this install follows on another di.iiii (serverXR/src/follow).
    // Started after listen, never before: a follower reaches this server over
    // its own HTTP routes, so there has to be a server to reach.
    //
    // ONE server per data folder carries them (follow/lease.js): a second
    // server on the same folder — the installed di beside a dev stack — runs
    // no follower and no machine link, says which server does, and takes over
    // when that one stops. Two followers into one database is what broke
    // project `test` on 2026-10-02.
    const followLease = require('./follow/lease').createFollowLease({
      dataDir: config.directories.dataDir,
      port: PORT,
      log: logger
    })
    require('./follow').setFollowLease(followLease)
    const stopCarrying = () => {
      try { require('./follow').stopFollows() } catch { /* nothing running */ }
      try { require('./machines/link').stopMachineLinks() } catch { /* nothing running */ }
    }
    const startFollowsWhenUp = () => {
      if (!followLease.held) return
      try {
        const { startFollows } = require('./follow')
        startFollows({
          dataDir: config.directories.dataDir,
          port: PORT,
          basePath: config.basePath || '/serverXR',
          selfToken: config.internalApiToken || null,
          tlsName: tlsFiles ? certificateName(tlsFiles.cert) : null,
          // The files a follow carries rest beside ordinary uploads on their
          // way through (same disk as the blob store, never a tmpfs), and are
          // held to the same size limit an upload is.
          files: { maxBytes: config.maxUploadBytes, tmpDir: UPLOADS_DIR },
          // A followed space must exist here before anything can land in it.
          // `di follow` makes it when the install is running; a follow written
          // while it was down, or carried in on a backup, arrives without one.
          ensureSpace: async (spaceId) => {
            const id = normalizeSpaceId(spaceId)
            if (!id || await spaceExists(id)) return
            await ensureSpaceScene(id)
            await upsertSpaceMeta(id, { label: id, allowEdits: true })
          },
          log: logger
        })
      } catch (error) {
        // A room that cannot be followed is still a room. Never fatal.
        logger.warn(`[follow] not started: ${error.message || error}`)
      }
      // The same follows carry the tabs: who is on the other machine, and the
      // signals addressed to the tabs here. Its own try — a follow that works
      // must not stop because this did not.
      try {
        const { startMachineLinks } = require('./machines/link')
        startMachineLinks({ dataDir: config.directories.dataDir, hub: machineHub, machine: thisMachine, log: logger })
      } catch (error) {
        logger.warn(`[machines] not started: ${error.message || error}`)
      }
    }

    serverFacts.tlsName = tlsFiles ? certificateName(tlsFiles.cert) : null
    followsChanged = startFollowsWhenUp
    // Node ends any request still arriving after 300 s (requestTimeout): 843 MB
    // over 20 Mbit/s takes ~6 min. A ceiling above the 100 MB default (dev tier,
    // MAX_UPLOAD_MB=2048) lifts it; the default hosted tier keeps the 300 s.
    if (config.maxUploadBytes > 100 * 1024 * 1024) httpServer.requestTimeout = 0
    httpServer.listen(PORT, config.host, () => {
      // The first beat decides; later beats refresh it, or take over from a
      // holder that stopped (onGain), or step down if another server took it
      // (onLose). startFollowsWhenUp does nothing on a server not holding it.
      followLease.start({ onGain: startFollowsWhenUp, onLose: stopCarrying })
        .catch((error) => logger.warn(`[follow] lease not started: ${error?.message || error}`))
      process.once('exit', () => followLease.stop())
      // The one local address: http://diiii.localhost/ on loopback :80, a door
      // into this same server (serverXR/src/localName.js). Personal installs
      // only; stands aside by name when :80 is taken or not allowed.
      startLocalName({ mainServer: httpServer, log: (line) => logger.info(line) })
      // The wifi door is built here, where the listening server exists; it opens only when asked.
      if (hasLocalRuntime()) {
        wifiDoorSlot.door = createWifiDoor({
          mainServer: httpServer,
          ownPort: PORT,
          setGuests: setWifiGuests,
          log: (line) => logger.info(line)
        })
        process.once('exit', () => { wifiDoorSlot.door.close().catch(() => {}) })
        // The door starts closed; the broker may still hold the wifi address from before the restart.
        wifiDoorSlot.door.startHome()
      }
      // `di follow` / `di unfollow` write follows.json while this runs. Polled
      // stat, not fs.watch: the file is replaced by a write and inotify loses
      // it, and two seconds is well inside what the CLI promises.
      fs.watchFile(path.join(config.directories.dataDir, 'follows.json'), { interval: 2000 }, startFollowsWhenUp).unref?.()
      pushEvent('server-started', {
        port: PORT,
        host: config.host,
        node: process.version,
        releaseId: releaseInfo.releaseId,
        deployEnv: releaseInfo.deployEnv
      })
      logger.info(`Server running. Listening on: ${config.host}:${PORT}`)
      installShutdown({
        server: httpServer,
        // open Monitor streams count as requests in flight: end them first, or every stop waits
        before: async (signal) => { editionService.stop(); try { monitorRoutes?.closeAll?.() } catch { /* the stop goes on */ } await Promise.all([stopLasers(signal), lighting.closeCamera().catch(() => {})]) },
        inflight,
        timers: shutdownTimers,
        checkpoint: () => getDb().exec('PRAGMA wal_checkpoint(TRUNCATE)'),
        closeDb: () => require('./db').closeDb(),
        logger
      })
    })
  })
  .catch((error) => {
    logger.error('Failed to initialize storage', error)
    process.exit(1)
  })
