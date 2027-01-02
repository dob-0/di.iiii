// di Create, the server half (/{space}/create; page: src/create/CreateSurface.jsx).
//
// Owner 2026-12-06/07: "di open tools and everyone can login and create",
// "we dont sell". Anyone signed in who may edit a space makes things with open
// models on a rented GPU (Modal; services/create-gpu/CONTRACT.md). This server
// is the ONLY caller of the GPU: it checks the person, their daily share and
// the request, calls the kind's endpoint with the Modal proxy key, saves the
// answer into the space's files with the words that made it, and counts it.
//
//   GET  /api/spaces/:spaceId/create   what can be made, your share today, what was made here
//   POST /api/spaces/:spaceId/create   make one thing (JSON, or multipart with a file field `input`)
//
// The key and secret come from the environment and go only into the request
// to Modal: never logged, never in an answer, never to a browser.
//
// Kinds: one JSON file per kind in services/create-gpu/kinds.d/ (the GPU side
// reads the same files). If that folder holds none, a merged kinds.json next
// to it is read instead. Any number of kinds works, including none.

const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const multer = require('multer')
const { actorFromAuthState } = require('./opActor')
const { isGuestSubject } = require('./authAccess')
const { parseDailyMax } = require('./createStore')

const MAX_INPUT_BYTES = 25 * 1024 * 1024
const MAX_PROMPT_CHARS = 2000
const MAX_RUNNING_PER_PERSON = 2
const DEFAULT_TIMEOUT_SECONDS = 600
const MAX_REDIRECTS = 40
const INPUT_FAMILY = { picture: 'image/', image: 'image/', sound: 'audio/', audio: 'audio/', video: 'video/' }
// What a made file may be. Not text/html or SVG: a file that can carry script
// never comes out of a GPU answer into a space.
const OUTPUT_PREFIXES = ['image/', 'audio/', 'video/', 'model/', 'text/plain', 'application/x-subrip']
const OUTPUT_REFUSED = new Set(['image/svg+xml'])
const EXT_BY_MIME = {
    'text/plain': 'txt', 'application/x-subrip': 'srt',
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac', 'audio/ogg': 'ogg',
    'video/mp4': 'mp4', 'video/webm': 'webm',
    'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf', 'model/obj': 'obj', 'model/stl': 'stl'
}

const NOT_ON = 'Create is not switched on here yet.'
const NOT_ON_NOTE = 'Create is not switched on here yet: this server has no key for the GPU service.'

// ── config ────────────────────────────────────────────────────────────
// DI_CREATE_MODAL_URL      the endpoint, with {endpoint} where the kind's label goes,
//                          e.g. https://WORKSPACE--{endpoint}.modal.run (Modal's
//                          address for a labelled web endpoint). Without {endpoint}
//                          the kind's label is added as a path: <url>/<endpoint>.
// DI_CREATE_MODAL_KEY      Modal proxy auth token id     (header Modal-Key)
// DI_CREATE_MODAL_SECRET   Modal proxy auth token secret (header Modal-Secret)
// DI_CREATE_DAILY_MAX      things per person per UTC day (default 20)
// DI_CREATE_KINDS_DIR      where kinds.d is (default services/create-gpu/kinds.d in this tree)
const DEFAULT_KINDS_DIR = path.resolve(__dirname, '..', '..', 'services', 'create-gpu', 'kinds.d')

const readCreateConfig = (env = process.env) => {
    const url = String(env.DI_CREATE_MODAL_URL || '').trim()
    const key = String(env.DI_CREATE_MODAL_KEY || '').trim()
    const secret = String(env.DI_CREATE_MODAL_SECRET || '').trim()
    const httpsUrl = /^https:\/\/[^\s/]+/i.test(url)
    return {
        on: Boolean(httpsUrl && key && secret),
        // Why it is off, for the server log only (never the values).
        missing: [
            !url ? 'DI_CREATE_MODAL_URL' : (!httpsUrl ? 'DI_CREATE_MODAL_URL (must be https://)' : null),
            !key ? 'DI_CREATE_MODAL_KEY' : null,
            !secret ? 'DI_CREATE_MODAL_SECRET' : null
        ].filter(Boolean),
        url,
        key,
        secret,
        dailyMax: parseDailyMax(env.DI_CREATE_DAILY_MAX),
        // all GPU calls of this server per UTC day, made or failed (the spending cap)
        dailyGpuTries: parseDailyMax(env.DI_CREATE_DAILY_GPU_TRIES, 300),
        kindsDir: String(env.DI_CREATE_KINDS_DIR || '').trim() || DEFAULT_KINDS_DIR
    }
}

const endpointUrl = (config, endpoint) => {
    const label = encodeURIComponent(String(endpoint))
    if (config.url.includes('{endpoint}')) return config.url.split('{endpoint}').join(label)
    return `${config.url.replace(/\/+$/, '')}/${label}`
}

// ── kinds ─────────────────────────────────────────────────────────────
const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/

const validKind = (kind) => Boolean(
    kind && typeof kind === 'object' &&
    KEY_PATTERN.test(String(kind.key || '')) &&
    typeof kind.label === 'string' && kind.label.trim() &&
    kind.model && typeof kind.model === 'object' && kind.model.id
)

const readJsonFile = async (file) => JSON.parse(await fsp.readFile(file, 'utf8'))

// Every valid kind, in key order. A broken file is skipped and logged, never fatal.
const loadKinds = async (kindsDir, log) => {
    const found = []
    const names = await fsp.readdir(kindsDir).catch(() => [])
    for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
        try {
            found.push(await readJsonFile(path.join(kindsDir, name)))
        } catch (error) {
            log.warn?.(`[create] kinds.d/${name} could not be read: ${error.message}`)
        }
    }
    if (!found.length) {
        const merged = await readJsonFile(path.join(path.dirname(kindsDir), 'kinds.json')).catch(() => null)
        const list = Array.isArray(merged) ? merged : (Array.isArray(merged?.kinds) ? merged.kinds : [])
        found.push(...list)
    }
    const seen = new Set()
    return found.filter((kind) => {
        if (!validKind(kind) || seen.has(kind.key)) return false
        seen.add(kind.key)
        return true
    }).sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999) || String(a.key).localeCompare(String(b.key)))
}

const optionsOf = (kind) => {
    const declared = kind.options && typeof kind.options === 'object' ? { ...kind.options } : {}
    // CONTRACT.md names "shapes/options": a plain list of shapes is the shape option.
    if (!declared.shape && Array.isArray(kind.shapes) && kind.shapes.length) {
        const choices = kind.shapes.map((s) => (typeof s === 'string' ? s : s?.key)).filter(Boolean)
        if (choices.length) declared.shape = { choices, default: choices[0] }
    }
    return declared
}

// What the page sees of a kind. No endpoint, no GPU address.
const publicKind = (kind, on) => ({
    key: kind.key,
    label: kind.label.trim(),
    group: typeof kind.group === 'string' ? kind.group : null,
    ready: Boolean(on && kind.ready !== false),
    input: kind.input || 'none',
    prompt: ['optional', 'none'].includes(kind.prompt) ? kind.prompt : 'required',
    placeholder: typeof kind.placeholder === 'string' ? kind.placeholder : null,
    rules: typeof kind.rules === 'string' ? kind.rules : null,
    inputOptional: Boolean(kind.input_optional),
    consent: typeof kind.consent === 'string' ? kind.consent : null,
    output: kind.output || null,
    options: optionsOf(kind),
    model: {
        name: String(kind.model.name || kind.model.id),
        licence: String(kind.model.licence || kind.model.license || ''),
        use: String(kind.model.use || ''),
        card: kind.model.card_url || null,
        runsOn: `rented GPU (Modal${kind.gpu ? `, ${kind.gpu}` : ''})`
    }
})

// ── checks ────────────────────────────────────────────────────────────
class Refusal extends Error {
    // logAs: a short reason for the server log (never request headers or values).
    constructor(status, message, logAs = null) {
        super(message)
        this.status = status
        this.logAs = logAs
    }
}

const checkOptions = (kind, given) => {
    const declared = optionsOf(kind)
    const out = {}
    for (const [name, value] of Object.entries(given || {})) {
        if (value === undefined || value === null || value === '') continue
        const spec = declared[name]
        if (!spec) throw new Refusal(400, `This kind has no option called ${name}.`)
        if (Array.isArray(spec.choices) && !spec.choices.includes(value)) {
            throw new Refusal(400, `${name} must be one of ${spec.choices.join(', ')}.`)
        }
        if (spec.min !== undefined || spec.max !== undefined) {
            if (typeof value !== 'number' || !Number.isFinite(value) ||
                (spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max)) {
                throw new Refusal(400, `${name} must be a number from ${spec.min} to ${spec.max}.`)
            }
        }
        out[name] = value
    }
    return out
}

const parseMaybeJson = (value) => {
    if (typeof value !== 'string') return value
    try { return JSON.parse(value) } catch { return value }
}

// Control characters out (tab, newline and carriage return stay).
const cleanPrompt = (value) => Array.from(String(value ?? ''))
    .filter((ch) => { const c = ch.charCodeAt(0); return c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127) })
    .join('').trim()

const extFor = (mime) => EXT_BY_MIME[mime] || (String(mime).split('/')[1] || 'bin').replace(/[^a-z0-9]+/gi, '').slice(0, 8) || 'bin'

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)

// ── the GPU call ──────────────────────────────────────────────────────
// Redirects are followed by hand and only on the endpoint's own origin: a
// long Modal call answers 303 to a result address on the same host, and the
// key must never be carried anywhere else (fetch keeps custom headers on a
// cross-origin redirect).
const callGpu = async ({ fetchImpl, url, headers, body, timeoutMs, maxAnswerBytes }) => {
    const origin = new URL(url).origin
    const signal = AbortSignal.timeout(timeoutMs)
    // A failure to reach the GPU becomes a plain answer here, so a bug further
    // down is never mistaken for one. Only the error's name is logged.
    const send = async (target, init) => {
        try {
            return await fetchImpl(target, { ...init, redirect: 'manual', signal })
        } catch (error) {
            if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
                throw new Refusal(504, 'The GPU took too long. Nothing was counted; try again.', 'timeout')
            }
            throw new Refusal(502, 'The GPU service could not be reached. Nothing was counted; try again.', `unreachable (${error?.name || 'error'})`)
        }
    }
    let res = await send(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body })
    for (let hop = 0; res.status >= 300 && res.status < 400; hop += 1) {
        const location = res.headers.get('location')
        if (!location || hop >= MAX_REDIRECTS) throw new Refusal(502, 'The GPU service sent us somewhere we do not follow.', `redirect ${res.status}`)
        const next = new URL(location, url)
        if (next.origin !== origin) throw new Refusal(502, 'The GPU service sent us somewhere we do not follow.', 'cross-origin redirect')
        res = await send(next.href, { method: 'GET', headers })
    }
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!res.ok) {
        let message = ''
        if (type === 'application/json') {
            const answer = await res.json().catch(() => null)
            message = typeof answer?.error === 'string' ? answer.error.slice(0, 300) : ''
        }
        if (res.status >= 400 && res.status < 500 && message) throw new Refusal(400, message)
        throw new Refusal(502, 'The GPU could not make it this time. Nothing was counted; try again.', `gpu answered ${res.status}`)
    }
    const length = Number(res.headers.get('content-length') || 0)
    if (length > maxAnswerBytes) throw new Refusal(502, 'The GPU answered with a file larger than this server keeps.')
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > maxAnswerBytes) throw new Refusal(502, 'The GPU answered with a file larger than this server keeps.')
    if (!bytes.length) throw new Refusal(502, 'The GPU answered with an empty file. Nothing was counted; try again.')
    return {
        bytes,
        mime: type,
        model: String(res.headers.get('x-di-model') || '').slice(0, 300),
        gpuSeconds: Number.parseFloat(res.headers.get('x-di-seconds')),
        note: String(res.headers.get('x-di-note') || '').slice(0, 300)
    }
}

// ── the routes ────────────────────────────────────────────────────────
function registerCreateRoutes(router, {
    config: createConfig = readCreateConfig(),
    store,
    requireAuth = () => true,
    getAuthState,
    hasRequiredAuthRole,
    canAccessSpace,
    normalizeSpaceId,
    loadSpaceMeta,
    ensureSpaceWritable,
    getSpacePaths,
    upsertSpaceMeta = async () => {},
    writeJson = async (file, data) => fsp.writeFile(file, JSON.stringify(data, null, 2)),
    isValidAssetId = (id) => /^[A-Za-z0-9._-]{1,128}$/.test(String(id || '')) && !String(id).includes('..'),
    fetchImpl = (...args) => globalThis.fetch(...args),
    maxAnswerBytes = 512 * 1024 * 1024,
    now = Date.now,
    log = console
} = {}) {
    if (!store) throw new Error('registerCreateRoutes needs a store')
    const running = new Map()
    if (!createConfig.on) {
        log.info?.(`[create] off: missing ${createConfig.missing.join(', ')}`)
    }

    // Who is asking, and may they make here. Returns { person } or a refusal.
    const personFor = (req, spaceId, { toMake }) => {
        const state = getAuthState(req) || {}
        if (!requireAuth()) {
            // An install without sign-in is one person's own machine.
            const actor = actorFromAuthState(state)
            return { account: state.subject ? actor.actor : 'local', label: state.subject ? actor.label : 'You' }
        }
        if (!state.authenticated || !state.subject) return { refusal: [401, 'Sign in to create.'] }
        if (isGuestSubject(state.subject) || state.type === 'guest') return { refusal: [403, 'Sign in with your own account to create; a guest visit cannot.'] }
        if (state.type === 'sync-key') return { refusal: [403, 'A sync key cannot create; sign in as yourself.'] }
        if (toMake) {
            if (!hasRequiredAuthRole(state.role, 'editor')) return { refusal: [403, 'Only people who may edit this space can create in it.'] }
            if (!canAccessSpace(state, spaceId)) return { refusal: [403, 'Only people who may edit this space can create in it.'] }
        }
        const actor = actorFromAuthState(state)
        return { account: actor.actor, label: actor.label }
    }

    const madeItem = (req, row) => ({
        id: row.assetId,
        name: row.name,
        url: `${req.baseUrl || ''}/api/spaces/${row.spaceId}/assets/${row.assetId}`,
        mime: row.mime,
        size: row.size,
        kind: row.kind,
        model: row.model,
        prompt: row.prompt,
        by: row.by,
        at: new Date(row.at).toISOString(),
        seconds: row.gpuSeconds === null ? null : Math.round(row.gpuSeconds * 10) / 10
    })

    router.get('/api/spaces/:spaceId/create', async (req, res, next) => {
        try {
            const spaceId = normalizeSpaceId(req.params.spaceId)
            if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
            const kinds = (await loadKinds(createConfig.kindsDir, log)).map((kind) => publicKind(kind, createConfig.on))
            const who = personFor(req, spaceId, { toMake: true })
            const share = who.refusal ? null : (({ used, max }) => ({ used, max }))(store.getShare(who.account))
            const { assetsDir } = getSpacePaths(spaceId)
            const rows = store.listMade(spaceId, { limit: 60 })
            // A made file somebody deleted from the space's files is not listed.
            const kept = await Promise.all(rows.map((row) => fsp.access(path.join(assetsDir, row.assetId)).then(() => true, () => false)))
            const made = rows.filter((_, i) => kept[i]).map((row) => madeItem(req, row))
            let note = null
            if (!createConfig.on) note = NOT_ON_NOTE
            else if (!kinds.length) note = 'No kinds are installed on this server yet.'
            else if (who.refusal) note = who.refusal[1]
            res.set('Cache-Control', 'no-store').json({
                on: createConfig.on,
                canMake: Boolean(createConfig.on && !who.refusal && kinds.some((k) => k.ready) && share && share.used < share.max),
                note,
                share,
                kinds,
                made
            })
        } catch (error) {
            next(error)
        }
    })

    const inputUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_INPUT_BYTES, files: 1 } }).single('input')
    const takeUpload = (req, res, next) => inputUpload(req, res, (error) => {
        if (!error) return next()
        if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The file is larger than 25 MB.' })
        return res.status(400).json({ error: 'The file could not be read.' })
    })

    router.post('/api/spaces/:spaceId/create', takeUpload, async (req, res, next) => {
        const spaceId = normalizeSpaceId(req.params.spaceId)
        if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
        if (!createConfig.on) return res.status(503).json({ error: NOT_ON })
        const who = personFor(req, spaceId, { toMake: true })
        if (who.refusal) return res.status(who.refusal[0]).json({ error: who.refusal[1] })
        const account = who.account
        let holding = false
        try {
            const space = await loadSpaceMeta(spaceId)
            if (!space) return res.status(404).json({ error: 'Space not found.' })
            await ensureSpaceWritable(spaceId)

            const body = req.body && typeof req.body === 'object' ? req.body : {}
            const kinds = await loadKinds(createConfig.kindsDir, log)
            const kind = kinds.find((k) => k.key === String(body.kind || ''))
            if (!kind) throw new Refusal(400, 'There is no such kind to make here.')
            if (kind.ready === false) throw new Refusal(400, `${kind.label} is not ready yet.`)

            const prompt = cleanPrompt(body.prompt)
            if (prompt.length > MAX_PROMPT_CHARS) throw new Refusal(400, `The words are longer than ${MAX_PROMPT_CHARS} letters.`)
            if (!['optional', 'none'].includes(kind.prompt) && !prompt) throw new Refusal(400, 'Say what to make.')
            const given = { ...(parseMaybeJson(body.options) || {}) }
            // The page's first version sends the shape beside the words.
            if (body.shape !== undefined && given.shape === undefined) given.shape = body.shape
            const options = checkOptions(kind, given)

            // The file to start from: an upload, or a file already in this space.
            const needs = kind.input || 'none'
            let input = null
            const givenInput = Boolean(req.file) || Boolean(body.input && body.input !== 'null')
            // a kind that copies something of a person (a voice) needs their yes, said by the one who sends it
            if (givenInput && typeof kind.consent === 'string' && !(body.consent === true || body.consent === 'true')) {
                throw new Refusal(400, kind.consent.replace(/^The /, 'Tick that the '))
            }
            if (needs !== 'none' && (givenInput || !kind.input_optional)) {
                let bytes = null
                let mime = ''
                if (req.file) {
                    bytes = req.file.buffer
                    mime = String(req.file.mimetype || '').toLowerCase()
                } else {
                    const named = parseMaybeJson(body.input) || {}
                    const { assetsDir } = getSpacePaths(spaceId)
                    let assetId = named.assetId ? String(named.assetId) : null
                    if (!assetId && named.assetName) {
                        const metas = await fsp.readdir(assetsDir).catch(() => [])
                        for (const f of metas.filter((n) => n.endsWith('.json'))) {
                            const meta = await readJsonSafe(path.join(assetsDir, f))
                            if (meta && (meta.name === named.assetName || meta.filename === named.assetName)) { assetId = meta.id; break }
                        }
                    }
                    if (!assetId) throw new Refusal(400, `This needs a ${needs} to start from.`)
                    if (!isValidAssetId(assetId)) throw new Refusal(400, 'That file is not in this space.')
                    const file = path.join(assetsDir, assetId)
                    const stat = await fsp.stat(file).catch(() => null)
                    if (!stat?.isFile()) throw new Refusal(400, 'That file is not in this space.')
                    if (stat.size > MAX_INPUT_BYTES) throw new Refusal(413, 'The file is larger than 25 MB.')
                    bytes = await fsp.readFile(file)
                    mime = String((await readJsonSafe(`${file}.json`))?.mimeType || '').toLowerCase()
                }
                const family = INPUT_FAMILY[needs]
                if (family && !mime.startsWith(family)) throw new Refusal(400, `This needs a ${needs}, not ${mime || 'an unknown file'}.`)
                input = { mime, base64: Buffer.from(bytes).toString('base64') }
            }

            const share = store.getShare(account)
            const inFlight = running.get(account) || 0
            if (share.used + inFlight >= share.max) {
                return res.status(429).json({
                    error: `Your share for today is used: ${share.max} of ${share.max}. It starts again at midnight UTC.`,
                    share: { used: share.used, max: share.max }
                })
            }
            if (inFlight >= MAX_RUNNING_PER_PERSON) {
                return res.status(429).json({ error: `You already have ${inFlight} things being made; wait for one to finish.` })
            }
            const tries = store.triesToday(account)
            if (tries.mine >= share.max * 2) {
                return res.status(429).json({ error: 'Too many tries today that did not work. It starts again at midnight UTC.' })
            }
            if (tries.all >= createConfig.dailyGpuTries) {
                return res.status(429).json({ error: 'Create has reached its limit for today. It starts again at midnight UTC.' })
            }
            store.addTry(account)
            running.set(account, inFlight + 1)
            holding = true

            const started = now()
            const answer = await callGpu({
                fetchImpl,
                url: endpointUrl(createConfig, kind.endpoint || kind.key),
                headers: { 'Modal-Key': createConfig.key, 'Modal-Secret': createConfig.secret, Accept: '*/*' },
                body: JSON.stringify({ prompt, input, options }),
                // the kind's own limit (kinds.d timeout_s) plus a minute for the cold start's answer
                timeoutMs: (Number(kind.timeout_s || kind.timeout) > 0 ? Number(kind.timeout_s || kind.timeout) + 60 : DEFAULT_TIMEOUT_SECONDS) * 1000,
                maxAnswerBytes
            })
            const mime = answer.mime || String(kind.output || '').toLowerCase()
            if (!OUTPUT_PREFIXES.some((p) => mime.startsWith(p)) || OUTPUT_REFUSED.has(mime)) {
                throw new Refusal(502, 'The GPU answered with a kind of file this server does not keep. Nothing was counted.')
            }
            const wallSeconds = (now() - started) / 1000
            const gpuSeconds = Number.isFinite(answer.gpuSeconds) ? answer.gpuSeconds : null
            const model = answer.model || `${kind.model.id}@${kind.model.revision || 'unpinned'}`

            // Saved like an upload: content-addressed id, bytes + a meta file.
            const { assetsDir } = getSpacePaths(spaceId)
            await fsp.mkdir(assetsDir, { recursive: true })
            const assetId = crypto.createHash('sha256').update(answer.bytes).digest('hex')
            const at = now()
            const name = `${kind.key}-${stamp(at)}.${extFor(mime)}`
            const tmp = path.join(assetsDir, `.create-${assetId}-${process.pid}-${at}`)
            const record = { kind: kind.key, prompt, model, gpuSeconds, wallSeconds: Math.round(wallSeconds * 10) / 10, by: who.label, at }
            // the same bytes already in the space (content-addressed): keep that file and its details
            const existing = await readJsonSafe(path.join(assetsDir, `${assetId}.json`))
            if (!existing) {
                await fsp.writeFile(tmp, answer.bytes)
                await fsp.rename(tmp, path.join(assetsDir, assetId))
            }
            const savedName = existing?.name || name
            if (!existing) await writeJson(path.join(assetsDir, `${assetId}.json`), {
                id: assetId,
                name,
                mimeType: mime,
                size: answer.bytes.length,
                createdAt: at,
                made: record
            })
            await upsertSpaceMeta(spaceId, { touch: true })
            store.recordMade({ spaceId, assetId, name: savedName, mime, size: answer.bytes.length, kind: kind.key, model, prompt, gpuSeconds, account, byLabel: who.label, at })
            const after = store.countOne(account)
            log.info?.(`[create] made ${JSON.stringify({ space: spaceId, kind: kind.key, bytes: answer.bytes.length, gpuSeconds, wallSeconds: record.wallSeconds })}`)
            res.status(201).json({
                made: madeItem(req, { spaceId, assetId, name: savedName, mime, size: answer.bytes.length, kind: kind.key, model, prompt, by: who.label, at, gpuSeconds }),
                share: { used: after.used, max: after.max },
                note: answer.note || null
            })
        } catch (error) {
            if (error instanceof Refusal) {
                if (error.logAs) log.warn?.(`[create] not made ${JSON.stringify({ space: spaceId, why: error.logAs })}`)
                return res.status(error.status).json({ error: error.message })
            }
            if (error?.status === 403) return res.status(403).json({ error: 'This space is read-only.' })
            next(error)
        } finally {
            if (holding) {
                const left = (running.get(account) || 1) - 1
                if (left > 0) running.set(account, left)
                else running.delete(account)
            }
        }
    })

    return { config: { on: createConfig.on, kindsDir: createConfig.kindsDir, dailyMax: createConfig.dailyMax } }
}

const readJsonSafe = async (file) => {
    try { return JSON.parse(await fsp.readFile(file, 'utf8')) } catch { return null }
}

module.exports = { registerCreateRoutes, readCreateConfig, loadKinds, publicKind, endpointUrl, MAX_INPUT_BYTES, NOT_ON, NOT_ON_NOTE }
