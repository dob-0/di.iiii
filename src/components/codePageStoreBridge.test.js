import { describe, expect, it, vi } from 'vitest'
import { applyProjectOps, normalizeProjectDocument } from '../shared/projectSchema.js'
import {
    CODE_PAGE_STORE_MAX_BYTES,
    CODE_PAGE_STORE_MAX_KEYS,
    createCodePageStoreBridge,
    createDirectStoreCommitter,
    createQueuedStoreCommitter,
    createStoreLimiter,
    isPlainJson,
    isValidStoreKey,
    pageStoreBytes,
    planStoreMerge,
    planStoreSet,
    readPageStore
} from './codePageStoreBridge.js'

const SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'

const freshDocument = () => normalizeProjectDocument({
    projectMeta: { id: 'storage-picks', spaceId: 'storage' },
    presentationState: { mode: 'code', entryView: 'code', codeHtml: '<p>picks</p>' }
})

// A surface the way the page view holds it: a document, a version, and the
// project's write path (applyProjectOps — the function the server applies too).
function setup({ canWrite = () => true, document = freshDocument(), commit, readLimiter, writeLimiter } = {}) {
    const frame = { postMessage: vi.fn() }
    const holder = { document, version: 0 }
    const sent = []
    const applyOps = (ops) => {
        sent.push(...ops)
        holder.document = applyProjectOps(holder.document, ops)
        holder.version += ops.length
    }
    const handle = createCodePageStoreBridge({
        getSecret: () => SECRET,
        getFrameWindow: () => frame,
        getDocument: () => holder.document,
        canWrite,
        commit: commit === undefined ? createQueuedStoreCommitter(applyOps) : commit,
        ...(readLimiter ? { readLimiter } : {}),
        ...(writeLimiter ? { writeLimiter } : {})
    })
    const send = (data, source = frame, origin = 'null') => handle({ source, data, origin })
    const last = () => frame.postMessage.mock.calls.at(-1)?.[0]
    return { frame, holder, sent, send, last }
}
const get = (key, id = 'g') => ({ type: 'di-code-page-store', id, op: 'get', key, secret: SECRET })
const set = (key, value, id = 's') => ({ type: 'di-code-page-store', id, op: 'set', key, value, secret: SECRET })
const merge = (key, value, id = 'm') => ({ type: 'di-code-page-store', id, op: 'merge', key, value, secret: SECRET })

describe('codePageStoreBridge', () => {
    it('set -> reload -> get returns the value from the project document', async () => {
        const first = setup()
        const picks = { '/data/music': 'keep', '/data/old-mail': 'archive' }
        await first.send(set('picks', picks))
        expect(first.last()).toMatchObject({ type: 'di-code-page-store-result', id: 's', ok: true, value: picks })
        // it is in the document, as JSON text, nowhere else
        expect(first.holder.document.presentationState.pageStore).toEqual({ picks: JSON.stringify(picks) })
        // reload: the document as the server stores and serves it, read into a NEW bridge
        const reloaded = normalizeProjectDocument(JSON.parse(JSON.stringify(first.holder.document)))
        const second = setup({ document: reloaded })
        await second.send(get('picks'))
        expect(second.last()).toEqual({ type: 'di-code-page-store-result', id: 'g', ok: true, found: true, value: picks })
    })

    it('a set replaces the whole value, never merges it', async () => {
        const { send, last, holder } = setup()
        await send(set('picks', { a: 1, b: 2 }))
        await send(set('picks', { c: 3 }))
        await send(get('picks'))
        expect(last().value).toEqual({ c: 3 })
        expect(readPageStore(holder.document)).toEqual({ picks: '{"c":3}' })
    })

    it('a set leaves the page code and other keys alone', async () => {
        const { send, holder } = setup()
        await send(set('a', 1))
        await send(set('b', [1, 2]))
        expect(holder.document.presentationState.codeHtml).toBe('<p>picks</p>')
        expect(readPageStore(holder.document)).toEqual({ a: '1', b: '[1,2]' })
    })

    it('null removes a key; get of a missing key is ok and not found', async () => {
        const { send, last } = setup()
        await send(set('a', 'x'))
        await send(set('a', null))
        await send(get('a'))
        expect(last()).toMatchObject({ ok: true, found: false, value: null })
    })

    it('denies a set to a viewer who may not edit, with the reason, and writes nothing', async () => {
        const { send, last, sent } = setup({ canWrite: () => ({ ok: false, reason: 'signed out' }) })
        await send(set('picks', { a: 1 }))
        expect(last()).toMatchObject({ ok: false, error: 'read only', reason: 'signed out' })
        expect(sent).toHaveLength(0)
        await send(get('picks'))
        expect(last()).toMatchObject({ ok: true, found: false })
    })

    it('a surface without a document answers no store', async () => {
        const frame = { postMessage: vi.fn() }
        const handle = createCodePageStoreBridge({ getFrameWindow: () => frame, getSecret: () => SECRET })
        await handle({ source: frame, origin: 'null', data: get('a') })
        expect(frame.postMessage.mock.calls.at(-1)[0]).toMatchObject({ ok: false, error: 'no store' })
    })

    it('a preview (no commit) reads kept values but writes nothing (review S4)', async () => {
        const document = applyProjectOps(freshDocument(), [{ type: 'setPresentationState', payload: { patch: { pageStore: { picks: '{"/a":"keep"}' } } } }])
        const { send, last, sent } = setup({ commit: null, document })
        await send(get('picks'))
        expect(last()).toMatchObject({ ok: true, found: true, value: { '/a': 'keep' } })
        await send(set('picks', {}))
        expect(last()).toMatchObject({ ok: false, error: 'read only' })
        await send(merge('picks', { '/b': 'x' }))
        expect(last()).toMatchObject({ ok: false, error: 'read only' })
        expect(sent).toHaveLength(0)
    })

    it('refuses a message without the secret or with a wrong one: a document the frame navigated to (review S1)', async () => {
        const { send, last, sent } = setup()
        const { secret, ...bare } = set('hijack', 'from-data-url')
        expect(secret).toBe(SECRET)
        await send(bare)
        expect(last()).toMatchObject({ ok: false, error: 'refused' })
        await send({ ...bare, secret: 'f'.repeat(32) })
        expect(last()).toMatchObject({ ok: false, error: 'refused' })
        await send({ ...get('picks'), secret: undefined })
        expect(last()).toMatchObject({ ok: false, error: 'refused' })
        expect(sent).toHaveLength(0)
        await send(set('hijack', 'mine'))
        expect(last()).toMatchObject({ ok: true })
    })

    it('a page cannot get trusted by sending a hello itself without the secret', async () => {
        const { send, last, sent } = setup()
        await send({ type: 'dii-preview', kind: 'bridge-hello' })
        await send({ type: 'di-code-page-store', id: 'x', op: 'set', key: 'a', value: 1 })
        expect(last()).toMatchObject({ ok: false, error: 'refused' })
        expect(sent).toHaveLength(0)
    })

    it('merge changes only the entries it names and answers the whole map', async () => {
        const { send, last, holder } = setup()
        await send(merge('picks', { '/a': 'keep', '/b': 'skip' }))
        expect(last()).toMatchObject({ ok: true, found: true, value: { '/a': 'keep', '/b': 'skip' } })
        await send(merge('picks', { '/b': null, '/c': { to: 'ssd' } }))
        expect(last().value).toEqual({ '/a': 'keep', '/c': { to: 'ssd' } })
        expect(holder.document.presentationState.pageStore.picks).toEqual({ '/a': '"keep"', '/b': null, '/c': '{"to":"ssd"}' })
    })

    it('two writers on different entries, each holding a stale document, both survive (review S2)', async () => {
        // one project document, two machines that loaded it at the same version
        let server = freshDocument()
        const commitTo = async (ops) => {
            server = applyProjectOps(server, ops)
            return { ok: true }
        }
        const loaded = freshDocument()
        const a = setup({ document: loaded, commit: commitTo })
        const b = setup({ document: loaded, commit: commitTo })
        await a.send(merge('picks', { '/x': 'keep' }))
        await b.send(merge('picks', { '/y': 'archive' }))
        expect(JSON.parse(server.presentationState.pageStore.picks['/x'])).toBe('keep')
        expect(JSON.parse(server.presentationState.pageStore.picks['/y'])).toBe('archive')
        // a whole-value set from the same stale copy WOULD lose one: that is why merge exists
        const c = setup({ document: loaded, commit: commitTo })
        await c.send(set('whole', { '/x': 'keep' }))
        await b.send(set('whole', { '/y': 'archive' }))
        expect(JSON.parse(server.presentationState.pageStore.whole)).toEqual({ '/y': 'archive' })
    })

    it('merge onto a whole value turns it into a map once; onto a non-object it refuses', async () => {
        const { send, last, holder } = setup()
        await send(set('picks', { '/a': 'keep' }))
        await send(merge('picks', { '/b': 'skip' }))
        expect(last().value).toEqual({ '/a': 'keep', '/b': 'skip' })
        expect(holder.document.presentationState.pageStore.picks).toEqual({ '/a': '"keep"', '/b': '"skip"' })
        await send(set('n', 3))
        await send(merge('n', { a: 1 }))
        expect(last()).toMatchObject({ ok: false, error: 'not a map' })
        expect(planStoreMerge(freshDocument(), 'p', { __proto__: null, constructor: 1 })).toMatchObject({ ok: false, error: 'bad key' })
        expect(planStoreMerge(freshDocument(), 'p', [1])).toMatchObject({ ok: false, error: 'not json' })
        expect(planStoreMerge(freshDocument(), 'p', {})).toMatchObject({ ok: false, error: 'not json' })
    })

    it('a removed key still counts against the key cap (no unbounded tombstones)', () => {
        let document = freshDocument()
        const keys = Object.fromEntries(Array.from({ length: CODE_PAGE_STORE_MAX_KEYS }, (_, i) => [`k${i}`, null]))
        document = applyProjectOps(document, [{ type: 'setPresentationState', payload: { patch: { pageStore: keys } } }])
        expect(planStoreSet(document, 'fresh', 1)).toMatchObject({ ok: false, error: 'too many keys' })
        expect(planStoreSet(document, 'k3', 1)).toMatchObject({ ok: true })
    })

    it('refuses bad keys, non-JSON values and unknown ops', async () => {
        const { send, last, sent } = setup()
        await send(set('../x', 1))
        expect(last()).toMatchObject({ ok: false, error: 'bad key' })
        await send(set('k', undefined))
        expect(last()).toMatchObject({ ok: false, error: 'not json' })
        await send(set('k', NaN))
        expect(last()).toMatchObject({ ok: false, error: 'not json' })
        await send(set('k', { when: new Date() }))
        expect(last()).toMatchObject({ ok: false, error: 'not json' })
        await send({ type: 'di-code-page-store', id: 'x', op: 'delete', key: 'k', secret: SECRET })
        expect(last()).toMatchObject({ ok: false, error: 'bad op' })
        expect(sent).toHaveLength(0)
        expect(isValidStoreKey('a'.repeat(64))).toBe(true)
        expect(isValidStoreKey('a'.repeat(65))).toBe(false)
        expect(isPlainJson({ a: [1, 'b', null, true] })).toBe(true)
    })

    it('answers from its own writes while the held document lags behind them', async () => {
        // Studio's copy of the document updates on the next render; the page view's on the
        // stream's echo. Until then the host still holds the OLD document.
        const lagging = freshDocument()
        const sent = []
        const frame = { postMessage: vi.fn() }
        let t = 0
        const handle = createCodePageStoreBridge({
        getSecret: () => SECRET,
            getFrameWindow: () => frame,
            getDocument: () => lagging,
            canWrite: () => true,
            commit: async (ops) => { sent.push(...ops); return { ok: true } },
            now: () => t
        })
        const send = (data) => handle({ source: frame, origin: 'null', data })
        const last = () => frame.postMessage.mock.calls.at(-1)[0]
        await send(set('a', 'X'))
        await send(get('a'))
        expect(last()).toMatchObject({ ok: true, found: true, value: 'X' })
        // remove, twice: both still go out as ops, none is skipped as "unchanged"
        await send(set('a', null))
        await send(get('a'))
        expect(last()).toMatchObject({ ok: true, found: false })
        await send(set('a', null))
        expect(sent.map((op) => op.payload.patch.pageStore.a)).toEqual(['"X"', null, null])
        // the held document never caught up: after the hold time it is believed again
        await send(set('b', 1))
        t = 10_001
        await send(get('b'))
        expect(last()).toMatchObject({ ok: true, found: false })
    })

    it('sends writes one at a time, in the order the page sent them', async () => {
        const order = []
        let release = null
        const frame = { postMessage: vi.fn() }
        const handle = createCodePageStoreBridge({
        getSecret: () => SECRET,
            getFrameWindow: () => frame,
            getDocument: () => freshDocument(),
            canWrite: () => true,
            commit: async (ops) => {
                const v = ops[0].payload.patch.pageStore.a
                order.push(`start ${v}`)
                if (v === '1') await new Promise((resolve) => { release = resolve })
                order.push(`end ${v}`)
                return { ok: true }
            }
        })
        const send = (data) => handle({ source: frame, origin: 'null', data })
        const first = send(set('a', 1))
        const second = send(set('a', 2))
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(order).toEqual(['start 1'])
        release()
        await Promise.all([first, second])
        expect(order).toEqual(['start 1', 'end 1', 'start 2', 'end 2'])
    })

    it('refuses keys an object treats as special', () => {
        expect(isValidStoreKey('__proto__')).toBe(false)
        expect(isValidStoreKey('constructor')).toBe(false)
        expect(planStoreSet(freshDocument(), '__proto__', 1)).toMatchObject({ ok: false, error: 'bad key' })
    })

    it('caps the bytes per page and the number of keys', () => {
        const doc = freshDocument()
        const big = 'x'.repeat(CODE_PAGE_STORE_MAX_BYTES)
        expect(planStoreSet(doc, 'k', big)).toMatchObject({ ok: false, error: 'too big' })
        expect(planStoreSet(doc, 'k', 'x'.repeat(1000))).toMatchObject({ ok: true })
        let full = doc
        for (let i = 0; i < CODE_PAGE_STORE_MAX_KEYS; i += 1) {
            full = applyProjectOps(full, [planStoreSet(full, `k${i}`, i).op])
        }
        expect(planStoreSet(full, 'one-more', 1)).toMatchObject({ ok: false, error: 'too many keys' })
        // replacing an existing key is still fine at the cap
        expect(planStoreSet(full, 'k0', 'again')).toMatchObject({ ok: true })
    })

    it('a page over the size cap can still remove and shrink, never grow (review 2 of #1432)', () => {
        const entry = 'y'.repeat(1000)
        const entries = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`/p${i}`, JSON.stringify(entry)]))
        const over = applyProjectOps(freshDocument(), [{ type: 'setPresentationState', payload: { patch: { pageStore: { picks: entries, note: '"big"' } } } }])
        expect(pageStoreBytes(readPageStore(over))).toBeGreaterThan(CODE_PAGE_STORE_MAX_BYTES)
        expect(planStoreMerge(over, 'picks', { '/p1': null })).toMatchObject({ ok: true })
        expect(planStoreMerge(over, 'picks', { '/p2': 'short' })).toMatchObject({ ok: true })
        expect(planStoreSet(over, 'note', null)).toMatchObject({ ok: true })
        expect(planStoreMerge(over, 'picks', { '/new': 'x' })).toMatchObject({ ok: false, error: 'too big' })
        expect(planStoreMerge(over, 'picks', { '/p3': entry + 'more' })).toMatchObject({ ok: false, error: 'too big' })
    })

    it('rate-limits reads and writes separately', async () => {
        let t = 0
        const now = () => t
        const { send, last } = setup({
            readLimiter: createStoreLimiter({ max: 2, now }),
            writeLimiter: createStoreLimiter({ max: 1, now })
        })
        await send(set('a', 1))
        await send(set('a', 2))
        expect(last()).toMatchObject({ ok: false, error: 'rate limited' })
        await send(get('a'))
        await send(get('a'))
        expect(last()).toMatchObject({ ok: true, value: 1 })
        await send(get('a'))
        expect(last()).toMatchObject({ ok: false, error: 'rate limited' })
        t = 1001
        await send(set('a', 3))
        expect(last()).toMatchObject({ ok: true, value: 3 })
    })

    it('ignores other sources, other origins and other message types', async () => {
        const { send, frame } = setup()
        await send(set('a', 1), { postMessage: vi.fn() })
        await send(set('a', 1), frame, 'https://evil.test')
        await send({ type: 'di-code-page-read', id: 'x', path: '/light/api/state' })
        expect(frame.postMessage).not.toHaveBeenCalled()
    })
})

describe('createDirectStoreCommitter', () => {
    const op = planStoreSet(freshDocument(), 'picks', { a: 1 }).op

    it('resends on the latest version after a 409 and applies locally once', async () => {
        const conflict = Object.assign(new Error('conflict'), { status: 409, data: { latestVersion: 7, pendingOps: [] } })
        const submit = vi.fn()
            .mockRejectedValueOnce(conflict)
            .mockResolvedValueOnce({ newVersion: 8 })
        const applyLocal = vi.fn()
        const commit = createDirectStoreCommitter({ projectId: 'p', getVersion: () => 3, submit, applyLocal })
        const result = await commit([op])
        expect(result).toEqual({ ok: true, version: 8 })
        expect(submit.mock.calls.map((c) => c[1])).toEqual([3, 7])
        // the same opId both times, so a retry after a lost answer is deduplicated by the server
        expect(submit.mock.calls[0][2][0].opId).toBe(submit.mock.calls[1][2][0].opId)
        expect(applyLocal).toHaveBeenCalledTimes(1)
        // with the version the server gave it, so the page view can skip what the stream already brought
        expect(applyLocal.mock.calls[0][1]).toBe(8)
    })

    it('gives up after 3 conflicts and says so', async () => {
        const conflict = Object.assign(new Error('conflict'), { status: 409, data: { latestVersion: 9 } })
        const submit = vi.fn().mockRejectedValue(conflict)
        const commit = createDirectStoreCommitter({ projectId: 'p', getVersion: () => 0, submit })
        expect(await commit([op])).toMatchObject({ ok: false, error: 'conflict' })
        expect(submit).toHaveBeenCalledTimes(3)
    })

    it('maps a 403 from the server to read only', async () => {
        const submit = vi.fn().mockRejectedValue(Object.assign(new Error('no'), { status: 403, data: { error: 'Forbidden' } }))
        const commit = createDirectStoreCommitter({ projectId: 'p', getVersion: () => 0, submit })
        expect(await commit([op])).toMatchObject({ ok: false, error: 'read only' })
    })
})
