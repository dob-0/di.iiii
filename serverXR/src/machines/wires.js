/**
 * Wires between machines (docs/architecture/SPEC_machine_share.md, step 2).
 *
 * A wire joins a thing one machine has (an out port: a camera or capture card)
 * to a thing another machine has (an in port: a screen). Each machine runs ITS
 * OWN half of every wire as a systemd user unit it writes itself, so a half
 * restarts by itself, survives a reboot and fails loudly in its journal, and
 * cutting the wire stops both halves. Nothing here is started by hand.
 *
 * First kind: the picture wire — camera → H.264 → SRT → full screen on a named
 * output (picture-wire.sh). Its numbers were measured 2026-12-04, capture card
 * on machine-a → machine-b over a private network: 30 fps, about 257 ms from the card's
 * own frame time to a decoded frame on machine-b, 0 frames lost.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')

const MAX_WIRES = 32
const PORT_BASE = 40400
const PORT_COUNT = 100
const UNIT_PREFIX = 'di-wire-'
const SCRIPT_NAME = 'picture-wire.sh'

const MACHINE_ID = /^[A-Za-z0-9._:-]{1,80}$/
const HOST = /^[A-Za-z0-9.-]{1,253}$/
const DEVICE = /^\/dev\/[A-Za-z0-9._:/-]{1,200}$/
const OUTPUT = /^[A-Za-z0-9-]{1,40}$/

const end = (raw, kind, idRule) => {
    if (!raw || typeof raw !== 'object' || raw.kind !== kind) return null
    if (!MACHINE_ID.test(String(raw.machine || ''))) return null
    if (!idRule.test(String(raw.id || '')) || String(raw.id).includes('..')) return null
    const host = typeof raw.host === 'string' && HOST.test(raw.host) ? raw.host : null
    const label = typeof raw.label === 'string' ? raw.label.slice(0, 120) : null
    return { machine: raw.machine, kind, id: raw.id, host, label }
}

/** A wire as stored, or null when it is not one this version can run. */
const cleanWire = (raw) => {
    const from = end(raw?.from, 'camera', DEVICE)
    const to = end(raw?.to, 'screen', OUTPUT)
    if (!from || !to) return null
    return { id: wireId(from, to), kind: 'picture', from, to }
}

const cleanWires = (list) => {
    const seen = new Map()
    for (const raw of Array.isArray(list) ? list : []) {
        const wire = cleanWire(raw)
        if (wire && !seen.has(wire.id)) seen.set(wire.id, wire)
        if (seen.size >= MAX_WIRES) break
    }
    return [...seen.values()]
}

/** Same ends, same id: on every machine, after every restart. */
const wireId = (from, to) => crypto.createHash('sha1')
    .update(JSON.stringify([from.machine, from.id, to.machine, to.id])).digest('hex').slice(0, 10)

const portFor = (id) => PORT_BASE + (parseInt(id.slice(0, 6), 16) % PORT_COUNT)

// things.js names a screen `card1-HDMI-A-1` only when two graphics cards share an
// output name; the compositor knows it as `HDMI-A-1`.
const outputName = (id) => String(id).replace(/^card\d+-/, '')

/** The halves of these wires that run on machine `me`. */
const halvesFor = (wires, me, script) => {
    const halves = []
    for (const wire of wires) {
        const port = portFor(wire.id)
        const where = `${wire.from.label || wire.from.id} → ${wire.to.label || wire.to.id}`
        if (wire.from.machine === me) {
            const host = wire.to.machine === me ? '127.0.0.1' : (wire.to.host || null)
            if (!host) continue
            halves.push({ wire: wire.id, unit: `${UNIT_PREFIX}${wire.id}-send.service`, description: `di wire (send): ${where}`,
                argv: [script, 'send', wire.from.id, host, String(port)] })
        }
        if (wire.to.machine === me) {
            halves.push({ wire: wire.id, unit: `${UNIT_PREFIX}${wire.id}-show.service`, description: `di wire (show): ${where}`,
                argv: [script, 'show', String(port), outputName(wire.to.id)] })
        }
    }
    return halves
}

const quote = (arg) => `"${String(arg).replace(/[\\"]/g, '\\$&').replace(/%/g, '%%').replace(/\$/g, '$$$$')}"`
const oneLine = (text) => String(text).replace(/[\r\n]+/g, ' ').replace(/%/g, '%%')

const unitText = (half) => [
    '# Written by di.iiii (serverXR/src/machines/wires.js) for one wire; cut the wire on the Desk to remove it.',
    '[Unit]',
    `Description=${oneLine(half.description)}`,
    'StartLimitIntervalSec=0',
    '',
    '[Service]',
    `ExecStart=/usr/bin/bash ${half.argv.map(quote).join(' ')}`,
    'Restart=always',
    'RestartSec=2',
    '',
    '[Install]',
    'WantedBy=default.target',
    ''
].join('\n')

const run = (file, args) => new Promise((resolve) => {
    execFile(file, args, { timeout: 15_000 }, (error, stdout, stderr) => resolve({ ok: !error, stdout: String(stdout), stderr: String(stderr) }))
})

const defaults = () => ({
    unitDir: path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'systemd', 'user'),
    shareDir: path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'di', 'wires'),
    systemctl: (...args) => run('systemctl', ['--user', ...args])
})

const writeIfChanged = (file, text, mode) => {
    let old = null
    try { old = fs.readFileSync(file, 'utf8') } catch { /* new */ }
    if (old === text) return false
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(`${file}.tmp`, text, { mode })
    fs.renameSync(`${file}.tmp`, file)
    return true
}

/**
 * Make this machine run exactly its halves of `wires`: start the new, restart
 * the changed, stop and remove the ones no wire needs. Returns what it did.
 */
const applyWires = async (wires, me, options = {}) => {
    const { unitDir, shareDir, systemctl } = { ...defaults(), ...options }
    const script = path.join(shareDir, SCRIPT_NAME)
    const scriptChanged = writeIfChanged(script, fs.readFileSync(path.join(__dirname, SCRIPT_NAME), 'utf8'), 0o755)
    const want = halvesFor(cleanWires(wires), me, script)
    const wanted = new Set(want.map(h => h.unit))
    let present = []
    try { present = fs.readdirSync(unitDir).filter(f => f.startsWith(UNIT_PREFIX) && f.endsWith('.service')) } catch { /* none */ }
    const stopped = present.filter(unit => !wanted.has(unit))
    for (const unit of stopped) {
        await systemctl('disable', '--now', unit)
        fs.rmSync(path.join(unitDir, unit), { force: true })
    }
    const changed = want.filter(h => writeIfChanged(path.join(unitDir, h.unit), unitText(h), 0o644) || scriptChanged)
    if (stopped.length || changed.length) await systemctl('daemon-reload')
    const failed = []
    for (const half of changed) {
        const result = await systemctl('enable', half.unit)
        const started = await systemctl('restart', half.unit)
        if (!result.ok || !started.ok) failed.push({ unit: half.unit, reason: (started.stderr || result.stderr).trim().slice(0, 200) })
    }
    return { running: want.map(h => h.unit), started: changed.map(h => h.unit), stopped, failed }
}

/** live / starting / failed per half running here, with the last thing it said. */
const wireStatus = async (wires, me, options = {}) => {
    const { systemctl } = { ...defaults(), ...options }
    const out = []
    for (const half of halvesFor(cleanWires(wires), me, SCRIPT_NAME)) {
        const shown = await systemctl('show', half.unit, '-p', 'ActiveState', '-p', 'SubState', '-p', 'NRestarts', '--value')
        const [active = '', sub = '', restarts = '0'] = shown.stdout.trim().split('\n')
        // Restart=always keeps a broken half cycling through auto-restart: that is a failure, said with its count.
        const state = active === 'active' && sub === 'running' ? 'live'
            : active === 'activating' && sub !== 'auto-restart' ? 'starting' : 'failed'
        out.push({ wire: half.wire, unit: half.unit, state, restarts: Number(restarts) || 0 })
    }
    return out
}

module.exports = { cleanWire, cleanWires, wireId, portFor, outputName, halvesFor, unitText, applyWires, wireStatus, UNIT_PREFIX }
