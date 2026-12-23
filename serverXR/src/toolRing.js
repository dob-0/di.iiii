// The tool ring at the owner's pointer, for Admin → Tool ring (owner N11507 "we can have it as app and customzible where u can
// set what u want"). This module runs ONE program, di-tool-ring (di-atlas tools/di-tool-ring), with a fixed verb from an
// allow-list: no shell, no free argument; the settings go on its stdin. The program checks them itself (its ring_settings.py):
// a tool is a built-in one, a web address, an installed program or a desktop number, never a command.
// The ring and its settings live on the computer the owner sits at; the routes (routes/toolRingRoutes.js) take the strictest local door.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFile } = require('child_process')

const VERBS = new Set(['get', 'set', 'draw', 'back'])
const INPUT_MAX = 60000 // di-tool-ring reads at most 65536 characters

const defaultBin = () => {
    if (process.env.DI_TOOL_RING_BIN) return process.env.DI_TOOL_RING_BIN
    const own = path.join(os.homedir(), '.local', 'bin', 'di-tool-ring')
    return fs.existsSync(own) ? own : 'di-tool-ring'
}

function createToolRing({ bin = null, execFileImpl = execFile, timeout = 15000 } = {}) {
    const run = (verb, body) => new Promise((resolve) => {
        if (!VERBS.has(verb)) { resolve({ ok: false, status: 404, said: 'no such door' }); return }
        const input = body === undefined ? '' : JSON.stringify(body)
        if (input.length > INPUT_MAX) { resolve({ ok: false, status: 413, said: 'These settings are too long.' }); return }
        const child = execFileImpl(bin || defaultBin(), ['settings', verb], { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
            const line = String(stdout || '').trim().split('\n').pop()
            let out = null
            try { out = JSON.parse(line) } catch { /* no JSON line: named below */ }
            if (out && typeof out === 'object') { resolve(out); return }
            if (error?.code === 'ENOENT') { resolve({ ok: false, missing: true, said: 'The tool ring is not installed on this computer.' }); return }
            resolve({ ok: false, status: 502, said: error?.killed ? `The tool ring gave no answer in ${Math.round(timeout / 1000)} s.` : 'The tool ring here is an older one without settings, or it gave no answer.' })
        })
        // a program that ends without reading its input closes the pipe: that is its answer's business, not a crash of di
        child?.stdin?.on?.('error', () => {})
        child?.stdin?.end(input)
    })
    return {
        read: () => run('get'),
        save: (settings) => run('set', settings ?? null),
        draw: (settings, sel) => run('draw', { settings: settings ?? null, sel: typeof sel === 'string' ? sel : null }),
        back: () => run('back')
    }
}

module.exports = { createToolRing, INPUT_MAX }
