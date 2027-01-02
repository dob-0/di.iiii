// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { chatConfig, chatInstalled, chatPaths, getChat, localModels, opencodeBuild, writeChat, FULL_WINDOW } from './chat.mjs'
import { streamTo } from './keeper.mjs'

const dirs = []
const servers = []
const home = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-chat-')); dirs.push(dir); return dir }
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
    for (const server of servers.splice(0)) server.close()
})
const serve = (answer) => new Promise((resolve) => {
    const server = http.createServer(answer).listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))
    servers.push(server)
})
const places = (...contexts) => [{ base: 'http://127.0.0.1:8099', place: 'the keeper', models: contexts.map((context, n) => ({ id: `m${n}`, context })) }]

describe('which OpenCode comes', () => {
    it('is one build, the one this machine can run', () => {
        expect(opencodeBuild({ platform: 'linux', arch: 'arm64', musl: false })).toBe('@opencode/cli-linux-arm64')
        expect(opencodeBuild({ platform: 'linux', arch: 'x64', musl: true })).toBe('@opencode/cli-linux-x64-baseline-musl')
        expect(opencodeBuild({ platform: 'win32', arch: 'x64', musl: false })).toBe('@opencode/cli-windows-x64-baseline')
        expect(opencodeBuild({ platform: 'darwin', arch: 'arm64', musl: false })).toBe('@opencode/cli-darwin-arm64')
    })

    const arrive = (at) => { const { program } = chatPaths(at); fs.mkdirSync(path.dirname(program), { recursive: true }); fs.writeFileSync(program, 'x') }

    it('a download cut off in the middle is not taken for a program', async () => {
        const at = home()
        arrive(at)
        expect(chatInstalled(at)).toBe(false)
        await getChat(at, { run: async () => arrive(at) })
        expect(chatInstalled(at)).toBe(true)
    })

    it('tries again when the network drops, and two at once fetch it once', async () => {
        const at = home()
        const run = vi.fn(async () => { if (run.mock.calls.length < 3) throw new Error('no network'); arrive(at) })
        await Promise.all([getChat(at, { run, wait: 1 }), getChat(at, { run, wait: 1 })])
        expect(run).toHaveBeenCalledTimes(3)
        expect(fs.readdirSync(chatPaths(at).root)).not.toContain('getting')
    })

    it('says what npm said when it never comes', async () => {
        await expect(getChat(home(), { run: async () => { throw new Error('ENOTFOUND') }, tries: 2, wait: 1 })).rejects.toThrow('ENOTFOUND')
    })
})

describe('the models of this machine', () => {
    it('are the ones that run here: not Ollama\'s cloud, not the ones that cannot talk', async () => {
        const base = await serve((q, r) => {
            const say = (what) => r.end(JSON.stringify(what))
            if (q.url === '/v1/models') return say({ data: [{ id: 'small:latest' }, { id: 'far:cloud' }, { id: 'nomic-embed' }, { id: 'told', meta: { n_ctx: 32768 } }] })
            if (q.url === '/api/tags') return say({ models: [{ name: 'small:latest' }, { name: 'far:cloud', remote_host: 'https://ollama.com' }] })
            if (q.url === '/api/show') return say({ parameters: 'temperature 1\nnum_ctx                        8192' })
            r.statusCode = 404
            r.end()
        })
        const ask = (url, options) => (url.startsWith(base) ? fetch(url, options) : Promise.reject(new Error('nobody there')))
        const found = await localModels({ env: { DI_CHAT_MODELS: `${base}/v1/` }, ask })
        expect(found.map((p) => p.models)).toEqual([[{ id: 'small:latest', context: 8192 }, { id: 'told', context: 32768 }]])
    })
})

describe('what OpenCode is told', () => {
    it('a small model gets the helper that changes nothing, and Build stays with OpenCode\'s own choice', () => {
        const made = chatConfig(places(16_384))
        expect(made.default_agent).toBe('helper')
        expect(made.agents.helper.model).toBe('local/m0')
        expect(made.agents.helper.permissions[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
        expect(made.agents.helper.permissions.map((p) => p.action)).not.toContain('bash')
        expect(made.model).toBeUndefined()
    })

    it('a model that can read it all is the one that opens', () => {
        const made = chatConfig(places(4096, FULL_WINDOW))
        expect(made.model).toBe('local/m1')
        expect(made.default_agent).toBeUndefined()
    })

    it('with no model here nothing is named, and it still opens', () => {
        const made = chatConfig([])
        expect(made.providers).toBeUndefined()
        expect(made.model).toBeUndefined()
    })

    it('calls a model of another computer by that computer, never "this machine"', () => {
        const [name] = Object.values(chatConfig([{ base: 'http://10.0.0.7:8090', place: '10.0.0.7', models: [{ id: 'm', context: 1 }] }]).providers).map((p) => p.name)
        expect(name).toBe('Your 10.0.0.7')
    })

    it('has our look beside it, in a folder of its own', () => {
        const at = home()
        writeChat(at, places(16_384))
        const { config } = chatPaths(at)
        const screen = JSON.parse(fs.readFileSync(path.join(config, 'cli.json'), 'utf8'))
        expect(fs.existsSync(path.join(config, 'themes', `${screen.theme.name}.json`))).toBe(true)
        expect(fs.existsSync(path.join(screen.plugins[0].package, 'tui.tsx'))).toBe(true)
        expect(config.startsWith(at)).toBe(true)
    })
})

describe('a big download over a wifi that drops', () => {
    it('goes on from where it was', async () => {
        const whole = 'abcdefghij'
        const asked = []
        const base = await serve((q, r) => {
            asked.push(q.headers.range)
            const from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0)
            r.writeHead(from ? 206 : 200, { 'content-length': whole.length - from })
            if (from) return r.end(whole.slice(from))
            r.write(whole.slice(0, 4), () => setTimeout(() => r.destroy(), 50))
        })
        const target = path.join(home(), 'model')
        const seen = []
        await streamTo(`${base}/model`, target, (now, total) => seen.push([now, total]), { wait: 1 })
        expect(fs.readFileSync(target, 'utf8')).toBe(whole)
        expect(asked).toEqual([undefined, 'bytes=4-'])
        expect(seen.at(-1)).toEqual([10, 10])
    })

    it('takes a no for a no', async () => {
        const asked = vi.fn()
        const base = await serve((q, r) => { asked(); r.statusCode = 404; r.end() })
        await expect(streamTo(`${base}/model`, path.join(home(), 'model'), null, { wait: 1 })).rejects.toThrow('404')
        expect(asked).toHaveBeenCalledTimes(1)
    })
})
