// A code page's own loading picture.
//
// A visitor of a published code page waits on the platform's black ring until
// the app has booted and the page itself is here. A page that is a finished
// piece of its own (a shop, an invitation) may bring its own picture for that
// wait: a file called `loading.html` beside its index.html, plain HTML and CSS.
// It has to come with the shell — anything the app draws comes too late — so the
// page route (routes/ogRoutes.js) writes it into the body it sends.
//
// The author's markup NEVER becomes part of di's own document: it sits in an
// iframe with an EMPTY sandbox — no script, no same-origin, no forms, no links
// out. src/utils/ownLoading.js takes it away when the page is up; the CSS below
// does so by itself after 8 s, so a script that failed cannot leave a visitor
// behind a picture (the ring and its "still waiting" line are underneath).

const { resolveOpeningView } = require('../../shared/openingView.cjs')

const LOADING_FILE = 'loading.html'
const LOADING_ID = 'di-own-loading'
// The picture rides on every view of the page, before anything else: keep it small.
const MAX_LOADING_BYTES = 64 * 1024

const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The page's loading picture, or '' when it has none (or is not a code page).
function ownLoadingHtml(document) {
  const presentation = document?.presentationState
  // The viewer's own rule: files and no scene open as a code page, stored choice or not.
  if (!presentation || resolveOpeningView(document) !== 'code') return ''
  if (presentation.codeSourceType === 'url' && String(presentation.codeUrl || '').trim()) return ''
  const files = Array.isArray(presentation.codeFiles) ? presentation.codeFiles : []
  // Alone it is the page itself, not a picture in front of one.
  if (!files.some((f) => f?.name !== LOADING_FILE && /\.html$/.test(f?.name || ''))) return ''
  const html = files.find((f) => f?.name === LOADING_FILE)?.content
  if (typeof html !== 'string' || !html.trim() || Buffer.byteLength(html) > MAX_LOADING_BYTES) return ''
  return html
}

// The colour the frame has before its first paint: the picture's own
// theme-color, a plain hex value and nothing else. The tags first, each of a
// bounded length, then one look inside each: a single pattern over the whole
// file took minutes on 64 KB of unclosed tags, with the server standing still.
function groundOf(html) {
  const tag = (html.match(/<meta\b[^<>]{0,300}>/gi) || []).find((t) => /\bname=["']theme-color["']/i.test(t)) || ''
  return tag.match(/\bcontent=["'](#(?:[0-9a-f]{3}|[0-9a-f]{6}))["']/i)?.[1] || '#000'
}

function loadingFrame(html) {
  return `<style>@keyframes di-own-loading-end{to{opacity:0;visibility:hidden}}`
    + `#${LOADING_ID}{position:fixed;inset:0;width:100%;height:100%;border:0;z-index:10000;pointer-events:none;color-scheme:normal;transition:opacity .3s;animation:di-own-loading-end .3s 8s forwards}`
    + `#${LOADING_ID}.done{opacity:0}</style>`
    + `<iframe id="${LOADING_ID}" sandbox="" title="Loading" tabindex="-1" style="background:${groundOf(html)}" srcdoc="${escAttr(html)}"></iframe>`
}

// Right after <body>, so it is the first thing painted.
function injectLoading(shell, html) {
  if (!html) return shell
  return String(shell).replace(/<body[^>]*>/i, (tag) => `${tag}\n${loadingFrame(html)}`)
}

// Every opening of a public page asks for its picture, and most have none:
// remember the answer for as long as the document's file is the same one, so a
// large scene is not read again for nothing. `stat` and `read` are per project.
function createLoadingReader({ stat, read, max = 500 }) {
  const known = new Map()
  return async (spaceId, projectId) => {
    const key = `${spaceId}/${projectId}`
    const file = await stat(spaceId, projectId).catch(() => null)
    if (!file) return ''
    const tag = [file.ino, file.size, file.mtimeMs, file.ctimeMs].join(':')
    if (known.get(key)?.tag === tag) return known.get(key).html
    const html = ownLoadingHtml(await read(spaceId, projectId))
    known.delete(key)
    known.set(key, { tag, html })
    if (known.size > max) known.delete(known.keys().next().value)
    return html
  }
}

module.exports = { createLoadingReader, LOADING_FILE, LOADING_ID, MAX_LOADING_BYTES, ownLoadingHtml, injectLoading }
