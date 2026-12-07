/**
 * space-proposal.mjs — send a .diiii file to a tier as a PROPOSAL.
 *
 * Reached through the bundle tool:
 *   node scripts/space-bundle.mjs propose <file.diiii> --tier dev [options]
 *
 * The file goes to POST /api/spaces/<id>/proposals on that tier's server. It
 * never writes anything by itself: the server reads the file, answers with a
 * summary (which projects change, item counts before → after, new files,
 * anything newer on the tier that applying would overwrite), and holds it as a
 * `content.apply` approval the inner bot shows with Apply / Reject. Apply takes
 * a restore point first. See serverXR/src/contentProposals.js.
 *
 * Options:
 *   --tier <local|dev|prod>  Which server (default: dev). Token from
 *                            serverXR/.env.local or the environment:
 *                            API_TOKEN / LIVE_API_TOKEN / PROD_API_TOKEN.
 *   --space <id>             Target space (default: the id inside the file)
 *   --from "<name>"          Whose work this is, when you send it for someone
 *                            ("Sample User B"). Shown to the approver.
 *   --dry-run                Show the summary; create nothing.
 *   --direct                 Apply now if the server says you are trusted
 *                            (owner/admin/trusted list) instead of proposing.
 *   --overwrite-newer        Propose even though the tier changed after the
 *                            file was exported (the summary lists what).
 *   --allow-production       Required with --tier prod.
 *   --accept-loss <N>        The file removes N media items (images, videos,
 *                            models, audio) from the space, and that is meant.
 *                            The server refuses a file that removes media
 *                            unless N is exactly the number its summary shows.
 *
 * A file over 64 MB (env DI_PROPOSE_SINGLE_MAX_BYTES) goes in parts, because
 * Cloudflare refuses one request body over 100 MB: the same proposal, made on
 * the server from the joined file (serverXR/src/routes/bundleParts.js). A server
 * that cannot take a proposal in parts is told so and nothing is sent.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TIERS, localBase, resolveTier, isProductionTarget } from './tier-sync.mjs'
import { uploadInParts } from './di/partsUpload.mjs'
import { moveToken } from './di/login.mjs'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TIMEOUT_MS = 180000
const singleMax = () => Number(process.env.DI_PROPOSE_SINGLE_MAX_BYTES) || 64 * 1024 * 1024

const words = {
    openToPartSent: (n, parts, sent, total) => `part ${n}/${parts} sent (${(sent / 1048576).toFixed(0)} of ${(total / 1048576).toFixed(0)} MB)`,
    openToPartFailed: (n, parts, host, why) => `part ${n}/${parts} did not reach ${host} after several tries (${why}). What was sent was removed there; run the same command again to start over.`,
    openToOlderServer: (host) => `${host} has no way to take a file in parts yet. Nothing was sent.`,
    partsKindUnknown: (host) => `${host} is an older version: it cannot take a proposal in parts. Nothing was sent.`,
    openToJob: (state, host) => state === 'joining' ? `all parts are on ${host}; it is joining them...` : `${host} is checking the file and making the proposal...`,
    openToJobTimedOut: (host) => `${host} did not finish in time (set DI_OPEN_TO_FINISH_TIMEOUT_MS, in milliseconds, to wait longer). It may still be working there: look at its approvals before sending again.`,
    openToPollLost: (host, why) => `lost touch with ${host} (${why}). It may still be working there: look at its approvals before sending again.`
}

const fail = (message) => { const e = new Error(message); e.userFacing = true; throw e }

export const parseProposeArgs = (argv) => {
    const args = { file: null, tier: 'dev', space: null, from: null, dryRun: false, direct: false, overwriteNewer: false, allowProduction: false, acceptLoss: null }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--tier') args.tier = resolveTier(argv[++i])
        else if (a === '--space') args.space = argv[++i]
        else if (a === '--from') args.from = argv[++i]
        else if (a === '--dry-run') args.dryRun = true
        else if (a === '--direct') args.direct = true
        else if (a === '--overwrite-newer') args.overwriteNewer = true
        else if (a === '--allow-production') args.allowProduction = true
        else if (a === '--accept-loss') args.acceptLoss = String(argv[++i] ?? '')
        else if (a.startsWith('--')) fail(`unknown option ${a}`)
        else if (!args.file) args.file = a
        else fail(`unexpected argument ${a}`)
    }
    return args
}

// serverXR/.env.local first, the environment wins where set — same as tier-sync.
const readTokens = () => {
    const env = {}
    const file = path.join(ROOT_DIR, 'serverXR', '.env.local')
    if (fs.existsSync(file)) {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            if (!line.includes('=') || line.trim().startsWith('#')) continue
            const i = line.indexOf('=')
            env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')
        }
    }
    for (const key of ['API_TOKEN', 'LIVE_API_TOKEN', 'PROD_API_TOKEN', 'LOCAL_API_URL']) {
        if (process.env[key]) env[key] = process.env[key]
    }
    return env
}

// The space id inside the file, without unpacking all of it.
const spaceIdInFile = async (file) => {
    const { execFileSync } = await import('node:child_process')
    try {
        const text = execFileSync('tar', ['-xzOf', file, './bundle.json'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8')
        return JSON.parse(text).spaceId || null
    } catch {
        try {
            const text = execFileSync('tar', ['-xzOf', file, 'bundle.json'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8')
            return JSON.parse(text).spaceId || null
        } catch { return null }
    }
}

export const formatOutcome = (status, body) => {
    const lines = []
    if (body?.text) lines.push(body.text, '')
    if (status === 202) lines.push(`→ proposal ${body.approvalId} is waiting for Apply / Reject in the inner bot (expires ${new Date(body.expiresAt).toISOString()})`)
    else if (body?.status === 'applied') lines.push(`→ applied (you are trusted here). Restore point: ${body.result?.restorePoint || 'none'}`)
    else if (body?.status === 'dry_run') lines.push('→ dry run: nothing was created')
    else if (body?.status === 'nothing_to_apply') lines.push('→ nothing to apply: the space already matches this file')
    else lines.push(`→ refused (${status}): ${body?.error || 'unknown error'}${body?.code ? ` [${body.code}]` : ''}`)
    return lines.join('\n')
}

export async function proposeBundle(argv) {
    const args = parseProposeArgs(argv)
    if (!args.file || !fs.existsSync(args.file)) fail(`file not found: ${args.file || '(none given)'}`)
    const tier = TIERS[args.tier]
    if (!tier) fail(`unknown tier "${args.tier}" (local, dev, prod)`)
    const env = readTokens()
    const base = args.tier === 'local' ? localBase(env) : tier.base
    if (isProductionTarget(base) && !args.allowProduction) {
        fail('this is production. Propose on the dev tier first; add --allow-production only when the owner asked for it.')
    }
    // The tier's key, else the login `di login` stored for that address (never printed).
    const token = env[tier.tokenKey] || moveToken({ from: new URL(base).origin, env: {} })
    if (!token) fail(`no ${tier.tokenKey} in serverXR/.env.local or the environment, and no stored login (di login)`)
    const spaceId = args.space || await spaceIdInFile(args.file)
    if (!spaceId) fail('could not read the space id from the file; pass --space <id>')

    const uploadName = path.basename(args.file).endsWith('.diiii') ? path.basename(args.file) : `${spaceId}.diiii`
    const size = fs.statSync(args.file).size

    if (size > singleMax()) {
        const sent = await uploadInParts({
            base, headers: { Authorization: `Bearer ${token}` }, resolved: args.file, name: uploadName, size, host: new URL(base).host,
            timeout: () => AbortSignal.timeout(Number(process.env.DI_OPEN_TO_TIMEOUT_MS) || 30 * 60 * 1000),
            extra: { kind: 'proposal', proposal: { spaceId, mode: args.direct ? 'auto' : 'propose', from: args.from || undefined, dryRun: args.dryRun, overwriteNewer: args.overwriteNewer, acceptLoss: args.acceptLoss === null ? undefined : args.acceptLoss } },
            expectKind: 'proposal', say: (line) => console.log(line), words
        })
        if (sent.stop) { console.log(`→ ${sent.stop}`); return 1 }
        if (!sent.fallback) {
            console.log(formatOutcome(sent.response.status, sent.body))
            return sent.response.ok ? 0 : 1
        }
        // No parts door on that server: the one POST below, if it fits.
    }

    const form = new FormData()
    form.append('mode', args.direct ? 'auto' : 'propose')
    if (args.from) form.append('from', args.from)
    if (args.dryRun) form.append('dryRun', 'true')
    if (args.overwriteNewer) form.append('overwriteNewer', 'true')
    if (args.acceptLoss !== null) form.append('acceptLoss', args.acceptLoss)
    form.append('bundle', new Blob([fs.readFileSync(args.file)]), uploadName)

    const url = `${base}/api/spaces/${encodeURIComponent(spaceId)}/proposals`
    const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    const body = await response.json().catch(() => ({ error: `HTTP ${response.status}` }))
    console.log(formatOutcome(response.status, body))
    return response.ok ? 0 : 1
}
