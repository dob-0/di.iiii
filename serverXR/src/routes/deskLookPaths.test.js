// The Laser and Show desks load the new look from the Light desk's folder (../light/look.js, ../light/look.css and the
// two woff2 files look.css names). review-2 S2 (2026-11-29): if /light is not mounted where that relative path lands,
// every var(--di-*) is undefined and the desk loses its colours. This mounts the three desks the way index.js does
// (base path '/' and '/serverXR') and fetches every ../light/look.* the pages name, and every font look.css names, from
// where a browser would resolve it. Only files: nothing reads /light/api/state.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const express = require('express')
const { registerLightingRoutes } = require('./lightingRoutes.js')
const { registerLaserRoutes } = require('./laserRoutes.js')
const { registerShowDeskRoutes } = require('./showDeskRoutes.js')

const envBefore = { NODE_ENV: process.env.NODE_ENV, DI_LOCAL: process.env.DI_LOCAL }
const cleanups = []
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()()
  for (const [k, v] of Object.entries(envBefore)) { if (v == null) delete process.env[k]; else process.env[k] = v }
})

// index.js's own expressions for the three mounts (config.mountPath is basePath || '/').
const mounts = (mountPath) => {
  const under = (p) => `${mountPath || ''}${p}`.replace(/\/+/g, '/')
  return {
    light: [...new Set(['/light', under('/light')])],
    laser: [...new Set(['/laser', under('/laser')])],
    show: [...new Set([under('/show'), '/serverXR/show'])]
  }
}

const boot = async (mountPath) => {
  delete process.env.NODE_ENV
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dii-desklook-'))
  const m = mounts(mountPath)
  const app = express()
  const lane = registerLightingRoutes(app, { dataDir: dir, offline: true, log: () => {}, mountPaths: m.light })
  registerLaserRoutes(app, { dataDir: dir, mountPaths: m.laser, log: () => {} })
  registerShowDeskRoutes(app, { mountPaths: m.show })
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  cleanups.push(() => new Promise((r) => { lane?.close?.(); server.close(r); fs.rmSync(dir, { recursive: true, force: true }) }))
  return { origin: `http://127.0.0.1:${server.address().port}`, m }
}

const lookRefs = (html) => [...html.matchAll(/(?:src|href)="(\.\.\/light\/look\.[a-z]+)"/g)].map((x) => x[1])
const fontRefs = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/url\(\s*['"]?([^'")]+\.woff2)['"]?\s*\)/g)].map((x) => x[1])

describe('the Laser and Show desks find the new look at ../light/', () => {
  for (const mountPath of ['/', '/serverXR']) {
    it(`base path ${mountPath}: every page's look.js, look.css and its fonts answer 200 with the right type`, async () => {
      const { origin, m } = await boot(mountPath)
      // The Show desk alias /serverXR/show needs the desks under /serverXR (the install's base path); with base '/' its
      // ../laser/desk.css and ../light/* were never there (older than the look), so that one alias is checked only then.
      const pages = [...m.laser, ...m.show.filter((p) => mountPath === '/serverXR' || p !== '/serverXR/show')].map((p) => `${origin}${p}/`)
      let checked = 0
      for (const page of pages) {
        const res = await fetch(page)
        expect(res.status, page).toBe(200)
        const refs = lookRefs(await res.text())
        expect(refs.sort(), page).toEqual(['../light/look.css', '../light/look.js'])
        for (const ref of refs) {
          const url = new URL(ref, page)
          const file = await fetch(url)
          expect(file.status, `${page} -> ${url.pathname}`).toBe(200)
          expect(file.headers.get('content-type'), url.pathname).toMatch(ref.endsWith('.css') ? /text\/css/ : /javascript/)
          checked++
          if (!ref.endsWith('.css')) continue
          const fonts = fontRefs(await file.text())
          expect(fonts.length, url.pathname).toBe(2)
          for (const font of fonts) {
            const f = await fetch(new URL(font, url))
            expect(f.status, `${url.pathname} -> ${font}`).toBe(200)
            expect((await f.arrayBuffer()).byteLength).toBeGreaterThan(30000)
            checked++
          }
        }
      }
      expect(checked).toBe(pages.length * 4)
    })
  }
})
