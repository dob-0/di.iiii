// @vitest-environment jsdom
// The desks' new look (2026-11-29, owner N8230/N8231: "fix the design in every UI, light show studio every desk").
// The Light, Laser and Show desks do not load the web app's base.css, so they carry the spine tokens they use (look.css)
// and the two typefaces (fonts/) themselves. This pins: 1. the tokens are base.css's values, 2. the fonts are
// public/fonts' bytes (offline show machine), 3. every desk loads the look switch before its first stylesheet,
// 4. the old skin is kept whole under data-look="classic", 5. look.js reads ?look= then localStorage di.look.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../../..')
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8')
const base = read(repo, 'src/styles/base.css')
const look = read(here, 'look.css')
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
const tokensOf = (css, selector) => {
  const at = stripComments(css).indexOf(selector + ' {')
  const body = stripComments(css).slice(at).split('}')[0]
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}
const baseTokens = Object.fromEntries([...stripComments(base).matchAll(/(--di-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

describe('the spine tokens the desks repeat', () => {
  const mine = tokensOf(look, ':root')
  it('are many, and each one has base.css\'s exact value', () => {
    expect(Object.keys(mine).length).toBeGreaterThanOrEqual(15)
    for (const [k, v] of Object.entries(mine)) expect([k, v]).toEqual([k, baseTokens[k]])
  })
})

describe('the typefaces are on the desk, offline', () => {
  for (const f of ['inter-latin-wght-normal.woff2', 'jetbrains-mono-latin-wght-normal.woff2']) {
    it(`${f} is public/fonts' file, byte for byte, and look.css names it`, () => {
      expect(fs.readFileSync(path.join(here, f)).equals(fs.readFileSync(path.join(repo, 'public/fonts', f)))).toBe(true)
      expect(look).toContain(`url('${f}')`)
    })
  }
})

const desks = [
  ['Light', path.join(here, 'index.html'), 'look.js', 'look.css'],
  ['Laser', path.join(here, '../../laser/ui/index.html'), '../light/look.js', '../light/look.css'],
  ['Show', path.join(here, '../../showDesk/ui/index.html'), '../light/look.js', '../light/look.css'],
]
describe('every desk loads the look switch before its first stylesheet', () => {
  for (const [name, file, js, css] of desks) {
    it(name, () => {
      const head = new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'text/html').head
      const kids = [...head.children]
      const s = kids.findIndex((e) => e.matches(`script[src="${js}"]`))
      const l = kids.findIndex((e) => e.matches(`link[rel=stylesheet][href="${css}"]`))
      const firstSheet = kids.findIndex((e) => e.matches('link[rel=stylesheet]'))
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThan(firstSheet)
      expect(l).toBe(firstSheet)
    })
  }
})

describe('the classic look keeps the old skin whole', () => {
  for (const [name, file, accentOld] of [['Light', path.join(here, 'style.css'), '#35d2dd'], ['Laser', path.join(here, '../../laser/ui/desk.css'), '#35d2dd']]) {
    it(`${name}: new :root reads the spine, classic keeps the 2026-11-29 values`, () => {
      const css = read(file)
      const now = tokensOf(css, ':root'), old = tokensOf(css, ':root[data-look="classic"]')
      expect(now['--accent']).toBe('var(--di-cyan)')
      expect(now['--mono']).toBe('var(--di-mono)')
      expect(now['--bg']).toBe('var(--di-black)')
      expect(old['--accent']).toBe(accentOld)
      expect(old['--bg']).toBe('#0c0c0d')
      expect(old['--pane']).toBe('#121213')
      expect(old['--rule']).toBe(old['--line'])   // classic panes keep their old edge
      expect(Object.keys(old).sort()).toEqual(Object.keys(now).filter((k) => k !== 'color-scheme').sort())
      expect(stripComments(css)).not.toMatch(/font:[^;]*system-ui/)   // words in Inter, through var(--sans)
    })
  }
  it('every new-look-only rule is scoped to "not classic" and has no drop shadow or glow', () => {
    for (const file of [path.join(here, 'style.css'), path.join(here, '../../laser/ui/desk.css'), path.join(here, '../../showDesk/ui/show.css')]) {
      const css = read(file)
      const block = stripComments(css.slice(css.lastIndexOf('/*', css.indexOf('the new look (2026-11-29, N8231) ===='))))
      const rules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => !m[1].trim().startsWith('@'))
      expect(rules.length).toBeGreaterThan(2)
      for (const [, sel, decl] of rules) {
        if (/^\s*html\[data-layout/.test(sel)) break   // the laser desk's Grid query follows its block
        for (const one of sel.split(',')) expect(one.trim()).toMatch(/^html:not\(\[data-look="classic"\]\)/)
        expect(decl).not.toMatch(/box-shadow:(?!\s*none)/)
      }
    }
  })
})

describe('the new look keeps the show behaviour (review-2 M1/M2/S1/S4)', () => {
  const css = stripComments(read(here, 'style.css'))
  const html = read(here, 'index.html')
  it('every Blackout is still on the page and no rule hides one', () => {
    for (const id of ['topBlackout', 'blackout', 'spBlackout', 'fBlackout', 'tBlackout']) {
      expect(html).toContain(`id="${id}"`)
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (new RegExp(`#${id}\\b`).test(m[1])) expect(m[2], m[1].trim()).not.toMatch(/display:\s*none|visibility:\s*hidden/)
      }
    }
    expect(css).not.toMatch(/\.blackout:not\(\.on\)\s*\{[^}]*border-color/)   // idle Blackout keeps its red edge
  })
  it('Output off is a filled warning block in the new look', () => {
    const rule = css.match(/html:not\(\[data-look="classic"\]\) #wirePill\.off \{([^}]*)\}/)
    expect(rule?.[1]).toMatch(/background:\s*var\(--di-warning\)/)
  })
  it('the laser ARMED state is a filled danger block in the new look', () => {
    const laser = stripComments(read(here, '../../laser/ui/desk.css'))
    const rule = laser.match(/html:not\(\[data-look="classic"\]\) \.pill\.is-armed \{([^}]*)\}/)
    expect(rule?.[1]).toMatch(/background:\s*var\(--danger\)/)
  })
})

describe('look.js', () => {
  const src = read(here, 'look.js')
  const run = (search, stored) => {
    const store = new Map(stored ? [['di.look', stored]] : [])
    const attrs = {}
    const ctx = {
      location: { search }, URLSearchParams,
      localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
      document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v }, removeAttribute: (k) => { delete attrs[k] } } },
      addEventListener: () => {},
    }
    vm.runInNewContext(src, ctx)
    return { look: attrs['data-look'] || '(new)', stored: store.get('di.look') }
  }
  it('no choice: the new look', () => expect(run('', null)).toEqual({ look: '(new)', stored: undefined }))
  it('?look=classic: classic, and remembered', () => expect(run('?look=classic', null)).toEqual({ look: 'classic', stored: 'classic' }))
  it('localStorage di.look=classic: classic', () => expect(run('', 'classic').look).toBe('classic'))
  it('?look=new beats a stored classic', () => expect(run('?look=new', 'classic')).toEqual({ look: '(new)', stored: 'new' }))
  it('a junk value is ignored', () => expect(run('?look=pink', null).look).toBe('(new)'))
})
