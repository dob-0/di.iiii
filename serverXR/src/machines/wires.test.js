import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { cleanWires, halvesFor, unitText, applyWires, wireStatus, portFor } = require('./wires.js')

// The first example: the capture card on machine-a, full screen on machine-b's TV (HDMI-A-1).
const card = { machine: 'machine-a-id', kind: 'camera', id: '/dev/v4l/by-id/usb-Example_Video-video-index0', label: 'Capture card', host: 'machine-a' }
const tv = { machine: 'machine-b-id', kind: 'screen', id: 'HDMI-A-1', label: 'TV', host: 'machine-b' }

describe('wires between machines', () => {
    it('keeps a picture wire with the same id on every machine, and refuses what it cannot run', () => {
        const [wire] = cleanWires([{ from: card, to: tv }])
        expect(wire.kind).toBe('picture')
        expect(cleanWires([{ from: { ...card }, to: { ...tv } }])[0].id).toBe(wire.id)
        expect(portFor(wire.id)).toBeGreaterThanOrEqual(40400)
        expect(portFor(wire.id)).toBeLessThan(40500)
        expect(cleanWires([
            { from: { ...card, id: '/etc/passwd' }, to: tv },
            { from: { ...card, id: '/dev/../etc/x' }, to: tv },
            { from: card, to: { ...tv, id: 'HDMI-A-1; rm -rf ~' } },
            { from: tv, to: card },
            { from: card, to: tv }, { from: card, to: tv }
        ])).toHaveLength(1)
    })

    it('gives each machine only its own half: the sender reaches the screen machine by its name', () => {
        const wires = cleanWires([{ from: card, to: tv }])
        const [send] = halvesFor(wires, 'machine-a-id', '/s/picture-wire.sh')
        expect(send.unit).toMatch(/^di-wire-[0-9a-f]{10}-send\.service$/)
        expect(send.argv).toEqual(['/s/picture-wire.sh', 'send', card.id, 'machine-b', String(portFor(wires[0].id))])
        const [show] = halvesFor(wires, 'machine-b-id', '/s/picture-wire.sh')
        expect(show.argv).toEqual(['/s/picture-wire.sh', 'show', String(portFor(wires[0].id)), 'HDMI-A-1'])
        expect(halvesFor(wires, 'someone-else', '/s')).toEqual([])
        expect(halvesFor(cleanWires([{ from: card, to: { ...tv, id: 'card1-HDMI-A-1' } }]), 'machine-b-id', '/s')[0].argv[3]).toBe('HDMI-A-1')
    })

    it('writes a unit that restarts by itself, starts at login and quotes what systemd would expand', () => {
        const text = unitText({ unit: 'x', description: 'a %n\nb', argv: ['/s/p.sh', 'send', '/dev/a b', 'h$x'] })
        expect(text).toContain('Restart=always')
        expect(text).toContain('StartLimitIntervalSec=0')
        expect(text).toContain('WantedBy=default.target')
        expect(text).toContain('Description=a %%n b')
        expect(text).toContain('ExecStart=/usr/bin/bash "/s/p.sh" "send" "/dev/a b" "h$$x"')
    })

    it('starts the new halves, leaves the unchanged ones alone, and removes the cut ones', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wires-'))
        const calls = []
        const systemctl = async (...args) => { calls.push(args.join(' ')); return { ok: true, stdout: '', stderr: '' } }
        const options = { unitDir: path.join(dir, 'units'), shareDir: path.join(dir, 'share'), systemctl }
        const wires = [{ from: card, to: tv }]
        const first = await applyWires(wires, 'machine-b-id', options)
        expect(first.started).toHaveLength(1)
        expect(fs.existsSync(path.join(dir, 'share', 'picture-wire.sh'))).toBe(true)
        expect(calls).toContain(`restart ${first.started[0]}`)
        calls.length = 0
        expect((await applyWires(wires, 'machine-b-id', options)).started).toEqual([])
        expect(calls).toEqual([])
        const cut = await applyWires([], 'machine-b-id', options)
        expect(cut.stopped).toEqual(first.started)
        expect(calls).toContain(`disable --now ${first.started[0]}`)
        expect(fs.readdirSync(path.join(dir, 'units'))).toEqual([])
        fs.rmSync(dir, { recursive: true, force: true })
    })

    it('says live, starting or failed per half, from what systemd reports', async () => {
        const wires = [{ from: card, to: tv }]
        const answer = (out) => async () => ({ ok: true, stdout: out, stderr: '' })
        expect((await wireStatus(wires, 'machine-b-id', { systemctl: answer('active\nrunning\n0\n') }))[0].state).toBe('live')
        expect((await wireStatus(wires, 'machine-b-id', { systemctl: answer('activating\nauto-restart\n7\n') }))[0]).toMatchObject({ state: 'failed', restarts: 7 })
        expect((await wireStatus(wires, 'machine-b-id', { systemctl: answer('inactive\ndead\n0\n') }))[0].state).toBe('failed')
    })
})
