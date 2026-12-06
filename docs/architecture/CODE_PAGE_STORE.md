# A code page keeps its own values in the project

A code page (a project's page in code mode) runs in a sandboxed `srcdoc` iframe with origin `null`.
Its `localStorage` there is a memory shim (`src/utils/presentationPreviewDocument.js`, the
`storage_unavailable` note stays): whatever the page puts there is gone on reload and never reaches
another machine. A page that must KEEP something (picks, a checklist, a last position) asks its host.

The host keeps the value in the PROJECT DOCUMENT, through the project's normal write path (ops):
`document.presentationState.pageStore = { [key]: '<JSON text>' | { [entry]: '<JSON text>' } }`. So a reload, `di follow`, dev and
every machine that follows the space see the same value. Code: `src/components/codePageStoreBridge.js`;
tests: `src/components/codePageStoreBridge.test.js` (rules) and
`serverXR/src/codePageStoreContracts.test.js` (set -> reload -> get through a real serverXR).

## Messages

| direction | message |
|---|---|
| page -> host | `{ type: 'di-code-page-store', id, op: 'get', key, secret }` |
| page -> host | `{ type: 'di-code-page-store', id, op: 'set', key, value, secret }` (`value: null` removes the key) |
| page -> host | `{ type: 'di-code-page-store', id, op: 'merge', key, value: { entry: v \| null }, secret }` |
| host -> page | `{ type: 'di-code-page-store-result', id, ok, value, found?, queued?, error?, reason? }` |

`secret` is `window.diiBridgeSecret`, which the host writes into the page's srcdoc when it draws it
(`src/components/codePageFrameSecret.js`). It is made in the browser for that render and never stored.

`error` is one of: `refused` (no or wrong secret), `no store` (this view keeps nothing), `read only`,
`rate limited`, `bad key`, `bad op`, `not json`, `not a map`, `too big`, `too many keys`, `conflict`,
`write failed`. `reason` says why in words.

### set or merge

- `set(key, value)` stores the whole value; the last writer wins. Right for one value one person changes.
- `merge(key, { entry: value })` keeps the key as a map and changes only the entries it names
  (`{ entry: null }` removes one). The op is the nested patch `{ pageStore: { key: { entry: text } } }`,
  which the project's merge patch applies entry by entry on whatever version the server holds: two
  machines that change different entries both keep theirs, with no read and nothing to retry. The answer
  is the whole map as this host sees it (other machines' entries that already arrived included). Use it
  for picks per folder, a checklist, anything a page open on two machines changes.
- Why merge and not compare-and-set: a compare would run against the host's copy of the document, which
  can lag behind another machine's write, so it cannot be atomic without a new server op; and every
  conflict would cost the page a re-read and a retry. The merge needs neither and no server change.
- A `merge` onto a key that a `set` filled with an object turns it into a map once (that one write sends
  every entry). Onto a number, string or array it answers `not a map`.

## Rules

| rule | value |
|---|---|
| who may read | anyone who sees the page, a card thumbnail (`?preview=1`) too: the thumbnail draws with the kept values |
| who may write | only a viewer who may edit the project (`canEditSession`); the server's editor gate on `POST /api/projects/:id/ops` is the final word. A read-only viewer, a card thumbnail (`?preview=1`), an embedded page (`?embed=1`) or a page view shown inside another site's frame (any ancestor not on di's own origin; di's own hub card may write) gets `ok: false, error: 'read only'` with a reason |
| values | JSON only: null, true/false, finite numbers, strings, arrays, plain objects, depth <= 32. Anything else is refused, never silently changed |
| key | 1-64 characters of `A-Z a-z 0-9 _ - . :` |
| entry (merge) | 1-1024 characters of any text (a folder path fits), not `__proto__`, `constructor`, `prototype` |
| size | at most 256 KB of key + entry + JSON text per page in all; at most 64 keys. A write that does not make the page bigger is always taken (a page over a cap can still remove and shrink). A removed key or entry stays as `null` in the document and still counts: reuse key names rather than making new ones |
| rate | 20 reads and 5 writes per second per frame; more answer `rate limited` (every write is one op in the project's history) |
| a set | REPLACES the key's value (stored as JSON text, so the patch never merges two objects). Every set is sent, one at a time per frame, in the page's order; until the host's copy of the document shows a write (next render in Studio, the stream's echo in the page view; at most 10 s), `get` answers from that write |
| conflicts | a set is a one-key patch and commutes with every other edit. The page view resends it on the server's `latestVersion` after a 409, at most 3 tries. Studio sends it through its own sync queue (kept in the browser, rebased on 409) and outside the undo history: Ctrl+Z never undoes a page's kept value |
| origin | only messages from the page's own iframe, origin `null` (or di's own origin when the page has device access) |
| secret (device access) | a page with device access (`allow-same-origin`) runs on di's own origin: a document its frame goes to on di's origin can read the host and the secret. The secret protects only sandboxed pages |
| secret | every message carries `secret: window.diiBridgeSecret`. Why: a document the frame navigates to (a link the page follows, a `data:` URL, any site) is ALSO origin `null` in the same frame window, so the origin cannot tell it from the page; it never saw the srcdoc, so it cannot know the secret. The status reads (`di-code-page-read`) take the secret too. A page whose code names `diiBridgeSecret` gets no read without it; a page written before the secret sends none and is served as before (open: such a page's reads are still answered to a document its frame navigated to; it closes when the page sends the secret) |
| where checked | key, JSON, size and rate are checked by the host (di's own code), not by the server: anyone with edit rights can already write any op through the API |
| keys refused | `__proto__`, `constructor`, `prototype` (an object would drop them silently) |

## Known limits (open)

- No change event: a page sees another machine's entries on its next `get` or `merge` answer, not at once.
- Caps (keys, bytes, rate) are checked per frame on each machine, by the host, not by the server: two
  machines can each fill a page up to the cap. Anyone with edit rights can already write any op.
- In Studio a write answers `ok: true, queued: true` once it is in the Studio's sync queue; a later
  refusal by the server (403, validation) does not reach the page.
- A URL-source page (`codeUrl`) gets no store: its frame has no secret; the helper's call times out.
- A page that saves on every slider move makes one op per write (5 per second at most): the project's
  history grows with it. Save on a click or a pause, not on every move. Host-side coalescing is not built.
- Tools that read the whole document, change it and PUT it back (space code push, GitHub sync, tier sync,
  vendor CDN) drop any value kept between their read and their write. This is true of every edit, not only
  of kept values.

## Where it is wired

| surface | keeps values |
|---|---|
| Studio code pane (`StudioPresentationSurface`) | yes, through the Studio's sync queue (`onPageStoreOps`) |
| the page view `/<space>/p/<id>` and the public viewer (`PublicProjectViewer`) | yes, ops straight to the project; a preview card reads only; an embed or a framed page view reads only |
| the old editor's code canvas (`PresentationCanvas`) | no: answers `no store` |

## Helper for a page

Paste into the page. `diStore.get(key)` and `diStore.set(key, value)` return promises; outside di
(a file opened alone) they fall back to `localStorage`, so the page still works on its own.

```html
<script>
const diStore = (() => {
    const pending = new Map()
    let n = 0
    const inDi = window.parent !== window && typeof window.diiBridgeSecret === 'string'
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
        window.parent.postMessage({ type: 'di-code-page-store', id, op, key, value, secret: window.diiBridgeSecret }, '*')
        setTimeout(() => pending.has(id) && (pending.delete(id), reject(Object.assign(new Error('no answer'), { code: 'timeout' }))), 8000)
    })
    const readLocal = (key) => JSON.parse(localStorage.getItem(key) ?? 'null')
    const local = {
        get: async (key) => readLocal(key),
        set: async (key, value) => (value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)), value),
        merge: async (key, changes) => {
            const map = { ...(readLocal(key) || {}) }
            for (const [entry, value] of Object.entries(changes)) value === null ? delete map[entry] : (map[entry] = value)
            localStorage.setItem(key, JSON.stringify(map))
            return map
        }
    }
    return inDi
        ? { get: (key) => ask('get', key), set: (key, value) => ask('set', key, value), merge: (key, changes) => ask('merge', key, changes) }
        : local
})(); // the semicolon matters: a page line that starts with ( would call the helper

// use (a map that two machines change: merge, never read-change-set):
// let picks = (await diStore.get('picks')) || {}
// picks = await diStore.merge('picks', { '/data/music': 'keep' })   // the whole map back, other machines' entries too
// await diStore.merge('picks', { '/data/music': null })              // removes one entry
// rejects with err.code 'read only' for a viewer who may not edit
</script>
```

A page shown where nothing keeps values (the old editor) gets `err.code === 'no store'`; it may keep
working from memory and say that its picks are not saved.
