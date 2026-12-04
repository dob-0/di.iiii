#!/usr/bin/env node
// Give followed spaces a new sync key (and, with --public, make them public on their host first).
//
// Why: a sync key that was printed somewhere (a log, a chat) must be replaced and the old one revoked.
// Done by hand once (10-05, ~/di-backups/sync-all-2026-10-04/key-rotation-2026-10-05.log); this is that
// by-hand pass as one command. Owner N8385 (12-04): Cascade Club, hosq and Hayfilm public, standing in the
// world like the others — they follow dev.diiii.xyz, and a follow is never more public than its host, so
// the host is where they turn public.
//
//   node scripts/space/follow-rekey.mjs --spaces cascade,hosq,hayfilm [--public] [--local http://diiii.localhost/serverXR]
//
// The host's admin token is asked for (not shown as typed) or read from DI_HOST_ADMIN_TOKEN. Per space:
//   1. --public: PATCH the host's space { isPublic: true } (a 202 means it waits for an approval in di-bo)
//   2. mint a new edit key on the host, labelled with the date and the reason
//   3. di follow SPACE --from HOST --key - --into SPACE (the key goes in on stdin, never on a command line)
//   4. once `di follows` shows the space following, revoke the old key on the host; else keep it and say so
//   5. --public: PATCH the local copy { isPublic: true } (it holds only once the host is public)
// No key is ever printed. Undo of --public: PATCH { isPublic: false } on the host and here.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const spaces = (flag('--spaces') || '').split(',').filter(Boolean)
const makePublic = args.includes('--public')
const local = (flag('--local') || 'http://diiii.localhost/serverXR').replace(/\/$/, '')
const followsFile = flag('--follows') || join(homedir(), '.local/share/di.iiii/data/follows.json')
const ua = { 'user-agent': 'di-follow-rekey' }
const today = new Date().toISOString().slice(0, 10)

export const keyId = (token) => (/^dii_sync_([0-9a-f]+)\./.exec(token || '') || [])[1] || null

function askHidden(question) {
    return new Promise((resolve) => {
        const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
        rl._writeToOutput = (s) => { if (s.startsWith(question)) rl.output.write(question) }
        rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer.trim()) })
    })
}

async function main() {
    if (!spaces.length) { console.error('--spaces a,b,c is required'); process.exit(2) }
    const follows = JSON.parse(readFileSync(followsFile, 'utf8')).follows || {}
    const hosts = new Set(spaces.map((s) => follows[s]?.remote).filter(Boolean))
    const missing = spaces.filter((s) => !follows[s]?.remote)
    if (missing.length) { console.error(`not followed here: ${missing.join(', ')}`); process.exit(2) }
    if (hosts.size !== 1) { console.error(`these spaces follow ${hosts.size} hosts; give one host's spaces at a time`); process.exit(2) }
    const host = [...hosts][0].replace(/\/$/, '')
    const token = process.env.DI_HOST_ADMIN_TOKEN || await askHidden(`Admin token for ${host.replace(/\/serverXR$/, '')}: `)
    if (!token) { console.error('no token given; nothing changed'); process.exit(2) }
    const auth = { authorization: `Bearer ${token}` }
    const call = async (base, method, route, body, withAuth = true) => {
        const res = await fetch(base + route, { method, headers: { ...ua, ...(withAuth ? auth : {}), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
        let data = null; try { data = await res.json() } catch { /* not json */ }
        return { status: res.status, data }
    }
    let ok = 0
    for (const space of spaces) {
        const lines = []
        let hostPublic = false
        if (makePublic) {
            const r = await call(host, 'PATCH', `/api/spaces/${space}`, { isPublic: true })
            hostPublic = r.status === 200
            lines.push(r.status === 200 ? 'public on the host' : r.status === 202 ? 'public on the host WAITS for your yes in di-bo' : `host said ${r.status} to public (${r.data?.error || ''})`)
        }
        const oldId = keyId(follows[space].token)
        const mint = await call(host, 'POST', `/api/spaces/${space}/sync-keys`, { label: `aylmo follow ${space} ${today} (rotated: old key was printed into a chat log)` })
        if (mint.status !== 201 || !mint.data?.token) { console.log(`${space}: no new key (host said ${mint.status} ${mint.data?.error || ''}); old key kept; ${lines.join('; ')}`); continue }
        const follow = spawnSync('di', ['follow', space, '--from', host, '--key', '-', '--into', space], { input: mint.data.token + '\n', encoding: 'utf8', timeout: 120000 })
        let following = false
        for (let i = 0; i < 12 && !following; i++) {
            const status = spawnSync('di', ['follows'], { encoding: 'utf8', timeout: 60000 }).stdout || ''
            const row = status.split('\n').find((l) => l.trim().startsWith(space + ' '))
            following = Boolean(row && /following/.test(row))
            if (!following) await new Promise((r) => setTimeout(r, 5000))
        }
        const used = JSON.parse(readFileSync(followsFile, 'utf8')).follows?.[space]?.token
        if (follow.status === 0 && following && keyId(used) === mint.data.key?.id) {
            const rev = oldId ? await call(host, 'DELETE', `/api/spaces/${space}/sync-keys/${oldId}`) : { status: 0 }
            lines.push(`new key in use, old key ${rev.status === 200 ? 'revoked' : `NOT revoked (${rev.status})`}`)
            if (rev.status === 200) ok++
        } else {
            // the new key never took over: take it back, so no unused key stays live on the host (fresh review 12-04)
            const back = mint.data.key?.id ? await call(host, 'DELETE', `/api/spaces/${space}/sync-keys/${mint.data.key.id}`) : { status: 0 }
            lines.push(`new key NOT confirmed in use (follow exit ${follow.status}, following ${following}); old key kept, new key ${back.status === 200 ? 'withdrawn' : `NOT withdrawn (${back.status})`}`)
        }
        if (makePublic && !hostPublic) lines.push('not made public here: the host is not public yet, the next follow would undo it')
        if (makePublic && hostPublic) {
            const r = await call(local, 'PATCH', `/api/spaces/${space}`, { isPublic: true }, false)
            const now = await call(local, 'GET', `/api/spaces/${space}`, null, false)
            lines.push((now.data?.space || now.data)?.isPublic ? 'public here' : `not public here yet (${r.status})`)
        }
        console.log(`${space}: ${lines.join('; ')}`)
    }
    console.log(`${ok} of ${spaces.length} spaces have a new key and the old one revoked`)
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main().catch((error) => { console.error(error.message); process.exit(1) })
