import { describe, expect, it } from 'vitest'
import {
    buildPresentationPreviewDocument,
    getPreviewIssueMessage,
    PREVIEW_HOST_MESSAGE_TYPE,
    PREVIEW_ISSUE_CODES,
    PREVIEW_PAINT_CONFIRMED_KIND
} from './presentationPreviewDocument.js'

describe('presentationPreviewDocument', () => {
    it('wraps HTML fragments in a preview document with bootstrap messaging', () => {
        const result = buildPresentationPreviewDocument('<main>Hello world</main>')

        expect(result).toContain('<!doctype html>')
        expect(result).toContain('<main>Hello world</main>')
        expect(result).toContain(PREVIEW_HOST_MESSAGE_TYPE)
        expect(result).toContain('localStorage')
    })

    it('injects bootstrap into full documents without replacing the user body', () => {
        const result = buildPresentationPreviewDocument('<html><head><title>Demo</title></head><body><section>Body</section></body></html>')

        expect(result).toContain('<title>Demo</title>')
        expect(result).toContain('<section>Body</section>')
        expect(result).toContain(PREVIEW_HOST_MESSAGE_TYPE)
    })

    it('intercepts fragment-anchor clicks so the sandboxed iframe never navigates to the shell URL', () => {
        const result = buildPresentationPreviewDocument('<main><a href="#theme">Theme</a><section id="theme"></section></main>')

        expect(result).toContain('a[href^="#"]')
        expect(result).toContain('preventDefault')
        expect(result).toContain('scrollIntoView')
    })

    it('hands the shell #fragment down and scrolls to the element it names (N1248: "back to the works" opened at the top)', async () => {
        const { JSDOM } = await import('jsdom')
        const html = buildPresentationPreviewDocument('<!doctype html><html><head></head><body><div style="height:3000px"></div><section id="works">w</section></body></html>', '', 'https://x.test', '#works')
        expect(html).toContain('window.diiPageHash = "#works"')
        const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true })
        let scrolled = null
        dom.window.HTMLElement.prototype.scrollIntoView = function () { scrolled = this.id }
        dom.window.dispatchEvent(new dom.window.Event('load'))
        expect(scrolled).toBe('works')
        const evil = buildPresentationPreviewDocument('<p>x</p>', '', '', '#a</script><script>window.pwned=1</script>')
        const d2 = new JSDOM(evil, { runScripts: 'dangerously' })
        expect(d2.window.pwned).toBeUndefined()
    })

    it('puts the bridge secret on window.diiBridgeSecret, not enumerable (review of #1432, S1)', async () => {
        const { JSDOM } = await import('jsdom')
        const html = buildPresentationPreviewDocument('<p>x</p>', '', '', '', 'abc123')
        const dom = new JSDOM(html, { runScripts: 'dangerously' })
        expect(dom.window.diiBridgeSecret).toBe('abc123')
        expect(Object.keys(dom.window)).not.toContain('diiBridgeSecret')
        const none = new JSDOM(buildPresentationPreviewDocument('<p>x</p>'), { runScripts: 'dangerously' })
        expect(none.window.diiBridgeSecret).toBeUndefined()
    })

    it('hands the shell query down to the srcdoc page, which has no URL of its own', () => {
        const result = buildPresentationPreviewDocument('<main>Field</main>', '?just=bkyi')

        expect(result).toContain('window.diiPageQuery = "?just=bkyi"')
        expect(result).toContain('window.diiPageParams = new URLSearchParams(window.diiPageQuery)')
    })

    // A srcdoc page cannot read its own host any more than it can read its own
    // query, so every page that links to a sibling hardcoded one — and the dev
    // tier embedded production's copy, which means the tier could never rehearse
    // itself.
    it('hands the page the origin it is actually running on', () => {
        const result = buildPresentationPreviewDocument('<main>Rite</main>', '', 'https://dev.diiii.xyz')
        expect(result).toContain('window.diiPageOrigin = "https://dev.diiii.xyz"')
    })

    it('leaves diiPageOrigin an empty string when no origin is given', () => {
        const result = buildPresentationPreviewDocument('<main>Rite</main>')
        expect(result).toContain('window.diiPageOrigin = ""')
    })

    it('escapes the shell query so it cannot break out of the bootstrap script', () => {
        const result = buildPresentationPreviewDocument('<main>Field</main>', '?x=</script><script>alert(1)</script>')

        expect(result).not.toContain('<script>alert(1)</script>')
    })

    it('defaults the page query to an empty string when the host passes none', () => {
        const result = buildPresentationPreviewDocument('<main>Field</main>')

        expect(result).toContain('window.diiPageQuery = ""')
    })

    // The shim exists for opaque frames where storage access throws; when
    // deviceAccess grants a real origin the page must keep the REAL storage,
    // or everything it saves evaporates per load (the shim shadowed the rite's
    // crossing hand-off for weeks). Run the actual bootstrap both ways.
    const runBootstrap = (fakeWindow) => {
        const result = buildPresentationPreviewDocument('<main>Probe</main>')
        const script = /<script>([\s\S]*?)<\/script>/.exec(result)[1]
        const fakeDocument = { addEventListener: () => {}, getElementById: () => null }
        // eslint-disable-next-line no-new-func
        new Function('window', 'document', 'console', script)(fakeWindow, fakeDocument, { error: () => {}, warn: () => {} })
        return fakeWindow
    }

    it('keeps the native storage when it works (deviceAccess frames)', () => {
        const store = new Map()
        const native = {
            setItem: (k, v) => store.set(k, v),
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            removeItem: (k) => store.delete(k),
            key: () => null,
            clear: () => store.clear(),
            get length() { return store.size }
        }
        const win = { addEventListener: () => {} }
        Object.defineProperty(win, 'localStorage', { configurable: true, value: native })
        Object.defineProperty(win, 'sessionStorage', { configurable: true, value: native })

        runBootstrap(win)

        expect(win.localStorage).toBe(native)
        win.localStorage.setItem('held', 'proof')
        expect(store.get('held')).toBe('proof')
    })

    it('shims the storage only when native access throws (opaque frames)', () => {
        const win = { addEventListener: () => {} }
        Object.defineProperty(win, 'localStorage', {
            configurable: true,
            get() { throw new Error('SecurityError: access denied in sandboxed document') }
        })
        Object.defineProperty(win, 'sessionStorage', {
            configurable: true,
            get() { throw new Error('SecurityError: access denied in sandboxed document') }
        })

        runBootstrap(win)

        expect(() => win.localStorage.setItem('a', '1')).not.toThrow()
        expect(win.localStorage.getItem('a')).toBe('1')
    })

    it('maps known issue codes to concise host messages', () => {
        expect(getPreviewIssueMessage(PREVIEW_ISSUE_CODES.storageUnavailable)).toContain('Storage unavailable')
        expect(getPreviewIssueMessage(PREVIEW_ISSUE_CODES.sandboxApiDenied)).toContain('sandboxed browser API')
    })

    // PublicProjectViewer's code-preview timeout is a backstop, not the real
    // signal — this is the real signal. First version of the fix had none at
    // all (a plain clock, no way to cancel it), which swapped out EVERY code
    // preview, including one that painted fine in 2s, the moment enough real
    // time passed — caught by screenshotting real content, not by a test, so
    // this one pins the actual bootstrap behaviour rather than the component's
    // side of the contract alone.
    describe('the preview paint-watcher (?preview=1 only)', () => {
        const runPaintWatcher = (bodyHtml, pageQuery = '?preview=1') => {
            const container = window.document.createElement('div')
            container.innerHTML = bodyHtml
            const fakeDocument = {
                readyState: 'complete',
                addEventListener: () => {},
                querySelector: (selector) => container.querySelector(selector),
                documentElement: container
            }
            const posted = []
            const fakeWindow = {
                addEventListener: () => {},
                parent: { postMessage: (message) => posted.push(message) }
            }
            const result = buildPresentationPreviewDocument('<main>Field</main>', pageQuery)
            const script = /<script>([\s\S]*?)<\/script>/.exec(result)[1]
            // eslint-disable-next-line no-new-func
            new Function('window', 'document', 'console', script)(fakeWindow, fakeDocument, { error: () => {}, warn: () => {} })
            return { container, posted }
        }

        // The bootstrap always posts its own unrelated 'issues' message
        // (sandbox storage/API probing, unconditional) — every assertion here
        // is scoped to PAINT_CONFIRMED_KIND specifically, not "nothing at all
        // was posted".
        const paintConfirmations = (posted) => posted.filter((message) => message.kind === PREVIEW_PAINT_CONFIRMED_KIND)

        it('reports a sign of life immediately for a page with no canvas — first paint IS the whole page', () => {
            const { posted } = runPaintWatcher('<h1>a bridge between worlds</h1>')
            expect(paintConfirmations(posted)).toEqual([{
                source: PREVIEW_HOST_MESSAGE_TYPE,
                type: PREVIEW_HOST_MESSAGE_TYPE,
                kind: PREVIEW_PAINT_CONFIRMED_KIND
            }])
        })

        it('does not run at all outside ?preview=1 — a live visitor is never asked to prove anything', () => {
            const { posted } = runPaintWatcher('<h1>a bridge between worlds</h1>', '')
            expect(paintConfirmations(posted)).toHaveLength(0)
        })

        it('stays silent for a canvas-based page whose DOM never changes — indistinguishable from finished-and-static, so it says nothing rather than guess', async () => {
            const { posted } = runPaintWatcher('<canvas></canvas><div id="pct">INITIALIZING SPACE... 0%</div>')
            await new Promise((resolve) => setTimeout(resolve, 0))
            expect(paintConfirmations(posted)).toHaveLength(0)
        })

        it('reports a sign of life the first time a canvas-based page changes its own DOM', async () => {
            const { container, posted } = runPaintWatcher('<canvas></canvas><div id="pct">0%</div>')
            await new Promise((resolve) => setTimeout(resolve, 0))
            expect(paintConfirmations(posted)).toHaveLength(0)

            container.querySelector('#pct').textContent = '34%'
            await new Promise((resolve) => setTimeout(resolve, 0))

            expect(paintConfirmations(posted)).toEqual([{
                source: PREVIEW_HOST_MESSAGE_TYPE,
                type: PREVIEW_HOST_MESSAGE_TYPE,
                kind: PREVIEW_PAINT_CONFIRMED_KIND
            }])
        })
    })

    // A page copied between tiers (or hand-authored with a pasted absolute
    // URL) keeps pointing at the tier it was saved on — the asset id may not
    // even exist on the tier now serving the page. srcdoc inherits the
    // shell's base URL, so the relative form always resolves correctly.
    describe('stripSameOriginAssetHosts (via buildPresentationPreviewDocument)', () => {
        it('strips the dev tier\'s absolute host from a project asset src', () => {
            const result = buildPresentationPreviewDocument(
                '<img src="https://dev.diiii.xyz/serverXR/api/projects/p1/assets/abc123.png">'
            )
            expect(result).toContain('src="/serverXR/api/projects/p1/assets/abc123.png"')
            expect(result).not.toContain('dev.diiii.xyz')
        })

        it('strips a prod host baked into a document served on any tier', () => {
            const result = buildPresentationPreviewDocument(
                '<img src="https://diiii.xyz/serverXR/api/projects/p1/assets/abc123.png">'
            )
            expect(result).toContain('src="/serverXR/api/projects/p1/assets/abc123.png"')
            expect(result).not.toContain('diiii.xyz')
        })

        it('strips a host from a CSS url() reference to a space asset', () => {
            const result = buildPresentationPreviewDocument(
                '<style>body{background:url(https://dev.diiii.xyz/serverXR/api/spaces/main/assets/xyz.jpg)}</style>'
            )
            expect(result).toContain('url(/serverXR/api/spaces/main/assets/xyz.jpg)')
        })

        it('strips a host from an asset path with no /serverXR mount prefix', () => {
            const result = buildPresentationPreviewDocument(
                '<img src="https://diiii.xyz/api/projects/p1/assets/abc123.png">'
            )
            expect(result).toContain('src="/api/projects/p1/assets/abc123.png"')
        })

        it('leaves an already-relative asset reference untouched', () => {
            const result = buildPresentationPreviewDocument(
                '<img src="/serverXR/api/projects/p1/assets/abc123.png">'
            )
            expect(result).toContain('src="/serverXR/api/projects/p1/assets/abc123.png"')
        })

        it('leaves unrelated absolute URLs (og:image, external links) alone', () => {
            const result = buildPresentationPreviewDocument(
                '<a href="https://diiii.xyz">diiii.xyz</a><meta property="og:image" content="https://diiii.xyz/suite/og-image.png">'
            )
            expect(result).toContain('href="https://diiii.xyz"')
            expect(result).toContain('content="https://diiii.xyz/suite/og-image.png"')
        })
    })
})
