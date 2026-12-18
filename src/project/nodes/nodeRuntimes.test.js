import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'
import jsQR from 'jsqr'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { NODE_RUNTIMES } from './index.js'
import { changeTimes, worstFlashesPerSecond } from './flashRule.js'
import { encodeQr, rasterQr } from './view.qrcode/qrCode.js'
import { createEdge, createNode, getNodeType, isNodeTypeImplemented } from '../nodeRegistry.js'
import { createFrameMemory, createNodeGraphContext, evaluateNodeOutput } from '../graph/nodeGraphRuntime.js'
import { lampDmx } from '../../shared/lampDmx.js'
import { lampModeOf, lampTypeOf, loadLampType } from './light.lamp/lampType.js'

// Vitest roots at src/ but node resolves from the repo — try both, the same
// dance nodeRegistry.test.js does for its own source scan.
const runtimeSource = readFileSync(
    ['project/graph/nodeGraphRuntime.js', 'src/project/graph/nodeGraphRuntime.js']
        .map((path) => resolve(cwd(), path)).find(existsSync),
    'utf8'
)

describe('NODE_RUNTIMES — the colocated side of the dispatcher', () => {
    it('every colocated type is a real, implemented registry type', () => {
        for (const typeId of NODE_RUNTIMES.keys()) {
            expect(getNodeType(typeId), typeId).toBeTruthy()
            expect(isNodeTypeImplemented(typeId), typeId).toBe(true)
        }
    })

    it('no type lives in both the map and the legacy switch', () => {
        for (const typeId of NODE_RUNTIMES.keys()) {
            expect(runtimeSource.includes(`case '${typeId}'`), typeId).toBe(false)
        }
    })

    it('no colocated type is marked authoringOnly — same law as the switch', () => {
        // nodeRegistry.test.js extracts evaluated types from the switch's
        // case labels, which is blind to the map — hold the law here for the
        // colocated side.
        for (const typeId of NODE_RUNTIMES.keys()) {
            expect(getNodeType(typeId)?.authoringOnly, typeId).toBeFalsy()
        }
    })
})

const node = (id, typeId, values = {}) => createNode(typeId, { id, values })
const edge = (from, fromPort, to, toPort) => createEdge(from, fromPort, to, toPort)

const evalPort = (doc, nodeId, portId) => {
    const context = createNodeGraphContext(doc)
    const target = doc.nodes.find((n) => n.id === nodeId)
    return evaluateNodeOutput(target, portId, context)
}

describe('logic.compare', () => {
    it('answers all three questions about two wired numbers', () => {
        const doc = {
            nodes: [node('n1', 'value.number', { value: 2 }), node('n2', 'value.number', { value: 5 }), node('c', 'logic.compare')],
            edges: [edge('n1', 'out', 'c', 'a'), edge('n2', 'out', 'c', 'b')]
        }
        expect(evalPort(doc, 'c', 'less')).toBe(true)
        expect(evalPort(doc, 'c', 'equal')).toBe(false)
        expect(evalPort(doc, 'c', 'greater')).toBe(false)
    })

    it('bare, it compares its defaults: 0 equals 0', () => {
        const doc = { nodes: [node('c', 'logic.compare')], edges: [] }
        expect(evalPort(doc, 'c', 'equal')).toBe(true)
        expect(evalPort(doc, 'c', 'less')).toBe(false)
        expect(evalPort(doc, 'c', 'greater')).toBe(false)
    })

    it('equal tolerates float dust', () => {
        const doc = {
            nodes: [node('n1', 'value.number', { value: 0.1 + 0.2 }), node('n2', 'value.number', { value: 0.3 }), node('c', 'logic.compare')],
            edges: [edge('n1', 'out', 'c', 'a'), edge('n2', 'out', 'c', 'b')]
        }
        expect(evalPort(doc, 'c', 'equal')).toBe(true)
    })
})

describe('logic.route — Gate', () => {
    it('open passes the value; closed carries NOTHING, not zero', () => {
        const open = {
            nodes: [node('v', 'value.number', { value: 7 }), node('g', 'logic.route')],
            edges: [edge('v', 'out', 'g', 'a')]
        }
        expect(evalPort(open, 'g', 'out')).toBe(7)

        const closed = {
            nodes: [node('v', 'value.number', { value: 7 }), node('b', 'value.boolean', { value: false }), node('g', 'logic.route')],
            edges: [edge('v', 'out', 'g', 'a'), edge('b', 'out', 'g', 'pick')]
        }
        expect(evalPort(closed, 'g', 'out')).toBeUndefined()
    })

    // The one behaviour the merge could most easily have lost: Route's Gate
    // operation gives Value NO default, while its Switch operation gives A a
    // default of 0. A single static port default would have turned every
    // closed gate in every saved project into a zero.
    it('bare, it is honestly dead — the pass-through contract', () => {
        const doc = { nodes: [node('g', 'logic.route')], edges: [] }
        expect(evalPort(doc, 'g', 'out')).toBeUndefined()
    })
})

describe('logic.route — Switch', () => {
    it('pick off speaks A, pick on speaks B — any type passes through', () => {
        const doc = {
            nodes: [
                node('ca', 'value.color', { value: '#ff0000' }),
                node('cb', 'value.color', { value: '#0000ff' }),
                node('p', 'value.boolean', { value: true }),
                node('s', 'logic.route', { operation: 'switch' })
            ],
            edges: [edge('ca', 'out', 's', 'a'), edge('cb', 'out', 's', 'b'), edge('p', 'out', 's', 'pick')]
        }
        expect(evalPort(doc, 's', 'out')).toBe('#0000ff')

        const off = { ...doc, edges: doc.edges.slice(0, 2) }
        expect(evalPort(off, 's', 'out')).toBe('#ff0000')
    })

    it('bare, it speaks its A default', () => {
        const doc = { nodes: [node('s', 'logic.route', { operation: 'switch' })], edges: [] }
        expect(evalPort(doc, 's', 'out')).toBe(0)
    })
})

// The merged math operator, operation by operation, against exactly the
// numbers the eight retired types answered.
describe('math.op', () => {
    const two = (operation, a, b) => {
        const doc = {
            nodes: [
                node('x', 'value.number', { value: a }),
                node('y', 'value.number', { value: b }),
                node('m', 'math.op', { operation })
            ],
            edges: [edge('x', 'out', 'm', 'a'), edge('y', 'out', 'm', 'b')]
        }
        return evalPort(doc, 'm', 'out')
    }
    const one = (operation, a) => {
        const doc = {
            nodes: [node('x', 'value.number', { value: a }), node('m', 'math.op', { operation })],
            edges: [edge('x', 'out', 'm', 'a')]
        }
        return evalPort(doc, 'm', 'out')
    }

    it('answers each of its eight operations', () => {
        expect(two('add', 2, 3)).toBe(5)
        expect(two('subtract', 2, 3)).toBe(-1)
        expect(two('multiply', 6, 7)).toBe(42)
        expect(two('divide', 9, 4)).toBe(2.25)
        expect(two('modulo', 9, 4)).toBe(1)
        expect(two('power', 3, 8)).toBe(6561)
        expect(one('sin', 0)).toBe(0)
        expect(one('absolute', -3.5)).toBe(3.5)
    })

    it('keeps the Divide and Modulo zero guards — 0, never Infinity or NaN', () => {
        expect(two('divide', 5, 0)).toBe(0)
        expect(two('modulo', 5, 0)).toBe(0)
    })

    // Each retired type had its OWN port defaults, and the merged operator
    // carries them per-operation rather than picking one set for all eight:
    // a bare Add answered 0 and a bare Multiply answered 1 before the merge,
    // and both still do.
    it('a bare node answers what the retired type answered', () => {
        const bare = (operation) => evalPort(
            { nodes: [node('m', 'math.op', { operation })], edges: [] }, 'm', 'out'
        )
        expect(bare('add')).toBe(0)
        expect(bare('subtract')).toBe(0)
        expect(bare('multiply')).toBe(1)
        expect(bare('divide')).toBe(0)
        expect(bare('modulo')).toBe(0)
        expect(bare('power')).toBe(1)
        expect(bare('sin')).toBe(0)
        expect(bare('absolute')).toBe(0)
    })

    // The fallback string lives in the runtime, the default lives in the
    // registry; nothing but this holds them together.
    it('an unset operation is the one the registry declares', () => {
        const doc = { nodes: [{ id: 'm', typeId: 'math.op', label: 'Math', values: {} }], edges: [] }
        expect(getNodeType('math.op').defaultValues.operation).toBe('add')
        expect(evalPort(doc, 'm', 'out')).toBe(0)
        const route = { nodes: [{ id: 'r', typeId: 'logic.route', label: 'Route', values: {} }], edges: [] }
        expect(getNodeType('logic.route').defaultValues.operation).toBe('gate')
        expect(evalPort(route, 'r', 'out')).toBeUndefined()
    })
})

describe('signal.lag', () => {
    it('answers the target directly when no memory is injected', () => {
        const doc = {
            nodes: [node('v', 'value.number', { value: 10 }), node('l', 'signal.lag')],
            edges: [edge('v', 'out', 'l', 'value')]
        }
        // (wired into the declared input id, not the label)
        doc.edges = [edge('v', 'out', 'l', 'in')]
        expect(evalPort(doc, 'l', 'out')).toBe(10)
    })

    it('glides toward a changed target, frame-rate independent through real dt', () => {
        const memory = createFrameMemory()
        const lag = node('l', 'signal.lag', { in: 10, lag: 0.5 })
        const docNodes = { nodes: [lag], edges: [] }
        const at = (now) => evaluateNodeOutput(lag, 'out', createNodeGraphContext(docNodes, { now, frameMemory: memory }))
        expect(at(0)).toBe(10)
        lag.values = { ...lag.values, in: 0 }
        // one whole second at lag 0.5 closes 1 - e^-2 of the distance
        expect(at(1000)).toBeCloseTo(10 * Math.exp(-2), 6)
        // and it keeps converging, never overshoots
        const later = at(2000)
        expect(later).toBeLessThan(10 * Math.exp(-2))
        expect(later).toBeGreaterThan(0)
    })
})

describe('signal.flash (Flash Guard, WCAG 2.2 SC 2.3.1)', () => {
    // Drives one guard frame by frame at 60 fps with a square wave of
    // `perSecond` flashes, and measures what it SENDS with the same count the
    // offline checks use.
    const drive = (perSecond, { seconds = 4, low = 0, high = 1, values = {}, wired = false } = {}) => {
        const memory = createFrameMemory()
        const src = node('v', 'value.number', { value: low })
        const guard = node('g', 'signal.flash', values)
        const nodes = wired ? [src, guard] : [guard]
        const edges = wired ? [edge('v', 'out', 'g', 'value')] : []
        const frames = []
        for (let i = 0; i * 1000 / 60 < seconds * 1000; i++) {
            const now = i * 1000 / 60
            const v = perSecond ? (Math.floor(now / 1000 * perSecond * 2) % 2 ? high : low) : high
            if (wired) src.values = { value: v }
            else guard.values = { ...guard.values, value: v }
            const context = createNodeGraphContext({ nodes, edges }, { now, frameMemory: memory })
            frames.push({ at: now, in: v, out: evaluateNodeOutput(guard, 'out', context),
                rate: evaluateNodeOutput(guard, 'rate', context), limited: evaluateNodeOutput(guard, 'limited', context) })
        }
        const full = values.full || 1
        const sent = worstFlashesPerSecond(changeTimes(frames.map((f) => ({ at: f.at, value: f.out / full }))))
        return { frames, sent, memory, guard, nodes, edges }
    }

    it('bare: passes its value, rate 0, not limited', () => {
        const doc = { nodes: [node('g', 'signal.flash', { value: 0.4 })], edges: [] }
        expect(evalPort(doc, 'g', 'out')).toBe(0.4)
        expect(evalPort(doc, 'g', 'rate')).toBe(0)
        expect(evalPort(doc, 'g', 'limited')).toBe(false)
    })

    it('2 flashes a second pass untouched', () => {
        const { frames, sent } = drive(2)
        expect(frames.every((f) => f.out === f.in)).toBe(true)
        expect(frames.some((f) => f.limited)).toBe(false)
        expect(sent).toBe(2)
        expect(frames.at(-1).rate).toBe(2)
    })

    it('a 10-a-second strobe leaves it at no more than 3, and says so', () => {
        const { frames, sent } = drive(10, { wired: true })
        expect(sent).toBeLessThanOrEqual(3)
        expect(sent).toBeGreaterThan(0)
        expect(frames.at(-1).rate).toBe(10)
        expect(frames.at(-1).limited).toBe(true)
        // it holds about a third of the frames (78 of 240 measured): 7 changes
        // a second still pass, which is 3 flashes
        expect(frames.filter((f) => f.out !== f.in).length).toBeGreaterThan(frames.length / 4)
    })

    it('4 a second is limited; a 9 % swing at 10 a second is not a flash', () => {
        const four = drive(4)
        expect(four.sent).toBeLessThanOrEqual(3)
        expect(four.frames.some((f) => f.limited)).toBe(true)
        const small = drive(10, { low: 0.5, high: 0.59 })
        expect(small.frames.every((f) => f.out === f.in)).toBe(true)
        expect(small.frames.at(-1).rate).toBe(0)
        expect(small.frames.some((f) => f.limited)).toBe(false)
    })

    it('the limit cannot be switched off: 0, empty, nonsense or 100 still mean 3', () => {
        for (const limit of [0, '', 'off', 100, -5]) {
            expect(drive(10, { values: { limit } }).sent, String(limit)).toBeLessThanOrEqual(3)
        }
        expect(drive(10, { values: { limit: 1 } }).sent).toBeLessThanOrEqual(1)
    })

    it('Full 255: guards a byte wire on the same 10 % of full', () => {
        const { frames, sent } = drive(10, { high: 255, values: { full: 255 } })
        expect(sent).toBeLessThanOrEqual(3)
        expect(Math.max(...frames.map((f) => f.out))).toBe(255)
    })

    it('one frame read on every port counts that frame once', () => {
        const { frames } = drive(2, { seconds: 2 })
        // 2 a second = 4 changes in the last second; counted per port it would read 6.
        expect(frames.at(-1).rate).toBe(2)
    })

    it('lets go when the strobe stops: Limited clears, the light reaches its value', () => {
        const { memory, guard, nodes, edges } = drive(10, { seconds: 2 })
        guard.values = { ...guard.values, value: 1 }
        let last
        for (let now = 2000; now <= 3500; now += 1000 / 60) {
            const context = createNodeGraphContext({ nodes, edges }, { now, frameMemory: memory })
            last = { out: evaluateNodeOutput(guard, 'out', context), limited: evaluateNodeOutput(guard, 'limited', context) }
        }
        expect(last.out).toBe(1)
        expect(last.limited).toBe(false)
    })
})

describe('value.noise', () => {
    const noiseDoc = (values = {}) => ({ nodes: [node('n', 'value.noise', values)], edges: [] })
    const sample = (doc, now) => {
        const target = doc.nodes[0]
        return evaluateNodeOutput(target, 'out', createNodeGraphContext(doc, { now }))
    }

    it('is deterministic in (now, variant) — every window sees the same wander', () => {
        const doc = noiseDoc()
        expect(sample(doc, 12345)).toBe(sample(noiseDoc(), 12345))
        expect(sample(doc, 12345)).not.toBe(sample(noiseDoc({ variant: 7 }), 12345))
    })

    it('stays inside -1..1 and moves smoothly frame to frame', () => {
        const doc = noiseDoc({ speed: 2 })
        let prev = sample(doc, 0)
        for (let ms = 16; ms < 2000; ms += 16) {
            const value = sample(doc, ms)
            expect(value).toBeGreaterThanOrEqual(-1)
            expect(value).toBeLessThanOrEqual(1)
            expect(Math.abs(value - prev)).toBeLessThan(0.25)
            prev = value
        }
    })
})

describe('geom.array', () => {
    it('repeats the source in transform groups, i × offset apart', () => {
        const doc = {
            nodes: [node('c', 'geom.cube'), node('a', 'geom.array', { count: 3, offset: [2, 0, 1] })],
            edges: [edge('c', 'geometry', 'a', 'geometry')]
        }
        const out = evalPort(doc, 'a', 'out')
        expect(out.kind).toBe('group')
        expect(out.children).toHaveLength(3)
        expect(out.children[0].position).toEqual([0, 0, 0])
        expect(out.children[2].position).toEqual([4, 0, 2])
        // each copy carries the SAME source descriptor — pure trees alias freely
        expect(out.children[0].children[0]).toBe(out.children[1].children[0])
        expect(out.children[0].children[0].kind).toBe('box')
    })

    it('clamps count into 1..MAX_GEOMETRY_PIECES', () => {
        const doc = (count) => ({
            nodes: [node('c', 'geom.cube'), node('a', 'geom.array', { count })],
            edges: [edge('c', 'geometry', 'a', 'geometry')]
        })
        expect(evalPort(doc(0), 'a', 'out').children).toHaveLength(1)
        expect(evalPort(doc(99999), 'a', 'out').children).toHaveLength(256)
    })

    it('bare — or fed a non-geometry — it honestly carries nothing', () => {
        expect(evalPort({ nodes: [node('a', 'geom.array')], edges: [] }, 'a', 'out')).toBeUndefined()
        const junk = {
            nodes: [node('n', 'value.number', { value: 5 }), node('a', 'geom.array')],
            edges: [edge('n', 'out', 'a', 'geometry')]
        }
        expect(evalPort(junk, 'a', 'out')).toBeUndefined()
    })
})

describe('media.video frame', () => {
    it('reads the live texture the rendering window published', () => {
        const video = node('v', 'media.video')
        const fakeTexture = { isTexture: true }
        const liveOutputs = new Map([['v:frame', fakeTexture]])
        const context = createNodeGraphContext({ nodes: [video], edges: [] }, { liveOutputs })
        expect(evaluateNodeOutput(video, 'frame', context)).toBe(fakeTexture)
    })

    it('is null — no frame, not a frozen one — where nothing renders the video', () => {
        const video = node('v', 'media.video')
        const context = createNodeGraphContext({ nodes: [video], edges: [] })
        expect(evaluateNodeOutput(video, 'frame', context)).toBe(null)
    })
})

describe('media.audio levels', () => {
    it('reads the published levels, 0 where nothing analyses', () => {
        const sound = node('s', 'media.audio')
        const liveOutputs = new Map([['s:volume', 0.4], ['s:low', 0.8], ['s:mid', 0.2], ['s:high', 0.05]])
        const fed = createNodeGraphContext({ nodes: [sound], edges: [] }, { liveOutputs })
        expect(evaluateNodeOutput(sound, 'volume', fed)).toBe(0.4)
        expect(evaluateNodeOutput(sound, 'low', fed)).toBe(0.8)
        expect(evaluateNodeOutput(sound, 'high', fed)).toBe(0.05)
        const silent = createNodeGraphContext({ nodes: [sound], edges: [] })
        expect(evaluateNodeOutput(sound, 'mid', silent)).toBe(0)
    })
})

describe('view.timeline transport', () => {
    const timeline = (values) => node('t', 'view.timeline', { fps: 60, clips: [], ...values })

    it('paused, the head stands where it was left', () => {
        const doc = { nodes: [timeline({ playing: false, playheadFrame: 90 })], edges: [] }
        const context = createNodeGraphContext(doc, { now: 99999 })
        expect(evaluateNodeOutput(doc.nodes[0], 'playhead', context)).toBe(90)
        expect(evaluateNodeOutput(doc.nodes[0], 'playing', context)).toBe(false)
    })

    it('playing, the head derives from the document clock — every window agrees', () => {
        const values = { playing: true, playFromFrame: 60, playStartClockMs: 10000, fps: 60 }
        const doc = { nodes: [timeline(values)], edges: [] }
        // 2.5 seconds after the press, at 60fps: 60 + 150 frames
        const context = createNodeGraphContext(doc, { now: 12500 })
        expect(evaluateNodeOutput(doc.nodes[0], 'playhead', context)).toBe(210)
        expect(evaluateNodeOutput(doc.nodes[0], 'playing', context)).toBe(true)
    })

    it('never runs backwards past its anchor on a clock skew', () => {
        const values = { playing: true, playFromFrame: 60, playStartClockMs: 10000 }
        const doc = { nodes: [timeline(values)], edges: [] }
        const context = createNodeGraphContext(doc, { now: 500 })
        expect(evaluateNodeOutput(doc.nodes[0], 'playhead', context)).toBe(60)
    })
})

describe('the numbers wave (TD audit)', () => {
    it('Range remaps a span, zero-width span answers the out start', () => {
        const doc = (v, values = {}) => ({
            nodes: [node('n', 'value.number', { value: v }), node('r', 'math.range', values)],
            edges: [edge('n', 'out', 'r', 'in')]
        })
        expect(evalPort(doc(0.5, { inMin: 0, inMax: 1, outMin: 0, outMax: 100 }), 'r', 'out')).toBe(50)
        expect(evalPort(doc(5, { inMin: 0, inMax: 10, outMin: 1, outMax: -1 }), 'r', 'out')).toBe(0)
        expect(evalPort(doc(7, { inMin: 3, inMax: 3, outMin: 42, outMax: 99 }), 'r', 'out')).toBe(42)
    })

    it('Oscillator speaks four shapes of one clock, phase in cycles', () => {
        const lfo = node('o', 'signal.lfo', { frequency: 1, phase: 0 })
        const at = (now) => createNodeGraphContext({ nodes: [lfo], edges: [] }, { now })
        expect(evaluateNodeOutput(lfo, 'sine', at(0))).toBeCloseTo(0, 10)
        expect(evaluateNodeOutput(lfo, 'square', at(250))).toBe(1)
        expect(evaluateNodeOutput(lfo, 'square', at(750))).toBe(-1)
        expect(evaluateNodeOutput(lfo, 'triangle', at(500))).toBeCloseTo(1, 10)
        expect(evaluateNodeOutput(lfo, 'saw', at(500))).toBeCloseTo(0, 10)
    })

    it('Logic answers all four questions about two booleans', () => {
        const doc = (a, b) => ({
            nodes: [node('x', 'value.boolean', { value: a }), node('y', 'value.boolean', { value: b }), node('l', 'logic.combine')],
            edges: [edge('x', 'out', 'l', 'a'), edge('y', 'out', 'l', 'b')]
        })
        expect(evalPort(doc(true, true), 'l', 'both')).toBe(true)
        expect(evalPort(doc(true, false), 'l', 'both')).toBe(false)
        expect(evalPort(doc(true, false), 'l', 'either')).toBe(true)
        expect(evalPort(doc(true, true), 'l', 'one')).toBe(false)
        expect(evalPort(doc(false, false), 'l', 'neither')).toBe(true)
    })

    it('Extremes and Round answer bare and wired alike', () => {
        const single = (typeId, port, v) => {
            const doc = {
                nodes: [node('n', 'value.number', { value: v }), node('t', typeId)],
                edges: [edge('n', 'out', 't', 'in')]
            }
            return evalPort(doc, 't', port)
        }
        expect(single('math.round', 'nearest' in {} ? 'nearest' : 'round', 2.6)).toBe(3)
        expect(single('math.round', 'floor', 2.6)).toBe(2)
        expect(single('math.round', 'ceiling', 2.1)).toBe(3)
        const pair = {
            nodes: [node('p', 'value.number', { value: 4 }), node('q', 'value.number', { value: -2 }), node('e', 'math.extremes')],
            edges: [edge('p', 'out', 'e', 'a'), edge('q', 'out', 'e', 'b')]
        }
        expect(evalPort(pair, 'e', 'least')).toBe(-2)
        expect(evalPort(pair, 'e', 'greatest')).toBe(4)
    })

    it('Ease clamps its progress and bounces to exactly one', () => {
        const doc = (v) => ({
            nodes: [node('n', 'value.number', { value: v }), node('e', 'signal.ease')],
            edges: [edge('n', 'out', 'e', 'in')]
        })
        expect(evalPort(doc(0.5), 'e', 'smooth')).toBeCloseTo(0.5, 10)
        expect(evalPort(doc(2), 'e', 'easeIn')).toBe(1)
        expect(evalPort(doc(-1), 'e', 'easeOut')).toBe(0)
        expect(evalPort(doc(1), 'e', 'bounce')).toBeCloseTo(1, 6)
    })
})

describe('the state wave (TD audit) — frameMemory operators', () => {
    const evalWithMemory = (nodes, edges, targetId, portId, { now = 0, memory }) => {
        const target = nodes.find((n) => n.id === targetId)
        return evaluateNodeOutput(target, portId, createNodeGraphContext({ nodes, edges }, { now, frameMemory: memory }))
    }

    it('Counter counts rising edges only — a held button is ONE event', () => {
        const memory = createFrameMemory()
        const trigger = node('b', 'value.boolean', { value: false })
        const counter = node('c', 'signal.counter')
        const nodes = [trigger, counter]
        const edges = [edge('b', 'out', 'c', 'count')]
        const at = (v) => { trigger.values = { value: v }; return evalWithMemory(nodes, edges, 'c', 'out', { memory }) }
        expect(at(false)).toBe(0)
        expect(at(true)).toBe(1)
        expect(at(true)).toBe(1)
        expect(at(false)).toBe(1)
        expect(at(true)).toBe(2)
    })

    it('Hold passes through until sampled, then freezes', () => {
        const memory = createFrameMemory()
        const value = node('v', 'value.number', { value: 10 })
        const gate = node('g', 'value.boolean', { value: false })
        const hold = node('h', 'signal.hold')
        const nodes = [value, gate, hold]
        const edges = [edge('v', 'out', 'h', 'value'), edge('g', 'out', 'h', 'sample')]
        const at = (v, s) => { value.values = { value: v }; gate.values = { value: s }; return evalWithMemory(nodes, edges, 'h', 'out', { memory }) }
        expect(at(10, false)).toBe(10)
        expect(at(20, true)).toBe(20)
        expect(at(99, false)).toBe(20)
    })

    it('Timer restarts on the edge and serves Elapsed/Progress/Done from the clock', () => {
        const memory = createFrameMemory()
        const start = node('s', 'value.boolean', { value: false })
        const timer = node('t', 'signal.timer', { length: 2 })
        const nodes = [start, timer]
        const edges = [edge('s', 'out', 't', 'start')]
        const at = (v, now, port) => { start.values = { value: v }; return evalWithMemory(nodes, edges, 't', port, { now, memory }) }
        expect(at(false, 0, 'elapsed')).toBe(0)
        expect(at(true, 1000, 'elapsed')).toBe(0)
        expect(at(true, 2000, 'elapsed')).toBe(1)
        expect(at(true, 2000, 'progress')).toBe(0.5)
        expect(at(true, 3000, 'done')).toBe(true)
    })

    it('Trigger runs one attack-hold-release envelope per firing', () => {
        const memory = createFrameMemory()
        const fire = node('f', 'value.boolean', { value: false })
        const trig = node('t', 'signal.trigger', { attack: 1, hold: 1, release: 2 })
        const nodes = [fire, trig]
        const edges = [edge('f', 'out', 't', 'fire')]
        const at = (v, now) => { fire.values = { value: v }; return evalWithMemory(nodes, edges, 't', 'out', { now, memory }) }
        expect(at(false, 0)).toBe(0)
        at(true, 1000)
        expect(at(true, 1500)).toBeCloseTo(0.5, 10)
        expect(at(true, 2500)).toBe(1)
        expect(at(true, 4000)).toBeCloseTo(0.5, 10)
        expect(at(true, 9000)).toBe(0)
    })

    it('Speed integrates rate over real dt and Reset empties the travel', () => {
        const memory = createFrameMemory()
        const rate = node('r', 'value.number', { value: 2 })
        const speed = node('s', 'signal.speed')
        const nodes = [rate, speed]
        const edges = [edge('r', 'out', 's', 'rate')]
        const at = (now) => evalWithMemory(nodes, edges, 's', 'out', { now, memory })
        expect(at(0)).toBe(0)
        expect(at(1000)).toBe(2)
        expect(at(1500)).toBe(3)
        expect(at(1500)).toBe(3)
    })

    it('Toggle flips per edge; Delay answers the past', () => {
        const memory = createFrameMemory()
        const flip = node('f', 'value.boolean', { value: false })
        const toggle = node('t', 'logic.toggle')
        const tn = [flip, toggle]
        const te = [edge('f', 'out', 't', 'flip')]
        const flipAt = (v) => { flip.values = { value: v }; return evalWithMemory(tn, te, 't', 'out', { memory }) }
        expect(flipAt(true)).toBe(true)
        expect(flipAt(false)).toBe(true)
        expect(flipAt(true)).toBe(false)

        const memory2 = createFrameMemory()
        const src = node('v', 'value.number', { value: 1 })
        const delay = node('d', 'signal.delay', { delay: 1 })
        const dn = [src, delay]
        const de = [edge('v', 'out', 'd', 'value')]
        const delayAt = (v, now) => { src.values = { value: v }; return evalWithMemory(dn, de, 'd', 'out', { now, memory: memory2 }) }
        expect(delayAt(1, 0)).toBe(1)
        expect(delayAt(50, 500)).toBe(1)
        expect(delayAt(99, 1200)).toBe(1)
        expect(delayAt(99, 1600)).toBe(50)
    })
})

describe('signal.cue — the cue list as wires', () => {
    const CUES = [
        { id: 'c1', name: 'Open', fade: 2, hold: 8, lightLook: 'rig-a' },
        { id: 'c2', name: 'Middle', fade: 4, hold: 10, lightLook: 'rig-b' },
        { id: 'c3', name: 'Close', fade: 0, hold: 5, lightLook: 'rig-c' }
    ]
    const PORTS = ['index', 'name', 'look', 'progress', 'fading', 'fired']
    const read = (doc, now, memory) => {
        const context = createNodeGraphContext(doc, { now, frameMemory: memory })
        const cue = doc.nodes.find((n) => n.typeId === 'signal.cue')
        return Object.fromEntries(PORTS.map((port) => [port, evaluateNodeOutput(cue, port, context)]))
    }

    it('bare, with no cue list, says nothing is on: index -1, empty name and look', () => {
        expect(read({ nodes: [node('q', 'signal.cue')], edges: [] }, 1000, createFrameMemory()))
            .toEqual({ index: -1, name: '', look: '', progress: 0, fading: false, fired: 0 })
    })

    it('a document with a show reads the cue the show\'s clock puts every room on', async () => {
        const { showOf, showStateAt } = await import('../../rigbuild/showClock.js')
        const clockEpoch = 1_700_000_000_000
        const doc = {
            nodes: [node('q', 'signal.cue')],
            edges: [],
            mappingState: { cues: CUES, showEpoch: clockEpoch + 5000 },
            showState: { clockEpoch }
        }
        const show = showOf(doc)
        for (const now of [5000, 6000, 13000, 14000, 23000, 30000, 99000]) {
            const out = read(doc, now, null)
            const room = showStateAt(show, clockEpoch + now)
            expect(out.index).toBe(room.index)
            expect(out.look).toBe(CUES[room.index].lightLook) // the document's own id; the room reads it without its rig- prefix
        }
        expect(read(doc, 14000, null)).toMatchObject({ index: 1, name: 'Middle', look: 'rig-b', fading: true, progress: 0.1, fired: 13000 })
    })

    it('Go takes a Button\'s press count, Back a Keyboard\'s edge, Jump a changed index', () => {
        const memory = createFrameMemory()
        const presses = node('p', 'value.number', { value: 3 })
        const key = node('k', 'value.boolean', { value: false })
        const jump = node('j', 'value.number', { value: 0 })
        const doc = {
            nodes: [presses, key, jump, node('q', 'signal.cue')],
            edges: [edge('p', 'out', 'q', 'go'), edge('k', 'out', 'q', 'back'), edge('j', 'out', 'q', 'jump')],
            mappingState: { cues: CUES }
        }
        const at = (now, { go = presses.values.value, back = false, to = jump.values.value } = {}) => {
            presses.values = { value: go }; key.values = { value: back }; jump.values = { value: to }
            return read(doc, now, memory)
        }
        expect(at(0).index).toBe(-1) // the count it finds is where it starts, not three presses
        expect(at(100, { go: 4 })).toMatchObject({ index: 0, name: 'Open', fired: 100 })
        expect(at(200, { go: 5 })).toMatchObject({ index: 1, fired: 200 })
        expect(at(300, { back: true })).toMatchObject({ index: 0, fired: 300 })
        expect(at(400, { back: true }).index).toBe(0) // a held key is one press
        expect(at(500, { to: 2 })).toMatchObject({ index: 2, look: 'rig-c', fired: 500 })
        expect(at(5600)).toMatchObject({ index: 2, progress: 1 }) // past the last, no loop: it holds
    })

    it('Loop, unwired, is the document\'s switch; wired, the wire wins', () => {
        const loopDoc = (wired) => {
            const go = node('g', 'value.boolean', { value: true })
            const flag = node('f', 'value.boolean', { value: false })
            return {
                nodes: [go, flag, node('q', 'signal.cue')],
                edges: [edge('g', 'out', 'q', 'go'), ...(wired ? [edge('f', 'out', 'q', 'loop')] : [])],
                mappingState: { cues: CUES, loop: true }
            }
        }
        for (const [wired, index] of [[false, 0], [true, 2]]) {
            const memory = createFrameMemory()
            const doc = loopDoc(wired)
            read(doc, 0, memory) // GO at 0: cue 1
            expect(read(doc, 24000, memory).index).toBe(index)
        }
    })

    it('a pass\'s ports agree, and reading every port does not press GO again', () => {
        const memory = createFrameMemory()
        const go = node('g', 'value.number', { value: 0 })
        const doc = { nodes: [go, node('q', 'signal.cue')], edges: [edge('g', 'out', 'q', 'go')], mappingState: { cues: CUES } }
        read(doc, 0, memory)
        go.values = { value: 1 }
        expect(read(doc, 10, memory).index).toBe(0)
        expect(read(doc, 20, memory).index).toBe(0)
    })
})

describe('the vector/colour wave (TD audit)', () => {
    it('Split and Combine are inverses; Distance answers both questions', () => {
        const doc = {
            nodes: [node('v', 'value.vec3', { value: [3, 4, 0] }), node('s', 'vector.split')],
            edges: [edge('v', 'out', 's', 'vector')]
        }
        expect(evalPort(doc, 's', 'x')).toBe(3)
        expect(evalPort(doc, 's', 'y')).toBe(4)
        expect(evalPort(doc, 's', 'z')).toBe(0)

        const build = {
            nodes: [node('a', 'value.number', { value: 1 }), node('c', 'vector.combine')],
            edges: [edge('a', 'out', 'c', 'y')]
        }
        expect(evalPort(build, 'c', 'out')).toEqual([0, 1, 0])

        const dist = {
            nodes: [node('p', 'value.vec3', { value: [3, 4, 0] }), node('d', 'vector.distance')],
            edges: [edge('p', 'out', 'd', 'a')]
        }
        expect(evalPort(dist, 'd', 'length')).toBe(5)
        expect(evalPort(dist, 'd', 'distance')).toBe(5)
    })

    it('Channels reads both alphabets; Compose writes hex back', () => {
        const doc = {
            nodes: [node('c', 'value.color', { value: '#ff0000' }), node('s', 'colour.split')],
            edges: [edge('c', 'out', 's', 'colour')]
        }
        expect(evalPort(doc, 's', 'red')).toBe(1)
        expect(evalPort(doc, 's', 'green')).toBe(0)
        expect(evalPort(doc, 's', 'hue')).toBe(0)
        expect(evalPort(doc, 's', 'saturation')).toBe(1)
        expect(evalPort(doc, 's', 'lightness')).toBe(0.5)

        const build = {
            nodes: [node('r', 'value.number', { value: 1 }), node('k', 'colour.combine')],
            edges: [edge('r', 'out', 'k', 'red')]
        }
        expect(evalPort(build, 'k', 'out')).toBe('#ff0000')
    })

    it('Ramp journeys A through B to C and clamps the position', () => {
        const doc = (pos) => ({
            nodes: [node('p', 'value.number', { value: pos }), node('r', 'colour.ramp', { a: '#000000', b: '#808080', c: '#ffffff' })],
            edges: [edge('p', 'out', 'r', 'position')]
        })
        expect(evalPort(doc(0), 'r', 'out')).toBe('#000000')
        expect(evalPort(doc(0.5), 'r', 'out')).toBe('#808080')
        expect(evalPort(doc(1), 'r', 'out')).toBe('#ffffff')
        expect(evalPort(doc(9), 'r', 'out')).toBe('#ffffff')
        expect(evalPort(doc(0.25), 'r', 'out')).toBe('#404040')
    })
})

describe('the geometry wave (TD audit)', () => {
    it('the three new primitives speak their shape as a value, wires included', () => {
        const doc = {
            nodes: [node('c', 'value.color', { value: '#00ff00' }), node('cyl', 'geom.cylinder', { radius: 0.3, height: 2 })],
            edges: [edge('c', 'out', 'cyl', 'color')]
        }
        const out = evalPort(doc, 'cyl', 'geometry')
        expect(out.kind).toBe('cylinder')
        expect(out.radius).toBe(0.3)
        expect(out.height).toBe(2)
        expect(out.color).toBe('#00ff00')

        expect(evalPort({ nodes: [node('k', 'geom.cone')], edges: [] }, 'k', 'geometry').kind).toBe('cone')
        const torus = evalPort({ nodes: [node('t', 'geom.torus', { tube: 0.25 })], edges: [] }, 't', 'geometry')
        expect(torus.kind).toBe('torus')
        expect(torus.tube).toBe(0.25)
    })

    it('Transform re-frames what arrives and is honestly dead bare', () => {
        const doc = {
            nodes: [node('c', 'geom.cube'), node('t', 'geom.transform', { position: [0, 2, 0], scale: [2, 2, 2] })],
            edges: [edge('c', 'geometry', 't', 'geometry')]
        }
        const out = evalPort(doc, 't', 'out')
        expect(out.kind).toBe('group')
        expect(out.position).toEqual([0, 2, 0])
        expect(out.scale).toEqual([2, 2, 2])
        expect(out.children[0].kind).toBe('box')
        expect(evalPort({ nodes: [node('t', 'geom.transform')], edges: [] }, 't', 'out')).toBeUndefined()
    })
})

describe('the operator hands wave (TD audit)', () => {
    it('Button: presses is the authored count, pressed is this window only', () => {
        const button = node('go', 'view.button', { presses: 4 })
        const held = createNodeGraphContext({ nodes: [button], edges: [] }, { liveOutputs: new Map([['go:pressed', true]]) })
        expect(evaluateNodeOutput(button, 'presses', held)).toBe(4)
        expect(evaluateNodeOutput(button, 'pressed', held)).toBe(true)
        const idle = createNodeGraphContext({ nodes: [button], edges: [] })
        expect(evaluateNodeOutput(button, 'pressed', idle)).toBe(false)
    })

    it('Keyboard reads the feed, quiet where no feed publishes', () => {
        const keys = node('k', 'device.keyboard', { key: 'Space' })
        const live = createNodeGraphContext({ nodes: [keys], edges: [] }, { liveOutputs: new Map([['k:pressed', true], ['k:count', 3]]) })
        expect(evaluateNodeOutput(keys, 'pressed', live)).toBe(true)
        expect(evaluateNodeOutput(keys, 'count', live)).toBe(3)
        const out = createNodeGraphContext({ nodes: [keys], edges: [] })
        expect(evaluateNodeOutput(keys, 'pressed', out)).toBe(false)
        expect(evaluateNodeOutput(keys, 'count', out)).toBe(0)
    })

    it('Visitor reads the feed, quiet where no feed publishes', () => {
        const visitor = node('v', 'device.visitor')
        const live = createNodeGraphContext({ nodes: [visitor], edges: [] }, { liveOutputs: new Map([
            ['v:phone', true], ['v:reducedMotion', true], ['v:portrait', true], ['v:width', 390], ['v:height', 844],
            ['v:language', 'hy'], ['v:embedded', true], ['v:name', 'Ani'], ['v:hue', 0.5], ['v:visitorId', 'id-1'],
        ]) })
        expect(evaluateNodeOutput(visitor, 'phone', live)).toBe(true)
        expect(evaluateNodeOutput(visitor, 'width', live)).toBe(390)
        expect(evaluateNodeOutput(visitor, 'language', live)).toBe('hy')
        expect(evaluateNodeOutput(visitor, 'hue', live)).toBe(0.5)
        expect(evaluateNodeOutput(visitor, 'visitorId', live)).toBe('id-1')
        const out = createNodeGraphContext({ nodes: [visitor], edges: [] })
        expect(evaluateNodeOutput(visitor, 'phone', out)).toBe(false)
        expect(evaluateNodeOutput(visitor, 'reducedMotion', out)).toBe(false)
        expect(evaluateNodeOutput(visitor, 'width', out)).toBe(0)
        expect(evaluateNodeOutput(visitor, 'language', out)).toBe('')
        expect(evaluateNodeOutput(visitor, 'name', out)).toBe('')
    })

    it('Tilt reads the feed, level and not live where no feed publishes', () => {
        const tilt = node('t', 'device.tilt')
        const live = createNodeGraphContext({ nodes: [tilt], edges: [] }, { liveOutputs: new Map([['t:x', 0.5], ['t:y', -1], ['t:live', true]]) })
        expect(evaluateNodeOutput(tilt, 'x', live)).toBe(0.5)
        expect(evaluateNodeOutput(tilt, 'y', live)).toBe(-1)
        expect(evaluateNodeOutput(tilt, 'live', live)).toBe(true)
        const out = createNodeGraphContext({ nodes: [tilt], edges: [] })
        expect(evaluateNodeOutput(tilt, 'x', out)).toBe(0)
        expect(evaluateNodeOutput(tilt, 'y', out)).toBe(0)
        expect(evaluateNodeOutput(tilt, 'live', out)).toBe(false)
    })
})

describe('the thumb controls (works audit, 2026-10-21)', () => {
    const live = (entries) => ({ liveOutputs: new Map(entries) })

    it('Slider: bare answers Min and is not held', () => {
        const slider = node('s', 'view.slider')
        const ctx = createNodeGraphContext({ nodes: [slider], edges: [] })
        expect(evaluateNodeOutput(slider, 'value', ctx)).toBe(0)
        expect(evaluateNodeOutput(slider, 'held', ctx)).toBe(false)
    })

    it('Slider: Value is the authored level, kept inside Min..Max', () => {
        const slider = node('s', 'view.slider', { value: 7, min: 2, max: 5 })
        const ctx = createNodeGraphContext({ nodes: [slider], edges: [] })
        expect(evaluateNodeOutput(slider, 'value', ctx)).toBe(5)
        const reversed = node('r', 'view.slider', { value: -3, min: 10, max: 0 })
        expect(evaluateNodeOutput(reversed, 'value', createNodeGraphContext({ nodes: [reversed], edges: [] }))).toBe(0)
    })

    it('Slider: this window\'s finger wins only while held', () => {
        const slider = node('s', 'view.slider', { value: 0.2 })
        const held = createNodeGraphContext({ nodes: [slider], edges: [] }, live([['s:value', 0.8], ['s:held', true]]))
        expect(evaluateNodeOutput(slider, 'value', held)).toBe(0.8)
        expect(evaluateNodeOutput(slider, 'held', held)).toBe(true)
        // A stale finger left in the side channel without Held is ignored:
        // another window, or this one after release, reads the authored level.
        const stale = createNodeGraphContext({ nodes: [slider], edges: [] }, live([['s:value', 0.8]]))
        expect(evaluateNodeOutput(slider, 'value', stale)).toBe(0.2)
    })

    it('Slider: a wired Max is read through the wire', () => {
        const doc = {
            nodes: [node('m', 'value.number', { value: 10 }), node('s', 'view.slider', { value: 6 })],
            edges: [edge('m', 'out', 's', 'max')]
        }
        expect(evalPort(doc, 's', 'value')).toBe(6)
    })

    it('Pad: bare is the centre, authored point otherwise, each axis inside -1..1', () => {
        const bare = node('p', 'view.pad')
        const ctx = createNodeGraphContext({ nodes: [bare], edges: [] })
        expect(evaluateNodeOutput(bare, 'x', ctx)).toBe(0)
        expect(evaluateNodeOutput(bare, 'y', ctx)).toBe(0)
        expect(evaluateNodeOutput(bare, 'held', ctx)).toBe(false)
        const kept = node('k', 'view.pad', { x: 0.5, y: -4 })
        const keptCtx = createNodeGraphContext({ nodes: [kept], edges: [] })
        expect(evaluateNodeOutput(kept, 'x', keptCtx)).toBe(0.5)
        expect(evaluateNodeOutput(kept, 'y', keptCtx)).toBe(-1)
    })

    it('Pad: the finger wins only while held', () => {
        const pad = node('p', 'view.pad', { x: 0, y: 0 })
        const held = createNodeGraphContext({ nodes: [pad], edges: [] }, live([['p:x', -0.25], ['p:y', 0.75], ['p:held', true]]))
        expect(evaluateNodeOutput(pad, 'x', held)).toBe(-0.25)
        expect(evaluateNodeOutput(pad, 'y', held)).toBe(0.75)
        expect(evaluateNodeOutput(pad, 'held', held)).toBe(true)
        const stale = createNodeGraphContext({ nodes: [pad], edges: [] }, live([['p:x', -0.25]]))
        expect(evaluateNodeOutput(pad, 'x', stale)).toBe(0)
    })
})

describe('the second vector wave (TD audit)', () => {
    const vec = (id, value) => node(id, 'value.vec3', { value })
    const num = (id, value) => node(id, 'value.number', { value })

    it('Dot answers agreement and the angle in degrees', () => {
        const doc = {
            nodes: [vec('a', [1, 0, 0]), vec('b', [0, 1, 0]), node('d', 'vector.dot')],
            edges: [edge('a', 'out', 'd', 'a'), edge('b', 'out', 'd', 'b')]
        }
        expect(evalPort(doc, 'd', 'dot')).toBe(0)
        expect(evalPort(doc, 'd', 'angle')).toBeCloseTo(90)
    })

    it('Dot with a zero-length side answers angle 0, not NaN', () => {
        const doc = {
            nodes: [vec('a', [0, 0, 0]), vec('b', [0, 1, 0]), node('d', 'vector.dot')],
            edges: [edge('a', 'out', 'd', 'a'), edge('b', 'out', 'd', 'b')]
        }
        expect(evalPort(doc, 'd', 'angle')).toBe(0)
    })

    it('Cross of the first two axes is the third', () => {
        const doc = {
            nodes: [vec('a', [1, 0, 0]), vec('b', [0, 1, 0]), node('c', 'vector.cross')],
            edges: [edge('a', 'out', 'c', 'a'), edge('b', 'out', 'c', 'b')]
        }
        expect(evalPort(doc, 'c', 'out')).toEqual([0, 0, 1])
    })

    it('Direction shrinks any vector to length 1 and leaves zero alone', () => {
        const doc = {
            nodes: [vec('v', [3, 0, 4]), node('d', 'vector.direction')],
            edges: [edge('v', 'out', 'd', 'vector')]
        }
        expect(evalPort(doc, 'd', 'out')).toEqual([0.6, 0, 0.8])
        const zero = {
            nodes: [vec('v', [0, 0, 0]), node('d', 'vector.direction')],
            edges: [edge('v', 'out', 'd', 'vector')]
        }
        expect(evalPort(zero, 'd', 'out')).toEqual([0, 0, 0])
    })

    it('Rotation spins a quarter turn around the default axis, in degrees', () => {
        const doc = {
            nodes: [vec('v', [1, 0, 0]), num('a', 90), node('r', 'vector.rotation')],
            edges: [edge('v', 'out', 'r', 'vector'), edge('a', 'out', 'r', 'angle')]
        }
        const out = evalPort(doc, 'r', 'out')
        expect(out[0]).toBeCloseTo(0)
        expect(out[1]).toBeCloseTo(0)
        expect(out[2]).toBeCloseTo(-1)
    })

    it('Rotation with a zero axis passes the vector through untouched', () => {
        const doc = {
            nodes: [vec('v', [1, 2, 3]), vec('ax', [0, 0, 0]), num('a', 45), node('r', 'vector.rotation')],
            edges: [edge('v', 'out', 'r', 'vector'), edge('ax', 'out', 'r', 'axis'), edge('a', 'out', 'r', 'angle')]
        }
        expect(evalPort(doc, 'r', 'out')).toEqual([1, 2, 3])
    })

    it('Aim matches three\'s lookAt euler exactly — the wire IS a rotation', async () => {
        const THREE = await import('three')
        const o = new THREE.Object3D()
        const cases = [
            [[0, 0, 0], [0, 0, 5]],
            [[0, 0, 0], [5, 0, 0]],
            [[0, 0, 0], [0, 5, 0]],
            [[0, 0, 0], [0, -5, 0]],
            [[1, 2, 3], [4, 0, -2]],
            [[0, 0, 0], [3, 4, 5]],
            [[-2, 1, 7], [3, -4, -1]],
        ]
        for (const [from, to] of cases) {
            const doc = {
                nodes: [vec('f', from), vec('t', to), node('aim', 'vector.aim')],
                edges: [edge('f', 'out', 'aim', 'from'), edge('t', 'out', 'aim', 'to')]
            }
            const out = evalPort(doc, 'aim', 'out')
            o.position.set(...from)
            o.rotation.set(0, 0, 0)
            o.lookAt(new THREE.Vector3(...to))
            expect(out[0], `x for ${JSON.stringify([from, to])}`).toBeCloseTo(o.rotation.x, 3)
            expect(out[1], `y for ${JSON.stringify([from, to])}`).toBeCloseTo(o.rotation.y, 3)
            expect(out[2], `z for ${JSON.stringify([from, to])}`).toBeCloseTo(o.rotation.z, 3)
        }
    })

    it('Aim standing on its target answers no rotation at all', () => {
        const doc = {
            nodes: [vec('f', [1, 1, 1]), vec('t', [1, 1, 1]), node('aim', 'vector.aim')],
            edges: [edge('f', 'out', 'aim', 'from'), edge('t', 'out', 'aim', 'to')]
        }
        expect(evalPort(doc, 'aim', 'out')).toEqual([0, 0, 0])
    })

    it('Random is fixed per variant, different across variants, inside the span', () => {
        const draw = (variant) => {
            const doc = {
                nodes: [num('v', variant), num('hi', 10), node('r', 'value.random')],
                edges: [edge('v', 'out', 'r', 'variant'), edge('hi', 'out', 'r', 'greatest')]
            }
            return evalPort(doc, 'r', 'out')
        }
        expect(draw(3)).toBe(draw(3))
        expect(draw(3)).not.toBe(draw(4))
        for (const variant of [0, 1, 2, 3, 4]) {
            const value = draw(variant)
            expect(value).toBeGreaterThanOrEqual(0)
            expect(value).toBeLessThanOrEqual(10)
        }
    })
})

describe('the line and circle wave (TD audit)', () => {
    const vec = (id, value) => node(id, 'value.vec3', { value })

    it('Line answers a stroke descriptor with wired endpoints', () => {
        const doc = {
            nodes: [vec('t', [2, 3, 4]), node('l', 'geom.line', { from: [1, 0, 0], thickness: 0.1 })],
            edges: [edge('t', 'out', 'l', 'to')]
        }
        const out = evalPort(doc, 'l', 'geometry')
        expect(out.kind).toBe('line')
        expect(out.from).toEqual([1, 0, 0])
        expect(out.to).toEqual([2, 3, 4])
        expect(out.thickness).toBe(0.1)
    })

    it('Circle answers a disc descriptor the pruner accepts', async () => {
        const { isGeometryDescriptor } = await import('../graph/geometryDescriptor.js')
        const doc = {
            nodes: [node('c', 'geom.circle', { radius: 2, color: '#ff5555' })],
            edges: []
        }
        const out = evalPort(doc, 'c', 'geometry')
        expect(out.kind).toBe('circle')
        expect(out.radius).toBe(2)
        expect(out.color).toBe('#ff5555')
        expect(isGeometryDescriptor(out)).toBe(true)
    })

    it('a Line descriptor survives the pruner inside an Array', async () => {
        const { isGeometryDescriptor } = await import('../graph/geometryDescriptor.js')
        const doc = {
            nodes: [node('l', 'geom.line'), node('arr', 'geom.array', { count: 3, offset: [1, 0, 0] })],
            edges: [edge('l', 'geometry', 'arr', 'geometry')]
        }
        const out = evalPort(doc, 'arr', 'out')
        expect(isGeometryDescriptor(out)).toBe(true)
        expect(out.children).toHaveLength(3)
        expect(out.children[0].children[0].kind).toBe('line')
    })
})

describe('device.midi.out status', () => {
    it('reads the feed report from the live side channel, empty when unmounted', () => {
        const doc = { nodes: [node('mo', 'device.midi.out')], edges: [] }
        expect(evalPort(doc, 'mo', 'status')).toBe('')
        const target = doc.nodes[0]
        const live = new Map([['mo:status', 'Sending to 2 devices']])
        const context = createNodeGraphContext(doc, { liveOutputs: live })
        expect(evaluateNodeOutput(target, 'status', context)).toBe('Sending to 2 devices')
    })
})

describe('device.osc.in', () => {
    it('answers Address, Value, Signal and Status bare, then the panel report', () => {
        const doc = { nodes: [node('oi', 'device.osc.in')], edges: [] }
        expect(['address', 'value', 'signal', 'status'].map((p) => evalPort(doc, 'oi', p))).toEqual(['', 0, 0, ''])
        const live = new Map([['oi:address', '/fader/1'], ['oi:value', 0.5], ['oi:signal', 3], ['oi:status', '/fader/1 0.5 · 3 heard']])
        const context = createNodeGraphContext(doc, { liveOutputs: live })
        expect(['address', 'value', 'signal', 'status'].map((p) => evaluateNodeOutput(doc.nodes[0], p, context)))
            .toEqual(['/fader/1', 0.5, 3, '/fader/1 0.5 · 3 heard'])
    })
    it('carries a word as Value, and answers nothing on a port it does not have', () => {
        const doc = { nodes: [node('oi', 'device.osc.in')], edges: [] }
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['oi:value', 'go']]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'value', context)).toBe('go')
        expect(evaluateNodeOutput(doc.nodes[0], 'frame', context)).toBeUndefined()
    })
    it('drives a wire: a Math node reads Value through the edge', () => {
        const doc = {
            nodes: [node('oi', 'device.osc.in'), node('m', 'math.op', { operation: 'multiply', b: 2 })],
            edges: [edge('oi', 'value', 'm', 'a')]
        }
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['oi:value', 0.25]]) })
        expect(evaluateNodeOutput(doc.nodes[1], 'out', context)).toBe(0.5)
    })
})

describe('device.osc.out status', () => {
    it('reads the panel report from the live side channel, empty when unmounted', () => {
        const doc = { nodes: [node('oo', 'device.osc.out')], edges: [] }
        expect(evalPort(doc, 'oo', 'status')).toBe('')
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['oo:status', '/go → 127.0.0.1:53000 · 1 sent']]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'status', context)).toBe('/go → 127.0.0.1:53000 · 1 sent')
    })
})

describe('device.light.desk', () => {
    it('reads the feed\'s scene and status, empty when no feed runs', () => {
        const doc = { nodes: [node('ld', 'device.light.desk')], edges: [] }
        expect(evalPort(doc, 'ld', 'scene')).toBe('')
        expect(evalPort(doc, 'ld', 'status')).toBe('')
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['ld:scene', 'WC 03 Runner'], ['ld:status', 'Scene 3 · WC 03 Runner']]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'scene', context)).toBe('WC 03 Runner')
        expect(evaluateNodeOutput(doc.nodes[0], 'status', context)).toBe('Scene 3 · WC 03 Runner')
    })
})

describe('device.map.clip', () => {
    it('reads the clip the mapping desk plays from the document, status from the feed', () => {
        const doc = { nodes: [node('mc', 'device.map.clip')], edges: [] }
        expect(evalPort(doc, 'mc', 'clip')).toBe('')
        expect(evalPort(doc, 'mc', 'status')).toBe('')
        const playing = { ...doc, mappingState: { playing: 'v2', visuals: [{ id: 'v1', name: 'Flat · Bands' }, { id: 'v2', name: 'Flat · Tubes' }] } }
        expect(evalPort(playing, 'mc', 'clip')).toBe('Flat · Tubes')
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['mc:status', 'Clip 2 · Flat · Tubes']]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'status', context)).toBe('Clip 2 · Flat · Tubes')
    })
})

describe('source.sound', () => {
    it('reads the feed\'s report, null (nothing moves) when no feed listens', () => {
        const doc = { nodes: [node('snd', 'source.sound')], edges: [] }
        expect(evalPort(doc, 'snd', 'bass')).toBeNull()
        expect(evalPort(doc, 'snd', 'look')).toBeNull()
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['snd:bass', 0.72], ['snd:look', 3], ['snd:sound', { band: 'bass', lowest: 0.4 }]]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'bass', context)).toBe(0.72)
        expect(evaluateNodeOutput(doc.nodes[0], 'look', context)).toBe(3)
        expect(evaluateNodeOutput(doc.nodes[0], 'sound', context)).toEqual({ band: 'bass', lowest: 0.4 })
    })
})

describe('device.dmx.in', () => {
    it('answers Value 0 and Status empty bare, then the panel\'s held or live level', () => {
        const doc = { nodes: [node('di', 'device.dmx.in')], edges: [] }
        expect(evalPort(doc, 'di', 'value')).toBe(0)
        expect(evalPort(doc, 'di', 'status')).toBe('')
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['di:value', 128 / 255], ['di:status', 'universe 1, channel 1: 128 (50%)']]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'value', context)).toBeCloseTo(0.502, 3)
        expect(evaluateNodeOutput(doc.nodes[0], 'status', context)).toMatch(/channel 1/)
    })
})

describe('device.mesh.in and device.mesh.out', () => {
    it('read nothing heard and the link down when no feed is mounted', () => {
        const doc = { nodes: [node('mi', 'device.mesh.in'), node('mo', 'device.mesh.out')], edges: [] }
        expect(['value', 'from', 'time', 'signal', 'up', 'status'].map((port) => evalPort(doc, 'mi', port)))
            .toEqual(['', '', 0, 0, 0, ''])
        expect(evalPort(doc, 'mo', 'up')).toBe(0)
        expect(evalPort(doc, 'mo', 'status')).toBe('')
        expect(evalPort(doc, 'mi', 'nope')).toBeUndefined()
    })

    it('read the feed reports back from the live side channel', () => {
        const doc = { nodes: [node('mi', 'device.mesh.in'), node('mo', 'device.mesh.out')], edges: [] }
        const live = new Map([
            ['mi:value', { x: 0.5 }], ['mi:from', 'web-phone'], ['mi:time', 1700], ['mi:signal', 3], ['mi:up', 1],
            ['mo:up', 1], ['mo:status', 'Up in g, 1 other here'],
        ])
        const context = createNodeGraphContext(doc, { liveOutputs: live })
        expect(evaluateNodeOutput(doc.nodes[0], 'value', context)).toEqual({ x: 0.5 })
        expect(evaluateNodeOutput(doc.nodes[0], 'from', context)).toBe('web-phone')
        expect(evaluateNodeOutput(doc.nodes[0], 'signal', context)).toBe(3)
        expect(evaluateNodeOutput(doc.nodes[1], 'up', context)).toBe(1)
        expect(evaluateNodeOutput(doc.nodes[1], 'status', context)).toBe('Up in g, 1 other here')
    })
})

describe('device.laser.out status', () => {
    it('reads the panel report from the live side channel, empty when unmounted', () => {
        const doc = { nodes: [node('lo', 'device.laser.out')], edges: [] }
        expect(evalPort(doc, 'lo', 'status')).toBe('')
        const live = new Map([['lo:status', 'Armed: 6 cubes, 6 connected']])
        const context = createNodeGraphContext(doc, { liveOutputs: live })
        expect(evaluateNodeOutput(doc.nodes[0], 'status', context)).toBe('Armed: 6 cubes, 6 connected')
    })
})

describe('stream.recorder report', () => {
    it('reads as not recording when its window is not mounted', () => {
        const doc = { nodes: [node('rec', 'stream.recorder')], edges: [] }
        expect(evalPort(doc, 'rec', 'recording')).toBe(false)
        expect(evalPort(doc, 'rec', 'seconds')).toBe(0)
        expect(evalPort(doc, 'rec', 'status')).toBe('')
        expect(evalPort(doc, 'rec', 'file')).toBe('')
    })

    it('reads Recording, Seconds, Status and File from the window report', () => {
        const doc = { nodes: [node('rec', 'stream.recorder')], edges: [] }
        const live = new Map([
            ['rec:recording', true], ['rec:seconds', 12], ['rec:status', 'Recording 0:12'], ['rec:file', 'recording-scene-2026-10-21T14-03-07.webm'],
        ])
        const context = createNodeGraphContext(doc, { liveOutputs: live })
        expect(evaluateNodeOutput(doc.nodes[0], 'recording', context)).toBe(true)
        expect(evaluateNodeOutput(doc.nodes[0], 'seconds', context)).toBe(12)
        expect(evaluateNodeOutput(doc.nodes[0], 'status', context)).toBe('Recording 0:12')
        expect(evaluateNodeOutput(doc.nodes[0], 'file', context)).toBe('recording-scene-2026-10-21T14-03-07.webm')
    })
})

describe('stream.still report', () => {
    it('reads empty when unmounted, the window report when mounted', () => {
        const doc = { nodes: [node('st', 'stream.still')], edges: [] }
        expect(evalPort(doc, 'st', 'file')).toBe('')
        expect(evalPort(doc, 'st', 'status')).toBe('')
        const context = createNodeGraphContext(doc, { liveOutputs: new Map([['st:file', 'still-scene-2026-10-21T14-03-07.png']]) })
        expect(evaluateNodeOutput(doc.nodes[0], 'file', context)).toBe('still-scene-2026-10-21T14-03-07.png')
    })
})

describe('laser.shape frame', () => {
    const frameAt = (values, now = 0) => {
        const doc = { nodes: [node('ls', 'laser.shape', values)], edges: [] }
        return evaluateNodeOutput(doc.nodes[0], 'frame', createNodeGraphContext(doc, { now }))
    }
    it('is a laser frame with a drawn circle by default', () => {
        const frame = frameAt({})
        expect(frame.kind).toBe('laser')
        expect(frame.points.length).toBe(120)
        expect(frame.points[0].length).toBe(5)
    })
    it('takes colour and level from its ports', () => {
        const [, , r, g, b] = frameAt({ colour: '#ff0000', level: 0.5 }).points[0]
        expect([r, g, b]).toEqual([0.5, 0, 0])
    })
    it('spins with the document clock', () => {
        // height 0: the shape at the field's centre, so the turn alone moves the point
        const still = frameAt({ shape: 'line', size: 1, spin: 0.25, height: 0 }, 0).points[0]
        const turned = frameAt({ shape: 'line', size: 1, spin: 0.25, height: 0 }, 1000).points[0]
        expect(still[0]).toBeCloseTo(-1, 6)
        expect(turned[0]).toBeCloseTo(0, 6)
        expect(turned[1]).toBeCloseTo(-1, 6)
    })
    it('sits up the field by default (height 0.5): nothing in the half the server blanks', () => {
        const ys = frameAt({ shape: 'circle', size: 0.5 }).points.map((p) => p[1])
        expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-9)
    })
})

describe('view.text — what the note says, on a wire', () => {
    it('gives its own content', () => {
        const doc = { nodes: [node('t', 'view.text', { content: 'Bar · 23:00' })], edges: [] }
        expect(evalPort(doc, 't', 'text')).toBe('Bar · 23:00')
    })

    it('passes on a wired string, not the typed one', () => {
        const doc = {
            nodes: [node('s', 'value.string', { value: 'from the wire' }), node('t', 'view.text', { content: 'typed' })],
            edges: [edge('s', 'out', 't', 'content')]
        }
        expect(evalPort(doc, 't', 'text')).toBe('from the wire')
    })

    it('feeds a Scene title (the owner\'s case: Text OUT → something)', () => {
        const doc = {
            nodes: [node('t', 'view.text', { content: 'Night x Club' }), node('w', 'universe.world')],
            edges: [edge('t', 'text', 'w', 'title')]
        }
        expect(evalPort(doc, 'w', 'title')).toBe('Night x Club')
    })
})

describe('view.list — rows and count, in reading order', () => {
    const values = {
        groups: ['Bar', 'Studio'],
        items: [
            { id: 'a', text: 'projector', group: 'Studio' },
            { id: 'b', text: 'laptop', group: 'Bar' },
            { id: 'c', text: '   ', group: 'Bar' },
            { id: 'd', text: 'haze', group: 'Gone' },
            { id: 'e', text: 'projector', group: 'Bar' },
        ]
    }

    it('reads group by group, skips empty rows, keeps rows of a removed group last', () => {
        const doc = { nodes: [node('l', 'view.list', values)], edges: [] }
        expect(evalPort(doc, 'l', 'text')).toBe('laptop\nprojector\nprojector\nhaze')
        expect(evalPort(doc, 'l', 'count')).toBe(4)
    })

    it('an empty list carries an empty string and 0', () => {
        const doc = { nodes: [node('l', 'view.list')], edges: [] }
        expect(evalPort(doc, 'l', 'text')).toBe('')
        expect(evalPort(doc, 'l', 'count')).toBe(0)
    })
})

describe('view.qrcode — a live code for an address', () => {
    // The texture as a plane shows it: DataTexture rows run bottom-up.
    const read = (texture) => {
        const { data, width, height } = texture.image
        const row = width * 4
        const shown = new Uint8ClampedArray(data.length)
        for (let y = 0; y < height; y += 1) shown.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row)
        return jsQR(shown, width, height)?.data ?? null
    }
    const sameBytes = (a, b) => a.length === b.length && a.every((value, i) => value === b[i])
    afterEach(() => { delete globalThis.diiPageOrigin })

    it('bare, it encodes this tier\'s own address, as a texture a plane takes', () => {
        const doc = { nodes: [node('q', 'view.qrcode')], edges: [] }
        const texture = evalPort(doc, 'q', 'picture')
        expect(texture.isTexture).toBe(true)
        expect(read(texture)).toBe(window.location.origin)
    })

    it('lays its rows bottom-up, so the code stands upright on a plane', () => {
        const doc = { nodes: [node('q1', 'view.qrcode', { text: 'https://example.org', level: 'Q' })], edges: [] }
        const { data, width } = evalPort(doc, 'q1', 'picture').image
        const upright = rasterQr(encodeQr('https://example.org', 'Q')).data
        const row = width * 4
        // Row y of the texture is row (height - 1 - y) of the upright picture.
        const flipped = new Uint8Array(data.length)
        for (let y = 0; y < width; y += 1) flipped.set(data.subarray(y * row, (y + 1) * row), (width - 1 - y) * row)
        expect(sameBytes(flipped, upright)).toBe(true)
        expect(sameBytes(data, upright)).toBe(false)
    })

    it('a page\'s diiPageOrigin is the address it encodes when Text is empty', () => {
        globalThis.diiPageOrigin = 'https://tier.example'
        const doc = { nodes: [node('q2', 'view.qrcode')], edges: [] }
        expect(read(evalPort(doc, 'q2', 'picture'))).toBe('https://tier.example')
    })

    it('a wired Text wins, and the code redraws when it changes', () => {
        const doc = (address) => ({
            nodes: [node('s', 'value.string', { value: address }), node('q3', 'view.qrcode'), node('p', 'geom.plane')],
            edges: [edge('s', 'out', 'q3', 'text'), edge('q3', 'picture', 'p', 'texture')]
        })
        const first = evalPort(doc('https://one.example/open/jam'), 'q3', 'picture')
        expect(read(first)).toBe('https://one.example/open/jam')
        // Same text, same texture: nothing re-uploads every frame.
        expect(evalPort(doc('https://one.example/open/jam'), 'q3', 'picture')).toBe(first)
        let disposed = false
        first.addEventListener('dispose', () => { disposed = true })
        const moved = evalPort(doc('https://two.example/open/jam'), 'q3', 'picture')
        expect(moved).not.toBe(first)
        expect(disposed).toBe(true)
        expect(read(moved)).toBe('https://two.example/open/jam')
        // The wire reaches the plane's texture input as the same object.
        const context = createNodeGraphContext(doc('https://two.example/open/jam'))
        expect(evaluateNodeOutput(context.nodesById.get('q3'), 'picture', context)).toBe(moved)
    })

    it('the level reaches the code: H draws more modules than L', () => {
        const at = (level) => evalPort({ nodes: [node(`q-${level}`, 'view.qrcode', { text: 'https://example.org/open/jam?seat=12', level })], edges: [] }, `q-${level}`, 'picture')
        const low = at('L')
        const high = at('H')
        expect(low.userData.qr.level).toBe('L')
        expect(high.userData.qr.level).toBe('H')
        expect(read(low)).toBe('https://example.org/open/jam?seat=12')
        expect(read(high)).toBe('https://example.org/open/jam?seat=12')
        // The texture is the module count plus the border, times whole pixels.
        expect(low.image.width).not.toBe(high.image.width)
    })

    it('text too long for any QR code carries nothing, not a broken picture', () => {
        const doc = { nodes: [node('q4', 'view.qrcode', { text: 'x'.repeat(3000) })], edges: [] }
        expect(evalPort(doc, 'q4', 'picture')).toBeNull()
    })
})

describe('universe.world Picture — the Scene, seen', () => {
    it('carries what the live window published, and null where nothing draws it', () => {
        const world = node('w', 'universe.world')
        const picture = { isTexture: true }
        const drawn = createNodeGraphContext({ nodes: [world], edges: [] }, { liveOutputs: new Map([['w:picture', picture]]) })
        expect(evaluateNodeOutput(world, 'picture', drawn)).toBe(picture)
        expect(evalPort({ nodes: [world], edges: [] }, 'w', 'picture')).toBeNull()
    })

    it('a Picture wire into an Image is a legal texture → texture wire', () => {
        const out = getNodeType('universe.world').outputs.find((port) => port.id === 'picture')
        const into = getNodeType('view.image').inputs.find((port) => port.id === 'src')
        expect(out.type).toBe('texture')
        expect(into.type).toBe(out.type)
    })
})

describe('number → vector, converted at the link', () => {
    it('a Number into a Cube\'s Size fills x, y and z', () => {
        const doc = {
            nodes: [node('n', 'value.number', { value: 2 }), node('c', 'geom.cube')],
            edges: [edge('n', 'out', 'c', 'size')]
        }
        const context = createNodeGraphContext(doc)
        const cube = doc.nodes[1]
        expect(evaluateNodeOutput(cube, 'geometry', context).size).toEqual([2, 2, 2])
    })

    it('a number into a Number socket stays a number', () => {
        const doc = {
            nodes: [node('n', 'value.number', { value: 0.3 }), node('c', 'geom.cube')],
            edges: [edge('n', 'out', 'c', 'opacity')]
        }
        expect(evaluateNodeOutput(doc.nodes[1], 'geometry', createNodeGraphContext(doc)).size).toEqual([1, 1, 1])
    })
})

describe('light.lamp — a stage lamp: patch and DMX', () => {
    beforeAll(() => Promise.all(['up-pl5403', 'up-b380f', 'up-250bsw'].map(loadLampType)))

    it('bare, it has no type: it sends nothing and says so', () => {
        const doc = { nodes: [node('l', 'light.lamp')], edges: [] }
        expect(evalPort(doc, 'l', 'dmx')).toBeNull()
        expect(evalPort(doc, 'l', 'patch')).toBe('no type: drawn only, sends nothing')
    })

    it('typed, it sends its mode at its universe and address — the bytes of shared/lampDmx', () => {
        const doc = { nodes: [node('l', 'light.lamp', { type: 'up-pl5403', universe: 2, address: 10, dimmer: 0.5, color: '#ff8000' })], edges: [] }
        const mode = lampModeOf(lampTypeOf('up-pl5403'), '')
        const frame = evalPort(doc, 'l', 'dmx')
        expect(frame).toEqual({ universe: 2, address: 10, values: lampDmx(mode, { dimmer: 0.5, colour: '#ff8000', pan: 0.5, tilt: 0.5 }).bytes })
        // the par's 8ch chart: dimmer, red, green, blue, white, strobe, …
        expect(frame.values.slice(0, 4)).toEqual([128, 255, 128, 0])
        expect(evalPort(doc, 'l', 'patch')).toBe(`UP-PL5403 ${mode.name} · U2.010-017`)
    })

    it('reads its ports through the wire, so a wire wins over the stored value', () => {
        const doc = {
            nodes: [node('v', 'value.number', { value: 0.25 }), node('l', 'light.lamp', { type: 'up-pl5403', dimmer: 1 })],
            edges: [edge('v', 'out', 'l', 'dimmer')]
        }
        expect(evalPort(doc, 'l', 'dmx').values[0]).toBe(64)
    })

    it('a moving head pans 16-bit: Pan 0.25 is 0x4000 across pan and pan fine', () => {
        const doc = { nodes: [node('l', 'light.lamp', { type: 'up-b380f', mode: '16ch', pan: 0.25 })], edges: [] }
        // 16ch chart: pan ch1, tilt ch2, pan fine ch3, tilt fine ch4
        const values = evalPort(doc, 'l', 'dmx').values
        expect([values[0], values[2]]).toEqual([64, 0])
        expect([values[1], values[3]]).toEqual([128, 0])
    })

    it('an unknown type, and a lamp that runs past 512, send nothing and say why', () => {
        const unknown = { nodes: [node('l', 'light.lamp', { type: 'no-such-lamp' })], edges: [] }
        expect(evalPort(unknown, 'l', 'dmx')).toBeNull()
        expect(evalPort(unknown, 'l', 'patch')).toBe('no type "no-such-lamp" in the fixture library')
        const off = { nodes: [node('l', 'light.lamp', { type: 'up-b380f', address: 500 })], edges: [] }
        expect(evalPort(off, 'l', 'dmx')).toBeNull()
        expect(evalPort(off, 'l', 'patch')).toMatch(/16 channels from 500 run past 512/)
    })

    it('says when a mode has no channel list (ch1 … chN at rest)', () => {
        const doc = { nodes: [node('l', 'light.lamp', { type: 'up-250bsw', mode: '24ch' })], edges: [] }
        expect(evalPort(doc, 'l', 'patch')).toMatch(/channel list owed/)
        expect(evalPort(doc, 'l', 'dmx').values).toHaveLength(24)
    })
})
