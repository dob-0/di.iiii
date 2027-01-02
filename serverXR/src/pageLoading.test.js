// @vitest-environment node
// A code page's own loading picture: it reaches the visitor with the shell,
// locked in an empty sandbox, and every other page keeps the shell untouched.
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { resolveOpeningView } from '../../src/shared/openingView.js'

const require = createRequire(import.meta.url)
const express = require('express')
const shared = require('../../shared/openingView.cjs')
const { createLoadingReader, ownLoadingHtml, injectLoading, MAX_LOADING_BYTES } = require('./pageLoading')
const { registerOgRoutes } = require('./routes/ogRoutes')

const SHELL = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body class="x">\n<div id="root"></div></body></html>'
const PICTURE = '<meta name="theme-color" content="#cacaca"><style>p{color:red}</style><p title="a">Toys & co</p>'
const page = (files, more = {}) => ({ presentationState: { entryView: 'code', codeSourceType: 'html', codeFiles: files, ...more } })
const INDEX = { name: 'index.html', content: '<h1>Shop</h1>' }
const LOADING = { name: 'loading.html', content: PICTURE }

describe('ownLoadingHtml', () => {
  it('is the loading.html beside a code page', () => {
    expect(ownLoadingHtml(page([INDEX, LOADING]))).toBe(PICTURE)
  })
  it('is nothing for a page without one, a scene, a page from elsewhere, or a loading.html that is the page', () => {
    expect(ownLoadingHtml(page([INDEX]))).toBe('')
    expect(ownLoadingHtml({ ...page([INDEX, LOADING], { entryView: 'scene' }), entities: [{ id: 'e' }] })).toBe('')
    expect(ownLoadingHtml(page([INDEX, LOADING], { entryView: 'fixed-camera' }))).toBe('')
    expect(ownLoadingHtml(page([INDEX, LOADING], { codeSourceType: 'url', codeUrl: 'https://example.org' }))).toBe('')
    expect(ownLoadingHtml(page([LOADING]))).toBe('')
    expect(ownLoadingHtml(null)).toBe('')
  })
  it('follows the viewer: files put in through the Files window, with the default entryView, are a code page', () => {
    expect(ownLoadingHtml(page([INDEX, LOADING], { entryView: 'scene' }))).toBe(PICTURE)
  })
  it('decides what a project opens as exactly like the viewer', () => {
    const files = [[], [INDEX]], some = [undefined, [], [{ id: 'x' }]]
    for (const entryView of [undefined, 'scene', 'code', 'fixed-camera']) for (const codeFiles of files) for (const codeHtml of ['', ' ', '<p>']) for (const codeUrl of ['', 'https://example.org']) for (const entities of some) for (const nodes of some) {
      const doc = { presentationState: { entryView, codeFiles, codeHtml, codeUrl }, entities, nodes }
      expect(shared.resolveOpeningView(doc), JSON.stringify(doc)).toBe(resolveOpeningView(doc))
    }
    expect(shared.resolveOpeningView(null)).toBe(resolveOpeningView(null))
  })
  it('leaves out a picture that is too heavy to ride on every view', () => {
    expect(ownLoadingHtml(page([INDEX, { name: 'loading.html', content: 'x'.repeat(MAX_LOADING_BYTES + 1) }]))).toBe('')
  })
})

describe('injectLoading', () => {
  it('puts the picture first in the body, in a frame that may do nothing', () => {
    const html = injectLoading(SHELL, PICTURE)
    expect(html).toMatch(/<body class="x">\n<style>/)
    expect(html).toContain('<iframe id="di-own-loading" sandbox="" ')
    expect(html).toContain('style="background:#cacaca"')
    expect(html.indexOf('di-own-loading')).toBeLessThan(html.indexOf('id="root"'))
  })
  it('never lets the author’s markup out of the frame', () => {
    const html = injectLoading(SHELL, '"></iframe><script>alert(1)</script>$&$`<meta name="theme-color" content="#fff;}x">')
    expect(html).not.toContain('<script>alert')
    expect(html).toContain('srcdoc="&quot;&gt;&lt;/iframe&gt;&lt;script&gt;alert(1)&lt;/script&gt;$&amp;$`')
    expect(html).toContain('style="background:#000"')
  })
  it('is quick on a file made to be slow: unclosed tags up to the limit', () => {
    for (const part of ['<meta name="theme-color" ', '<meta ', '<meta name="theme-color" content="#', '<'.repeat(40), `<meta ${'a '.repeat(140)}`]) {
      const html = part.repeat(Math.ceil(MAX_LOADING_BYTES / part.length)).slice(0, MAX_LOADING_BYTES)
      const start = performance.now()
      injectLoading(SHELL, html)
      expect(performance.now() - start, part.slice(0, 40)).toBeLessThan(250)
    }
  })
  it('sends the shell as it was when there is no picture', () => {
    expect(injectLoading(SHELL, '')).toBe(SHELL)
  })
})

describe('createLoadingReader', () => {
  it('reads a document once until its file changes', async () => {
    let file = { ino: 1, size: 10, mtimeMs: 1, ctimeMs: 1 }, files = [INDEX], reads = 0
    const ask = createLoadingReader({ stat: async () => file, read: async () => { reads++; return page(files) } })
    expect(await ask('s', 'p')).toBe('')
    expect(await ask('s', 'p')).toBe('')
    expect(reads).toBe(1)
    files = [INDEX, LOADING]; file = { ...file, ino: 2 }
    expect(await ask('s', 'p')).toBe(PICTURE)
    expect(await ask('s', 'p')).toBe(PICTURE)
    expect(reads).toBe(2)
  })
  it('has nothing for a project without a document, and forgets the oldest over its limit', async () => {
    let reads = 0
    expect(await createLoadingReader({ stat: async () => { throw new Error('none') }, read: async () => { reads++ } })('s', 'p')).toBe('')
    const ask = createLoadingReader({ max: 2, stat: async () => ({ ino: 1 }), read: async () => { reads++; return page([INDEX]) } })
    for (const id of ['a', 'b', 'c', 'c', 'a']) await ask('s', id)
    expect(reads).toBe(4)
  })
})

describe('the page route', () => {
  const ask = async (path) => {
    const asked = []
    const app = express()
    const { renderPage } = registerOgRoutes(express.Router(), {
      loadSpaceMeta: async (h) => ({
        shop: { id: 'shop', label: 'Shop', isPublic: true, publishedProjectId: 'front' },
        hidden: { id: 'hidden', label: 'Hidden', isPublic: false, publishedProjectId: 'front' }
      })[h] || null,
      resolveProject: async (space, project) => (project === 'toys' ? { title: 'Toys' } : null),
      loadShell: async () => SHELL,
      loadLoading: async (space, project) => { asked.push(`${space}/${project}`); return PICTURE },
      siteOrigin: 'https://diiii.xyz'
    })
    app.get('/*splat', (req, res, next) => { renderPage(req, req.path).then((p) => res.status(p.status).send(p.html)).catch(next) })
    app.get('/', (req, res, next) => { renderPage(req, '/').then((p) => res.send(p.html)).catch(next) })
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
    try {
      const body = await (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).text()
      return { asked, has: body.includes('di-own-loading') }
    } finally { server.close() }
  }
  it('brings it on the project’s address, its clean ?embed=1 link and the front door', async () => {
    expect(await ask('/shop/p/toys')).toEqual({ asked: ['shop/toys'], has: true })
    expect(await ask('/shop')).toEqual({ asked: ['shop/front'], has: true })
    expect(await ask('/shop/p/toys?embed=1')).toEqual({ asked: ['shop/toys'], has: true })
  })
  it('does not on a card thumbnail, a private space, a deeper address or the front page', async () => {
    for (const path of ['/shop/p/toys?preview=1', '/hidden', '/hidden/p/toys', '/shop/p/toys/more', '/shop/p/none', '/']) {
      expect(await ask(path), path).toEqual({ asked: [], has: false })
    }
  })
})
