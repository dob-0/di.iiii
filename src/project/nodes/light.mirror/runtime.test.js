import { describe, expect, it, afterEach } from 'vitest'
import { createNode, getNodeType } from '../../nodeRegistry.js'
import { createNodeGraphContext, evaluateNodeOutput } from '../../graph/nodeGraphRuntime.js'
import { setLightMirrorSnapshotForTest } from './lightMirrorStore.js'
import { getLightMirrorCardLines, LIGHT_MIRROR_TYPE_IDS } from './lightMirrorModel.js'

const SAMPLE_SNAP = {
    ok: true,
    readOnly: true,
    fetchedAt: 1000,
    show: { space: 'bcco-death-bell-18-dec', label: 'BCCO × Death Bell · 18 Dec', live: true, saved: true },
    clock: { up: true, bpm: 140, beatsPerBar: 4, master: 255, blackout: false },
    summary: {
        master: 255,
        blackout: false,
        fading: false,
        fx: { mode: 'none', bpm: 140, depth: 0, enabled: false },
        fixtures: 33,
        looks: 37,
        universes: [2, 3, 4, 5],
        cuesProgress: { running: false, index: 20, n: 37 },
        output: { driver: 'artnet', enabled: true, connected: true, packetsSent: 500000, status: 'ok', routes: [] },
    },
    onAir: {
        lookId: 'bcco-01-kick-piston',
        lookName: 'BCCO 1 · Kick Piston',
        fromLookId: 'reika-v5-11',
        fromLookName: '78 Last light',
        layerName: 'Cues',
        level: 1,
        fadeMs: 0,
        padSlot: 21,
        padRow: 3,
        padCol: 5,
        cueIndex: 21,
        cueName: '21 BCCO 1 · Kick Piston',
    },
    cues: [
        { index: 1, id: 'c1', name: '01 C1 Sleep', lookId: 'reika-v9b-c1-sleep', hold: 60, fade: 2, block: 'doors' },
        { index: 21, id: 'c21', name: '21 BCCO 1 · Kick Piston', lookId: 'bcco-01-kick-piston', hold: 60, fade: 2, block: 'fenimore' },
    ],
    pads: Array.from({ length: 40 }, (_, slot) => ({
        slot,
        row: Math.floor(slot / 8),
        col: slot % 8,
        id: slot === 20 ? 'bcco-01-kick-piston' : (slot === 0 ? 'reika-v9b-c1-sleep' : ''),
        name: slot === 20 ? 'BCCO 1 · Kick Piston' : (slot === 0 ? 'C1 Sleep' : ''),
        brightness: slot === 20 ? 0.9 : 0.5,
        empty: slot !== 20 && slot !== 0,
        active: slot === 20,
    })),
    groups: {
        fixtures: 33,
        universes: [2, 3, 4, 5],
        buses: [{ id: 'left', label: 'Left', dim: 'CC 7 · ch7', on: 'NOTE 50 · ch7', hit: 'NOTE 63 · ch1' }],
        midiMapCount: 164,
    },
}

afterEach(() => {
    setLightMirrorSnapshotForTest(null)
})

describe('Visual Light-Desk Mirror nodes (N10194)', () => {
    it('every port on all 4 nodes returns a defined typed value even when offline', () => {
        for (const typeId of LIGHT_MIRROR_TYPE_IDS) {
            const type = getNodeType(typeId)
            expect(type).toBeTruthy()
            expect(type.configInputs?.length).toBeGreaterThan(0)
            const node = createNode(typeId)
            const ctx = createNodeGraphContext({ nodes: [node], edges: [] })
            for (const port of type.outputs) {
                expect(evaluateNodeOutput(node, port.id, ctx), `${typeId}.${port.id}`).not.toBeUndefined()
            }
            const lines = getLightMirrorCardLines(node, null)
            expect(lines?.lines?.length, `${typeId} far-zoom lines`).toBeGreaterThan(0)
        }
    })

    it('evaluates live snapshot data across light.desk, light.apc40, light.cues, and light.groups', () => {
        setLightMirrorSnapshotForTest(SAMPLE_SNAP)
        const desk = createNode('light.desk', { id: 'd1' })
        const apc = createNode('light.apc40', { id: 'a1' })
        const cues = createNode('light.cues', { id: 'c1', values: { block: 'fenimore' } })
        const groups = createNode('light.groups', { id: 'g1', values: { universe: 'all' } })
        const ctx = createNodeGraphContext({ nodes: [desk, apc, cues, groups], edges: [] })

        expect(evaluateNodeOutput(desk, 'show', ctx)).toBe('BCCO × Death Bell · 18 Dec')
        expect(evaluateNodeOutput(desk, 'lookName', ctx)).toBe('BCCO 1 · Kick Piston')
        expect(evaluateNodeOutput(desk, 'bpm', ctx)).toBe(140)
        expect(evaluateNodeOutput(desk, 'master', ctx)).toBe(1)
        expect(evaluateNodeOutput(desk, 'artnetOk', ctx)).toBe(true)

        expect(evaluateNodeOutput(apc, 'slot', ctx)).toBe(21)
        expect(evaluateNodeOutput(apc, 'row', ctx)).toBe(3)
        expect(evaluateNodeOutput(apc, 'col', ctx)).toBe(5)
        expect(evaluateNodeOutput(apc, 'mapped', ctx)).toBe(164)

        // Inspecting pad 1 locally switches apc40 outputs without affecting the desk
        const apcInspect = createNode('light.apc40', { id: 'a2', values: { inspectedSlot: 1 } })
        const ctx2 = createNodeGraphContext({ nodes: [apcInspect], edges: [] })
        expect(evaluateNodeOutput(apcInspect, 'slot', ctx2)).toBe(1)
        expect(evaluateNodeOutput(apcInspect, 'lookName', ctx2)).toBe('C1 Sleep')

        expect(evaluateNodeOutput(cues, 'count', ctx)).toBe(1)
        expect(evaluateNodeOutput(cues, 'name', ctx)).toBe('21 BCCO 1 · Kick Piston')

        expect(evaluateNodeOutput(groups, 'fixtures', ctx)).toBe(33)
        expect(evaluateNodeOutput(groups, 'universes', ctx)).toBe('U2 · U3 · U4 · U5')
    })
})
