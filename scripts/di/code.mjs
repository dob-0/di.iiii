/**
 * `diiii` — di's own OpenCode.
 *
 * The ask (owner, 2026-12-14, N9259/N9260): "u install the one link di and after
 * install u run the diiii and it open the opencode with our model" — "i mean
 * custom opencode".
 *
 * CUSTOM = A CONFIG LAYER, NEVER A FORK. OpenCode (github.com/anomalyco/opencode,
 * MIT) is fetched as its own published release, pinned and checksummed, and
 * started with OPENCODE_CONFIG_DIR pointing at a folder di writes: the providers,
 * two agents, the di theme. Upstream updates are taken by moving OPENCODE.version
 * — one line with a test run behind it, the same rule as keeper.mjs's llama.cpp.
 *
 * WHICH MODEL, measured (agent-reports-2026-12-14/custom-opencode/MEASURE.md):
 * OpenCode's stock first request is ~4,840 tokens (1,563 prompt + 12 tools at
 * 3,277), so the team model (Qwen3-4B, 4096 context, one request at a time for
 * the whole team) cannot carry it — OpenCode compacts before its first answer.
 * Hence two agents:
 *   di   — the coding helper, on the person's OWN computer (Ollama), with a
 *          short di prompt and six tools: ~1,940 tokens, inside an 8k context.
 *   ask  — the team model, no tools at all: ~260 tokens, fits 4096 with room.
 * The local model is picked by memory from the team guide
 * (agent-reports-2026-12-14/team-model/guide/GUIDE.md).
 *
 * Nothing here asks for sudo. Ollama is never installed by di: on a machine
 * without it, `diiii` opens the `ask` agent, which explains how (grounded in
 * the same guide), and says so in one line.
 */
import { execFileSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import readline from 'node:readline'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

import { isWindows, paths } from './paths.mjs'

export const OPENCODE = { version: '2.5.1', repo: 'anomalyco/opencode' }
export const OLLAMA_URL = 'http://127.0.0.1:11434'
export const TEAM_URL = 'https://model.diiii.xyz/v1'

const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'code', 'kit')

export const codePaths = (home) => {
    const p = paths(home)
    const tool = path.join(p.home, 'tools', 'opencode', OPENCODE.version)
    return {
        tool,
        bin: path.join(tool, isWindows ? 'opencode.exe' : 'opencode'),
        config: path.join(p.home, 'opencode'),
        teamKey: path.join(p.home, 'opencode', 'team.key')
    }
}

// ── which build of OpenCode ─────────────────────────────────────────────────

/** The release asset for this machine, by the names OpenCode publishes. */
export const opencodeAsset = ({ platform = process.platform, arch = process.arch, musl = false, baseline = false } = {}) => {
    const cpu = { x64: 'x64', arm64: 'arm64' }[arch]
    if (!cpu) return null
    // The plain x64 builds need AVX2 (Intel 2013+); "baseline" runs on any x64. arm64 has no such split.
    const base = cpu === 'x64' && baseline ? '-baseline' : ''
    if (platform === 'linux') return `opencode-linux-${cpu}${base}${musl ? '-musl' : ''}.tar.gz`
    if (platform === 'darwin') return `opencode-darwin-${cpu}${base}.zip`
    if (platform === 'win32') return `opencode-windows-${cpu}${base}.zip`
    return null
}

/**
 * Does this x64 CPU lack AVX2? Linux reads /proc/cpuinfo, an Intel Mac asks
 * sysctl. Windows has no cheap way to ask, so it always takes the baseline
 * build: a little slower, never an "illegal instruction" on an old laptop.
 */
export const needsBaseline = ({ platform = process.platform, arch = process.arch, cpuinfo = null, sysctl = null } = {}) => {
    if (arch !== 'x64') return false
    if (platform === 'win32') return true
    try {
        if (platform === 'linux') return !/\bavx2\b/.test(cpuinfo ?? fs.readFileSync('/proc/cpuinfo', 'utf8'))
        if (platform === 'darwin') return !/\bAVX2\b/.test(sysctl ?? execFileSync('sysctl', ['-n', 'machdep.cpu.leaf7_features'], { encoding: 'utf8' }))
    } catch { return true }
    return true
}

const isMusl = () => {
    if (process.platform !== 'linux') return false
    if (fs.existsSync('/etc/alpine-release')) return true
    // glibc's node reports its version here; a musl node does not.
    return !process.report?.getReport?.()?.header?.glibcVersionRuntime
}

// ── which local model ───────────────────────────────────────────────────────

/**
 * The team guide's picks, by memory. Thresholds sit below the nominal size
 * because the OS reports less than the label: an "8 GB" machine says 7.6.
 * ctx is what the di agent needs (its first request is ~1,940 tokens) plus
 * room to read files, sized so the model and its cache leave half the memory.
 */
export const pickLocalModel = ({ totalBytes = os.totalmem(), platform = process.platform, arch = process.arch } = {}) => {
    const gb = totalBytes / 2 ** 30
    const appleSilicon = platform === 'darwin' && arch === 'arm64'
    if (gb >= 30) return { model: 'qwen3:30b-instruct', label: 'Qwen3 30B', download: '19 GB', ctx: 32768 }
    if (gb >= 15) return { model: 'qwen3:8b', label: 'Qwen3 8B', download: '5.2 GB', ctx: 16384 }
    if (gb >= 7 && appleSilicon) return { model: 'qwen3:4b-instruct', label: 'Qwen3 4B', download: '2.5 GB', ctx: 8192 }
    if (gb >= 7) return { model: 'qwen3:1.7b', label: 'Qwen3 1.7B', download: '1.4 GB', ctx: 8192 }
    return null
}

/** The Ollama model di creates on top of the pick: same weights, di's context. */
export const derivedName = (pick) => `di-code-${pick.model.replace(/[^a-z0-9.]+/gi, '-').toLowerCase()}`

// ── the config folder ───────────────────────────────────────────────────────

const PLACEHOLDER = /@([A-Z_]+)@/g

/**
 * opencode.json from the kit template. Every value is put in as JSON (a
 * prompt has quotes and newlines), and the template must parse afterwards —
 * a half-written config would open OpenCode on its own defaults, silently.
 * Without a team key the team provider and the ask agent are left out:
 * OpenCode refuses a {file:} that does not exist.
 */
export const renderConfig = (template, values, { team = true, local = true } = {}) => {
    const filled = template.replace(PLACEHOLDER, (whole, key, offset) => {
        if (!(key in values)) throw new Error(`the kit names @${key}@ and nothing fills it`)
        const inString = template[offset - 1] === '"' && template[offset + whole.length] === '"'
        const value = String(values[key])
        return inString ? JSON.stringify(value).slice(1, -1) : value
    })
    const config = JSON.parse(filled)
    if (!team) {
        delete config.provider['di-team']
        delete config.agents.ask
    }
    if (!local) {
        delete config.provider.local
        delete config.agents.di
        delete config.model
        delete config.small_model
        if (team) {
            config.model = 'di-team/qwen3-4b'
            config.small_model = 'di-team/qwen3-4b'
        }
    }
    return config
}

export const writeKit = async (home, { pick, team, local }) => {
    const c = codePaths(home)
    await fsp.mkdir(path.join(c.config, 'themes'), { recursive: true })
    const read = (name) => fsp.readFile(path.join(KIT, name), 'utf8')
    // Qwen3's hybrid models think aloud unless told not to; on a CPU that is
    // minutes of hidden text before the first word. The instruct models ignore it.
    const diPrompt = `${(await read('di-prompt.md')).trim()}\n/no_think`
    const values = {
        LOCAL_MODEL: pick ? derivedName(pick) : 'none',
        LOCAL_LABEL: pick ? pick.label : 'none',
        LOCAL_CTX: pick ? pick.ctx : 4096,
        TEAM_KEY_FILE: c.teamKey.split(path.sep).join('/'),
        DEFAULT_AGENT: local ? 'di' : 'ask',
        DI_PROMPT: diPrompt,
        ASK_PROMPT: (await read('ask-prompt.md')).trim()
    }
    const config = renderConfig(await read('opencode.json'), values, { team, local })
    await fsp.writeFile(path.join(c.config, 'opencode.json'), `${JSON.stringify(config, null, 2)}\n`)
    await fsp.copyFile(path.join(KIT, 'cli.json'), path.join(c.config, 'cli.json'))
    await fsp.copyFile(path.join(KIT, 'themes', 'di.json'), path.join(c.config, 'themes', 'di.json'))
    return config
}

// ── downloads ───────────────────────────────────────────────────────────────

const sha256 = async (file) => {
    const hash = crypto.createHash('sha256')
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
    return hash.digest('hex')
}

const streamTo = async (url, target, onProgress) => {
    const response = await fetch(url, { redirect: 'follow' })
    if (!response.ok || !response.body) throw new Error(`download failed (${response.status})`)
    const total = Number(response.headers.get('content-length') || 0)
    let seen = 0
    const body = Readable.fromWeb(response.body)
    if (onProgress) body.on('data', (chunk) => { seen += chunk.length; onProgress(seen, total) })
    await pipeline(body, fs.createWriteStream(target))
}

/** The asset and its checksum from the GitHub release API, not from the CDN that serves the bytes. */
const releaseAsset = async (name, { version = OPENCODE.version, fetchImpl = fetch } = {}) => {
    const answer = await fetchImpl(`https://api.github.com/repos/${OPENCODE.repo}/releases/tags/v${version}`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'di-cli' }
    })
    if (!answer.ok) throw new Error(`cannot read OpenCode v${version} (${answer.status})`)
    const release = await answer.json()
    const asset = (release.assets || []).find((entry) => entry.name === name)
    if (!asset) throw new Error(`OpenCode v${version} has no ${name}`)
    const digest = String(asset.digest || '').replace(/^sha256:/, '')
    if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error(`OpenCode v${version} publishes no checksum for ${name} — refusing it`)
    return { url: asset.browser_download_url, bytes: asset.size, sha256: digest }
}

const run = (command, args, options = {}) => new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', ...options })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} failed (${code})`))))
})

// Windows has two tars; Git's GNU tar reads "C:" as a host (reference_di_cli_traps).
// System32's bsdtar unpacks zip as well as tar.
const unpack = async (archive, into) => {
    if (isWindows) return run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', into])
    if (archive.endsWith('.zip')) return run('unzip', ['-q', '-o', archive, '-d', into])
    return run('tar', ['-xzf', archive, '-C', into])
}

/** OpenCode, pinned, verified, unpacked under ~/.di/tools. Idempotent. */
export const ensureOpenCode = async (home, { onStep = () => {}, onProgress = null } = {}) => {
    const c = codePaths(home)
    if (fs.existsSync(c.bin)) return c.bin
    const name = opencodeAsset({ musl: isMusl(), baseline: needsBaseline() })
    if (!name) throw new Error(`OpenCode publishes no build for ${process.platform}-${process.arch}`)
    onStep(`looking up OpenCode v${OPENCODE.version}`)
    const asset = await releaseAsset(name)
    await fsp.mkdir(path.dirname(c.tool), { recursive: true })
    // Staged beside its final place, never in /tmp: a rename across filesystems fails (EXDEV).
    const staging = await fsp.mkdtemp(`${c.tool}.partial-`)
    try {
        onStep(`fetching ${name} (${Math.round(asset.bytes / 1e6)} MB)`)
        const archive = path.join(staging, name)
        await streamTo(asset.url, archive, onProgress)
        if ((await sha256(archive)) !== asset.sha256) throw new Error(`${name} does not match its published checksum — refusing it`)
        onStep('unpacking')
        const out = path.join(staging, 'out')
        await fsp.mkdir(out)
        await unpack(archive, out)
        const file = path.basename(c.bin)
        if (!fs.existsSync(path.join(out, file))) throw new Error(`${name} carries no ${file}`)
        if (!isWindows) await fsp.chmod(path.join(out, file), 0o755)
        await fsp.rm(c.tool, { recursive: true, force: true })
        await fsp.rename(out, c.tool)
    } finally {
        await fsp.rm(staging, { recursive: true, force: true })
    }
    return c.bin
}

// ── Ollama ──────────────────────────────────────────────────────────────────

export const ollamaUp = async ({ fetchImpl = fetch, url = OLLAMA_URL } = {}) => {
    try {
        const answer = await fetchImpl(`${url}/api/version`, { signal: AbortSignal.timeout(1500) })
        return answer.ok ? (await answer.json()).version || 'unknown' : null
    } catch { return null }
}

export const ollamaHas = async (name, { fetchImpl = fetch, url = OLLAMA_URL } = {}) => {
    const answer = await fetchImpl(`${url}/api/tags`)
    if (!answer.ok) throw new Error(`Ollama would not list its models (${answer.status})`)
    const { models = [] } = await answer.json()
    const want = name.includes(':') ? name : `${name}:latest`
    return models.some((m) => m.name === want || m.model === want)
}

/** Ollama's own streaming API; each line is one JSON status. */
const ollamaStream = async (route, body, onLine, { fetchImpl = fetch, url = OLLAMA_URL } = {}) => {
    const answer = await fetchImpl(`${url}${route}`, { method: 'POST', body: JSON.stringify(body) })
    if (!answer.ok || !answer.body) throw new Error(`Ollama ${route} failed (${answer.status}): ${await answer.text().catch(() => '')}`)
    const lines = readline.createInterface({ input: Readable.fromWeb(answer.body) })
    for await (const line of lines) {
        if (!line.trim()) continue
        const status = JSON.parse(line)
        if (status.error) throw new Error(`Ollama: ${status.error}`)
        onLine(status)
    }
}

/** Pull the pick, then make di's copy of it with the context the di agent needs. */
export const ensureLocalModel = async (pick, { onStep = () => {}, onProgress = null, fetchImpl = fetch } = {}) => {
    const name = derivedName(pick)
    if (await ollamaHas(name, { fetchImpl })) return name
    if (!(await ollamaHas(pick.model, { fetchImpl }))) {
        onStep(`fetching ${pick.model} (${pick.download}) into Ollama — this is the long part`)
        await ollamaStream('/api/pull', { model: pick.model }, (s) => {
            if (onProgress && s.total) onProgress(s.completed || 0, s.total)
        }, { fetchImpl })
    }
    onStep(`making ${name}: ${pick.model} with a ${pick.ctx}-token context`)
    await ollamaStream('/api/create', { model: name, from: pick.model, parameters: { num_ctx: pick.ctx } }, () => {}, { fetchImpl })
    return name
}

// ── the `diiii` name ────────────────────────────────────────────────────────

/**
 * A fresh install writes the `diiii` shim (bootstrap.mjs); an install made
 * before it gets it here, the first time `di code` runs. Same shim file as
 * `di`: it reads the name it was called by. Next to `di` wherever `di` is.
 */
export const ensureDiiiiName = async (home) => {
    const p = paths(home)
    const ext = isWindows ? '.cmd' : ''
    const source = path.join(p.bin, `di${ext}`)
    const target = path.join(p.bin, `diiii${ext}`)
    if (!fs.existsSync(source) || fs.existsSync(target)) return null
    await fsp.copyFile(source, target)
    if (isWindows) return target
    await fsp.chmod(target, 0o755)
    const localBin = path.join(os.homedir(), '.local', 'bin')
    const linkedDi = path.join(localBin, 'di')
    try {
        if (fs.lstatSync(linkedDi).isSymbolicLink() && path.resolve(localBin, fs.readlinkSync(linkedDi)) === source) {
            const link = path.join(localBin, 'diiii')
            if (!fs.existsSync(link)) await fsp.symlink(target, link)
        }
    } catch { /* no ~/.local/bin/di: bin/ is on PATH through the rc block */ }
    return target
}

// ── the team key ────────────────────────────────────────────────────────────

/** Stored 0600 and only ever read by OpenCode through {file:} — never on a command line or in a log. */
export const saveTeamKey = async (home, key) => {
    const clean = String(key || '').trim()
    if (!/^[A-Za-z0-9._~+/=-]{16,200}$/.test(clean)) throw new Error('that does not look like a team key (16-200 letters, digits or -._~+/=)')
    const c = codePaths(home)
    await fsp.mkdir(c.config, { recursive: true })
    await fsp.writeFile(c.teamKey, `${clean}\n`, { mode: 0o600 })
    await fsp.chmod(c.teamKey, 0o600).catch(() => {})
}

const readHidden = (question) => new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl._writeToOutput = (text) => { if (text.startsWith(question)) process.stdout.write(question) }
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer) })
})

const readAllStdin = async () => {
    let text = ''
    for await (const chunk of process.stdin) text += chunk
    return text
}

const askYes = (question) => new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    rl.question(`${question} [Y/n] `, (answer) => { rl.close(); resolve(!/^n/i.test(answer.trim())) })
})

/** The TUI (no subcommand, or a folder) runs on a private server; a subcommand is passed as typed. */
export const tuiArgs = (args, exists = fs.existsSync) => {
    const first = args[0]
    const tui = first === undefined || first.startsWith('-') || exists(first)
    return tui && !args.includes('--standalone') ? ['--standalone', ...args] : args
}

// ── the command ─────────────────────────────────────────────────────────────

/**
 * `diiii [folder]` (or `di code`). Flags of its own:
 *   --team-key            read the team key (hidden on a terminal, or from a pipe) and keep it
 *   --team-key-file FILE  copy a key file you already have
 *   --setup               get everything ready, do not open OpenCode
 *   --yes                 download the model without asking
 * Anything else is handed to OpenCode as typed.
 */
export const runCode = async (argv, { home, say, fail, warn = say }) => {
    const own = new Set(['--team-key', '--setup', '--yes'])
    const passThrough = []
    const flags = {}
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (own.has(a)) flags[a.slice(2)] = true
        else if (a === '--team-key-file') flags.teamKeyFile = argv[++i]
        else passThrough.push(a)
    }
    const c = codePaths(home)
    const progress = (seen, total) => {
        if (!process.stdout.isTTY || !total) return
        process.stdout.write(`\r  ${Math.floor((seen / total) * 100)} %   `)
        if (seen >= total) process.stdout.write('\n')
    }
    const step = (text) => say(`  ${text}`)

    if (flags.teamKeyFile) {
        await saveTeamKey(home, await fsp.readFile(path.resolve(flags.teamKeyFile), 'utf8'))
        say('team key kept.')
    } else if (flags['team-key']) {
        const key = process.stdin.isTTY ? await readHidden('team key (from the studio): ') : await readAllStdin()
        await saveTeamKey(home, key)
        say('team key kept.')
    }
    const team = fs.existsSync(c.teamKey)

    try {
        await ensureOpenCode(home, { onStep: step, onProgress: progress })
    } catch (error) {
        fail(`OpenCode could not be fetched: ${error.message}`)
        return 1
    }

    const pick = pickLocalModel()
    let local = false
    const ollama = await ollamaUp()
    if (!pick) {
        warn('this computer has less than 8 GB of memory: no local model; the team model answers short questions.')
    } else if (!ollama) {
        warn(`no Ollama on this computer, so no local model yet. ask di how to install it, or: https://ollama.com/download — then type ${process.env.DI_COMMAND === 'diiii' ? 'diiii' : 'di code'} again.`)
    } else {
        const ready = await ollamaHas(derivedName(pick)).catch(() => false)
        const go = ready || flags.yes || (process.stdin.isTTY && await askYes(`download ${pick.model} (${pick.download}) for di to run on this computer?`))
        if (go) {
            try {
                await ensureLocalModel(pick, { onStep: step, onProgress: progress })
                local = true
            } catch (error) {
                fail(`the local model could not be set up: ${error.message}`)
            }
        } else {
            warn(`no local model; run again with --yes to fetch ${pick.model}.`)
        }
    }

    if (!local && !team) {
        fail('nothing to talk to yet: no local model and no team key.')
        say(`  a team key from the studio:   ${process.env.DI_COMMAND === 'diiii' ? 'diiii' : 'di code'} --team-key`)
        return 1
    }
    await writeKit(home, { pick, team, local })
    say(`di code: ${local ? `${pick.label} on this computer` : 'no local model'}${team ? ' · team model for short questions (agent "ask": Shift+Tab switches)' : ''}`)
    if (flags.setup) return 0

    return new Promise((resolve) => {
        // The TUI otherwise starts OpenCode's per-user background service on one fixed port, which is then
        // shared with (and blocks) any other OpenCode on the machine - measured 2026-12-14: a di test's service
        // made the owner's own OpenCode exit with "port 49374 ... already in use". A private server, always.
        const child = spawn(c.bin, tuiArgs(passThrough), {
            stdio: 'inherit',
            env: {
                ...process.env,
                OPENCODE_CONFIG_DIR: c.config,
                OPENCODE_DISABLE_AUTOUPDATE: '1',
                OPENCODE_DISABLE_CLAUDE_CODE: '1'
            }
        })
        child.on('error', (error) => { fail(`OpenCode would not start: ${error.message}`); resolve(1) })
        child.on('exit', (code) => resolve(code ?? 1))
    })
}
