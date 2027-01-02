// `di door`: what it prints, what it sends, the exit codes — and that an address never shows its key.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runDoor } from './doorCmd.mjs'

const SECRET = 'zz-test'
const LAMP = { id: 'd1', name: 'Lamp', address: `http://192.0.2.5:8080/?key=${SECRET}` }
let home
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'di-doorcmd-')) })
afterEach(() => fs.rmSync(home, { recursive: true, force: true }))

const server = (status, body, log = []) => async (url, init) => { log.push({ url, ...init }); return { ok: status < 400, status, json: async () => body } }
const run = (words, options = {}) => runDoor({ words, home, base: 'http://x/serverXR', readAddress: async () => '', fetchImpl: server(200, { doors: [LAMP] }), ...options })

describe('di door', () => {
    it('lists the buttons, the address without its query part', async () => {
        for (const words of [[], ['ls']]) {
            const r = await run(words)
            expect(r).toEqual({ code: 0, lines: ['Lamp  http://192.0.2.5:8080/?…'] })
        }
    })
    it('says how to add the first one', async () => {
        const r = await run([], { fetchImpl: server(200, { doors: [] }) })
        expect(r.code).toBe(0); expect(r.lines[0]).toContain('di door add NAME')
    })
    it('add: the address comes from standard input, and is not printed back', async () => {
        const log = []
        const r = await run(['add', 'Sound', 'table'], { readAddress: async () => `${LAMP.address}\n`, fetchImpl: server(201, { doors: [LAMP] }, log) })
        expect(r.code).toBe(0)
        expect(r.lines.join('\n')).toContain('Sound table')
        expect(r.lines.join('\n')).not.toContain(SECRET)
        expect(log).toHaveLength(1)
        expect(log[0]).toMatchObject({ method: 'POST', url: 'http://x/serverXR/api/home-doors' })
        expect(JSON.parse(log[0].body)).toEqual({ name: 'Sound table', address: LAMP.address })
    })
    it('add: refuses an address on the command line, and does not repeat it', async () => {
        const log = []
        const r = await run(['add', 'Lamp', LAMP.address], { fetchImpl: server(201, {}, log) })
        expect(r.code).toBe(2); expect(r.lines.join('\n')).not.toContain(SECRET); expect(log).toEqual([])
    })
    it.each(['192.0.2.5:8080/?key=zz-test', 'example.com', 'www.example.com/?key=zz-test', 'lamp?key=zz-test', 'localhost:8080'])('add: knows %s for an address without its http://', async (typed) => {
        const log = []
        for (const words of [['add', 'Lamp', typed], ['add', typed]]) {
            const r = await run(words, { readAddress: async () => LAMP.address, fetchImpl: server(201, {}, log) })
            expect(r.code).toBe(2); expect(r.lines[0]).toContain('command line'); expect(r.lines.join('\n')).not.toContain(SECRET)
        }
        expect(log).toEqual([])
    })
    it('rm: a button named like an address still goes, and an address that is none is not repeated', async () => {
        const slashed = { ...LAMP, name: 'Hall/left' }
        expect((await run(['rm', 'hall/left'], { fetchImpl: server(200, { doors: [slashed] }) })).lines).toEqual(['Removed Hall/left.'])
        const r = await run(['rm', LAMP.address])
        expect(r.code).toBe(1); expect(r.lines.join('\n')).not.toContain(SECRET)
    })
    it('add: nothing typed at the prompt is no error to explain, exit 1', async () => {
        expect(await run(['add', 'Lamp'], { asked: true })).toEqual({ code: 1, lines: ['Nothing added.'] })
    })
    it('a damaged list: says so, and where the file is', async () => {
        for (const words of [[], ['add', 'Lamp'], ['rm', 'Lamp']]) {
            const r = await run(words, { readAddress: async () => LAMP.address, listFile: '/home/someone/.di/data/home-doors.json', fetchImpl: server(500, { error: 'list-damaged', message: 'x' }) })
            expect(r.code).toBe(1)
            expect(r.lines[0]).toContain('damaged'); expect(r.lines[0]).toContain('/home/someone/.di/data/home-doors.json')
        }
    })
    it('add with nothing on standard input, or no name: says how, exit 2', async () => {
        expect((await run(['add', 'Lamp'])).code).toBe(2)
        expect((await run(['add'])).code).toBe(2)
        expect((await run(['open', 'Lamp'])).code).toBe(2)
    })
    it('rm: by name, whatever the case', async () => {
        const log = []
        const r = await run(['rm', 'lamp'], { fetchImpl: server(200, { doors: [LAMP] }, log) })
        expect(r).toEqual({ code: 0, lines: ['Removed Lamp.'] })
        expect(log.map((c) => [c.method, c.url.split('/api')[1]])).toEqual([['GET', '/home-doors'], ['DELETE', '/home-doors/d1']])
    })
    it('rm: a name that is not there, exit 1', async () => {
        const r = await run(['rm', 'Radio'])
        expect(r.code).toBe(1); expect(r.lines[0]).toContain('Radio')
    })
    it('a refusal is said in the server’s words; an older server and a stopped one in ours', async () => {
        expect((await run([], { fetchImpl: server(403, { error: 'owner-only', message: 'Only the owner.' }) }))).toEqual({ code: 1, lines: ['Only the owner.'] })
        expect((await run([], { fetchImpl: server(404, { error: 'Not found' }) })).lines[0]).toContain('di update')
        expect((await run([], { fetchImpl: async () => { throw new Error('ECONNREFUSED') } })).lines[0]).toContain('di up')
    })
    it('carries the install token as a bearer', async () => {
        fs.writeFileSync(path.join(home, 'di.env'), 'ADMIN_API_TOKEN=install-token\n')
        const log = []
        await run([], { fetchImpl: server(200, { doors: [] }, log) })
        expect(log[0].headers.Authorization).toBe('Bearer install-token')
    })
})
