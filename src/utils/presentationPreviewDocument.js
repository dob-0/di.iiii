export const PREVIEW_HOST_MESSAGE_TYPE = 'dii-preview'
export const PREVIEW_ENTER_EXHIBITION_KIND = 'enter-exhibition'
// Sent once, the first time a `?preview=1` code-mode page has SOME evidence
// it is alive: no <canvas> at all (ordinary DOM/CSS content paints on
// arrival, nothing to wait for), or a <canvas> whose surrounding DOM has
// changed at least once since load (a loading indicator ticking or being
// removed, new content appearing) — see PublicProjectViewer's
// CODE_PREVIEW_PAINT_TIMEOUT_MS for why this exists and why "the DOM never
// changes again" is not itself proof of anything either way.
export const PREVIEW_PAINT_CONFIRMED_KIND = 'preview-paint-confirmed'
// Sent once by a ?preview=1 page after it has loaded: how much of its first
// screen is picture (canvas, video, image, svg, background picture) rather than
// text. A text page (a run sheet, notes) has nothing to show as a thumbnail, so
// the card keeps its name instead (owner N10409). { kind, visual, ratio }
// Only the first screen counts, as that is what the thumbnail shows: a page
// whose pictures start below it reads as text.
export const PREVIEW_CONTENT_KIND = 'preview-content'
// At least this share of the first screen must be picture to count as visual.
export const PREVIEW_VISUAL_MIN_RATIO = 0.2

export const PREVIEW_ISSUE_CODES = {
    storageUnavailable: 'storage_unavailable',
    sandboxApiDenied: 'sandbox_api_denied'
}

// A srcdoc document inherits its base URL from the shell page that set it, so
// a bare `/serverXR/api/projects/<pid>/assets/<sha>` already resolves against
// whichever tier is actually serving the page. An absolute copy of that same
// path — baked in by hand (pasted from an address bar) or carried over from
// another tier by a copy/sync step — pins the page to the tier it was
// authored on instead. Stripping the origin at render time makes a document
// work on every tier regardless of how the reference got saved.
const SAME_ORIGIN_ASSET_URL_PATTERN = /(^|["'`(=])https?:\/\/[^\s"'`()<>]+?((?:\/serverXR)?\/api\/(?:projects|spaces)\/[^\s"'`()<>]+?\/assets\/[^\s"'`()<>]+)(?=["'`)>\s]|$)/gi

export const stripSameOriginAssetHosts = (html = '') =>
    String(html || '').replace(SAME_ORIGIN_ASSET_URL_PATTERN, (_match, lead, path) => `${lead}${path}`)

const STORAGE_ERROR_PATTERN = /(localstorage|sessionstorage|allow-same-origin|sandboxed document|securityerror|forbidden)/i
const SANDBOX_ERROR_PATTERN = /(sandbox|denied|securityerror|not allowed|blocked)/i

// the query comes off the address bar, so it is attacker-controllable: escaping
// `<` keeps a `</script>` in it from closing the bootstrap tag
const inlineJson = (value) => JSON.stringify(value ?? '').replace(/</g, '\\u003c')

const buildBootstrapScript = (pageQuery, pageOrigin, pageHash = '', bridgeSecret = '') => `(() => {
    const MESSAGE_TYPE = ${JSON.stringify(PREVIEW_HOST_MESSAGE_TYPE)};
    const ENTER_EXHIBITION_KIND = ${JSON.stringify(PREVIEW_ENTER_EXHIBITION_KIND)};
    const PAINT_CONFIRMED_KIND = ${JSON.stringify(PREVIEW_PAINT_CONFIRMED_KIND)};
    const CONTENT_KIND = ${JSON.stringify(PREVIEW_CONTENT_KIND)};
    const VISUAL_MIN_RATIO = ${JSON.stringify(PREVIEW_VISUAL_MIN_RATIO)};
    const ISSUE_CODES = ${JSON.stringify(PREVIEW_ISSUE_CODES)};
    const issueState = new Set();

    // srcdoc documents have no URL of their own, so location.search is always
    // empty inside a published page — a hand-over like /field?just=<word> would
    // arrive stripped. Hand the shell's query down explicitly instead.
    window.diiPageQuery = ${inlineJson(pageQuery)};
    try {
        window.diiPageParams = new URLSearchParams(window.diiPageQuery);
    } catch {
        window.diiPageParams = new URLSearchParams();
    }

    // …and for the same reason it cannot read its own host. A page that links
    // to a sibling page had no choice but to hardcode one, which is why
    // br_id_ge's rite embedded PRODUCTION's field even when the rite itself
    // was running on the dev tier — the tier could never rehearse itself. Read
    // this instead of writing a hostname down.
    window.diiPageOrigin = ${inlineJson(pageOrigin)};

    // …and its #fragment. A link like /dilijan#works ("back to the works") opened
    // the page at its top: the fragment stayed on the shell's address and the
    // srcdoc never saw it (owner 2026-10-23, N1248). Hand it down, and scroll to
    // the element it names once the page has laid itself out, the way a browser
    // does for a page with a URL of its own.
    // The secret this page shows its host on every bridge message
    // (components/codePageFrameSecret.js): a document the frame navigates to
    // never sees it, so it cannot speak for the page. Made per render, never
    // stored in the project.
    const BRIDGE_SECRET = ${inlineJson(bridgeSecret)};
    if (BRIDGE_SECRET) Object.defineProperty(window, 'diiBridgeSecret', { value: BRIDGE_SECRET, enumerable: false });

    window.diiPageHash = ${inlineJson(pageHash)};
    if (/^#[A-Za-z][\\w:.-]*$/.test(window.diiPageHash)) {
        const id = window.diiPageHash.slice(1);
        const go = () => { const el = document.getElementById(id); if (el) el.scrollIntoView({ block: 'start' }); };
        window.addEventListener('load', () => { go(); setTimeout(go, 400); }, { once: true });
    }

    // A ?preview=1 card thumbnail cannot ask this page "are you done loading"
    // — an author's own runtime is arbitrary code, unaware it is being asked.
    // What it CAN tell, from outside, without touching anything the author's
    // script owns (no canvas context grabbed, no storage read): whether the
    // DOM around a <canvas> is doing anything at all. Ordinary DOM/CSS
    // content (no canvas) is done the moment it exists — first paint IS the
    // whole page. A canvas-based piece (three.js and similar) usually shows
    // its own loading UI updating or disappearing as assets land; ONE such
    // change is enough evidence it is not dead. Silence forever either means
    // "finished, static, nothing left to redraw" or "hung mid-load" — those
    // two are indistinguishable from here, which is exactly why
    // PublicProjectViewer keeps a time limit as the backstop for this case.
    if (window.diiPageParams.get('preview') === '1') {
        let reported = false;
        const reportPainted = () => {
            if (reported) return;
            reported = true;
            try {
                window.parent?.postMessage({
                    source: MESSAGE_TYPE,
                    type: MESSAGE_TYPE,
                    kind: PAINT_CONFIRMED_KIND
                }, '*');
            } catch {
                // Ignore cross-context messaging failures in preview bootstrap.
            }
        };
        const watchForLife = () => {
            if (!document.querySelector('canvas')) {
                reportPainted();
                return;
            }
            try {
                const observer = new MutationObserver(() => {
                    observer.disconnect();
                    reportPainted();
                });
                observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
            } catch {
                // No MutationObserver (very old engine) — leave it to the
                // host's own time limit rather than guess.
            }
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', watchForLife, { once: true });
        } else {
            watchForLife();
        }
        // Picture or text? Measured once the page and its pictures have
        // loaded (plus a short settle for a script that draws late): the
        // on-screen area of drawn things, clipped to the first screen,
        // against the screen. Nested pictures can count twice; capped at 1.
        const measureContent = () => {
            try {
                const vw = window.innerWidth || 1;
                const vh = window.innerHeight || 1;
                let area = 0;
                const add = (el) => {
                    const b = el.getBoundingClientRect();
                    const w = Math.max(0, Math.min(b.right, vw) - Math.max(b.left, 0));
                    const h = Math.max(0, Math.min(b.bottom, vh) - Math.max(b.top, 0));
                    if (w >= 48 && h >= 48) area += w * h;
                };
                document.querySelectorAll('canvas,video,img,svg,iframe,object,embed').forEach(add);
                const all = [document.documentElement, document.body, ...(document.body ? document.body.querySelectorAll('*') : [])];
                for (const el of all) {
                    if (!el) continue;
                    const bg = getComputedStyle(el).backgroundImage;
                    if (bg && bg.indexOf('url(') !== -1) add(el);
                }
                const ratio = Math.min(1, area / (vw * vh));
                // A page that draws (canvas, video) anywhere is never called
                // text: it may still be loading what it draws.
                const draws = Boolean(document.querySelector('canvas,video'));
                return { visual: draws || ratio >= VISUAL_MIN_RATIO, ratio };
            } catch {
                return null;
            }
        };
        const reportContent = (reading) => {
            try {
                window.parent?.postMessage({
                    source: MESSAGE_TYPE,
                    type: MESSAGE_TYPE,
                    kind: CONTENT_KIND,
                    visual: reading.visual,
                    ratio: reading.ratio
                }, '*');
            } catch {
                // Cross-context messaging failed: the card keeps its preview.
            }
        };
        // Two readings, at load + 1.5 s and + 6 s: a page that fetches or
        // imports what it shows after 'load' gets a second chance. Text only
        // when both say text; measuring failed = say nothing (preview stays).
        const afterLoad = () => setTimeout(() => {
            const first = measureContent();
            if (!first) return;
            if (first.visual) { reportContent(first); return; }
            setTimeout(() => {
                const second = measureContent();
                if (second) reportContent(second);
            }, 4500);
        }, 1500);
        if (document.readyState === 'complete') afterLoad();
        else window.addEventListener('load', afterLoad, { once: true });
    }

    window.diiEnterExhibition = () => {
        try {
            window.parent?.postMessage({
                source: MESSAGE_TYPE,
                type: MESSAGE_TYPE,
                kind: ENTER_EXHIBITION_KIND
            }, '*');
        } catch {
            // Ignore cross-context messaging failures in preview bootstrap.
        }
    };

    const sendIssues = () => {
        try {
            window.parent?.postMessage({
                source: MESSAGE_TYPE,
                type: MESSAGE_TYPE,
                kind: 'issues',
                issues: Array.from(issueState)
            }, '*');
        } catch {
            // Ignore cross-context messaging failures in preview bootstrap.
        }
    };

    const addIssue = (code) => {
        if (!code || issueState.has(code)) return;
        issueState.add(code);
        sendIssues();
    };

    const getIssueCode = (value) => {
        const text = String(value ?? '');
        if (!text) return null;
        if (${STORAGE_ERROR_PATTERN}.test(text)) return ISSUE_CODES.storageUnavailable;
        if (${SANDBOX_ERROR_PATTERN}.test(text)) return ISSUE_CODES.sandboxApiDenied;
        return null;
    };

    const createMemoryStorage = () => {
        const store = new Map();
        return {
            get length() {
                return store.size;
            },
            clear() {
                store.clear();
            },
            getItem(key) {
                const normalizedKey = String(key);
                return store.has(normalizedKey) ? store.get(normalizedKey) : null;
            },
            key(index) {
                const keys = Array.from(store.keys());
                return keys[index] ?? null;
            },
            removeItem(key) {
                store.delete(String(key));
            },
            setItem(key, value) {
                store.set(String(key), String(value));
            }
        };
    };

    const installStorageShim = (name) => {
        try {
            const storage = createMemoryStorage();
            Object.defineProperty(window, name, {
                configurable: true,
                enumerable: true,
                writable: false,
                value: storage
            });
            if (window[name] !== storage) {
                throw new Error(name + ' shim could not be attached');
            }
        } catch (error) {
            addIssue(ISSUE_CODES.storageUnavailable);
            return false;
        }
        return true;
    };

    // The shim guards pages in OPAQUE frames, where touching window.localStorage
    // throws. With deviceAccess the frame has a real origin and real storage —
    // shimming there shadows it, so everything a page saves (the rite's last
    // crossing, any progress) evaporates on every load. Probe by WRITING —
    // some policies expose a Storage object that only throws on setItem —
    // and shim only where the native storage actually refuses.
    const nativeStorageWorks = (name) => {
        try {
            const storage = window[name];
            if (!storage) return false;
            const probeKey = '__dii_storage_probe__';
            storage.setItem(probeKey, '1');
            storage.removeItem(probeKey);
            return true;
        } catch {
            return false;
        }
    };

    if (!nativeStorageWorks('localStorage')) installStorageShim('localStorage');
    if (!nativeStorageWorks('sessionStorage')) installStorageShim('sessionStorage');

    // srcdoc documents inherit the parent shell's base URL, so a plain
    // href="#id" click would navigate this sandboxed iframe to the shell URL
    // (which cannot boot with an opaque origin) instead of scrolling.
    document.addEventListener('click', (event) => {
        const anchor = event.target?.closest?.('a[href^="#"]');
        if (!anchor) return;
        const href = anchor.getAttribute('href') || '';
        event.preventDefault();
        if (href.length < 2) return;
        const target = document.getElementById(href.slice(1));
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, true);

    window.addEventListener('error', (event) => {
        const code = getIssueCode(event?.error?.message || event?.message || '');
        if (!code) return;
        addIssue(code);
        event.preventDefault?.();
    }, true);

    window.addEventListener('unhandledrejection', (event) => {
        const reason = event?.reason?.message || event?.reason || '';
        const code = getIssueCode(reason);
        if (!code) return;
        addIssue(code);
        event.preventDefault?.();
    }, true);

    const originalConsoleError = console.error?.bind(console);
    if (originalConsoleError) {
        console.error = (...args) => {
            const code = args.map((value) => getIssueCode(value)).find(Boolean);
            if (code) {
                addIssue(code);
                return;
            }
            originalConsoleError(...args);
        };
    }

    const originalConsoleWarn = console.warn?.bind(console);
    if (originalConsoleWarn) {
        console.warn = (...args) => {
            const code = args.map((value) => getIssueCode(value)).find(Boolean);
            if (code) {
                addIssue(code);
                return;
            }
            originalConsoleWarn(...args);
        };
    }

    sendIssues();
})();`

const injectBootstrap = (documentSource, pageQuery, pageOrigin, pageHash, bridgeSecret) => {
    const bootstrapTag = `<script>${buildBootstrapScript(pageQuery, pageOrigin, pageHash, bridgeSecret)}</script>`
    const openHeadPattern = /<head(\s[^>]*)?>/i
    const openHtmlPattern = /<html(\s[^>]*)?>/i

    if (openHeadPattern.test(documentSource)) {
        return documentSource.replace(openHeadPattern, (match) => `${match}\n<meta charset="UTF-8" />\n${bootstrapTag}`)
    }

    if (openHtmlPattern.test(documentSource)) {
        return documentSource.replace(openHtmlPattern, (match) => `${match}\n<head>\n<meta charset="UTF-8" />\n${bootstrapTag}\n</head>`)
    }

    return `<!doctype html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${bootstrapTag}
</head>
<body>
${documentSource}
</body>
</html>`
}

// bridgeSecret: the surface's secret for the page bridges (components/codePageFrameSecret.js).
export function buildPresentationPreviewDocument(html = '', pageQuery = '', pageOrigin = '', pageHash = '', bridgeSecret = '') {
    const normalizedHtml = stripSameOriginAssetHosts(String(html || ''))
    return injectBootstrap(normalizedHtml, String(pageQuery || ''), String(pageOrigin || ''), String(pageHash || ''), String(bridgeSecret || ''))
}

export function getPreviewIssueMessage(code) {
    switch (code) {
    case PREVIEW_ISSUE_CODES.storageUnavailable:
        return 'Storage unavailable in sandboxed preview.'
    case PREVIEW_ISSUE_CODES.sandboxApiDenied:
        return 'A sandboxed browser API was denied in preview.'
    default:
        return 'Preview ran into a sandboxed browser limitation.'
    }
}

export function normalizePreviewIssues(issues = []) {
    const normalized = new Set()
    ;(Array.isArray(issues) ? issues : []).forEach((issue) => {
        if (typeof issue !== 'string') return
        if (issue === PREVIEW_ISSUE_CODES.storageUnavailable || issue === PREVIEW_ISSUE_CODES.sandboxApiDenied) {
            normalized.add(issue)
        }
    })
    return Array.from(normalized)
}

