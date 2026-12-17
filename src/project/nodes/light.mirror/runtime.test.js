import { describe, expect, it, afterEach } from 'vitest'
import { createNode, getNodeType } from '../../nodeRegistry.js'
import { createNodeGraphContext, evaluateNodeOutput } from '../../graph/nodeGraphRuntime.js'
import { setLightMirrorFrameForTest } from './lightMirrorStore.js'

const makeMovingBarUniverse = ({ pan = 128, tilt = 64, shutter = 0, dimmer = 255, r = 255, g = 0, b = 0, w = 0 } = {}) => {
    const arr = new Array(512).fill(0)
    arr[0] = pan
    arr[2] = tilt
    arr[7] = shutter
    arr[8] = dimmer
    for (let i = 0; i < 7; i += 1) {
        arr[15 + i * 4] = r
        arr[15 + i * 4 + 1] = g
        arr[15 + i * 4 + 2] = b
        arr[15 + i * 4 + 3] = w
    }
    return arr
}

const makeBar57Universe = ({ tilt = 192, zoom = 128, dimmer = 255, strobe = 0, r = 0, g = 255, b = 200, w = 0 } = {}) => {
    const arr = new Array(512).fill(0)
    arr[0] = tilt
    arr[3] = zoom
    arr[5] = dimmer
    arr[7] = strobe
    for (let i = 0; i < 12; i += 1) {
        arr[8 + i * 4] = r
        arr[8 + i * 4 + 1] = g
        arr[8 + i * 4 + 2] = b
        arr[8 + i * 4 + 3] = w
    }
    return arr
}

afterEach(() => {
    setLightMirrorFrameForTest(null)
})

describe('Real modular Light Desk + Fixture Decode nodes (N10194)', () => {
    it('every port on light.desk and light.decode returns a defined typed value when offline', () => {
        for (const typeId of ['light.desk', 'light.decode']) {
            const type = getNodeType(typeId)
            expect(type).toBeTruthy()
            const node = createNode(typeId)
            const ctx = createNodeGraphContext({ nodes: [node], edges: [] })
            for (const port of type.outputs) {
                expect(evaluateNodeOutput(node, port.id, ctx), `${typeId}.${port.id}`).not.toBeUndefined()
            }
        }
    })

    it('decodes real MovingBar43 and BAR1240PIX57 channels through wires, and goes dark when unwired', () => {
        setLightMirrorFrameForTest({
            ok: true,
            readOnly: true,
            rev: 5,
            show: 'bcco-death-bell-18-dec',
            bpm: 140,
            master: 255,
            blackout: false,
            lookId: 'm6-ring-winder',
            cueIndex: 40,
            universes: {
                2: makeBar57Universe({ tilt: 192, zoom: 128, dimmer: 255, r: 0, g: 255, b: 180 }),
                4: makeMovingBarUniverse({ pan: 64, tilt: 128, dimmer: 255, r: 255, g: 0, b: 0 }),
            },
        })

        const desk = createNode('light.desk', { id: 'desk' })
        const decBar = createNode('light.decode', { id: 'dec-bar', values: { profile: 'BAR1240PIX57', universe: 2, address: 1 } })
        const decMov = createNode('light.decode', { id: 'dec-mov', values: { profile: 'MovingBar43', universe: 4, address: 1 } })
        const slider = createNode('value.number', { id: 'trim', values: { value: 0.5 } })

        // Wired: real DMX bytes flow through the wire into both decoders
        const wiredCtx = createNodeGraphContext({
            nodes: [desk, decBar, decMov, slider],
            edges: [
                { id: 'e1', fromNodeId: 'desk', fromPort: 'dmx', toNodeId: 'dec-bar', toPort: 'dmx' },
                { id: 'e2', fromNodeId: 'desk', fromPort: 'dmx', toNodeId: 'dec-mov', toPort: 'dmx' },
                { id: 'e3', fromNodeId: 'trim', fromPort: 'out', toNodeId: 'dec-mov', toPort: 'trim' },
            ],
        })

        expect(evaluateNodeOutput(desk, 'bpm', wiredCtx)).toBe(140)
        expect(evaluateNodeOutput(desk, 'look', wiredCtx)).toBe('m6-ring-winder')
        expect(evaluateNodeOutput(decBar, 'dimmer', wiredCtx)).toBe(1)
        expect(evaluateNodeOutput(decBar, 'color', wiredCtx)).toBe('#00ffb4')
        expect(evaluateNodeOutput(decMov, 'dimmer', wiredCtx)).toBe(0.5)
        expect(evaluateNodeOutput(decMov, 'color', wiredCtx)).toBe('#ff0000')
        expect(evaluateNodeOutput(decMov, 'pan', wiredCtx)).toBeCloseTo(64 / 255, 2)

        // Unplugged wire: decoder MUST immediately go dark (zero hidden store bypass!)
        const unwiredCtx = createNodeGraphContext({
            nodes: [desk, decMov],
            edges: [],
        })
        expect(evaluateNodeOutput(decMov, 'dimmer', unwiredCtx)).toBe(0)
        expect(evaluateNodeOutput(decMov, 'color', unwiredCtx)).toBe('#000000')
    })
})
