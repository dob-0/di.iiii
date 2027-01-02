/**
 * `di chat` — OpenCode in di's look, with the models that run on this machine first.
 *
 * OpenCode (MIT) is fetched once into ~/.di/chat and never touches an OpenCode the person has: its settings,
 * its look and its programs live in that one folder. Its version is pinned, because the look reaches into its screen.
 *
 * WHICH MODELS. Whatever answers on this machine: the keeper (`di keeper get`), llama.cpp, Ollama, LM Studio, and any
 * address in DI_CHAT_MODELS (more than one with a comma) — another computer of your own, say. OpenCode's own free
 * models stay in the list under their own name; they run at OpenCode, over the internet.
 *
 * SMALL MODELS. OpenCode sends about 19 000 tokens of its own words with each turn. A model with a small window cannot
 * read that, and a phone would need minutes. So they get the `helper`: short words, reads files, changes nothing.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { npmInvocation, shellSafeSpawnArgs } from './install.mjs'
import { again } from './keeper.mjs'
import { isWindows, paths } from './paths.mjs'

export const OPENCODE = '2.5.1'
/** What OpenCode's own words, its tools and a first question need. */
export const FULL_WINDOW = 32_768

/**
 * OpenCode's own front package asks npm for every build of the system at once (four of 250 MB on a Linux PC); this
 * names the one this machine runs. For x64 the baseline build: the faster one dies at start on a processor without AVX2.
 */
export const opencodeBuild = ({ platform = process.platform, arch = process.arch, musl = platform === 'linux' && !process.report?.getReport().header.glibcVersionRuntime } = {}) =>
    `@opencode/cli-${platform === 'win32' ? 'windows' : platform}-${arch}${arch === 'x64' ? '-baseline' : ''}${musl ? '-musl' : ''}`

const LOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'chat')
const KNOWN = [
    ['http://127.0.0.1:8099', 'the keeper'],
    ['http://127.0.0.1:8090', 'llama.cpp'],
    ['http://127.0.0.1:11434', 'Ollama'],
    ['http://127.0.0.1:1234', 'LM Studio']
]

export const chatPaths = (home) => {
    const root = path.join(paths(home).home, 'chat')
    const build = path.join(root, 'node_modules', ...opencodeBuild().split('/'))
    return {
        root,
        config: path.join(root, 'config'),
        program: path.join(build, 'bin', isWindows ? 'opencode.exe' : 'opencode'),
        ready: path.join(root, 'ready'),
        declined: path.join(root, 'no-keeper')
    }
}

const wanted = () => `${opencodeBuild()}@${OPENCODE}`

// Not "the folder is there": a download cut off in the middle leaves the folder and half a program.
export const chatInstalled = (home) => {
    const { ready, program } = chatPaths(home)
    try { return fs.readFileSync(ready, 'utf8') === wanted() && fs.existsSync(program) } catch { return false }
}

/** npm checks every file against the sum in its register. A download that breaks off is tried again. */
export const getChat = async (home, { tries = 12, wait = 5000, run = runNpm } = {}) => {
    const { root, ready } = chatPaths(home)
    fs.mkdirSync(root, { recursive: true })
    // One at a time: on a phone it comes by itself after the first start, and a person may open the chat meanwhile.
    const busy = path.join(root, 'getting')
    const sign = () => fs.writeFileSync(busy, '')
    while (Date.now() - (fs.statSync(busy, { throwIfNoEntry: false })?.mtimeMs ?? 0) < 15_000) await new Promise((resolve) => { setTimeout(resolve, 500) })
    if (chatInstalled(home)) return
    sign()
    const signing = setInterval(sign, 5000)
    try {
        fs.writeFileSync(path.join(root, 'package.json'), '{ "private": true }\n')
        fs.rmSync(ready, { force: true })
        fs.rmSync(path.join(root, 'node_modules'), { recursive: true, force: true })
        await again(() => run(root), { tries, wait })
        fs.writeFileSync(ready, wanted())
    } finally {
        clearInterval(signing)
        fs.rmSync(busy, { force: true })
    }
}

const runNpm = (root) => new Promise((resolve, reject) => {
    const npm = npmInvocation()
    const { command, args } = shellSafeSpawnArgs(npm.command, ['install', '--no-audit', '--no-fund', '--loglevel=error', wanted()], { shell: isWindows })
    const child = spawn(command, args, { cwd: root, env: npm.env, shell: isWindows, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let said = ''
    child.stderr.on('data', (chunk) => { said += chunk })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`OpenCode did not come: ${said.trim().split('\n').slice(-2).join(' ') || `npm ended with ${code}`}`))))
})

/** What one server on this machine has: names, and how much each model can read at once (0 = it did not say). */
const modelsAt = async ([base, place], ask) => {
    const json = async (url, options) => {
        const answer = await ask(url, { signal: AbortSignal.timeout(1500), ...options })
        if (!answer.ok) throw new Error(String(answer.status))
        return answer.json()
    }
    try {
        const [{ data = [] }, ollama] = await Promise.all([json(`${base}/v1/models`), json(`${base}/api/tags`).catch(() => ({}))])
        // Ollama lists models of its cloud among the ones on the disk. They are not this machine's, so they are not shown as its.
        const away = new Set((ollama.models ?? []).filter((m) => m.remote_host).map((m) => m.name))
        const models = await Promise.all(data.filter((m) => !away.has(m.id)).map(async (m) => {
            const args = m.status?.args ?? []
            let context = Number(m.context_length || m.meta?.n_ctx || args[args.indexOf('--ctx-size') + 1]) || 0
            if (!context && ollama.models) {
                const show = await json(`${base}/api/show`, { method: 'POST', body: JSON.stringify({ model: m.id }) }).catch(() => ({}))
                context = Number(/^num_ctx\s+(\d+)/m.exec(show.parameters ?? '')?.[1]) || 0
            }
            if (!context) context = (await json(`${base}/props`).catch(() => null))?.default_generation_settings?.n_ctx ?? 0
            return { id: m.id, context }
        }))
        return { base, place, models: models.filter((m) => !/embed|rerank|whisper/i.test(m.id)) }
    } catch { return { base, place, models: [] } }
}

export const localModels = async ({ env = process.env, ask = fetch } = {}) => {
    const more = String(env.DI_CHAT_MODELS || '').split(',').map((s) => s.trim().replace(/\/+$/, '').replace(/\/v1$/, '')).filter(Boolean)
    const all = [...KNOWN, ...more.map((base) => [base, new URL(base).hostname])]
    return (await Promise.all(all.map((one) => modelsAt(one, ask)))).filter((p) => p.models.length)
}

const shortName = (id) => path.basename(id).replace(/\.gguf$/i, '').replace(/:latest$/, '')

export const chatConfig = (places) => {
    const providers = {}
    const all = []
    for (const [n, { base, place, models }] of places.entries()) {
        const here = /^http:\/\/(127\.|localhost)/.test(base)
        providers[`local${n || ''}`] = {
            name: here ? `This machine (${place})` : `Your ${place}`,
            package: '@ai-sdk/openai-compatible',
            settings: { baseURL: `${base}/v1`, apiKey: 'none' },
            models: Object.fromEntries(models.map(({ id, context }) => {
                const window = context || 4096
                all.push({ id: `local${n || ''}/${id}`, context: window })
                return [id, { name: shortName(id), limit: { context: window, output: Math.min(4096, Math.floor(window / 4)) } }]
            }))
        }
    }
    const big = all.find((m) => m.context >= FULL_WINDOW)
    const first = big || all[0]
    const only = (...names) => [{ action: '*', resource: '*', effect: 'deny' }, ...names.map((action) => ({ action, resource: '*', effect: 'allow' }))]
    return {
        $schema: 'https://opencode.ai/config.json',
        autoupdate: false,
        // With only a small model here, Build keeps OpenCode's own choice: its words do not fit into a small window.
        ...(big ? { model: big.id, small_model: big.id } : {}),
        ...(Object.keys(providers).length ? { providers } : {}),
        ...(first && !big ? { default_agent: 'helper' } : {}),
        agents: {
            helper: {
                description: 'For small models: short answers, reads files, changes nothing',
                mode: 'primary',
                ...(first ? { model: first.id } : {}),
                system: 'You are a small, quick helper. Answer short, in plain words. You may read, list and search files here; you never change a file or run a command.',
                permissions: only('read', 'glob', 'grep')
            },
            // A small model would think about a title first, and the answer waits behind it.
            ...(first && !big ? { title: { disabled: true } } : {})
        }
    }
}

/** di's look and this machine's models, written anew at each start. */
export const writeChat = (home, places) => {
    const { config } = chatPaths(home)
    const look = path.join(config, 'plugins', 'di-look')
    fs.mkdirSync(path.join(config, 'themes'), { recursive: true })
    fs.mkdirSync(look, { recursive: true })
    fs.copyFileSync(path.join(LOOK, 'theme.json'), path.join(config, 'themes', 'di.json'))
    fs.copyFileSync(path.join(LOOK, 'look.tsx'), path.join(look, 'tui.tsx'))
    const screen = JSON.parse(fs.readFileSync(path.join(LOOK, 'cli.json'), 'utf8'))
    fs.writeFileSync(path.join(config, 'cli.json'), JSON.stringify({ ...screen, plugins: [{ package: look }] }, null, 2))
    const made = chatConfig(places)
    fs.writeFileSync(path.join(config, 'opencode.json'), JSON.stringify(made, null, 2))
    return made
}

/** Opens it in this terminal and answers with its exit code. `args` go to OpenCode as they are: a folder, `run "…"`, `--continue`. */
export const openChat = (home, args = [], { env = process.env } = {}) => new Promise((resolve, reject) => {
    const { config, program } = chatPaths(home)
    const small = JSON.parse(fs.readFileSync(path.join(config, 'opencode.json'), 'utf8')).default_agent === 'helper'
    const own = args[0] === 'run' ? ['run', '--standalone', ...args.slice(1)] : ['--standalone', ...args]
    const child = spawn(program, own, {
        stdio: 'inherit',
        env: {
            ...env,
            OPENCODE_CONFIG_DIR: config,
            OPENCODE_DISABLE_AUTOUPDATE: '1',
            // A project's rules for big agents would fill a small model's window before the first question.
            ...(small ? { OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: '1' } : {})
        }
    })
    const pass = () => {} // Ctrl-C belongs to OpenCode while it is open
    process.on('SIGINT', pass)
    child.on('error', reject)
    child.on('close', (code) => { process.off('SIGINT', pass); resolve(code ?? 1) })
})
