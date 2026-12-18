import { describe, expect, it, afterEach } from 'vitest'
import { createNode, getNodeType } from '../../nodeRegistry.js'
import { createNodeGraphContext, evaluateNodeOutput } from '../../graph/nodeGraphRuntime.js'
import { setLightDeskOverviewForTest, setLightMirrorFrameForTest } from './lightMirrorStore.js'

const makeMovingBarUniverse = ({ pan = 128, tilt = 64, shutter = 255, dimmer = 255, r = 255, g = 0, b = 0, w = 0 } = {}) => {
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
    setLightDeskOverviewForTest(null)
})

describe('Real modular Light Desk + APC40 MIDI + Cue Stack + Fixture Decode nodes (N10194)', () => {
    it('every port on light.desk, light.apc40, light.cues and light.decode returns a defined typed value when offline', () => {
        for (const typeId of ['light.desk', 'light.apc40', 'light.cues', 'light.decode']) {
            const type = getNodeType(typeId)
            expect(type).toBeTruthy()
            const node = createNode(typeId)
            const ctx = createNodeGraphContext({ nodes: [node], edges: [] })
            for (const port of type.outputs) {
                expect(evaluateNodeOutput(node, port.id, ctx), `${typeId}.${port.id}`).not.toBeUndefined()
            }
        }
    })

    it('decodes real MovingBar43 shutter/pixels and BAR1240PIX57 strobe/pixels accurately, and goes dark when unwired', () => {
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
                2: makeBar57Universe({ tilt: 192, zoom: 128, dimmer: 255, strobe: 53, r: 0, g: 255, b: 180 }),
                4: makeMovingBarUniverse({ pan: 64, tilt: 128, shutter: 255, dimmer: 255, r: 255, g: 0, b: 0 }),
                5: makeMovingBarUniverse({ pan: 64, tilt: 128, shutter: 0, dimmer: 255, r: 255, g: 0, b: 0 }),
            },
        })

        const desk = createNode('light.desk', { id: 'desk' })
        const decBar = createNode('light.decode', { id: 'dec-bar', values: { profile: 'BAR1240PIX57', universe: 2, address: 1 } })
        const decMovOpen = createNode('light.decode', { id: 'dec-mov', values: { profile: 'MovingBar43', universe: 4, address: 1 } })
        const decMovClosed = createNode('light.decode', { id: 'dec-closed', values: { profile: 'MovingBar43', universe: 5, address: 1 } })
        const slider = createNode('value.number', { id: 'trim', values: { value: 0.5 } })

        const wiredCtx = createNodeGraphContext({
            nodes: [desk, decBar, decMovOpen, decMovClosed, slider],
            edges: [
                { id: 'e1', fromNodeId: 'desk', fromPort: 'dmx', toNodeId: 'dec-bar', toPort: 'dmx' },
                { id: 'e2', fromNodeId: 'desk', fromPort: 'dmx', toNodeId: 'dec-mov', toPort: 'dmx' },
                { id: 'e3', fromNodeId: 'trim', fromPort: 'out', toNodeId: 'dec-mov', toPort: 'trim' },
                { id: 'e4', fromNodeId: 'desk', fromPort: 'dmx', toNodeId: 'dec-closed', toPort: 'dmx' },
            ],
        })

        expect(evaluateNodeOutput(desk, 'bpm', wiredCtx)).toBe(140)
        expect(evaluateNodeOutput(desk, 'look', wiredCtx)).toBe('m6-ring-winder')
        expect(evaluateNodeOutput(decBar, 'dimmer', wiredCtx)).toBe(1)
        expect(evaluateNodeOutput(decBar, 'color', wiredCtx)).toBe('#00ffb4')
        expect(evaluateNodeOutput(decBar, 'strobe', wiredCtx)).toBe(0.5)

        // MovingBar43 shutter=255 is OPEN (strobe=0!), shutter=0 is CLOSED (dimmer=0!)
        expect(evaluateNodeOutput(decMovOpen, 'dimmer', wiredCtx)).toBe(0.5)
        expect(evaluateNodeOutput(decMovOpen, 'strobe', wiredCtx)).toBe(0)
        expect(evaluateNodeOutput(decMovOpen, 'color', wiredCtx)).toBe('#ff0000')
        expect(evaluateNodeOutput(decMovOpen, 'pan', wiredCtx)).toBeCloseTo(64 / 255, 2)
        expect(evaluateNodeOutput(decMovClosed, 'dimmer', wiredCtx)).toBe(0)
        expect(evaluateNodeOutput(decMovClosed, 'color', wiredCtx)).toBe('#000000')

        // Unplugged wire: decoder MUST immediately go dark
        const unwiredCtx = createNodeGraphContext({ nodes: [desk, decMovOpen], edges: [] })
        expect(evaluateNodeOutput(decMovOpen, 'dimmer', unwiredCtx)).toBe(0)
        expect(evaluateNodeOutput(decMovOpen, 'color', unwiredCtx)).toBe('#000000')
    })

    it('resolves live rig CardPreview payloads on light.desk and geom.geo lamp containers + drops dark when offline', async () => {
        const { resolveCardPreview } = await import('../../../raw/components/cardPreview/resolvePreview.js')
        setLightMirrorFrameForTest({
            ok: true,
            readOnly: true,
            rev: 9,
            show: 'bcco-death-bell-18-dec',
            bpm: 138,
            master: 255,
            blackout: false,
            lookId: 'm4-stress-test',
            cueIndex: 39,
            universes: { 4: makeMovingBarUniverse({ pan: 128, tilt: 128, shutter: 255, dimmer: 255, r: 255, g: 140, b: 0 }) },
        })
        const desk = createNode('light.desk', { id: 'desk' })
        const geo = createNode('geom.geo', { id: 'grp-r' })
        const door = createNode('port.in', { id: 'in-dmx', parentId: 'grp-r', values: { label: 'DMX', portType: 'any', fallback: null } })
        const dec = createNode('light.decode', { id: 'dec-1', parentId: 'grp-r', values: { profile: 'MovingBar43', universe: 4, address: 1 } })
        const lamp = createNode('light.lamp', { id: 'lamp-1', parentId: 'grp-r', values: { universe: 4 } })
        const all = [desk, geo, door, dec, lamp]
        const wiredEdges = [
            { id: 'e0', fromNodeId: 'desk', fromPort: 'dmx', toNodeId: 'grp-r', toPort: 'in-dmx' },
            { id: 'e1', fromNodeId: 'in-dmx', fromPort: 'value', toNodeId: 'dec-1', toPort: 'dmx' },
            { id: 'e2', fromNodeId: 'dec-1', fromPort: 'dimmer', toNodeId: 'lamp-1', toPort: 'dimmer' },
            { id: 'e3', fromNodeId: 'dec-1', fromPort: 'color', toNodeId: 'lamp-1', toPort: 'color' },
        ]

        const deskPreview = resolveCardPreview(desk, { nodes: all, edges: wiredEdges, liveRev: '1:9|0:0' })
        expect(deskPreview.payload.kind).toBe('rig')
        expect(deskPreview.payload.mode).toBe('desk')

        const geoPreview = resolveCardPreview(geo, { nodes: all, edges: wiredEdges, liveRev: '1:9|0:0' })
        expect(geoPreview.payload.kind).toBe('rig')
        expect(geoPreview.payload.mode).toBe('group')
        expect(geoPreview.payload.universes).toBe('U4')
        expect(geoPreview.payload.fixtures[0].dimmer).toBe(1)
        expect(geoPreview.payload.fixtures[0].color).toBe('#ff8c00')

        // Unplugging the container DMX wire makes the Geo card preview go dark too
        const unplugged = resolveCardPreview(geo, { nodes: all, edges: wiredEdges.slice(1), liveRev: '1:9|0:0' })
        expect(unplugged.payload.fixtures[0].dimmer).toBe(0)
        expect(unplugged.payload.fixtures[0].color).toBe('#000000')

        // Desk disconnecting (`ok: false` with same rev) drops preview to dark cleanly
        setLightMirrorFrameForTest({ ok: false, rev: 9, universes: {} })
        const offline = resolveCardPreview(geo, { nodes: all, edges: wiredEdges, liveRev: '0:9|0:0' })
        expect(offline.payload.fixtures[0].dimmer).toBe(0)
    })

    it('wires APC40 MIDI (honest midiActive) and distinguishes Cue Stack manual/standby vs live cue', async () => {
        const { resolveCardPreview } = await import('../../../raw/components/cardPreview/resolvePreview.js')
        setLightDeskOverviewForTest({
            ok: true,
            readOnly: true,
            rev: 4,
            show: { space: 'bcco-death-bell-18-dec', label: 'BCCO × Death Bell', live: true },
            summary: { master: 255, blackout: false, fixtures: 33, looks: 41, fx: { mode: 'none', enabled: false }, output: { enabled: true, connected: true } },
            onair: { lookId: 'reika-k12-rust', layerId: 'cue', blackout: false, rev: 10 },
            layers: [{ id: 'cue', name: 'Cues', lookId: 'reika-k12-rust', level: 1, on: true, merge: 'ltp', priority: 1, fadeMs: 0, firedBy: 'manual' }],
            cues: {
                project: 'hayfilm-bcco-death-bell-2026-12-18',
                index: 1,
                n: 37,
                name: '01 C1 Sleep',
                running: false,
                progress: 0,
                list: [{ index: 1, id: 'c1', name: '01 C1 Sleep', lookId: 'reika-v9b-c1-sleep', hold: 60, fade: 2 }],
            },
            midi: { mapCount: 164, counts: { lookpad: 40, kn: 41, grp: 6, hit: 6 }, maps: [] },
            pads: [
                { slot: 0, page: 0, pad: 0, row: 0, column: 0, id: 'reika-v9b-c1-sleep', name: 'C1 Sleep', brightness: 1.0 },
                { slot: 11, page: 0, pad: 11, row: 1, column: 3, id: 'reika-k12-rust', name: 'K12 Rust', brightness: 19.2 },
                { slot: 12, page: 0, pad: 12, row: 1, column: 4, id: '', name: '', brightness: 0 },
            ],
        })

        const desk = createNode('light.desk', { id: 'desk' })
        const midiIn = createNode('device.midi.in', { id: 'midi' })
        const apc = createNode('light.apc40', { id: 'apc' })
        const cues = createNode('light.cues', { id: 'cues' })
        const edges = [
            { id: 'e-apc', fromNodeId: 'desk', fromPort: 'desk', toNodeId: 'apc', toPort: 'desk' },
            { id: 'e-midi', fromNodeId: 'midi', fromPort: 'trigger', toNodeId: 'apc', toPort: 'midi' },
            { id: 'e-cues', fromNodeId: 'desk', fromPort: 'desk', toNodeId: 'cues', toPort: 'desk' },
        ]
        const ctx = createNodeGraphContext({ nodes: [desk, midiIn, apc, cues], edges })
        expect(evaluateNodeOutput(apc, 'pad', ctx)).toBe(12)
        expect(evaluateNodeOutput(apc, 'page', ctx)).toBe(1)
        expect(evaluateNodeOutput(apc, 'look', ctx)).toBe('K12 Rust')
        expect(evaluateNodeOutput(apc, 'maps', ctx)).toBe(164)
        // Idle Web MIDI (trigger === 0) MUST report midiActive === false (never fake lit!)
        expect(evaluateNodeOutput(apc, 'midiActive', ctx)).toBe(false)

        // When Web MIDI actually triggers (> 0), midiActive turns true
        const liveMidiMap = new Map([['midi:trigger', 3]])
        const midiLiveCtx = createNodeGraphContext({ nodes: [desk, midiIn, apc], edges }, { liveOutputs: liveMidiMap })
        expect(evaluateNodeOutput(apc, 'midiActive', midiLiveCtx)).toBe(true)

        // Cue Stack: manual APC40 look -> status === 'manual', activeIndex === 0, standbyIndex === 1
        expect(evaluateNodeOutput(cues, 'index', ctx)).toBe(1)
        expect(evaluateNodeOutput(cues, 'count', ctx)).toBe(37)
        expect(evaluateNodeOutput(cues, 'look', ctx)).toBe('reika-k12-rust')
        expect(evaluateNodeOutput(cues, 'layer', ctx)).toBe('manual · LTP')

        const apcPreview = resolveCardPreview(apc, { nodes: [desk, midiIn, apc], edges, liveRev: '0:0|1:4' })
        expect(apcPreview.payload.mode).toBe('apc40')
        expect(apcPreview.payload.apc.connected).toBe(true)
        expect(apcPreview.payload.apc.pagePads).toHaveLength(2) // empty slot filtered!
        expect(apcPreview.payload.apc.midiActive).toBe(false)

        const cuesPreview = resolveCardPreview(cues, { nodes: [desk, cues], edges, liveRev: '0:0|1:4' })
        expect(cuesPreview.payload.mode).toBe('cues')
        expect(cuesPreview.payload.cues.status).toBe('manual')
        expect(cuesPreview.payload.cues.activeIndex).toBe(0)
        expect(cuesPreview.payload.cues.standbyIndex).toBe(1)

        // Unplugging `desk` wire immediately drops APC40 & Cue Stack offline
        const unpluggedCtx = createNodeGraphContext({ nodes: [desk, apc, cues], edges: [] })
        expect(evaluateNodeOutput(apc, 'maps', unpluggedCtx)).toBe(0)
        expect(evaluateNodeOutput(cues, 'count', unpluggedCtx)).toBe(0)
    })
})
