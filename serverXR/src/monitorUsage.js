// The owner's AI use, for the Monitor's Usage tab (owner 12-16 N9814 "charts of usage but extended ... in which point and how its
// going like advanced usage tracking", N9820 yes to the sketch, N9828 build). This module runs ONE program, di-usage (di-atlas
// tools/usage), with one fixed verb and no argument from the page: no shell, nothing typed reaches it. di-usage merges every machine's
// chats and helpers, each plan login's week and di-credits on the main server and asks it over ssh from any other machine, so no key
// is ever here (A10). Reading only: the page polls once a minute, the answer is kept a minute, one read runs at a time.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFile } = require('child_process')

const STATUS_TTL_MS = 60000

const defaultBin = () => {
    if (process.env.DI_USAGE_BIN) return process.env.DI_USAGE_BIN
    const own = path.join(os.homedir(), '.local', 'bin', 'di-usage')
    return fs.existsSync(own) ? own : 'di-usage'
}

// The program is looked up at each call (install-bin may link it after di started; di's service PATH may not hold ~/.local/bin).
function createUsage({ bin = null, execFileImpl = execFile, now = () => Date.now() } = {}) {
    let cached = null // { at, value }
    let inflight = null
    const run = () => new Promise((resolve) => {
        const child = execFileImpl(bin || defaultBin(), ['page'], { timeout: 260000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
            const line = String(stdout || '').trim().split('\n').pop()
            try {
                resolve(JSON.parse(line))
            } catch {
                const why = error?.killed ? 'no answer in 260 s' : error?.code === 'ENOENT' ? 'di-usage is not installed on this machine (install-bin)' : 'di-usage gave no answer'
                resolve({ ok: false, status: 502, said: why })
            }
        })
        if (child?.stdin) child.stdin.end('')
    })
    const status = async ({ fresh = false } = {}) => {
        if (!fresh && cached && now() - cached.at < STATUS_TTL_MS) return cached.value
        if (inflight) return inflight
        const read = run().then((value) => {
            if (value.ok) cached = { at: now(), value }
            inflight = null
            return value
        })
        inflight = read
        return read
    }
    return { status }
}

module.exports = { createUsage, STATUS_TTL_MS }
