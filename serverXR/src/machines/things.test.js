// @vitest-environment node

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const t = require('./things.js')

// A 128-byte EDID whose first display descriptor names the monitor (tag 0xFC).
const edidNamed = (name) => {
    const edid = Buffer.alloc(128)
    edid.set([0, 0, 0, 0xfc, 0], 54)
    Buffer.from(`${name}\n`.padEnd(13, ' '), 'latin1').copy(edid, 59)
    return edid
}

describe('what this machine has', () => {
    it('lists each connected screen output with its monitor name and size (aylmo, 2026-12-04)', () => {
        const screens = t.parseScreens([
            { name: 'card0-DP-3', status: 'connected\n', modes: '1360x768\n1920x1080\n', edid: edidNamed('MT5531') },
            { name: 'card0-HDMI-A-1', status: 'connected\n', modes: '1920x1080\n', edid: edidNamed('PHL 240V5') },
            { name: 'card0-DP-1', status: 'disconnected\n', modes: '', edid: null },
            { name: 'card1-eDP-1', status: 'connected\n', modes: '2560x1440\n', edid: edidNamed('Panel') }
        ])
        expect(screens).toEqual([
            { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3', width: 1360, height: 768 },
            { kind: 'screen', id: 'HDMI-A-1', label: 'PHL 240V5 · HDMI-A-1', width: 1920, height: 1080 },
            { kind: 'screen', id: 'eDP-1', label: 'Built-in screen · eDP-1', width: 2560, height: 1440 }
        ])
    })

    it('an EDID without a name gives none, never garbage', () => {
        expect(t.edidName(Buffer.alloc(128))).toBe(null)
        expect(t.edidName(null)).toBe(null)
    })

    it('names a capture card the way Chromium does, numbers a second sensor, marks virtual cameras', () => {
        const cameras = t.parseVideo([
            { name: 'video1', card: 'USB Video: USB Video\n', index: '1\n', usbId: '534d:2109' },
            { name: 'video0', card: 'USB Video: USB Video\n', index: '0\n', usbId: '534d:2109' },
            { name: 'video2', card: 'Integrated_Webcam_HD: Integrate\n', index: '0\n', usbId: '0c45:672c' },
            { name: 'video3', card: 'Integrated_Webcam_HD: Integrate\n', index: '0\n', usbId: '0c45:672c' },
            { name: 'video40', card: 'capture card - full\n', index: '0\n', usbId: null, virtual: true }
        ])
        expect(cameras.map((c) => c.label)).toEqual([
            'USB Video: USB Video (534d:2109)',
            'Integrated_Webcam_HD: Integrate (0c45:672c)',
            'Integrated_Webcam_HD: Integrate (0c45:672c) · 2',
            'capture card - full'
        ])
        expect(cameras[0].id).toBe('/dev/video0')
        expect(cameras[3].detail).toBe('virtual')
    })

    it('lists sound outputs and inputs, without the monitor copies and the plumbing words', () => {
        const sound = t.parseSound(
            JSON.stringify([{ name: 'alsa_output.pci.analog-stereo', description: 'Built-in Audio Analog Stereo' }]),
            JSON.stringify([
                { name: 'alsa_output.pci.analog-stereo.monitor', description: 'Monitor of Built-in Audio', monitor_source: '' },
                { name: 'alsa_input.usb-MACROSILICON', description: 'USB Video Analog Stereo' }
            ])
        )
        expect(sound).toEqual([
            { kind: 'speaker', id: 'alsa_output.pci.analog-stereo', label: 'Built-in Audio' },
            { kind: 'mic', id: 'alsa_input.usb-MACROSILICON', label: 'USB Video' }
        ])
        expect(t.parseSound('not json', '')).toEqual([])
    })

    it('reads MIDI ports from the sequencer list, skipping the system and browser clients', () => {
        const text = [
            'Client   0 : "System" [Kernel Legacy]',
            '  Port   0 : "Timer" (Rwe-) [In/Out]',
            'Client  14 : "Midi Through" [Kernel Legacy]',
            '  Port   0 : "Midi Through Port-0" (RWe-) [In/Out]',
            'Client  24 : "MPK mini 3" [Kernel Legacy]',
            '  Port   0 : "MPK mini 3 MIDI 1" (RWeX) [In/Out]',
            'Client 128 : "Chrome (input)" [User Legacy]',
            '  Port   0 : "port-0" (-w--) [Out]'
        ].join('\n')
        expect(t.parseMidi(text)).toEqual([
            { kind: 'midi-in', id: '24:0', label: 'MPK mini 3 MIDI 1' },
            { kind: 'midi-out', id: '24:0', label: 'MPK mini 3 MIDI 1' }
        ])
    })

    it('lists USB devices, not hubs, and drops a serial number posing as the maker', () => {
        const usb = t.parseUsb([
            { name: 'usb1', idVendor: '1d6b', idProduct: '0002', product: 'xHCI Host Controller', deviceClass: '09' },
            { name: '1-2', idVendor: '2109', idProduct: '2817', product: 'USB2.0 Hub', deviceClass: '09' },
            { name: '1-1', idVendor: '534d\n', idProduct: '2109\n', manufacturer: 'MACROSILICON\n', product: 'USB Video\n', deviceClass: '00' },
            { name: '1-5', idVendor: '0c45', idProduct: '672c', manufacturer: 'CN0T3J478LG00157A6AJA00', product: 'Integrated_Webcam_HD', deviceClass: 'ef' }
        ])
        expect(usb).toEqual([
            { kind: 'usb', id: '1-1@534d:2109', label: 'MACROSILICON USB Video' },
            { kind: 'usb', id: '1-5@0c45:672c', label: 'Integrated_Webcam_HD' }
        ])
    })

    it('finds typing keyboards and mice, not buttons, Bluetooth chips or a gaming mouse posing as a keyboard', () => {
        const block = (name, handlers, ev) => `I: Bus=0003\nN: Name="${name}"\nH: Handlers=${handlers}\nB: EV=${ev}\n`
        const text = [
            block('AT Translated Set 2 keyboard', 'sysrq kbd leds event3', '120013'),
            block('DELL Technologies Keyboard', 'sysrq kbd leds event5', '12001f'),
            block('Power Button', 'kbd event1', '3'),
            block('Broadcom Corp. Bluetooth USB Host Controller', 'sysrq kbd leds event7 mouse1', '12001f'),
            block('Logitech PRO X 2', 'sysrq kbd event9', '120013'),
            block('Logitech PRO X 2', 'event10 mouse2', '17'),
            block('DELL0A73:00 06CB:CE62 Touchpad', 'event11 mouse3', 'b')
        ].join('\n')
        expect(t.parseInput(text)).toEqual([
            { kind: 'keyboard', id: 'Built-in keyboard', label: 'Built-in keyboard' },
            { kind: 'keyboard', id: 'DELL Technologies Keyboard', label: 'DELL Technologies Keyboard' },
            { kind: 'mouse', id: 'Logitech PRO X 2', label: 'Logitech PRO X 2' },
            { kind: 'mouse', id: 'DELL0A73:00 06CB:CE62 Touchpad', label: 'DELL0A73:00 06CB:CE62 Touchpad' }
        ])
    })

    it('names graphics cards from lspci', () => {
        expect(t.parseGpus([
            { slot: '0000:01:00.0', lspci: '01:00.0 "VGA compatible controller" "NVIDIA Corporation" "GA104M [GeForce RTX 3080 Mobile / Max-Q 8GB/16GB]" -ra1' },
            { slot: '0000:00:02.0', lspci: '00:02.0 "VGA compatible controller" "Intel Corporation" "Broadwell-U GT3 [Iris Graphics 6100]" -r09' },
            { slot: '0000:00:03.0', lspci: '' }
        ])).toEqual([
            { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile / Max-Q 8GB/16GB' },
            { kind: 'gpu', id: '0000:00:02.0', label: 'Intel Iris Graphics 6100' }
        ])
    })

    it('says nothing on a system it cannot read', async () => {
        expect(await t.readMachineThings({ platform: 'darwin' })).toEqual([])
    })
})

describe('the page list and the machine list as one', () => {
    it('the machine replaces the page screens; the page keeps its cameras (their ids open a Camera In)', () => {
        const page = [
            { kind: 'screen', id: 'screen-0', label: 'Screen' },
            { kind: 'camera', id: 'abc123', label: 'USB Video: USB Video (534d:2109)' }
        ]
        const machine = [
            { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3' },
            { kind: 'camera', id: '/dev/video0', label: 'USB Video: USB Video (534d:2109)' },
            { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile' }
        ]
        expect(t.mergeThings(page, machine)).toEqual([
            { kind: 'camera', id: 'abc123', label: 'USB Video: USB Video (534d:2109)' },
            { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3' },
            { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile' }
        ])
    })

    it('a machine that lists nothing leaves the page list as it was', () => {
        const page = [{ kind: 'screen', id: 'screen-0', label: 'Screen' }]
        expect(t.mergeThings(page, [])).toBe(page)
    })
})

describe('the cached reader', () => {
    it('reads once, answers from memory, refreshes in the background when old', async () => {
        let clock = 0
        let reads = 0
        const things = t.createMachineThings({ read: async () => { reads += 1; return [{ kind: 'gpu', id: 'g', label: `read ${reads}` }] }, refreshMs: 100, now: () => clock })
        expect((await things())[0].label).toBe('read 1')
        expect((await things())[0].label).toBe('read 1')
        expect(reads).toBe(1)
        clock = 500
        expect((await things())[0].label).toBe('read 1')
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect((await things())[0].label).toBe('read 2')
    })

    it('a reader that fails gives an empty list, not an error', async () => {
        const things = t.createMachineThings({ read: async () => { throw new Error('no /sys') } })
        expect(await things()).toEqual([])
    })
})
