import { describe, expect, it } from 'vitest'
import { rackKeyFor } from './mediaRack.js'
import { createFadeHold, FADE_HOLD_EXTRA_MS } from './stageBatch.js'
import { shownCanvas } from './MapDeskDock.jsx'
import { paramsOwner } from './MapStage.jsx'

// Review 4 of the mapping desk branch (2026-12-06): four places where the
// one-canvas painter and the shared rack changed what the desk shows.

describe('a clip page with its own settings is its own page', () => {
    const clip = { kind: 'html', ref: '/clips/a.html' }
    const frame = { width: 1920, height: 1080 }
    it('two visuals of one clip with settings get two keys; without settings they share', () => {
        expect(rackKeyFor(clip, frame, 'v1')).not.toBe(rackKeyFor(clip, frame, 'v2'))
        expect(rackKeyFor(clip, frame, '')).toBe('html|/clips/a.html|1920x1080')
        expect(rackKeyFor(clip, frame)).toBe(rackKeyFor(clip, frame, ''))
    })
    it('the same visual on two monitors keeps one key', () => {
        expect(rackKeyFor(clip, frame, 'v1')).toBe(rackKeyFor(clip, { ...frame }, 'v1'))
    })
    it('a stored visual with no settings (params {}) shares; one with settings owns its page', () => {
        expect(paramsOwner({ id: 'a', source: clip, params: {} })).toBe('')
        expect(paramsOwner({ id: 'b', source: clip, params: { speed: 2 } })).toBe('b')
        expect(paramsOwner(null)).toBe('')
    })
    it('only clip pages take an owner', () => {
        expect(rackKeyFor({ kind: 'video', ref: 'x.mp4' }, frame, 'v1')).toBe('video|x.mp4')
    })
})

describe('a surface opacity fade holds the slices until it is over', () => {
    const at = (opacity) => [{ id: 's1', opacity }, { id: 's2', opacity: 1 }]
    it('no change, no hold; a change holds for the fade + extra; then none', () => {
        const hold = createFadeHold()
        expect(hold.update(at(0), 2, 1000)).toBe(0)          // first look: nothing to compare
        expect(hold.update(at(0), 2, 1100)).toBe(0)
        expect(hold.update(at(1), 2, 1200)).toBe(2000 + FADE_HOLD_EXTRA_MS)
        expect(hold.update(at(1), 2, 2200)).toBe(1000 + FADE_HOLD_EXTRA_MS)
        expect(hold.update(at(1), 2, 3300)).toBe(0)
    })
    it('fade 0 never holds', () => {
        const hold = createFadeHold()
        hold.update(at(0), 0, 0)
        expect(hold.update(at(1), 0, 10)).toBe(0)
    })
})

describe('Preview takes its thumbnail from the canvas that is shown', () => {
    const holder = (stageVisible) => {
        const div = document.createElement('div')
        const stage = document.createElement('canvas')
        stage.className = 'map-stage-canvas'
        if (stageVisible) stage.style.visibility = 'visible'
        const slice = document.createElement('canvas')
        slice.className = 'map-mesh-canvas'
        div.append(stage, slice)
        return { div, stage, slice }
    }
    it('the stage canvas while the painter draws, the slice canvas otherwise', () => {
        const on = holder(true)
        expect(shownCanvas(on.div)).toBe(on.stage)
        const off = holder(false)
        expect(shownCanvas(off.div)).toBe(off.slice)
        expect(shownCanvas(null)).toBe(null)
    })
})
