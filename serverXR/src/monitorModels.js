// The owner's models on his Colab, for the Monitor's Models tab (owner N9316 "i need to di ui for the models", N9350 "yes build
// the models page"). This module runs ONE program, di-models (di-atlas tools/colab-models), with a fixed verb and a group from an
// allow-list: no shell, no free argument. di-models runs on the main server, where the Colab sign-in and the answer key live, and asks it
// over ssh from any other machine, so no key is ever here (A10). The words of a try go on its stdin, never on a command line.
// Owner only: Colab's terms allow his own use; the routes (routes/modelsRoutes.js) take the strictest local door di has.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFile } = require('child_process')

const GROUPS = new Set(['text', 'code', 'create', '3d'])
const PROMPT_MAX = 4000
const STATUS_TTL_MS = 8000

const defaultBin = () => {
    if (process.env.DI_MODELS_BIN) return process.env.DI_MODELS_BIN
    const own = path.join(os.homedir(), '.local', 'bin', 'di-models')
    return fs.existsSync(own) ? own : 'di-models'
}

// The program is looked up at each call, not once at start: install-bin may link it after di started, and di's own service
// PATH may not hold ~/.local/bin (measured 12-14 on a scratch serverXR: ENOENT with a link in place).
function createModels({ bin = null, execFileImpl = execFile, now = () => Date.now() } = {}) {
    let cached = null // { at, value }
    let inflight = null
    let generation = 0 // a read that started before a start or stop never lands in the cache after it

    const run = (args, { timeout, input } = {}) => new Promise((resolve) => {
        const child = execFileImpl(bin || defaultBin(), args, { timeout, maxBuffer: 1024 * 1024 }, (error, stdout) => {
            const line = String(stdout || '').trim().split('\n').pop()
            try {
                const out = JSON.parse(line)
                if (error && error.code === 2) { resolve({ ok: false, status: 400, said: out.said || 'refused' }); return }
                resolve(out)
            } catch {
                const why = error?.killed ? `no answer in ${Math.round(timeout / 1000)} s` : error?.code === 'ENOENT' ? 'di-models is not installed on this machine (install-bin)' : 'di-models gave no answer'
                resolve({ ok: false, status: 502, said: why })
            }
        })
        if (child?.stdin) child.stdin.end(input ?? '')
    })

    const status = async ({ fresh = false } = {}) => {
        if (!fresh && cached && now() - cached.at < STATUS_TTL_MS) return cached.value
        if (inflight) return inflight
        const mine = generation
        const read = run(['status'], { timeout: 60000 }).then((value) => {
            if (value.ok && mine === generation) cached = { at: now(), value }
            if (inflight === read) inflight = null
            return value
        })
        inflight = read
        return read
    }
    // longer than di-models' own ssh wait (240 s), so its own words come back, not ours
    const act = async (verb, group, { timeout = 260000, input } = {}) => {
        if (!GROUPS.has(String(group))) return { ok: false, status: 404, said: 'no such group' }
        generation += 1; cached = null; inflight = null // the next read is fresh: the state is changing
        const out = await run([verb, group], { timeout, input })
        generation += 1; cached = null; inflight = null
        return out
    }
    return {
        status,
        start: (group) => act('start', group),
        stop: (group) => act('stop', group),
        tryIt: (group, prompt) => {
            const words = String(prompt ?? '').trim().slice(0, PROMPT_MAX)
            if (!words) return Promise.resolve({ ok: false, status: 400, said: 'no words to send' })
            return act('try', group, { input: JSON.stringify({ prompt: words }) })
        }
    }
}

module.exports = { createModels, GROUPS, PROMPT_MAX }
