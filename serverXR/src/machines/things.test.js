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
    it('lists each connected screen output with its monitor name and size (main-desk, 2026-12-04)', () => {
        const screens = t.parseScreens([
            { name: 'card0-DP-3', status: 'connected\n', modes: '1360x768\n1920x1080\n', edid: edidNamed('MT5531') },
            { name: 'card0-HDMI-A-1', status: 'connected\n', modes: '1920x1080\n', edid: edidNamed('PHL 240V5') },
            { name: 'card0-DP-4', status: 'disconnected\n', modes: '', edid: null },
            { name: 'card0-eDP-2', status: 'disconnected\n', modes: '', edid: null },
            { name: 'card1-DP-1', status: 'disconnected\n', modes: '', edid: null },
            { name: 'card1-eDP-1', status: 'connected\n', modes: '2560x1440\n', edid: edidNamed('Panel') }
        ])
        expect(screens).toEqual([
            { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3', width: 1360, height: 768 },
            { kind: 'screen', id: 'HDMI-A-1', label: 'PHL 240V5 · HDMI-A-1', width: 1920, height: 1080 },
            { kind: 'screen', id: 'eDP-1', label: 'Built-in screen · eDP-1', width: 2560, height: 1440 },
            // The free sockets as one line; the switched-off second panel is not one.
            { kind: 'screen', id: 'free-outputs', label: 'Free outputs: DP-1 · DP-4', detail: 'nothing plugged in' }
        ])
    })

    it('two graphics cards with an output of one name keep two ids', () => {
        const screens = t.parseScreens([
            { name: 'card0-HDMI-A-1', status: 'connected', modes: '1920x1080', edid: null },
            { name: 'card1-HDMI-A-1', status: 'connected', modes: '1920x1080', edid: null }
        ])
        expect(screens.map((d) => d.id)).toEqual(['card0-HDMI-A-1', 'card1-HDMI-A-1'])
    })

    it('a screen reports the size it runs at now, not the first mode its EDID prefers', () => {
        const current = t.parseHyprMonitors(JSON.stringify([{ name: 'DP-3', width: 1920, height: 1080, scale: 1.25 }]))
        const [tv] = t.parseScreens([{ name: 'card0-DP-3', status: 'connected', modes: '1360x768\n1920x1080\n', edid: edidNamed('MT5531') }], current)
        expect(tv).toMatchObject({ width: 1920, height: 1080 })
        expect(t.parseHyprMonitors('not json')).toEqual({})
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
        ].map((n) => (n.name === 'video0' ? { ...n, byId: '/dev/v4l/by-id/usb-MACROSILICON_USB_Video-video-index0' } : n)))
        expect(cameras.map((c) => c.label)).toEqual([
            'USB Video: USB Video (534d:2109)',
            'Integrated_Webcam_HD: Integrate (0c45:672c)',
            'Integrated_Webcam_HD: Integrate (0c45:672c) · 2',
            'capture card - full'
        ])
        // The stable by-id path when there is one; /dev/videoN changes on a replug.
        expect(cameras[0].id).toBe('/dev/v4l/by-id/usb-MACROSILICON_USB_Video-video-index0')
        expect(cameras[0].detail).toBe('HDMI capture card')
        expect(cameras[1].id).toBe('/dev/video2')
        expect(cameras[3].detail).toBe('virtual camera')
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
        expect(t.plainSoundName('Default - Built-in Audio Analog Stereo')).toBe('Built-in Audio')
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
        // By name, not by the client number ALSA hands out again on a replug.
        expect(t.parseMidi(text)).toEqual([
            { kind: 'midi-in', id: 'MPK mini 3/MPK mini 3 MIDI 1', label: 'MPK mini 3 MIDI 1' },
            { kind: 'midi-out', id: 'MPK mini 3/MPK mini 3 MIDI 1', label: 'MPK mini 3 MIDI 1' }
        ])
    })

    it('lists USB devices, not hubs, and drops a serial number posing as the maker', () => {
        const usb = t.parseUsb([
            { name: 'usb1', idVendor: '1d6b', idProduct: '0002', product: 'xHCI Host Controller', deviceClass: '09' },
            { name: '1-2', idVendor: '2109', idProduct: '2817', product: 'USB2.0 Hub', deviceClass: '09' },
            { name: '1-1', idVendor: '534d\n', idProduct: '2109\n', manufacturer: 'MACROSILICON\n', product: 'USB Video\n', deviceClass: '00' },
            { name: '1-5', idVendor: '0c45', idProduct: '672c', manufacturer: 'CN0T3J478LG00157A6AJA00', product: 'Integrated_Webcam_HD', deviceClass: 'ef' },
            { name: '3-14', idVendor: '8087', idProduct: '0026', deviceClass: 'e0' },
            { name: '3-2', idVendor: '1c75', idProduct: 'af80', manufacturer: 'ARTURIA', product: 'MiniFuse 1', serial: '8830400158021078', deviceClass: 'ef' }
        ], 'abcd  Someone\n8087  Intel Corp.\n\t0025  Wireless-AC 9260 Bluetooth Adapter\n\t0026  AX201 Bluetooth\n8088  Other\n')
        expect(usb).toEqual([
            // No serial: the socket it is in. A serial follows the device to any socket.
            { kind: 'usb', id: '534d:2109@1-1', label: 'MACROSILICON USB Video' },
            { kind: 'usb', id: '0c45:672c@1-5', label: 'Integrated_Webcam_HD' },
            // Names nothing itself: the public USB id list names it.
            { kind: 'usb', id: '8087:0026@3-14', label: 'Intel Corp. AX201 Bluetooth' },
            { kind: 'usb', id: '1c75:af80#8830400158021078', label: 'ARTURIA MiniFuse 1' }
        ])
        expect(t.parseUsb([{ name: '1-9', idVendor: 'ffff', idProduct: '0001' }])[0].label).toBe('USB device ffff:0001')
    })

    it('finds typing keyboards and mice, not buttons, Bluetooth chips or a gaming mouse posing as a keyboard', () => {
        const block = (name, handlers, ev, phys = 'usb-0000:00:14.0-1/input0') => `I: Bus=0003\nN: Name="${name}"\nP: Phys=${phys}\nH: Handlers=${handlers}\nB: EV=${ev}\n`
        const text = [
            block('AT Translated Set 2 keyboard', 'sysrq kbd leds event3', '120013'),
            block('DELL Technologies Keyboard', 'sysrq kbd leds event5', '12001f'),
            block('Power Button', 'kbd event1', '3'),
            block('Broadcom Corp. Bluetooth USB Host Controller', 'sysrq kbd leds event7 mouse1', '12001f'),
            block('Logitech PRO X 2', 'sysrq kbd event9', '120013'),
            block('Logitech PRO X 2', 'event10 mouse2', '17'),
            block('DELL0A73:00 06CB:CE62 Mouse', 'event15 mouse0', '17', 'i2c-DELL0A73:00'),
            block('DELL0A73:00 06CB:CE62 Touchpad', 'event11 mouse3', 'b', 'i2c-DELL0A73:00'),
            block('PS/2 Generic Mouse', 'event17 mouse2', '7', 'isa0060/serio1/input0'),
            block('bcm5974', 'event12 mouse4', 'b')
        ].join('\n')
        expect(t.parseInput(text)).toEqual([
            { kind: 'keyboard', id: 'Built-in keyboard', label: 'Built-in keyboard' },
            { kind: 'keyboard', id: 'DELL Technologies Keyboard', label: 'DELL Technologies Keyboard' },
            { kind: 'mouse', id: 'Logitech PRO X 2', label: 'Logitech PRO X 2' },
            // One touchpad, not its "… Mouse" double or the PS/2 stand-in it leaves.
            { kind: 'mouse', id: 'Built-in touchpad', label: 'Built-in touchpad' },
            { kind: 'mouse', id: 'Built-in trackpad', label: 'Built-in trackpad' }
        ])
    })

    it('keeps Microsoft devices, a receiver for both, and numbers two keyboards of one make', () => {
        const block = (name, handlers, ev, phys) => `I: Bus=0003\nN: Name="${name}"\nP: Phys=${phys}\nH: Handlers=${handlers}\nB: EV=${ev}\n`
        const text = [
            block('Microsoft Wired Keyboard 600', 'sysrq kbd leds event4', '120013', 'usb-1/input0'),
            block('Microsoft Basic Optical Mouse', 'event6 mouse0', '17', 'usb-2/input0'),
            block('Logitech USB Receiver', 'sysrq kbd leds event7', '120013', 'usb-3/input0'),
            block('Logitech USB Receiver', 'event8 mouse1', '17', 'usb-3/input1'),
            block('Apple Inc. Apple Internal Keyboard / Trackpad', 'sysrq kbd leds event9', '120013', 'usb-4/input0'),
            block('Cherry Keyboard', 'sysrq kbd leds event10', '120013', 'usb-5/input0'),
            block('Cherry Keyboard', 'sysrq kbd leds event11', '120013', 'usb-6/input0')
        ].join('\n')
        expect(t.parseInput(text)).toEqual([
            { kind: 'keyboard', id: 'Microsoft Wired Keyboard 600', label: 'Microsoft Wired Keyboard 600' },
            { kind: 'mouse', id: 'Microsoft Basic Optical Mouse', label: 'Microsoft Basic Optical Mouse' },
            { kind: 'keyboard', id: 'Logitech USB Receiver', label: 'Logitech USB Receiver' },
            { kind: 'mouse', id: 'Logitech USB Receiver', label: 'Logitech USB Receiver' },
            { kind: 'keyboard', id: 'Built-in keyboard', label: 'Built-in keyboard' },
            { kind: 'keyboard', id: 'Cherry Keyboard', label: 'Cherry Keyboard' },
            { kind: 'keyboard', id: 'Cherry Keyboard#2', label: 'Cherry Keyboard · 2' }
        ])
    })

    it('names graphics cards from lspci', () => {
        expect(t.parseGpus([
            { slot: '0000:01:00.0', lspci: '01:00.0 "VGA compatible controller" "NVIDIA Corporation" "GA104M [GeForce RTX 3080 Mobile / Max-Q 8GB/16GB]" -ra1' },
            { slot: '0000:00:02.0', lspci: '00:02.0 "VGA compatible controller" "Intel Corporation" "Broadwell-U GT3 [Iris Graphics 6100]" -r09' },
            { slot: '0000:00:03.0', lspci: '' },
            { slot: 'axi:gpu', lspci: '', driver: 'vc4-drm' }
        ])).toEqual([
            { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile / Max-Q 8GB/16GB' },
            { kind: 'gpu', id: '0000:00:02.0', label: 'Intel Iris Graphics 6100' },
            // A Raspberry Pi has no PCI: its driver names its graphics.
            { kind: 'gpu', id: 'axi:gpu', label: 'Graphics (vc4-drm)' }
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

    it('one sound device under the page name and the machine name is listed once; NDI goes last', () => {
        const page = [
            { kind: 'ndi', id: 'n1', label: 'SHOW (A)' },
            { kind: 'speaker', id: 'default', label: 'Default - Built-in Audio Analog Stereo' },
            { kind: 'camera', id: 'abc', label: 'USB Video: USB Video (534d:2109)' }
        ]
        const machine = [
            { kind: 'speaker', id: 'alsa_output.pci', label: 'Built-in Audio', from: 'machine' },
            { kind: 'camera', id: '/dev/v4l/by-id/x', label: 'USB Video: USB Video (534d:2109)', detail: 'HDMI capture card', from: 'machine' },
            { kind: 'gpu', id: 'g', label: 'Intel Iris Graphics 6100', from: 'machine' }
        ]
        expect(t.mergeThings(page, machine)).toEqual([
            { kind: 'speaker', id: 'default', label: 'Default - Built-in Audio Analog Stereo' },
            // The page's camera (its id opens a Camera In) says what it is.
            { kind: 'camera', id: 'abc', label: 'USB Video: USB Video (534d:2109)', detail: 'HDMI capture card' },
            { kind: 'gpu', id: 'g', label: 'Intel Iris Graphics 6100', from: 'machine' },
            { kind: 'ndi', id: 'n1', label: 'SHOW (A)' }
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
