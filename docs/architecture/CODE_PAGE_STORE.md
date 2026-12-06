# A code page keeps its own values in the project

A code page (a project's page in code mode) runs in a sandboxed `srcdoc` iframe with origin `null`.
Its `localStorage` there is a memory shim (`src/utils/presentationPreviewDocument.js`, the
`storage_unavailable` note stays): whatever the page puts there is gone on reload and never reaches
another machine. A page that must KEEP something (picks, a checklist, a last position) asks its host.

The host keeps the value in the PROJECT DOCUMENT, through the project's normal write path (ops):
`document.presentationState.pageStore = { [key]: '<JSON text>' }`. So a reload, `di follow`, dev and
every machine that follows the space see the same value. Code: `src/components/codePageStoreBridge.js`;
tests: `src/components/codePageStoreBridge.test.js` (rules) and
`serverXR/src/codePageStoreContracts.test.js` (set -> reload -> get through a real serverXR).

## Messages

| direction | message |
|---|---|
| page -> host | `{ type: 'di-code-page-store', id, op: 'get', key }` |
| page -> host | `{ type: 'di-code-page-store', id, op: 'set', key, value }` (`value: null` removes the key) |
| host -> page | `{ type: 'di-code-page-store-result', id, ok, value, found?, queued?, error?, reason? }` |

`error` is one of: `no store` (this view keeps nothing), `read only`, `rate limited`, `bad key`,
`bad op`, `not json`, `too big`, `too many keys`, `conflict`, `write failed`. `reason` says why in words.

## Rules

| rule | value |
|---|---|
| who may read | anyone who sees the page |
| who may write | only a viewer who may edit the project (`canEditSession`); the server's editor gate on `POST /api/projects/:id/ops` is the final word. A read-only viewer, a card thumbnail (`?preview=1`) or an embedded page gets `ok: false, error: 'read only'` with a reason |
| values | JSON only: null, true/false, finite numbers, strings, arrays, plain objects, depth <= 32. Anything else is refused, never silently changed |
| key | 1-64 characters of `A-Z a-z 0-9 _ - . :` |
| size | at most 256 KB of key + JSON text per page in all; at most 64 keys |
| rate | 20 reads and 5 writes per second per frame; more answer `rate limited` (every write is one op in the project's history) |
| a set | REPLACES the key's value (stored as JSON text, so the patch never merges two objects). Every set is sent, one at a time per frame, in the page's order; until the host's copy of the document shows a write (next render in Studio, the stream's echo in the page view; at most 10 s), `get` answers from that write |
| conflicts | a set is a one-key patch and commutes with every other edit. The page view resends it on the server's `latestVersion` after a 409, at most 3 tries. Studio sends it through its own sync queue (kept in the browser, rebased on 409) and outside the undo history: Ctrl+Z never undoes a page's kept value |
| origin | only messages from the page's own iframe, origin `null` (or di's own origin when the page has device access) |
| where checked | key, JSON, size and rate are checked by the host (di's own code), not by the server: anyone with edit rights can already write any op through the API |
| keys refused | `__proto__`, `constructor`, `prototype` (an object would drop them silently) |

## Known limits (open)

- A page that saves on every slider move makes one op per write (5 per second at most): the project's
  history grows with it. Save on a click or a pause, not on every move. Host-side coalescing is not built.
- Tools that read the whole document, change it and PUT it back (space code push, GitHub sync, tier sync,
  vendor CDN) drop any value kept between their read and their write. This is true of every edit, not only
  of kept values.

## Where it is wired

| surface | keeps values |
|---|---|
| Studio code pane (`StudioPresentationSurface`) | yes, through the Studio's sync queue (`onPageStoreOps`) |
| the page view `/<space>/p/<id>` and the public viewer (`PublicProjectViewer`) | yes, ops straight to the project; not in a preview card or an embed |
| the old editor's code canvas (`PresentationCanvas`) | no: answers `no store` |

## Helper for a page

Paste into the page. `diStore.get(key)` and `diStore.set(key, value)` return promises; outside di
(a file opened alone) they fall back to `localStorage`, so the page still works on its own.

```html
<script>
const diStore = (() => {
    const pending = new Map()
    let n = 0
    const inDi = window.parent !== window
    window.addEventListener('message', (event) => {
        const data = event.data
        if (event.source !== window.parent || data?.type !== 'di-code-page-store-result') return
        const done = pending.get(data.id)
        if (!done) return
        pending.delete(data.id)
        data.ok ? done.resolve(data.value) : done.reject(Object.assign(new Error(data.reason || data.error), { code: data.error }))
    })
    const ask = (op, key, value) => new Promise((resolve, reject) => {
        const id = `s${Date.now()}-${n++}`
        pending.set(id, { resolve, reject })
        window.parent.postMessage({ type: 'di-code-page-store', id, op, key, value }, '*')
        setTimeout(() => pending.has(id) && (pending.delete(id), reject(Object.assign(new Error('no answer'), { code: 'timeout' }))), 8000)
    })
    const local = {
        get: async (key) => JSON.parse(localStorage.getItem(key) ?? 'null'),
        set: async (key, value) => (value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)), value)
    }
    return inDi ? { get: (key) => ask('get', key), set: (key, value) => ask('set', key, value) } : local
})()

// use:
// const picks = (await diStore.get('picks')) || {}
// picks['/home/dob/work'] = 'keep'
// await diStore.set('picks', picks)   // rejects with err.code 'read only' for a viewer who may not edit
</script>
```

A page shown where nothing keeps values (the old editor) gets `err.code === 'no store'`; it may keep
working from memory and say that its picks are not saved.
