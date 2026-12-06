// @vitest-environment node

// A code page's kept values, through the wire (src/components/codePageStoreBridge.js):
// the page view's write path against a real serverXR, then a fresh read of the
// document into a NEW bridge — what a reload, or another machine after
// `di follow`, does. The unit tests prove the rules; this proves the value is in
// the project document the server keeps.

import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnServerUntilReady } from './testSupport/spawnServer.mjs'
import {
    createCodePageStoreBridge,
    createDirectStoreCommitter
} from '../../src/components/codePageStoreBridge.js'

vi.setConfig({ testTimeout: 25_000, hookTimeout: 40_000 })

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER_ENTRY = path.join(SERVER_ROOT, 'src/index.js')
const activeServers = []
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

const startServer = async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'dii-page-store-cwd-'))
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'dii-page-store-data-'))
    const { child, port } = await spawnServerUntilReady({
        entry: SERVER_ENTRY,
        cwd,
        env: {
            ...process.env,
            NODE_ENV: 'test',
            APP_BASE_PATH: '/serverXR',
            DATA_ROOT: dataRoot,
            API_TOKEN: 'test-token',
            REQUIRE_AUTH: '',
            CORS_ORIGINS: '*'
        }
    })
    const stop = async () => {
        if (child.exitCode === null) {
            child.kill('SIGTERM')
            const exited = await Promise.race([
                new Promise(resolve => child.once('exit', resolve)),
                wait(3000).then(() => false)
            ])
            if (exited === false && child.exitCode === null) {
                child.kill('SIGKILL')
                await new Promise(resolve => child.once('exit', resolve))
            }
        }
        await rm(cwd, { recursive: true, force: true })
        await rm(dataRoot, { recursive: true, force: true })
    }
    const handle = { baseUrl: `http://127.0.0.1:${port}/serverXR`, stop }
    activeServers.push(handle)
    return handle
}

afterEach(async () => {
    await Promise.all(activeServers.splice(0).map(server => server.stop()))
})

// submitProjectOps's contract (services/apiClient.js): resolve the JSON, or throw with status + data.
const submitOver = (baseUrl) => async (projectId, baseVersion, ops) => {
    const response = await fetch(`${baseUrl}/api/projects/${projectId}/ops`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseVersion, ops })
    })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw Object.assign(new Error(data?.error || `HTTP ${response.status}`), { status: response.status, data })
    return data
}

const pageFrame = () => ({ postMessage: vi.fn() })
const SECRET = '00112233445566778899aabbccddeeff'
const message = (frame, data) => ({ source: frame, origin: 'null', data: { type: 'di-code-page-store', secret: SECRET, ...data } })

describe('code page store contracts', () => {
    it('set -> reload -> get returns the value from the project document, after a stale-version retry', async () => {
        const server = await startServer()
        const created = await fetch(`${server.baseUrl}/api/spaces/main/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'Storage picks', slug: 'storage-picks', source: 'studio-v3' })
        })
        expect(created.status).toBe(201)
        const submit = submitOver(server.baseUrl)
        // the page code, written the ordinary way: version 0 -> 1
        await submit('storage-picks', 0, [{ type: 'setPresentationState', payload: { patch: { mode: 'code', entryView: 'code', codeHtml: '<p>picks</p>' } } }])

        // the page view loaded at version 0 and never heard of version 1: its set must still land
        const loaded = await (await fetch(`${server.baseUrl}/api/projects/storage-picks/document`)).json()
        let document = { ...loaded.document, presentationState: { ...loaded.document.presentationState, pageStore: undefined } }
        const submitSpy = vi.fn(submit)
        const frame = pageFrame()
        const writer = createCodePageStoreBridge({
            getSecret: () => SECRET,
            getFrameWindow: () => frame,
            getDocument: () => document,
            canWrite: () => true,
            commit: createDirectStoreCommitter({ projectId: 'storage-picks', getVersion: () => 0, submit: submitSpy })
        })
        const picks = { '/data/music': 'keep', '/data/old-mail': 'archive', count: 2 }
        await writer(message(frame, { id: 'w1', op: 'set', key: 'picks', value: picks }))
        expect(frame.postMessage.mock.calls.at(-1)[0]).toMatchObject({ type: 'di-code-page-store-result', id: 'w1', ok: true })
        expect(submitSpy.mock.calls.map(call => call[1])).toEqual([0, 1])

        // reload: a new read of the document, a new bridge, nothing carried over
        const reread = await (await fetch(`${server.baseUrl}/api/projects/storage-picks/document`)).json()
        expect(reread.document.presentationState.codeHtml).toBe('<p>picks</p>')
        expect(reread.document.presentationState.pageStore).toEqual({ picks: JSON.stringify(picks) })
        const reader = pageFrame()
        const fresh = createCodePageStoreBridge({
            getSecret: () => SECRET,
            getFrameWindow: () => reader,
            getDocument: () => reread.document,
            canWrite: () => false,
            commit: async () => ({ ok: false })
        })
        await fresh(message(reader, { id: 'r1', op: 'get', key: 'picks' }))
        expect(reader.postMessage.mock.calls.at(-1)[0]).toEqual({
            type: 'di-code-page-store-result', id: 'r1', ok: true, found: true, value: picks
        })

        // and the op log carries it, which is what `di follow` replays on another machine
        const log = await (await fetch(`${server.baseUrl}/api/projects/storage-picks/ops?since=1`)).json()
        expect(log.ops.map(op => op.type)).toEqual(['setPresentationState'])
        expect(log.ops[0].payload.patch.pageStore.picks).toBe(JSON.stringify(picks))
    })
    it('two machines merge different entries of one map on a stale version: both entries survive', async () => {
        const server = await startServer()
        const created = await fetch(`${server.baseUrl}/api/spaces/main/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'Two pickers', slug: 'two-pickers', source: 'studio-v3' })
        })
        expect(created.status).toBe(201)
        const submit = submitOver(server.baseUrl)
        await submit('two-pickers', 0, [{ type: 'setPresentationState', payload: { patch: { mode: 'code', codeHtml: '<p>picks</p>' } } }])
        const loaded = (await (await fetch(`${server.baseUrl}/api/projects/two-pickers/document`)).json()).document
        // both machines loaded version 1 and never hear of each other's write
        const machine = () => {
            const frame = pageFrame()
            const handle = createCodePageStoreBridge({
                getSecret: () => SECRET,
                getFrameWindow: () => frame,
                getDocument: () => loaded,
                canWrite: () => true,
                commit: createDirectStoreCommitter({ projectId: 'two-pickers', getVersion: () => 1, submit })
            })
            return { frame, handle }
        }
        const a = machine()
        const b = machine()
        await a.handle(message(a.frame, { id: 'a1', op: 'merge', key: 'picks', value: { '/data/music': 'keep' } }))
        await b.handle(message(b.frame, { id: 'b1', op: 'merge', key: 'picks', value: { '/data/old-mail': 'archive' } }))
        expect(a.frame.postMessage.mock.calls.at(-1)[0]).toMatchObject({ id: 'a1', ok: true })
        expect(b.frame.postMessage.mock.calls.at(-1)[0]).toMatchObject({ id: 'b1', ok: true })
        const reread = (await (await fetch(`${server.baseUrl}/api/projects/two-pickers/document`)).json()).document
        const reader = pageFrame()
        const fresh = createCodePageStoreBridge({ getSecret: () => SECRET, getFrameWindow: () => reader, getDocument: () => reread })
        await fresh(message(reader, { id: 'r', op: 'get', key: 'picks' }))
        expect(reader.postMessage.mock.calls.at(-1)[0]).toMatchObject({
            id: 'r', ok: true, found: true, value: { '/data/music': 'keep', '/data/old-mail': 'archive' }
        })
    })
})
