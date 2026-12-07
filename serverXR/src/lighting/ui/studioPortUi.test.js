// Three page fixes that came over from the studio's standalone desk (2026-11-27, ported 2026-12-04). jsdom has no
// layout engine and app.js is one page script, so the code that makes each fix work is guarded here, at the source.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dir = path.dirname(fileURLToPath(import.meta.url))
const css = fs.readFileSync(path.join(dir, 'style.css'), 'utf8').replace(/\r\n/g, '\n')
const app = fs.readFileSync(path.join(dir, 'app.js'), 'utf8').replace(/\r\n/g, '\n')
// A top-level function's whole body: from `function name(` to the first `}` alone at the start of a line.
const fn = (name) => {
  const m = app.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`))
  if (!m) throw new Error('app.js has no function ' + name)
  return m[0]
}

describe('the light desk, fixes from the studio desk', () => {
  it('the status line floats over the page, so a message never pushes the desk down under a second click', () => {
    // Every say() used to push the whole desk down ~14 px for 4 s; a quick second click landed on the wrong control.
    const rule = [...css.matchAll(/(?:^|\n)#statusStrip\.floating\s*\{([^}]*)\}/g)].map((m) => m[1]).join(' ')
    expect(rule).toMatch(/position:\s*fixed/)
    expect(rule).toMatch(/pointer-events:\s*none/)
    expect(fn('placeStatusStrip')).toMatch(/classList\.add\('floating'\)/)
    // Placed again whenever its text or visibility changes, and on resize.
    expect(app).toMatch(/new MutationObserver\(placeStatusStrip\)\.observe\(\$\('#statusStrip'\)/)
  })

  it('two dimmer-limit handles on one spot can both be dragged: the first movement picks the top or the bottom', () => {
    // A light limited to one level (top = bottom) had its handles stacked; only the top one could be pressed and it
    // could not pass the other, so the range could never be opened again.
    expect(app).toMatch(/const overlap = Math\.abs\(dimLimits\.max - dimLimits\.min\) \/ 255 \* h < 12;/)
    expect(app).toMatch(/dragging = overlap \? \{ pick: true, y: e\.clientY \} : which;/)
    expect(app).toMatch(/dragging = dy < 0 \? 'max' : 'min';/)
  })

  it('Setup opens with the library and the patch list showing, unless this browser folded them', () => {
    // They started folded on any window under 1200 px tall (every laptop), and the patch list read as gone.
    const aim = fs.readFileSync(path.join(dir, 'aimpanel.js'), 'utf8')
    expect(aim).toMatch(/patchHidden\(stored === '1', false\);/)
    expect(aim).not.toMatch(/innerHeight < 1200/)
  })

  it('a refresh never re-frames a stage: each page frames the rig once, then keeps its own zoom', () => {
    // Touch used to fit the stage inside renderAll on every 1.5 s poll, which threw away the zoom a moment later.
    expect(fn('renderAll')).not.toMatch(/fitStage\(/)
    expect(fn('fitFirstTime')).toMatch(/viewFitted\[name\] = true/)
    // One view, one tool and one light size per page.
    expect(app).toMatch(/const views = \{ setup: [^}]+\}, control: [^}]+\}, touch: [^}]+\}, stage: [^}]+\} \};/)
    expect(app).toMatch(/tool = tools\[page\] \|\| 'select';/)
  })
})
