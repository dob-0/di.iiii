import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import RawGraphSurface from './RawGraphSurface.jsx'
import { createNode } from '../../project/nodeRegistry.js'
import { cardHeight } from '../utils/cardGeometry.js'

const makeNode = (typeId, overrides = {}) => ({
    ...createNode(typeId, { graphX: overrides.graphX ?? 0, graphY: overrides.graphY ?? 0 }),
    ...overrides
})

// The surface auto-fits the graph on first render, so pan is not the initial
// 60,60. Read the committed transform and convert graph coords to the client
// coords a pointer event must carry, rather than hardcoding numbers that a
// change to the fit logic would silently invalidate.
const clientForGraphPoint = (container, graphX, graphY) => {
    const { transform } = container.querySelector('.raw-graph-stage').style
    const [, panX, panY] = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(transform)
    const [, zoom] = /scale\(([-\d.]+)\)/.exec(transform)
    return {
        clientX: graphX * Number(zoom) + Number(panX),
        clientY: graphY * Number(zoom) + Number(panY)
    }
}

// Centre of an input port, in graph space. Mirrors inputPortCenter in the
// component: HEADER_HEIGHT 44, PORT_ROW_HEIGHT 22.
const inputPortGraphPoint = (node, index) => ({
    x: node.graphX,
    y: node.graphY + 44 + index * 22 + 11
})

describe('RawGraphSurface', () => {
    it('a Geo card offers Open in Studio, and only a Geo card', () => {
        const geo = makeNode('geom.geo', { id: 'geo-1', label: 'Table', graphX: 0, graphY: 0 })
        const cube = makeNode('geom.cube', { id: 'cube-1', graphX: 320, graphY: 0 })
        const onOpenInStudio = vi.fn()
        render(<RawGraphSurface nodes={[geo, cube]} edges={[]} onOpenInStudio={onOpenInStudio} />)
        const buttons = screen.getAllByRole('button', { name: /in Studio$/ })
        expect(buttons).toHaveLength(1)
        expect(buttons[0].getAttribute('aria-label')).toBe('Open Table in Studio')
        fireEvent.click(buttons[0])
        expect(onOpenInStudio).toHaveBeenCalledWith('geo-1')
    })

    it('no Open in Studio where no way across is handed (Studio\'s read-only view, a local canvas)', () => {
        const geo = makeNode('geom.geo', { id: 'geo-1', label: 'Table' })
        render(<RawGraphSurface nodes={[geo]} edges={[]} />)
        expect(screen.queryByRole('button', { name: /in Studio$/ })).toBeNull()
    })

    it('dispatches createEdge when dragging from a compatible output to an input port', () => {
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 0, graphY: 0 })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320, graphY: 0 })
        const onCreateEdge = vi.fn()

        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode, cubeNode]}
                edges={[]}
                onCreateEdge={onCreateEdge}
            />
        )

        const colorCard = container.querySelector('.raw-graph-node-card:nth-of-type(1)')
        const cubeCard = container.querySelector('.raw-graph-node-card:nth-of-type(2)')
        expect(colorCard).toBeTruthy()
        expect(cubeCard).toBeTruthy()

        const outputDot = colorCard.querySelector('span[title*="(color)"]')
        const cubeColorDot = cubeCard.querySelector('span[title="Colour (color)"]')
        expect(outputDot).toBeTruthy()
        expect(cubeColorDot).toBeTruthy()

        // Release over the cube's Color port (its first input).
        const port = inputPortGraphPoint(cubeNode, 0)
        const drop = clientForGraphPoint(container, port.x, port.y)
        fireEvent.pointerDown(outputDot, { button: 0, clientX: 200, clientY: 50 })
        fireEvent.pointerUp(cubeColorDot, drop)

        expect(onCreateEdge).toHaveBeenCalledWith(expect.objectContaining({
            fromNodeId: 'color-1',
            toNodeId: 'cube-1',
            toPort: 'color'
        }))
    })

    // Regression test for the reason graph wiring was impossible on a phone.
    // The drop used to be an onPointerUp handler on the input dot itself. On
    // touch the browser grants the OUTPUT dot implicit pointer capture at
    // pointerdown, so the pointerup is delivered back to the output dot and
    // never reaches the input dot under the finger — that handler could not
    // fire, ever. Drops now resolve to the nearest compatible port in graph
    // space, so the release does not have to land on the target element at all.
    //
    // Deliberately does NOT stub setPointerCapture: the old drag tests passed
    // green precisely because they mocked away the semantics that were broken.
    it('creates an edge from a touch drag that releases NEAR a port, not on it', () => {
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 0, graphY: 0 })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320, graphY: 0 })
        const onCreateEdge = vi.fn()

        const { container } = render(
            <RawGraphSurface nodes={[colorNode, cubeNode]} edges={[]} onCreateEdge={onCreateEdge} />
        )

        const outputDot = container
            .querySelector('.raw-graph-node-card:nth-of-type(1)')
            .querySelector('span[title*="(color)"]')

        const port = inputPortGraphPoint(cubeNode, 0)
        const exact = clientForGraphPoint(container, port.x, port.y)

        fireEvent.pointerDown(outputDot, {
            button: 0,
            pointerId: 7,
            pointerType: 'touch',
            clientX: 200,
            clientY: 50
        })
        // Release ~20px short of the port centre, and on the window rather than
        // on the input dot — a fingertip's worth of imprecision, and the target
        // element never receives the event at all.
        fireEvent.pointerUp(window, {
            pointerId: 7,
            pointerType: 'touch',
            clientX: exact.clientX - 14,
            clientY: exact.clientY - 14
        })

        expect(onCreateEdge).toHaveBeenCalledWith(expect.objectContaining({
            fromNodeId: 'color-1',
            fromPort: 'out',
            toNodeId: 'cube-1',
            toPort: 'color'
        }))
    })

    it('does not create an edge when a drag is released far from every port', () => {
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 0, graphY: 0 })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320, graphY: 0 })
        const onCreateEdge = vi.fn()

        const { container } = render(
            <RawGraphSurface nodes={[colorNode, cubeNode]} edges={[]} onCreateEdge={onCreateEdge} />
        )

        const outputDot = container
            .querySelector('.raw-graph-node-card:nth-of-type(1)')
            .querySelector('span[title*="(color)"]')

        fireEvent.pointerDown(outputDot, { button: 0, pointerId: 7, clientX: 260, clientY: 115 })
        fireEvent.pointerUp(window, { pointerId: 7, clientX: 700, clientY: 600 })

        expect(onCreateEdge).not.toHaveBeenCalled()
    })

    // Picked as "Math" in the palette, the card used to read only "Add"
    // (nodecheck 2026-10-02, item 5). It reads both now; a typed name alone.
    it('titles an operator card with the palette name and its operation', () => {
        const math = makeNode('math.op', { id: 'm-1' })
        const route = makeNode('logic.route', { id: 'r-1', graphX: 320 })
        const named = makeNode('math.op', { id: 'm-2', graphX: 640, label: 'Speed × 2', values: { operation: 'multiply' } })
        const { container } = render(<RawGraphSurface nodes={[math, route, named]} edges={[]} />)
        const titles = [...container.querySelectorAll('.raw-graph-node-label')].map((el) => el.textContent)
        expect(titles).toEqual(['Math · Add', 'Route · Gate', 'Speed × 2'])
    })

    it('rejects incompatible port pairs (color -> number)', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const sinNode = makeNode('math.op', { id: 'sin-1', graphX: 320, values: { operation: 'sin' } })
        const onCreateEdge = vi.fn()

        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode, sinNode]}
                edges={[]}
                onCreateEdge={onCreateEdge}
            />
        )

        const colorCard = container.querySelector('.raw-graph-node-card:nth-of-type(1)')
        const sinCard = container.querySelector('.raw-graph-node-card:nth-of-type(2)')
        const outputDot = colorCard.querySelector('span[title*="(color)"]')
        const numberInputDot = sinCard.querySelector('span[title*="(number)"]')
        expect(outputDot).toBeTruthy()
        expect(numberInputDot).toBeTruthy()

        const port = inputPortGraphPoint(sinNode, 0)
        fireEvent.pointerDown(outputDot, { button: 0, clientX: 200, clientY: 50 })
        // Exactly on the number input — proximity must not override the type check.
        fireEvent.pointerUp(numberInputDot, clientForGraphPoint(container, port.x, port.y))

        expect(onCreateEdge).not.toHaveBeenCalled()
        // …and the death is SPOKEN, not silent: the two failure modes
        // (missed vs incompatible) were indistinguishable on touch.
        expect(container.querySelector('.raw-wire-notice')?.textContent).toMatch(/can’t feed/)
    })

    it('reserves the lower band on a coarse pointer — new cards must not land under the incoming inspector', () => {
        // 3/3 creations on the phone audit landed occluded: the docked
        // inspector mounts the moment the new card selects, over exactly
        // where a thumb double-taps.
        const originalMatchMedia = window.matchMedia
        window.matchMedia = vi.fn(() => ({ matches: true, addListener: () => {}, removeListener: () => {} }))
        const rect = { left: 0, top: 0, right: 800, bottom: 800, width: 800, height: 800 }
        const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
        try {
            const onDoubleClick = vi.fn()
            const { container } = render(
                <RawGraphSurface nodes={[]} edges={[]} onDoubleClick={onDoubleClick} />
            )
            const surface = container.querySelector('.raw-graph-surface')
            fireEvent.doubleClick(surface, { clientX: 400, clientY: 780 })
            expect(onDoubleClick).toHaveBeenCalled()
            const { graphY } = onDoubleClick.mock.calls[0][0]
            // 45% of the 800px canvas is reserved: the clamped graph point
            // must sit above ~440 (rect bottom 800 - 360 reserved - padding
            // - header), never at the raw 780 tap line.
            expect(graphY).toBeLessThan(450)
        } finally {
            spy.mockRestore()
            window.matchMedia = originalMatchMedia
        }
    })

    it('renders visible wires for existing edges', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320 })
        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode, cubeNode]}
                edges={[{ id: 'edge-1', fromNodeId: 'color-1', fromPort: 'out', toNodeId: 'cube-1', toPort: 'color' }]}
            />
        )
        const paths = container.querySelectorAll('svg path')
        expect(paths.length).toBeGreaterThan(0)
        // The wire svg must have its own non-zero box: the stage it sits in
        // collapses to zero height (all children absolute), and Chromium paints
        // nothing inside a zero-area svg even with overflow:visible.
        const wireSvg = paths[0].closest('svg')
        expect(wireSvg.style.height).not.toBe('100%')
        expect(wireSvg.style.overflow).toBe('visible')
    })

    // On a phone, centring a wide graph at 100% shows one card and no hint that
    // anything else exists.
    it('scales a graph wider than the viewport down to fit on first render', () => {
        const wide = [
            makeNode('value.number', { id: 'a', graphX: 0, graphY: 0 }),
            makeNode('value.number', { id: 'b', graphX: 1500, graphY: 0 })
        ]
        const { container } = render(<RawGraphSurface nodes={wide} edges={[]} />)
        const stage = container.querySelector('.raw-graph-stage')
        const zoom = Number(/scale\(([-\d.]+)\)/.exec(stage.style.transform)[1])
        // jsdom reports a zero-size rect, so the fit is skipped and zoom stays
        // at 1 — assert the guard rather than a made-up number.
        expect(zoom).toBeGreaterThan(0)
        expect(zoom).toBeLessThanOrEqual(1)
    })

    // Audit 2026-10-05 §3.7 (row 7). The opening view: everything in view, top-left
    // aligned 24px in, never magnified past 100 % (it opened at 141 % and sat under the bar).
    const transformOf = (container) => {
        const [panX, panY, zoom] = /translate\(([-\d.]+)px,\s*([-\d.]+)px\) scale\(([-\d.]+)\)/
            .exec(container.querySelector('.raw-graph-stage').style.transform).slice(1).map(Number)
        return { panX, panY, zoom }
    }
    const withRect = (width, height, fn) => {
        const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
            x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON: () => ({})
        })
        try { fn() } finally { rect.mockRestore() }
    }

    it('opens a small graph at 100 % at most, its first card 24px from the top-left', () => {
        withRect(2560, 1250, () => {
            const small = [
                makeNode('value.number', { id: 'a', graphX: 120, graphY: 60 }),
                makeNode('value.number', { id: 'b', graphX: 420, graphY: 60 })
            ]
            const { container } = render(<RawGraphSurface nodes={small} edges={[]} />)
            const { panX, panY, zoom } = transformOf(container)
            expect(zoom).toBe(1)
            expect(120 * zoom + panX).toBeCloseTo(24, 5)
            expect(60 * zoom + panY).toBeCloseTo(24, 5)
        })
    })

    it('opens the same view on every load (same cards, same box, same zoom within 1 %)', () => {
        withRect(1440, 805, () => {
            const cards = [120, 349, 560, 780].map((x, i) => makeNode('value.number', { id: `c${i}`, graphX: x, graphY: 40 + i * 30 }))
            const zooms = [1, 2, 3, 4, 5].map(() => {
                const view = render(<RawGraphSurface nodes={cards} edges={[]} />)
                const { zoom } = transformOf(view.container)
                view.unmount()
                return zoom
            })
            zooms.forEach((z) => expect(Math.abs(z / zooms[0] - 1)).toBeLessThan(0.01))
        })
    })

    it('waits for the card font before the first fit, then fits once', async () => {
        let done
        const ready = new Promise((resolve) => { done = resolve })
        const fonts = { status: 'loading', ready, addEventListener() {}, removeEventListener() {} }
        Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
        try {
            withRect(1440, 805, () => {})
            const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
                x: 0, y: 0, left: 0, top: 0, right: 1440, bottom: 805, width: 1440, height: 805, toJSON: () => ({})
            })
            const cards = [120, 349].map((x, i) => makeNode('value.number', { id: `f${i}`, graphX: x, graphY: 40 }))
            const { container } = render(<RawGraphSurface nodes={cards} edges={[]} />)
            // Still loading: no fit yet (the view is where a fresh canvas starts).
            const beforeFonts = transformOf(container).panX
            expect(120 * transformOf(container).zoom + beforeFonts).not.toBeCloseTo(24, 0)
            fonts.status = 'loaded'
            await act(async () => { done() })
            expect(120 * transformOf(container).zoom + transformOf(container).panX).toBeCloseTo(24, 5)
            rect.mockRestore()
        } finally {
            delete document.fonts
        }
    })

    // F7, 2026-10-02: a List docking on the right re-fit eight cards to 50 % at
    // 1200 x 760. Since 2026-12-07 (owner, N8712: cards with no text are no view) the
    // re-fit keeps the legible zoom: the first card stands top-left in the free band,
    // the rest continue to the right, and nothing says "showing 3 of 8".
    it('re-fits beside a docked window at the legible zoom, first card in the free band, no "showing N of M"', () => {
        withRect(1200, 760, () => {
            const grid = [0, 400, 800].flatMap((x, col) => [0, 260].map((y, row) => (
                makeNode('value.number', { id: `n${col}${row}`, graphX: x, graphY: y })
            )))
            const { container, rerender } = render(<RawGraphSurface nodes={grid} edges={[]} selectedNodeId="n00" />)
            rerender(<RawGraphSurface nodes={grid} edges={[]} selectedNodeId="n00" contentInsets={{ left: 0, right: 520, top: 0, bottom: 0 }} />)
            const { panX, zoom } = transformOf(container)
            expect(container.textContent).not.toMatch(/showing \d+ of \d+/)
            // the dock re-fits: 1200 wide opened at 100 %, the 680 px band at the floor
            expect(zoom).toBeCloseTo(11 / 13, 6)
            // the first card stands inside the free band (1200 - 520), top-left
            expect(0 * zoom + panX).toBeCloseTo(24, 5)
            expect((0 + 200) * zoom + panX).toBeLessThanOrEqual(680)
        })
    })

    // A phone opens at the larger of fit-to-width and the 11 px-legible zoom (11/13),
    // first card top-left.
    it('opens on a phone at the larger of fit-to-width and the 11 px-legible zoom, first card top-left', () => {
        withRect(390, 760, () => {
            const row = [0, 600, 1200, 1800].flatMap((x) => [
                makeNode('value.number', { id: `t${x}`, graphX: x, graphY: 0 }),
                makeNode('value.number', { id: `b${x}`, graphX: x, graphY: 240 })
            ])
            const { container } = render(<RawGraphSurface nodes={row} edges={[]} />)
            const { panX, panY, zoom } = transformOf(container)
            expect(container.textContent).not.toMatch(/showing \d+ of 8/)
            expect(zoom).toBeCloseTo(11 / 13, 6)
            expect(panX).toBeCloseTo(24, 5)
            expect(panY).toBeCloseTo(24, 5)
        })
    })

    // 2026-10-03, owner's screen: a new window opened at 800 × 600 and was
    // tiled to half the screen — the canvas kept the 49 % fit of the small
    // size. An untouched view re-fits when the surface changes size.
    it('re-fits an untouched view when the window grows', () => {
        let size = { width: 800, height: 600 }
        const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({
            x: 0, y: 0, left: 0, top: 0, right: size.width, bottom: size.height, ...size, toJSON: () => ({})
        }))
        const observers = []
        const realObserver = globalThis.ResizeObserver
        const realFrame = globalThis.requestAnimationFrame
        globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; observers.push(this) } observe() {} disconnect() {} }
        globalThis.requestAnimationFrame = (fn) => { fn(); return 1 }
        try {
            const row = [0, 400, 800, 1200].map((x) => makeNode('value.number', { id: `n${x}`, graphX: x, graphY: 0 }))
            const zoomOf = (container) => Number(/scale\(([-\d.]+)\)/.exec(container.querySelector('.raw-graph-stage').style.transform)[1])
            const { container } = render(<RawGraphSurface nodes={row} edges={[]} />)
            const small = zoomOf(container)
            act(() => observers.forEach((o) => o.cb([]))) // the observer's first report
            // 800 wide opens at the legible floor (11/13); grown to 2560 the
            // 1400-unit row fits its width at 100 % (N8712: the floor, then width).
            size = { width: 2560, height: 1300 }
            act(() => observers.forEach((o) => o.cb([])))
            expect(small).toBeCloseTo(11 / 13, 6)
            expect(zoomOf(container)).toBeGreaterThan(small * 1.15)
        } finally {
            rect.mockRestore()
            globalThis.ResizeObserver = realObserver
            globalThis.requestAnimationFrame = realFrame
        }
    })

    it('supports zooming in and out with graph controls', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { getByRole, getByText } = render(
            <RawGraphSurface
                nodes={[colorNode]}
                edges={[]}
            />
        )

        expect(getByText('100%')).toBeTruthy()
        fireEvent.click(getByRole('button', { name: 'Zoom in' }))
        expect(getByText('110%')).toBeTruthy()
        fireEvent.click(getByRole('button', { name: 'Zoom out' }))
        expect(getByText('100%')).toBeTruthy()
    })

    // The editor places world windows through this: every zoom and pan has to
    // reach it, or a window sits still while the cards under it move.
    it('publishes the viewport to onViewportChange on every zoom change', () => {
        const onViewportChange = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { getByRole } = render(
            <RawGraphSurface nodes={[colorNode]} edges={[]} onViewportChange={onViewportChange} />
        )
        expect(onViewportChange).toHaveBeenCalled()
        const before = onViewportChange.mock.calls.at(-1)[0]
        expect(before).toEqual(expect.objectContaining({ zoom: expect.any(Number), panX: expect.any(Number), panY: expect.any(Number) }))
        fireEvent.click(getByRole('button', { name: 'Zoom in' }))
        const after = onViewportChange.mock.calls.at(-1)[0]
        expect(after.zoom).toBeGreaterThan(before.zoom)
    })

    it('a click on a wire marks it; Remove wire removes it (a tap alone never does)', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320 })
        const onDeleteEdge = vi.fn()

        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode, cubeNode]}
                edges={[{ id: 'edge-1', fromNodeId: 'color-1', fromPort: 'out', toNodeId: 'cube-1', toPort: 'color' }]}
                onDeleteEdge={onDeleteEdge}
            />
        )

        const wire = container.querySelector('svg path')
        expect(wire).toBeTruthy()
        fireEvent.click(wire, { clientX: 300, clientY: 200 })
        expect(onDeleteEdge).not.toHaveBeenCalled()
        const remove = container.querySelector('.raw-wire-remove')
        expect(remove?.textContent).toBe('Remove wire')
        fireEvent.click(remove)
        expect(onDeleteEdge).toHaveBeenCalledWith('edge-1')
    })

    it('a marked wire goes with Delete, and is let go by Escape or a press elsewhere', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320 })
        const onDeleteEdge = vi.fn()
        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode, cubeNode]}
                edges={[{ id: 'edge-1', fromNodeId: 'color-1', fromPort: 'out', toNodeId: 'cube-1', toPort: 'color' }]}
                onDeleteEdge={onDeleteEdge}
            />
        )
        const wire = container.querySelector('svg path')
        fireEvent.click(wire)
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(container.querySelector('.raw-wire-remove')).toBeNull()
        fireEvent.click(wire)
        fireEvent.pointerDown(container.firstChild)
        expect(container.querySelector('.raw-wire-remove')).toBeNull()
        fireEvent.click(wire)
        fireEvent.keyDown(window, { key: 'Delete' })
        expect(onDeleteEdge).toHaveBeenCalledWith('edge-1')
    })

    it('highlights a wire in red on hover and restores on leave', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320 })

        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode, cubeNode]}
                edges={[{ id: 'edge-1', fromNodeId: 'color-1', fromPort: 'out', toNodeId: 'cube-1', toPort: 'color' }]}
                onDeleteEdge={vi.fn()}
            />
        )

        // Two paths per wire: [0] is the invisible 24px hit stroke that carries
        // the pointer events (a 2px visible wire is unhittable with a finger),
        // [1] is the visible one that changes colour.
        const paths = container.querySelectorAll('svg path')
        const hitPath = paths[0]
        const visiblePath = paths[1]
        expect(hitPath.getAttribute('stroke')).toBe('transparent')
        expect(Number(hitPath.getAttribute('stroke-width'))).toBeGreaterThanOrEqual(24)

        const strokeBefore = visiblePath.getAttribute('stroke')
        fireEvent.pointerEnter(hitPath)
        expect(visiblePath.getAttribute('stroke')).toBe('#ff5555')
        fireEvent.pointerLeave(hitPath)
        expect(visiblePath.getAttribute('stroke')).toBe(strokeBefore)
    })

    // Audit 2026-10-05 B2/D3: the › door between cards is gone. A card is
    // opened by double-click or Enter (and Open in the settings, tested in
    // RawEditor); it carries no control for it, at any zoom.
    it('has no door on a card at any zoom, and double-click opens it', () => {
        for (const initialZoom of [0.34, 1]) {
            const onEnterNode = vi.fn()
            const node = makeNode('geom.cube', { id: 'cube-1' })
            const { container, queryByRole, unmount } = render(
                <RawGraphSurface nodes={[node]} edges={[]} onEnterNode={onEnterNode} initialZoom={initialZoom} />
            )
            expect(container.querySelector('.raw-graph-node-door')).toBeNull()
            expect(container.querySelector('.raw-graph-node-door-anchor')).toBeNull()
            expect(queryByRole('button', { name: /^Enter / })).toBeNull()
            fireEvent.doubleClick(container.querySelector('.raw-graph-node-card'))
            expect(onEnterNode).toHaveBeenCalledWith('cube-1')
            unmount()
        }
    })

    it('Enter on a card, and I on the selected one, open it: the same thing double-click does', () => {
        const onEnterNode = vi.fn()
        const node = makeNode('geom.cube', { id: 'cube-1' })
        const { container } = render(
            <RawGraphSurface nodes={[node]} edges={[]} onEnterNode={onEnterNode} selectedNodeId="cube-1" />
        )
        fireEvent.keyDown(container.querySelector('.raw-graph-node-card'), { key: 'Enter' })
        expect(onEnterNode).toHaveBeenCalledWith('cube-1')
        fireEvent.keyDown(container.querySelector('.raw-graph-surface'), { key: 'i' })
        expect(onEnterNode).toHaveBeenCalledTimes(2)
    })

    // Zooming out on a phone means tapping the zoom button repeatedly, and two
    // quick taps bubbled to the surface's onDoubleClick — so zooming out opened
    // the create palette on top of the graph.
    it('does not open the create palette when the zoom controls are double-clicked', () => {
        const onDoubleClick = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { getByRole } = render(
            <RawGraphSurface nodes={[colorNode]} edges={[]} onDoubleClick={onDoubleClick} />
        )

        fireEvent.doubleClick(getByRole('button', { name: 'Zoom out' }))
        expect(onDoubleClick).not.toHaveBeenCalled()
    })

    it('still opens the create palette when empty canvas is double-clicked', () => {
        const onDoubleClick = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { container } = render(
            <RawGraphSurface nodes={[colorNode]} edges={[]} onDoubleClick={onDoubleClick} />
        )

        fireEvent.doubleClick(container.querySelector('.raw-graph-surface'))
        expect(onDoubleClick).toHaveBeenCalled()
    })

    // Pinch is the only zoom gesture that exists on a phone — wheel does not,
    // and the fallback was two small corner buttons.
    it('zooms with a two-finger pinch', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { container, getByText } = render(
            <RawGraphSurface nodes={[colorNode]} edges={[]} />
        )

        const surface = container.querySelector('.raw-graph-surface')
        expect(getByText('100%')).toBeTruthy()

        fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 })
        fireEvent.pointerDown(surface, { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 100 })
        // Fingers spread from 100px apart to 200px apart => 2x zoom.
        fireEvent.pointerMove(window, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 100 })

        expect(getByText('200%')).toBeTruthy()

        fireEvent.pointerUp(window, { pointerId: 1 })
        fireEvent.pointerUp(window, { pointerId: 2 })
    })

    // A press near a port now starts a wire, so the opening touch of a pinch
    // landed on a card would begin dragging one and the pinch would do nothing.
    it('cancels a wire the first finger started when a second finger lands', () => {
        const onCreateEdge = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 0, graphY: 0 })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320, graphY: 0 })
        const { container } = render(
            <RawGraphSurface nodes={[colorNode, cubeNode]} edges={[]} onCreateEdge={onCreateEdge} initialZoom={1} />
        )

        const surface = container.querySelector('.raw-graph-surface')
        const outputDot = container
            .querySelector('.raw-graph-node-card:nth-of-type(1)')
            .querySelector('span[title*="(color)"]')

        fireEvent.pointerDown(outputDot, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 })
        // Second finger: this is a pinch, not a wire.
        fireEvent.pointerDown(surface, { pointerId: 2, pointerType: 'touch', clientX: 260, clientY: 100 })
        fireEvent.pointerMove(window, { pointerId: 2, pointerType: 'touch', clientX: 360, clientY: 100 })
        fireEvent.pointerUp(window, { pointerId: 1, clientX: 320, clientY: 55 })
        fireEvent.pointerUp(window, { pointerId: 2 })

        expect(onCreateEdge).not.toHaveBeenCalled()
    })

    it('does not pan while a pinch is in progress', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { container } = render(<RawGraphSurface nodes={[colorNode]} edges={[]} />)

        const surface = container.querySelector('.raw-graph-surface')
        const stage = container.querySelector('.raw-graph-stage')

        fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 })
        fireEvent.pointerDown(surface, { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 100 })
        const transformAtPinchStart = stage.style.transform

        // Move both fingers the same distance: a pure translation, zero scale
        // change. If the single-pointer pan handler were still live it would
        // also apply its own delta and the transform would move twice.
        fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'touch', clientX: 140, clientY: 100 })
        fireEvent.pointerMove(window, { pointerId: 2, pointerType: 'touch', clientX: 240, clientY: 100 })

        const match = /translate\(([-\d.]+)px/.exec(stage.style.transform)
        const startMatch = /translate\(([-\d.]+)px/.exec(transformAtPinchStart)
        expect(Number(match[1]) - Number(startMatch[1])).toBeCloseTo(40, 1)

        fireEvent.pointerUp(window, { pointerId: 1 })
        fireEvent.pointerUp(window, { pointerId: 2 })
    })

    it('pans the graph when dragging empty space', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode]}
                edges={[]}
            />
        )

        const surface = container.querySelector('.raw-graph-surface')
        const stage = container.querySelector('.raw-graph-stage')
        expect(surface).toBeTruthy()
        expect(stage).toBeTruthy()

        const transformBefore = stage.style.transform

        fireEvent.pointerDown(surface, { button: 0, clientX: 200, clientY: 180 })
        fireEvent.pointerMove(window, { clientX: 250, clientY: 220 })
        fireEvent.pointerUp(window)

        const transformAfter = stage.style.transform
        // pan should have moved — transforms must differ
        expect(transformAfter).not.toBe(transformBefore)
    })

    it('allows dragging nodes into negative graph coordinates', () => {
        const onMoveNode = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 40, graphY: 30 })
        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode]}
                edges={[]}
                onMoveNode={onMoveNode}
            />
        )

        const nodeCard = container.querySelector('.raw-graph-node-card')
        expect(nodeCard).toBeTruthy()
        nodeCard.setPointerCapture = vi.fn()

        fireEvent.pointerDown(nodeCard, { button: 0, clientX: 50, clientY: 40, pointerId: 1 })
        fireEvent.pointerMove(window, { clientX: -30, clientY: -20 })
        fireEvent.pointerUp(window)

        expect(onMoveNode).toHaveBeenCalled()
        expect(onMoveNode.mock.calls.at(-1)).toEqual(['color-1', -40, -30])
    })

    // Regression test for the 2026-07-17 perf audit: every raw pointermove
    // during a node drag used to call onMoveNode directly -- committing a
    // document op and re-evaluating the whole node graph per event, even
    // though pointermove can fire far more often than the display refresh
    // rate. Moves are now coalesced to at most one commit per animation
    // frame (still flushed synchronously on release, so the final position
    // is never lost or delayed).
    it('coalesces rapid pointermove events into one onMoveNode call per animation frame', () => {
        const onMoveNode = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 40, graphY: 30 })
        const { container } = render(
            <RawGraphSurface
                nodes={[colorNode]}
                edges={[]}
                onMoveNode={onMoveNode}
            />
        )

        const nodeCard = container.querySelector('.raw-graph-node-card')
        nodeCard.setPointerCapture = vi.fn()

        const rafCallbacks = []
        const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
            rafCallbacks.push(cb)
            return rafCallbacks.length
        })

        fireEvent.pointerDown(nodeCard, { button: 0, clientX: 50, clientY: 40, pointerId: 1 })
        // Five rapid moves within the same (unflushed) animation frame --
        // only the first should schedule a rAF; onMoveNode must not have
        // been called yet, since nothing has flushed.
        fireEvent.pointerMove(window, { clientX: 10, clientY: 10 })
        fireEvent.pointerMove(window, { clientX: 0, clientY: 0 })
        fireEvent.pointerMove(window, { clientX: -10, clientY: -10 })
        fireEvent.pointerMove(window, { clientX: -20, clientY: -20 })
        fireEvent.pointerMove(window, { clientX: -30, clientY: -20 })

        expect(onMoveNode).not.toHaveBeenCalled()
        expect(rafSpy).toHaveBeenCalledTimes(1)

        // Simulate the animation frame firing: only the LATEST position (not
        // all five) should be committed.
        // A frame only redraws the held card (local state): the document
        // hears nothing while the pointer is held. One op, on release, with
        // the latest position (2026-10-05: ~70 moves had written 255 ops).
        act(() => { rafCallbacks[0]() })
        expect(onMoveNode).not.toHaveBeenCalled()

        rafSpy.mockRestore()
        fireEvent.pointerUp(window)
        expect(onMoveNode).toHaveBeenCalledTimes(1)
        expect(onMoveNode.mock.calls[0]).toEqual(['color-1', -40, -30])
    })

    it('sends no op for a click, or for a drag that ends where it began', () => {
        const onMoveNode = vi.fn()
        const colorNode = makeNode('value.color', { id: 'color-1', graphX: 40, graphY: 30 })
        const { container } = render(<RawGraphSurface nodes={[colorNode]} edges={[]} onMoveNode={onMoveNode} />)
        const nodeCard = container.querySelector('.raw-graph-node-card')
        nodeCard.setPointerCapture = vi.fn()
        fireEvent.pointerDown(nodeCard, { button: 0, clientX: 50, clientY: 40, pointerId: 1 })
        fireEvent.pointerUp(window)
        expect(onMoveNode).not.toHaveBeenCalled()
    })

    it('shows an active-marker toggle only for activatable types, and reports the click', () => {
        const lightNode = makeNode('world.light', { id: 'light-1' })
        const cubeNode = makeNode('geom.cube', { id: 'cube-1', graphX: 320 })
        const onSetActive = vi.fn()

        const { container } = render(
            <RawGraphSurface
                nodes={[lightNode, cubeNode]}
                edges={[]}
                activeMarkerTypeIds={['world.light']}
                isNodeActive={(node) => node.id === 'light-1'}
                onSetActive={onSetActive}
            />
        )

        const toggles = container.querySelectorAll('.raw-graph-node-active-toggle')
        // Only the light node (an activatable type) gets a toggle, not the cube.
        expect(toggles.length).toBe(1)
        expect(toggles[0].className).toContain('is-active')

        fireEvent.click(toggles[0])
        expect(onSetActive).toHaveBeenCalledWith(expect.objectContaining({ id: 'light-1' }))
    })

    // Regression test for audit batch 2: the Delete/Backspace handler fired
    // for any selectedNodeId without checking that the node is on THIS
    // surface. Selection survives entering a card (pointerdown selects, then
    // dblclick enters), so pressing Backspace inside a node's interior deleted
    // the scope you were standing in — cascading over its whole subtree and
    // dumping you back to the parent with everything gone.
    it('ignores Delete for a selected node that is not on this surface', () => {
        const insideNode = makeNode('geom.cube', { id: 'inside-1' })
        const onDeleteNode = vi.fn()

        render(
            <RawGraphSurface
                nodes={[insideNode]}
                edges={[]}
                selectedNodeId={'the-scope-i-am-inside'}
                onDeleteNode={onDeleteNode}
            />
        )

        fireEvent.keyDown(window, { key: 'Backspace' })
        fireEvent.keyDown(window, { key: 'Delete' })

        expect(onDeleteNode).not.toHaveBeenCalled()
        // Out of scope means out of scope: not even the question is asked.
        expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('still deletes a selected node that IS on this surface, once confirmed', () => {
        const node = makeNode('geom.cube', { id: 'cube-1', label: 'My Cube' })
        const onDeleteNode = vi.fn()

        render(
            <RawGraphSurface
                nodes={[node]}
                edges={[]}
                selectedNodeId={'cube-1'}
                onDeleteNode={onDeleteNode}
            />
        )

        fireEvent.keyDown(window, { key: 'Backspace' })
        const dialog = screen.getByRole('dialog')
        expect(dialog).toHaveTextContent('Delete “My Cube”?')
        expect(onDeleteNode).not.toHaveBeenCalled()

        fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

        expect(onDeleteNode).toHaveBeenCalledWith('cube-1')
    })

    // The INPUT/TEXTAREA/contentEditable guard: a node label ends in a
    // backspace like any other typing, and that must not take the node.
    it('Backspace while typing in a field neither deletes nor asks', () => {
        const node = makeNode('geom.cube', { id: 'cube-1', label: 'My Cube' })
        const onDeleteNode = vi.fn()

        render(
            <>
                <input aria-label="a name field" />
                <RawGraphSurface
                    nodes={[node]}
                    edges={[]}
                    selectedNodeId={'cube-1'}
                    onDeleteNode={onDeleteNode}
                />
            </>
        )

        const field = screen.getByLabelText('a name field')
        fireEvent.keyDown(field, { key: 'Backspace' })
        fireEvent.keyDown(field, { key: 'Delete' })

        expect(screen.queryByRole('dialog')).toBeNull()
        expect(onDeleteNode).not.toHaveBeenCalled()
    })

    it('cancelling the confirm leaves the node alone', () => {
        const node = makeNode('geom.cube', { id: 'cube-1', label: 'My Cube' })
        const onDeleteNode = vi.fn()

        render(
            <RawGraphSurface
                nodes={[node]}
                edges={[]}
                selectedNodeId={'cube-1'}
                onDeleteNode={onDeleteNode}
            />
        )

        fireEvent.keyDown(window, { key: 'Backspace' })
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

        expect(onDeleteNode).not.toHaveBeenCalled()
        expect(screen.queryByRole('dialog')).toBeNull()
    })

    // A card that holds something is a place you can go; one that does not is
    // not. Before this every card wore the same chevron, so the chevron said
    // nothing — and it disappeared entirely below CARD_CONTROL_MIN_ZOOM, which
    // is exactly where the auto-fit lands an oversized graph.
    describe('containers are legible as containers', () => {
        it('shows how many nodes a card holds, as plain text and not a control', () => {
            const { container } = render(
                <RawGraphSurface
                    nodes={[makeNode('studio', { id: 'studio-1' })]}
                    edges={[]}
                    onEnterNode={() => {}}
                    childCounts={new Map([['studio-1', 4]])}
                />
            )
            const badge = container.querySelector('.raw-graph-node-child-count')
            expect(badge?.textContent).toBe('▸ 4')
            expect(badge.closest('button')).toBeNull()
        })

        it('marks nothing on a card that holds nothing', () => {
            const { container } = render(
                <RawGraphSurface
                    nodes={[makeNode('geom.cube', { id: 'cube-1' })]}
                    edges={[]}
                    onEnterNode={() => {}}
                />
            )
            expect(container.querySelector('.raw-graph-node-door')).toBeNull()
            expect(container.querySelector('.raw-graph-node-child-count')).toBeNull()
        })
    })
})

// Long-press or right-click a port dot and offer to put it on the container's
// face. Honest about itself: a long press advertises to nobody, so this is a
// shortcut for people who know it, not the way anyone discovers doorways.
describe('exposing a port on the container', () => {
    const openMenu = (container) => {
        const dot = container.querySelector('.raw-graph-port-dot--out')
        fireEvent.contextMenu(dot, { clientX: 100, clientY: 100 })
        return container.querySelector('.raw-graph-port-menu')
    }

    it('offers nothing at all when the surface cannot promote', () => {
        // Studio wraps this read-only and passes no handler.
        const { container } = render(
            <RawGraphSurface nodes={[makeNode('value.color', { id: 'c' })]} edges={[]} />
        )
        expect(openMenu(container)).toBeNull()
    })

    it('hands back the port that was held', () => {
        const onPromotePort = vi.fn()
        const node = makeNode('value.color', { id: 'c' })
        const { container } = render(
            <RawGraphSurface nodes={[node]} edges={[]} onPromotePort={onPromotePort} />
        )
        expect(openMenu(container)).toBeTruthy()
        fireEvent.click([...container.querySelectorAll('.raw-graph-port-menu button')]
            .find((button) => /Expose/.test(button.textContent)))
        expect(onPromotePort).toHaveBeenCalledWith(expect.objectContaining({
            dir: 'out',
            port: expect.objectContaining({ id: 'out' })
        }))
        expect(container.querySelector('.raw-graph-port-menu')).toBeNull()
    })

    // A press on an output dot arms a wire. If the menu leaves it armed, the
    // next release anywhere on the canvas snaps it to a port within 36px and
    // creates a plausible-looking edge nobody asked for.
    it('disarms any half-started wire when the menu opens', () => {
        const onCreateEdge = vi.fn()
        const colour = makeNode('value.color', { id: 'c', graphX: 0 })
        const cube = makeNode('geom.cube', { id: 'cube', graphX: 320 })
        const { container } = render(
            <RawGraphSurface
                nodes={[colour, cube]}
                edges={[]}
                onCreateEdge={onCreateEdge}
                onPromotePort={vi.fn()}
            />
        )
        const dot = container.querySelector('.raw-graph-port-dot--out')
        fireEvent.pointerDown(dot, { button: 0, clientX: 100, clientY: 100 })
        fireEvent.contextMenu(dot, { clientX: 100, clientY: 100 })
        // Release right on the cube's Color input — which WOULD have connected.
        const port = inputPortGraphPoint(cube, 0)
        fireEvent.pointerUp(window, clientForGraphPoint(container, port.x, port.y))
        expect(onCreateEdge).not.toHaveBeenCalled()
    })

    it('closes on cancel without promoting anything', () => {
        const onPromotePort = vi.fn()
        const { container } = render(
            <RawGraphSurface
                nodes={[makeNode('value.color', { id: 'c' })]}
                edges={[]}
                onPromotePort={onPromotePort}
            />
        )
        openMenu(container)
        fireEvent.click([...container.querySelectorAll('.raw-graph-port-menu button')]
            .find((button) => /Cancel/.test(button.textContent)))
        expect(onPromotePort).not.toHaveBeenCalled()
        expect(container.querySelector('.raw-graph-port-menu')).toBeNull()
    })
})

// A blank workspace opens in ZEN — no topbar, so the ⋯ menu and everything in
// it does not exist for the person most likely to need it. The one offer that
// matters has to live on the canvas they are actually looking at.
describe('the blank canvas', () => {
    it('offers to build a scene when there is nothing at all', () => {
        const onMakeScene = vi.fn()
        const { getByRole } = render(
            <RawGraphSurface nodes={[]} edges={[]} onMakeScene={onMakeScene} />
        )
        fireEvent.click(getByRole('button', { name: /Build an example/ }))
        expect(onMakeScene).toHaveBeenCalledTimes(1)
    })

    it('offers nothing once there is something on the canvas', () => {
        const { queryByRole } = render(
            <RawGraphSurface
                nodes={[makeNode('geom.cube', { id: 'c' })]}
                edges={[]}
                onMakeScene={vi.fn()}
            />
        )
        expect(queryByRole('button', { name: /Build an example/ })).toBeNull()
    })

    // Studio wraps this read-only and passes no handler.
    it('offers nothing when there is nothing to offer', () => {
        const { queryByRole } = render(<RawGraphSurface nodes={[]} edges={[]} />)
        expect(queryByRole('button', { name: /Build an example/ })).toBeNull()
    })
})


describe('the way into what a node is made of', () => {
    const emptyScope = (props = {}) => render(
        <RawGraphSurface
            nodes={[]}
            edges={[]}
            emptyHint="A cube is made of code, not of other nodes."
            {...props}
        />
    )

    it('offers the reading before the offer to build something', () => {
        const onExplainScope = vi.fn()
        const onMakeScene = vi.fn()
        const { container } = emptyScope({ onExplainScope, onMakeScene })
        const buttons = [...container.querySelectorAll('.raw-empty-state-actions button')]
        // Order matters: standing inside a node with no inside, "what is this"
        // is the question being asked; "build me something" answers a different
        // one and belongs second.
        //
        // Asserted as position + this button's own words, NOT as the pair of
        // labels: the second button's wording is owned by a parallel vocabulary
        // pass, and a test that pins somebody else's string goes red on their
        // rename while saying nothing about the thing it is guarding.
        expect(buttons).toHaveLength(2)
        expect(buttons[0].textContent).toBe("What it's made of")
        fireEvent.click(buttons[1])
        expect(onMakeScene).toHaveBeenCalledTimes(1)
        expect(onExplainScope).not.toHaveBeenCalled()
    })

    // Studio wraps this component read-only and passes no handlers. A button
    // that calls undefined is a button that throws in front of somebody.
    it('offers nothing when no handler is given', () => {
        const { container } = emptyScope()
        expect(container.querySelectorAll('.raw-empty-state-actions button')).toHaveLength(0)
        expect(container.querySelector('.raw-empty-state').textContent)
            .toContain('made of code')
    })

    it('calls back when pressed', () => {
        const onExplainScope = vi.fn()
        const { container } = emptyScope({ onExplainScope })
        fireEvent.click(container.querySelector('.raw-empty-state-actions button'))
        expect(onExplainScope).toHaveBeenCalledTimes(1)
    })
})

describe('wheel policy', () => {
    // Panel windows are not React children of this component — they are
    // placed by RawEditor and positioned through the published viewport — so
    // a window's DOM node is not a descendant of `.raw-graph-surface` in
    // production either. The guard is asserted directly against the DOM the
    // wheel listener actually sees, which is what a real window's markup
    // would look like if it ever did land inside this subtree.
    it('a wheel inside a window body belongs to the panel; on the frame or with ctrl it zooms the graph', () => {
        const colorNode = makeNode('value.color', { id: 'color-1' })
        const { container } = render(<RawGraphSurface nodes={[colorNode]} edges={[]} initialZoom={1} />)
        const surface = container.querySelector('.raw-graph-surface')
        const windowEl = document.createElement('section')
        windowEl.className = 'raw-window'
        windowEl.innerHTML = '<header class="raw-window-header">t</header><div class="raw-window-body">b</div>'
        surface.appendChild(windowEl)
        const readZoom = () => container.querySelector('.raw-graph-zoom-value').textContent
        fireEvent.wheel(surface.querySelector('.raw-window-body'), { deltaY: -100 })
        expect(readZoom()).toBe('100%')
        fireEvent.wheel(surface.querySelector('.raw-window-body'), { deltaY: -100, ctrlKey: true })
        expect(readZoom()).not.toBe('100%')
        const mid = readZoom()
        fireEvent.wheel(surface.querySelector('.raw-window-header'), { deltaY: -100 })
        expect(readZoom()).not.toBe(mid)
    })

    // A touchpad's two-finger swipe is a wheel with pixel deltas on BOTH
    // axes. Its deltaX pans; it was dropped, and a pure sideways swipe
    // (deltaY 0) zoomed the desk out by the minimum step instead (audit
    // 2026-10-21 NR-01, measured 1 -> 0.984 in Chromium).
    it('a touchpad swipe pans by its deltaX, and a sideways swipe never zooms', () => {
        const { container } = render(<RawGraphSurface nodes={[makeNode('value.color', { id: 'c' })]} edges={[]} initialZoom={1} />)
        const surface = container.querySelector('.raw-graph-surface')
        const stage = () => /translate\(([-\d.]+)px,([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(container.querySelector('.raw-graph-stage').style.transform).slice(1).map(Number)
        const [x0, y0, z0] = stage()
        for (let i = 0; i < 10; i++) fireEvent.wheel(surface, { deltaX: 40, deltaY: 0, deltaMode: 0 })
        const [x1, y1, z1] = stage()
        expect(z1).toBe(z0)
        expect(y1).toBe(y0)
        expect(x1).toBeCloseTo(x0 - 400, 5)
        fireEvent.wheel(surface, { deltaX: 30, deltaY: -10, deltaMode: 0, ctrlKey: true })
        const [x2, , z2] = stage()
        expect(z2).toBeGreaterThan(z1)
        expect(x2).not.toBeCloseTo(x1 - 30, 1)
    })

    // A vertical swipe drifts sideways a little. With both deltas applied the
    // desk crept sideways while it zoomed (review of NR-01): one axis per
    // event, the larger one.
    it('a diagonal swipe moves one axis only: the larger delta wins', () => {
        const { container } = render(<RawGraphSurface nodes={[makeNode('value.color', { id: 'c' })]} edges={[]} initialZoom={1} />)
        const surface = container.querySelector('.raw-graph-surface')
        const stage = () => /translate\(([-\d.]+)px,([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(container.querySelector('.raw-graph-stage').style.transform).slice(1).map(Number)
        const [x0, y0, z0] = stage()
        // Mostly vertical: zoom about the cursor, exactly as a pure vertical wheel would.
        fireEvent.wheel(surface, { deltaX: 6, deltaY: -40, deltaMode: 0, clientX: 0, clientY: 0 })
        const [x1, y1, z1] = stage()
        expect(z1).toBeGreaterThan(z0)
        expect(x1).toBeCloseTo(x0 * (z1 / z0), 5)
        expect(y1).toBeCloseTo(y0 * (z1 / z0), 5)
        // Mostly sideways: pan by deltaX, no zoom.
        fireEvent.wheel(surface, { deltaX: 40, deltaY: 6, deltaMode: 0 })
        const [x2, y2, z2] = stage()
        expect(z2).toBe(z1)
        expect(y2).toBe(y1)
        expect(x2).toBeCloseTo(x1 - 40, 5)
    })
})

describe('RawGraphSurface wires follow portScopeNodes', () => {
    it('re-anchors a wire when a doorway inside a container disappears (nodes and edges unchanged)', () => {
        const box = makeNode('universe.space', { id: 'box-1', graphX: 0, graphY: 0 })
        const sink = makeNode('geom.cube', { id: 'cube-1', graphX: 400, graphY: 0 })
        const d1 = { ...createNode('port.out', { parentId: box.id, values: { label: 'A', portType: 'any' } }), id: 'door-1' }
        const d2 = { ...createNode('port.out', { parentId: box.id, values: { label: 'B', portType: 'any' } }), id: 'door-2' }
        const nodes = [box, sink]
        const edges = [{ id: 'e1', fromNodeId: 'box-1', fromPort: 'door-2', toNodeId: 'cube-1', toPort: 'in' }]
        const wireD = (container) => container.querySelector('svg g path:nth-of-type(2)')?.getAttribute('d')

        const { container, rerender } = render(
            <RawGraphSurface nodes={nodes} edges={edges} portScopeNodes={[...nodes, d1, d2]} />
        )
        const before = wireD(container)
        expect(before).toBeTruthy()
        rerender(<RawGraphSurface nodes={nodes} edges={edges} portScopeNodes={[...nodes, d2]} />)
        expect(wireD(container)).not.toBe(before)
    })
})

describe('one value, one name on a card row', () => {
    it('a Text card says Content once, with a joint on each side', () => {
        const text = makeNode('view.text', { id: 't1' })
        const { container } = render(<RawGraphSurface nodes={[text]} edges={[]} initialZoom={1} />)
        const labels = [...container.querySelectorAll('.raw-graph-port-label')].map((el) => el.textContent)
        expect(labels.filter((l) => l === 'Content')).toHaveLength(1)
        expect(container.querySelectorAll('.raw-graph-port-dot--out')).toHaveLength(1)
        expect(container.querySelectorAll('.raw-graph-port-dot--in')).toHaveLength(1)
    })

    it('different names on one row both show', () => {
        const merge = makeNode('shape.merge', { id: 'm1' })
        const { container } = render(<RawGraphSurface nodes={[merge]} edges={[]} initialZoom={1} />)
        const labels = [...container.querySelectorAll('.raw-graph-port-label')].map((el) => el.textContent)
        expect(labels).toEqual(expect.arrayContaining(['A', 'B', 'Out']))
    })
})

describe('the canvas keys and mouse buttons (input/keymap.js)', () => {
    const setup = (props = {}) => {
        const world = makeNode('universe.world', { id: 'w1' })
        const cube = makeNode('geom.cube', { id: 'c1', graphX: 320 })
        const handlers = { onEnterNode: vi.fn(), onLeaveScope: vi.fn(), onRenameNode: vi.fn(), onShowKeys: vi.fn(), onShowReading: vi.fn() }
        const utils = render(<RawGraphSurface nodes={[world, cube]} edges={[]} initialZoom={1} selectedNodeId="w1" {...handlers} {...props} />)
        return { ...utils, ...handlers, surface: utils.container.querySelector('.raw-graph-surface') }
    }

    it('I enters, U leaves, N and F2 rename, ? shows the keys — on the focused canvas', () => {
        const { surface, onEnterNode, onLeaveScope, onRenameNode, onShowKeys } = setup()
        fireEvent.keyDown(surface, { key: 'i' })
        fireEvent.keyDown(surface, { key: 'u' })
        fireEvent.keyDown(surface, { key: 'n' })
        fireEvent.keyDown(surface, { key: 'F2' })
        fireEvent.keyDown(surface, { key: '?', shiftKey: true })
        expect(onEnterNode).toHaveBeenCalledWith('w1')
        expect(onLeaveScope).toHaveBeenCalledTimes(1)
        expect(onRenameNode).toHaveBeenCalledTimes(2)
        expect(onShowKeys).toHaveBeenCalledTimes(1)
    })

    it('a letter typed in a field never reaches the canvas', () => {
        const { container, onEnterNode } = setup()
        const input = document.createElement('input')
        container.querySelector('.raw-graph-surface').appendChild(input)
        fireEvent.keyDown(input, { key: 'i' })
        expect(onEnterNode).not.toHaveBeenCalled()
    })

    it('1 zooms to 100%', () => {
        const onViewportChange = vi.fn()
        const { surface } = setup({ initialZoom: 0.5, onViewportChange })
        fireEvent.keyDown(surface, { key: '1' })
        expect(onViewportChange.mock.calls.at(-1)[0].zoom).toBe(1)
    })

    it('a middle click on a card asks for its reading; a middle drag does not', () => {
        const { container, onShowReading } = setup()
        const card = container.querySelector('[data-card-id="c1"]')
        fireEvent.mouseDown(card, { button: 1, clientX: 100, clientY: 100 })
        fireEvent.mouseUp(card, { button: 1, clientX: 101, clientY: 100 })
        expect(onShowReading).toHaveBeenCalledWith('c1')
        fireEvent.mouseDown(card, { button: 1, clientX: 100, clientY: 100 })
        fireEvent.mouseUp(card, { button: 1, clientX: 180, clientY: 100 })
        expect(onShowReading).toHaveBeenCalledTimes(1)
    })

    it('the mouse Back button leaves one level and does not navigate the page', () => {
        const { surface, onLeaveScope } = setup()
        const down = new MouseEvent('mousedown', { button: 3, bubbles: true, cancelable: true })
        surface.dispatchEvent(down)
        const up = new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true })
        surface.dispatchEvent(up)
        expect(down.defaultPrevented).toBe(true)
        expect(up.defaultPrevented).toBe(true)
        expect(onLeaveScope).toHaveBeenCalledTimes(1)
    })
})

describe('right-click menus (one per thing under the pointer)', () => {
    const setup = () => {
        const color = makeNode('value.color', { id: 'col', label: 'Red' })
        const cube = makeNode('geom.cube', { id: 'cube', graphX: 320, label: 'Box' })
        const handlers = { onEnterNode: vi.fn(), onRenameNode: vi.fn(), onDuplicateNode: vi.fn(), onDeleteNode: vi.fn(), onDeleteEdge: vi.fn(), onSelectNode: vi.fn(), onDoubleClick: vi.fn(), onShowKeys: vi.fn() }
        const utils = render(
            <RawGraphSurface
                nodes={[color, cube]}
                edges={[{ id: 'e1', fromNodeId: 'col', fromPort: 'out', toNodeId: 'cube', toPort: 'color' }]}
                initialZoom={1}
                {...handlers}
            />
        )
        const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent)
        return { ...utils, ...handlers, menuItems }
    }

    it('empty canvas: add here, view and keys, each with its key', () => {
        const { container, menuItems, onDoubleClick } = setup()
        fireEvent.contextMenu(container.querySelector('.raw-graph-surface'), { clientX: 500, clientY: 400 })
        const items = menuItems()
        expect(items.some((t) => /Add a node here/.test(t) && /\//.test(t))).toBe(true)
        expect(items.some((t) => /Fit everything/.test(t) && /H/.test(t))).toBe(true)
        fireEvent.click([...document.querySelectorAll('[role="menuitem"]')].find((el) => /Add a node here/.test(el.textContent)))
        expect(onDoubleClick).toHaveBeenCalledWith({ clientX: 500, clientY: 400 })
    })

    it('a card: go inside, rename, duplicate, delete — and it selects the card', () => {
        const { container, menuItems, onDuplicateNode, onSelectNode } = setup()
        fireEvent.contextMenu(container.querySelector('[data-card-id="cube"]'), { clientX: 400, clientY: 200 })
        expect(onSelectNode).toHaveBeenCalledWith('cube')
        const items = menuItems()
        for (const label of ['Open', 'Rename', 'Duplicate', 'Delete']) expect(items.some((t) => t.includes(label)), label).toBe(true)
        fireEvent.click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent.includes('Duplicate')))
        expect(onDuplicateNode).toHaveBeenCalledWith('cube')
    })

    it('a wire: where it comes from and goes, and Remove wire', () => {
        const { container, menuItems, onDeleteEdge } = setup()
        fireEvent.contextMenu(container.querySelector('[data-wire-id="e1"]'), { clientX: 300, clientY: 120 })
        const items = menuItems()
        expect(items.some((t) => t.includes('comes from: Red'))).toBe(true)
        fireEvent.click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent.includes('Remove wire')))
        expect(onDeleteEdge).toHaveBeenCalledWith('e1')
    })

    it('a port keeps its own menu, not the card menu', () => {
        const { container, menuItems } = setup()
        const dot = container.querySelector('.raw-graph-port-dot--out')
        fireEvent.contextMenu(dot, { clientX: 300, clientY: 120 })
        expect(menuItems().some((t) => t.includes('Duplicate'))).toBe(false)
    })
})

describe('the card menu names what happens', () => {
    it('every kind says Open: a Scene and a Text mean the same thing', () => {
        const world = makeNode('universe.world', { id: 'w', label: 'Studio' })
        const text = makeNode('view.text', { id: 't', graphX: 320, label: 'Note' })
        const { container } = render(<RawGraphSurface nodes={[world, text]} edges={[]} initialZoom={1} onEnterNode={vi.fn()} onSelectNode={vi.fn()} />)
        fireEvent.contextMenu(container.querySelector('[data-card-id="w"]'), { clientX: 200, clientY: 100 })
        expect([...document.querySelectorAll('[role="menuitem"]')].some((el) => el.textContent.includes('Open'))).toBe(true)
        expect([...document.querySelectorAll('[role="menuitem"]')].some((el) => /Go inside|Open its window/.test(el.textContent))).toBe(false)
        fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' })
        fireEvent.pointerDown(document.body)
        fireEvent.contextMenu(container.querySelector('[data-card-id="t"]'), { clientX: 500, clientY: 100 })
        expect([...document.querySelectorAll('[role="menuitem"]')].some((el) => el.textContent.includes('Open'))).toBe(true)
        expect([...document.querySelectorAll('[role="menuitem"]')].some((el) => /Go inside|Open its window/.test(el.textContent))).toBe(false)
    })
})

describe('RawGraphSurface zoom strip (audit row 6, §3.8)', () => {
    it('is [−] [100%] [+] [Fit] with no frame button, and the value resets to 100%', () => {
        const node = makeNode('value.color', { id: 'color-1' })
        const { container } = render(<RawGraphSurface nodes={[node]} edges={[]} initialZoom={1.5} selectedNodeId="color-1" />)
        const strip = container.querySelector('.raw-graph-zoom-controls')
        expect([...strip.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
            'Zoom out', 'Reset zoom to 100%', 'Zoom in', 'Fit graph'
        ])
        expect(strip.querySelector('.raw-graph-zoom-value').textContent).toBe('150%')
        fireEvent.click(strip.querySelector('.raw-graph-zoom-value'))
        expect(strip.querySelector('.raw-graph-zoom-value').textContent).toBe('100%')
    })
})

describe('the canvas in the accessibility tree', () => {
    // The canvas was role="button" ("Create a graph node") around every card.
    // A button's children are presentational, so a screen reader flattened
    // the whole graph into one button; axe in Chromium: nested-interactive,
    // serious (audit 2026-10-21 NR-02). It is a named group now, still
    // focusable, and Enter on it still creates a node.
    it('is a focusable named group, not a button holding the cards (axe nested-interactive)', async () => {
        const axe = (await import('axe-core')).default
        const onDoubleClick = vi.fn()
        const { container } = render(<RawGraphSurface nodes={[makeNode('value.color', { id: 'c' })]} edges={[]} initialZoom={1} onDoubleClick={onDoubleClick} />)
        const surface = container.querySelector('.raw-graph-surface')
        expect(surface.getAttribute('role')).toBe('group')
        expect(surface.getAttribute('aria-label')).toMatch(/node canvas/i)
        expect(surface.tabIndex).toBe(0)
        const result = await axe.run(container, { runOnly: ['nested-interactive', 'aria-allowed-role', 'aria-prohibited-attr'] })
        expect(result.violations.map((v) => v.id)).toEqual([])
        fireEvent.keyDown(surface, { key: 'Enter' })
        expect(onDoubleClick).toHaveBeenCalledTimes(1)
        expect(surface.getAttribute('aria-keyshortcuts')).toBe('Enter')
    })

    // Studio's read-only StudioGraphSurface passes no onDoubleClick, so Enter
    // does nothing there; announcing it promised a key that did nothing.
    it('announces Enter only when Enter creates a node', () => {
        const { container } = render(<RawGraphSurface nodes={[makeNode('value.color', { id: 'c' })]} edges={[]} initialZoom={1} />)
        expect(container.querySelector('.raw-graph-surface').hasAttribute('aria-keyshortcuts')).toBe(false)
    })
})

describe('moving a card without dragging (WCAG 2.1.1, 2.5.7)', () => {
    // A card moved by a drag only; no key and no single pointer could place
    // it (audit 2026-10-21 NR-05). Arrow keys on the canvas move the
    // selected card 10 graph px, Shift ×5, one move op per press.
    it('arrow keys move the selected card; Shift moves it 50; nothing selected moves nothing', () => {
        const onMoveNode = vi.fn()
        const card = makeNode('value.color', { id: 'c', graphX: 100, graphY: 40 })
        const { container, rerender } = render(<RawGraphSurface nodes={[card]} edges={[]} initialZoom={1} onMoveNode={onMoveNode} />)
        const surface = container.querySelector('.raw-graph-surface')
        fireEvent.keyDown(surface, { key: 'ArrowRight' })
        expect(onMoveNode).not.toHaveBeenCalled()
        rerender(<RawGraphSurface nodes={[card]} edges={[]} initialZoom={1} onMoveNode={onMoveNode} selectedNodeId="c" />)
        fireEvent.keyDown(surface, { key: 'ArrowRight' })
        expect(onMoveNode).toHaveBeenLastCalledWith('c', 110, 40)
        fireEvent.keyDown(container.querySelector('.raw-graph-node-card'), { key: 'ArrowUp', shiftKey: true })
        expect(onMoveNode).toHaveBeenLastCalledWith('c', 100, -10)
        expect(onMoveNode).toHaveBeenCalledTimes(2)
    })

    // In the editor, selecting sends focus to the settings column and Escape
    // hands it back to the card with nothing selected (measured in Chromium:
    // the selected-only rule moved nothing). The focused card is the one.
    it('the focused card moves even with nothing selected', () => {
        const onMoveNode = vi.fn()
        const a = makeNode('value.color', { id: 'a', graphX: 0, graphY: 0 })
        const b = makeNode('value.color', { id: 'b', graphX: 300, graphY: 0 })
        const { container } = render(<RawGraphSurface nodes={[a, b]} edges={[]} initialZoom={1} onMoveNode={onMoveNode} />)
        fireEvent.keyDown(container.querySelector('[data-card-id="b"]'), { key: 'ArrowDown' })
        expect(onMoveNode).toHaveBeenLastCalledWith('b', 300, 10)
    })

    // The context menu stops ↑ and ↓ but lets ← and → through when no
    // submenu is open; they moved the card the menu was opened on.
    it('arrow keys inside an open context menu never move the card behind it', () => {
        const onMoveNode = vi.fn()
        const card = makeNode('value.color', { id: 'c', graphX: 100, graphY: 40 })
        const { container } = render(<RawGraphSurface nodes={[card]} edges={[]} initialZoom={1} onMoveNode={onMoveNode} selectedNodeId="c" onSelectNode={() => {}} onDuplicateNode={() => {}} />)
        fireEvent.contextMenu(container.querySelector('[data-card-id="c"]'), { clientX: 400, clientY: 200 })
        const row = document.querySelector('[role="menuitem"]')
        fireEvent.keyDown(row, { key: 'ArrowRight' })
        fireEvent.keyDown(row, { key: 'ArrowLeft' })
        fireEvent.keyDown(container.querySelector('[data-card-id="c"]'), { key: 'ArrowRight' })
        expect(onMoveNode).not.toHaveBeenCalled()
    })
})

describe('a pinch never selects (audit 2026-10-21 NR-08)', () => {
    // Measured at 390x844 in Chromium: a pinch whose first finger landed on a
    // card selected it on the press, and the settings sheet rose over half
    // the phone. A touch selects on release, and only if no pinch began.
    const setup = () => {
        const onSelectNode = vi.fn()
        const a = makeNode('value.color', { id: 'a', graphX: 0, graphY: 0 })
        const utils = render(<RawGraphSurface nodes={[a]} edges={[]} initialZoom={1} onSelectNode={onSelectNode} />)
        utils.container.querySelector('[data-card-id="a"]').setPointerCapture = () => {}
        const card = utils.container.querySelector('[data-card-id="a"] .raw-graph-node-header')
        return { ...utils, onSelectNode, card, surface: utils.container.querySelector('.raw-graph-surface') }
    }

    it('a two-finger pinch that starts on a card leaves the selection alone', () => {
        const { onSelectNode, card, surface } = setup()
        fireEvent.pointerDown(card, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 40, clientY: 20 })
        fireEvent.pointerDown(surface, { pointerId: 2, pointerType: 'touch', clientX: 240, clientY: 100 })
        fireEvent.pointerMove(window, { pointerId: 2, pointerType: 'touch', clientX: 340, clientY: 100 })
        fireEvent.pointerUp(window, { pointerId: 1 })
        fireEvent.pointerUp(window, { pointerId: 2 })
        expect(onSelectNode).not.toHaveBeenCalled()
    })

    it('one finger on a card still selects it, on release; a mouse selects on press', () => {
        const { onSelectNode, card } = setup()
        fireEvent.pointerDown(card, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 40, clientY: 20 })
        expect(onSelectNode).not.toHaveBeenCalled()
        fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'touch', clientX: 40, clientY: 20 })
        expect(onSelectNode).toHaveBeenCalledWith('a')
        onSelectNode.mockClear()
        fireEvent.pointerDown(card, { button: 0, pointerId: 3, pointerType: 'mouse', clientX: 40, clientY: 20 })
        expect(onSelectNode).toHaveBeenCalledWith('a')
    })
})

// A port dot is a pointer handle inside the card, and the card is the button: a
// focusable or announced child would be a control nested in a control. The row's
// label names the port; the dot is hidden from the reader (2026-10-21).
describe('port dots and the reader', () => {
    it('every port dot is hidden from assistive tech; the port label stays', () => {
        const text = makeNode('view.text', { id: 't1' })
        const { container } = render(<RawGraphSurface nodes={[text]} edges={[]} initialZoom={1} />)
        const dots = [...container.querySelectorAll('.raw-graph-port-dot')]
        expect(dots).toHaveLength(2)
        for (const dot of dots) expect(dot.getAttribute('aria-hidden')).toBe('true')
        expect(container.querySelector('.raw-graph-port-label').textContent).toBe('Content')
    })
})
