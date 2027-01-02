// @vitest-environment node

// Every asset GET door (space, commons, project) must send a text asset with
// "; charset=utf-8" when its bytes are UTF-8, or a browser reads it as
// windows-1252 and shows "â€”" for "—" (seen 2026-12-06 on a .md asset).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER_ENTRY = path.join(SERVER_ROOT, 'src/index.js')
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const activeServers = []

const startServer = async () => {
    const sandboxCwd = await mkdtemp(path.join(os.tmpdir(), 'dii-charset-cwd-'))
    const sandboxDataRoot = await mkdtemp(path.join(os.tmpdir(), 'dii-charset-data-'))
    const { child, port } = await spawnServerUntilReady({
        entry: SERVER_ENTRY,
        cwd: sandboxCwd,
        env: {
            ...process.env,
            NODE_ENV: 'test',
            APP_BASE_PATH: '/serverXR',
            DATA_ROOT: sandboxDataRoot,
            API_TOKEN: 'test-token',
            REQUIRE_AUTH: '',
            CORS_ORIGINS: '*'
        }
    })
    const stop = async () => {
        if (child.exitCode === null) {
            child.kill('SIGTERM')
            const exited = await Promise.race([new Promise(resolve => child.once('exit', resolve)), wait(3000).then(() => false)])
            if (exited === false && child.exitCode === null) {
                child.kill('SIGKILL')
                await new Promise(resolve => child.once('exit', resolve))
            }
        }
        await rm(sandboxCwd, { recursive: true, force: true })
        await rm(sandboxDataRoot, { recursive: true, force: true })
    }
    const handle = { baseUrl: `http://127.0.0.1:${port}/serverXR`, dataRoot: sandboxDataRoot, stop }
    activeServers.push(handle)
    return handle
}

afterEach(async () => {
    await Promise.all(activeServers.splice(0).map(server => server.stop()))
})

const UTF8_TEXT = '# Բարև աշխարհ — notes\n'
// The text kinds the upload door takes, with the type a browser upload gives
// them (uploadPolicy.js: a .md or .csv arrives as text/plain).
const TEXT_FILES = [
    ['notes.md', 'text/plain'],
    ['notes.txt', 'text/plain'],
    ['data.json', 'application/json'],
    ['mark.svg', 'image/svg+xml']
]
// Kinds that reach a space by other doors (follow, Drive import, a copy on
// disk) with their own type: written straight into the space's asset folder.
const DISK_FILES = [
    ['a'.repeat(64), 'text/markdown'],
    ['b'.repeat(64), 'text/csv']
]

const upload = async (url, name, type, bytes) => {
    const form = new FormData()
    form.append('asset', new Blob([bytes], { type }), name)
    const response = await fetch(url, { method: 'POST', body: form })
    if (response.status !== 200) throw new Error(`${name} upload ${response.status}: ${await response.text()}`)
    return response.json()
}

describe('text assets name their charset', () => {
    it('the space door sends "; charset=utf-8" for every UTF-8 text kind, and the bytes unchanged', async () => {
        const server = await startServer()
        for (const [name, type] of TEXT_FILES) {
            const svg = type === 'image/svg+xml'
            const bytes = svg ? `<svg xmlns="http://www.w3.org/2000/svg"><title>${UTF8_TEXT}</title></svg>` : UTF8_TEXT
            const { assetId } = await upload(`${server.baseUrl}/api/spaces/main/assets`, name, type, bytes)
            for (const method of ['GET', 'HEAD']) {
                const served = await fetch(`${server.baseUrl}/api/spaces/main/assets/${assetId}`, { method })
                expect(served.status).toBe(200)
                expect(served.headers.get('content-type'), `${name} ${method}`).toBe(`${type}; charset=utf-8`)
                if (method === 'GET') expect(await served.text()).toBe(bytes)
            }
            // A ranged read of a text asset carries the same type.
            const ranged = await fetch(`${server.baseUrl}/api/spaces/main/assets/${assetId}`, { headers: { Range: 'bytes=0-3' } })
            expect(ranged.status).toBe(206)
            expect(ranged.headers.get('content-type')).toBe(`${type}; charset=utf-8`)
        }

        const assetsDir = path.join(server.dataRoot, 'spaces', 'main', 'assets')
        await mkdir(assetsDir, { recursive: true })
        for (const [assetId, type] of DISK_FILES) {
            await writeFile(path.join(assetsDir, assetId), UTF8_TEXT)
            await writeFile(path.join(assetsDir, `${assetId}.json`), JSON.stringify({ id: assetId, name: assetId, mimeType: type }))
            const served = await fetch(`${server.baseUrl}/api/spaces/main/assets/${assetId}`)
            expect(served.status, type).toBe(200)
            expect(served.headers.get('content-type'), type).toBe(`${type}; charset=utf-8`)
            expect(await served.text()).toBe(UTF8_TEXT)
        }

        // /api/commons/assets/:id calls the same serveAsset; sharing to the
        // commons needs a signed-in account, so it is not booted here.
    })

    it('leaves a Latin-1 text file and a binary file as they were', async () => {
        const server = await startServer()
        const latin1 = await upload(`${server.baseUrl}/api/spaces/main/assets`, 'old.txt', 'text/plain', new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]))
        const old = await fetch(`${server.baseUrl}/api/spaces/main/assets/${latin1.assetId}`)
        expect(old.headers.get('content-type')).toBe('text/plain')

        const binary = await upload(`${server.baseUrl}/api/spaces/main/assets`, 'clip.bin', 'application/octet-stream', UTF8_TEXT)
        const bin = await fetch(`${server.baseUrl}/api/spaces/main/assets/${binary.assetId}`)
        expect(bin.headers.get('content-type')).toBe('application/octet-stream')
    })

    it('the project door sends "; charset=utf-8" too', async () => {
        const server = await startServer()
        const created = await fetch(`${server.baseUrl}/api/spaces/main/projects`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Charset', slug: 'charset-project' })
        })
        expect(created.ok, `project create ${created.status}`).toBe(true)
        for (const [name, type] of TEXT_FILES) {
            const { asset } = await upload(`${server.baseUrl}/api/projects/charset-project/assets`, name, type, UTF8_TEXT)
            const served = await fetch(`${server.baseUrl}/api/projects/charset-project/assets/${asset.id}`)
            expect(served.status).toBe(200)
            expect(served.headers.get('content-type'), name).toBe(`${type}; charset=utf-8`)
            expect(await served.text()).toBe(UTF8_TEXT)
        }
        // A single-file HTML visual keeps its sandboxed utf-8 type.
        const html = '<!doctype html><title>Բարև — page</title>'
        const { asset } = await upload(`${server.baseUrl}/api/projects/charset-project/assets`, 'page.html', 'text/html', html)
        const page = await fetch(`${server.baseUrl}/api/projects/charset-project/assets/${asset.id}`)
        expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    })
})
