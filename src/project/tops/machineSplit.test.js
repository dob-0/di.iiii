import { describe, expect, it } from 'vitest'
import { cameraRefusal, splitNetwork } from './useTopNetwork.js'
import { canCapture, machinesIn, runnerOn } from './machineLink.js'

// The owner's patch, 2026-09-14: team-laptop's camera, analysed on the PC, back to
// team-laptop's projector.
const network = {
    nodes: [
        { id: 'cam', type: 'top.camera', values: { machine: 'team-laptop' } },
        { id: 'diff', type: 'top.difference', values: { machine: 'pc' } },
        { id: 'edge', type: 'top.edge', values: { machine: 'pc' } },
        { id: 'out', type: 'top.out', values: { machine: 'team-laptop' } },
        { id: 'level', type: 'top.level', values: {} }
    ],
    wires: [
        { from: 'cam', to: 'diff', port: 'a' },
        { from: 'cam', to: 'edge', port: 'a' },
        { from: 'diff', to: 'out', port: 'a' },
        { from: 'edge', to: 'level', port: 'a' }
    ]
}

describe('a patch across machines', () => {
    it('on the PC: computes its own and the anywhere-operators, receives the camera as video', () => {
        const split = splitNetwork(network, 'pc')
        expect(split.local.map((node) => node.id).sort()).toEqual(['diff', 'edge', 'level'])
        expect(split.remote).toEqual(['cam'])
        expect(split.previews).toEqual(['out'])
        expect(Object.fromEntries(split.byMachine)).toEqual({ 'team-laptop': ['cam', 'out'] })
    })

    it('on team-laptop: computes camera and out, receives the difference as video, previews the edge', () => {
        const split = splitNetwork(network, 'team-laptop')
        expect(split.local.map((node) => node.id).sort()).toEqual(['cam', 'level', 'out'])
        expect(split.remote.sort()).toEqual(['diff', 'edge'])
        expect(split.previews).toEqual([])
    })

    it('asks the most recently seen runner page on that machine, never itself', () => {
        const peers = [
            { peerId: 'kiosk', machineId: 'team-laptop', role: 'runner', seenAt: 10 },
            { peerId: 'newer', machineId: 'team-laptop', role: 'runner', seenAt: 20 },
            { peerId: 'me', machineId: 'pc', role: 'runner', seenAt: 30 }
        ]
        expect(runnerOn(peers, 'team-laptop', 'me').peerId).toBe('newer')
        expect(runnerOn(peers, 'pc', 'me')).toBe(null)
    })

    // 2026-10-02: team-laptop's projector kiosk showed project `wall`; a viewer of
    // project `test` asked it (the newest page) for test's Camera In and got
    // nothing. And a page on plain http from another machine cannot open a
    // camera at all.
    it('asks the page that runs THIS project, and never one that runs only others', () => {
        const peers = [
            { peerId: 'kiosk', machineId: 'team-laptop', role: 'runner', seenAt: 30, projects: ['wall'], capture: true },
            { peerId: 'editor', machineId: 'team-laptop', role: 'runner', seenAt: 10, projects: ['test'], capture: true }
        ]
        expect(runnerOn(peers, 'team-laptop', 'me', { projectId: 'test' }).peerId).toBe('editor')
        expect(runnerOn(peers.slice(0, 1), 'team-laptop', 'me', { projectId: 'test' })).toBe(null)
    })

    it('for a camera, skips a page that cannot open one', () => {
        const peers = [
            { peerId: 'http-tab', machineId: 'team-laptop', role: 'runner', seenAt: 30, projects: ['test'], capture: false },
            { peerId: 'kiosk', machineId: 'team-laptop', role: 'runner', seenAt: 10, projects: ['test'], capture: true }
        ]
        expect(runnerOn(peers, 'team-laptop', 'me', { projectId: 'test', needsCapture: true }).peerId).toBe('kiosk')
        expect(runnerOn(peers, 'team-laptop', 'me', { projectId: 'test' }).peerId).toBe('http-tab')
    })

    it('keeps an older page that says nothing as a candidate, after the ones that said yes', () => {
        const old = { peerId: 'old', machineId: 'team-laptop', role: 'runner', seenAt: 30 }
        const says = { peerId: 'says', machineId: 'team-laptop', role: 'runner', seenAt: 10, projects: ['test'], capture: true }
        expect(runnerOn([old, says], 'team-laptop', 'me', { projectId: 'test', needsCapture: true }).peerId).toBe('says')
        expect(runnerOn([old], 'team-laptop', 'me', { projectId: 'test', needsCapture: true }).peerId).toBe('old')
    })

    it('never asks a page whose browser is on another computer', () => {
        const peers = [
            { peerId: 'visitor', machineId: 'team-laptop', role: 'runner', seenAt: 30, projects: ['test'], capture: true, away: true },
            { peerId: 'kiosk', machineId: 'team-laptop', role: 'runner', seenAt: 10, projects: ['test'], capture: true }
        ]
        expect(runnerOn(peers, 'team-laptop', 'me', { projectId: 'test', needsCapture: true }).peerId).toBe('kiosk')
        expect(runnerOn(peers.slice(0, 1), 'team-laptop', 'me', { projectId: 'test' })).toBe(null)
    })

    it('an away page is not that machine: no "this machine" card, and away pages add nothing', () => {
        const peers = [
            { peerId: 'visitor', machineId: 'team-laptop', machineName: 'team-laptop', away: true, devices: [{ kind: 'screen', id: 's', label: 'Screen' }] },
            { peerId: 'kiosk', machineId: 'team-laptop', machineName: 'team-laptop', devices: [{ kind: 'camera', id: 'c', label: 'USB2.0 HD UVC WebCam' }] }
        ]
        const list = machinesIn(peers, { id: 'team-laptop', name: 'team-laptop', away: true }, [{ kind: 'screen', id: 'mine', label: 'Screen' }])
        expect(list).toEqual([{ id: 'team-laptop', name: 'team-laptop', self: false, scripts: false, devices: [{ kind: 'camera', id: 'c', label: 'USB2.0 HD UVC WebCam' }], pages: 1 }])
    })

    it("an away page runs only what runs anywhere; the machine's operators come to it as pictures", () => {
        const net = { nodes: [{ id: 'cam', type: 'top.camera', values: { machine: 'team-laptop' } }, { id: 'blur', type: 'top.blur', values: {} }], wires: [{ from: 'cam', to: 'blur', port: 'a' }] }
        const split = splitNetwork(net, null)
        expect(split.local.map((node) => node.id)).toEqual(['blur'])
        expect(split.remote).toEqual(['cam'])
    })

    it('knows when this page can open a camera', () => {
        const api = { mediaDevices: { getUserMedia: () => {} } }
        expect(canCapture({ isSecureContext: true, navigator: api })).toBe(true)
        expect(canCapture({ isSecureContext: false, navigator: {} })).toBe(false)
        expect(canCapture({ isSecureContext: true, navigator: {} })).toBe(false)
    })

    it("this machine's card shows what its own server read, and its named screens replace the page's one", () => {
        const pageDevices = [{ kind: 'screen', id: 'screen-0', label: 'Screen', width: 2560, height: 1600 }, { kind: 'camera', id: 'cam', label: 'Camera 1' }]
        const peers = [
            { peerId: 'me', machineId: 'studio', machineName: 'studio-laptop', devices: [
                { kind: 'camera', id: 'cam', label: 'Camera 1' },
                { kind: 'screen', id: 'eDP-1', label: 'Built-in screen · eDP-1', width: 2560, height: 1600 },
                { kind: 'gpu', id: 'g', label: 'Intel Iris Graphics 6100' }
            ] },
            { peerId: 'tv', machineId: 'main-desk', machineName: 'main-desk', devices: [{ kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3' }, { kind: 'screen', id: 'screen-0', label: 'Screen' }] }
        ]
        const [self, other] = machinesIn(peers, { id: 'studio', name: 'studio-laptop' }, pageDevices)
        expect(self.pages).toBe(1)
        expect(self.devices.map((d) => `${d.kind}: ${d.label}`)).toEqual(['camera: Camera 1', 'screen: Built-in screen · eDP-1', 'gpu: Intel Iris Graphics 6100'])
        expect(other.devices.map((d) => d.label)).toEqual(['MT5531 · DP-3'])
        expect(pageDevices).toHaveLength(2)
    })

    it('lists each machine once, this one first', () => {
        const list = machinesIn(
            [{ machineId: 'team-laptop', machineName: 'team-laptop' }, { machineId: 'team-laptop', machineName: 'team-laptop' }, { machineId: 'pc', machineName: 'main-desk' }],
            { id: 'pc', name: 'main-desk' }
        )
        expect(list.map(({ id, name, self, pages }) => ({ id, name, self, pages }))).toEqual([{ id: 'pc', name: 'main-desk', self: true, pages: 1 }, { id: 'team-laptop', name: 'team-laptop', self: false, pages: 2 }])
    })
})

describe('what a machine has, as a person reads it', async () => {
    const { tidyDevices } = await import('./machineDevices.js')
    it('lists one sound chip once, and every camera as itself', () => {
        const tidy = tidyDevices([
            { kind: 'mic', id: '1', label: 'HDA Intel PCH, ALC269VB Analog-Direct hardware device without any conversions' },
            { kind: 'mic', id: '2', label: 'HDA Intel PCH, ALC269VB Analog-Default Audio Device' },
            { kind: 'speaker', id: '3', label: 'HDA Intel PCH, Optoma 1080P-Hardware device with all software conversions' },
            { kind: 'camera', id: '4', label: 'USB2.0 HD UVC WebCam' }
        ])
        expect(tidy.map((device) => `${device.kind}: ${device.label}`)).toEqual([
            'mic: HDA Intel PCH, ALC269VB Analog',
            'speaker: HDA Intel PCH, Optoma 1080P',
            'camera: USB2.0 HD UVC WebCam'
        ])
    })
})

describe('why a Camera In shows nothing', () => {
    it('names the plain-http page, a refusal, a missing camera — and nothing when it opened', () => {
        expect(cameraRefusal({ secure: false, hasApi: false })).toMatch(/plain http from another machine/)
        expect(cameraRefusal({ hasApi: false })).toMatch(/no camera access/)
        expect(cameraRefusal({ errorName: 'NotAllowedError' })).toMatch(/not allowed/)
        expect(cameraRefusal({ errorName: 'NotFoundError' })).toMatch(/No camera found/)
        expect(cameraRefusal({ errorName: 'NotReadableError' })).toMatch(/busy/)
        expect(cameraRefusal({})).toBe(null)
    })
})
