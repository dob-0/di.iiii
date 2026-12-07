import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The classic look is the old look kept as a mode (2026-11-29, N8230; the owner's
// rule: a working thing is never wiped). base.css (and workspace.css) declare each
// role token's NEW value; look-classic.css must give every one of them its OLD
// value, or switching to classic would quietly show the new look there.

const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = (rel) => readFileSync(path.join(HERE, rel), 'utf8')
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const declared = (css) => new Map([...noComments(css).matchAll(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/gm)].map((m) => [m[1], m[2].replace(/\s+/g, ' ').trim()]))

const base = declared(read('base.css'))
const workspace = declared(read('workspace.css'))
const classicCss = read('look-classic.css')
const classic = declared(classicCss)

// The roles: every token the new look introduced for a shadow, gradient, blur or scrollbar.
const ROLE = /^--(di-(fill|shadow|glass|paper|dot|ring|scroll)-|workspace-(shadow|glass)$)/
const roles = [...base.keys(), ...workspace.keys()].filter((name) => ROLE.test(name))

describe('look-classic.css', () => {
    it('is one block under :root[data-look="classic"], imported last by style.css', () => {
        const blocks = noComments(classicCss).match(/[^{}]+\{/g).map((s) => s.trim())
        expect(blocks).toEqual([':root[data-look="classic"] {'])
        const imports = [...read('../style.css').matchAll(/@import '([^']+)'/g)].map((m) => m[1])
        expect(imports.at(-1)).toBe('./styles/look-classic.css')
    })

    it('names a classic value for each of the new look\'s role tokens', () => {
        expect(roles.length).toBeGreaterThan(30)
        const missing = roles.filter((name) => !classic.has(name))
        expect(missing).toEqual([])
    })

    it('only overrides tokens the new look declares (no second palette)', () => {
        const stray = [...classic.keys()].filter((name) => !base.has(name) && !workspace.has(name) && name !== '--di-radius-pill')
        expect(stray).toEqual([])
    })

    it('differs from the new look on every role (else it is not a role)', () => {
        const same = roles.filter((name) => (base.get(name) ?? workspace.get(name)) === classic.get(name))
        expect(same).toEqual([])
    })

    // The values the shared stylesheets drew on origin/dev 768bdef5c, spot-checked word for word.
    it.each([
        ['--di-text-muted', 'rgba(255, 255, 255, 0.5)'],
        ['--ui-border', 'rgba(77, 249, 255, 0.42)'],
        ['--ui-divider', 'var(--di-cyan-border)'],
        ['--di-scrim', 'rgba(4, 6, 14, 0.74)'],
        ['--di-scrim-strong', 'rgba(4, 6, 14, 0.9)'],
        ['--di-radius-pill', '999px'],
        ['--di-shadow-menu', '0 18px 45px rgba(0,0,0,0.55)'],
        ['--workspace-shadow', '0 14px 32px rgba(0, 0, 0, 0.24)'],
        ['--workspace-glass', 'blur(18px)'],
        ['--di-fill-accent', 'linear-gradient(135deg, var(--ui-accent-strong), var(--ui-accent))'],
    ])('keeps %s at %s', (name, value) => {
        expect(classic.get(name)).toBe(value)
    })
})
