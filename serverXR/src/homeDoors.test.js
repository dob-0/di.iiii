// @vitest-environment node
// The home doors: what may be a button, how the list is kept, and who is let in.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ADDRESS_MAX, DOORS_MAX, FILE, createHomeDoorGuard, createHomeDoorStore } from './homeDoors.js'

const SECRET = 'zz-test'
const LAMP = { name: 'Lamp', address: `http://192.0.2.5:8080/?key=${SECRET}` }

let dataDir
const envBefore = {}
const ENV = ['DI_LOCAL', 'NODE_ENV', 'DI_ALLOW_LAN_DEVICES', 'ADMIN_API_TOKEN', 'API_TOKEN']
beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-home-doors-'))
    for (const key of ENV) { envBefore[key] = process.env[key]; delete process.env[key] }
})
afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true })
    for (const key of ENV) { if (envBefore[key] === undefined) delete process.env[key]; else process.env[key] = envBefore[key] }
})
const file = () => path.join(dataDir, FILE)
const refused = async (promise) => {
    const error = await promise.then(() => null, (e) => e)
    expect(error?.refusal).toBe(true)
    return error
}

describe('the list', () => {
    it('is empty before the first button, and writes no file to say so', async () => {
        expect(await createHomeDoorStore({ dataDir }).list()).toEqual([])
        expect(fs.existsSync(file())).toBe(false)
    })
    it('keeps what was added, in the order it was added, in a file only its owner can read', async () => {
        const store = createHomeDoorStore({ dataDir })
        await store.add(LAMP)
        const doors = await store.add({ name: '  Sound   table ', address: ' https://example.com ' })
        expect(doors.map(({ name, address }) => ({ name, address }))).toEqual([LAMP, { name: 'Sound table', address: 'https://example.com/' }])
        expect(await createHomeDoorStore({ dataDir }).list()).toEqual(doors)
        if (process.platform !== 'win32') expect(fs.statSync(file()).mode & 0o777).toBe(0o600)
        expect(fs.readdirSync(dataDir)).toEqual([FILE])
    })
    it('removes one, and says so when it is already gone', async () => {
        const store = createHomeDoorStore({ dataDir })
        const [door] = await store.add(LAMP)
        expect(await store.remove(door.id)).toEqual([])
        expect((await refused(store.remove(door.id))).status).toBe(404)
    })
    it('loses none of several added at once', async () => {
        const store = createHomeDoorStore({ dataDir })
        await Promise.all(['a', 'b', 'c', 'd', 'e'].map((name) => store.add({ name, address: 'https://example.com/' })))
        expect((await store.list()).map((d) => d.name).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    })
    it('refuses a second button of the same name, and one too many', async () => {
        const store = createHomeDoorStore({ dataDir })
        await store.add(LAMP)
        expect((await refused(store.add({ ...LAMP, name: 'LAMP' }))).code).toBe('name-taken')
        for (let i = 1; i < DOORS_MAX; i += 1) await store.add({ name: `n${i}`, address: 'https://example.com/' })
        expect((await refused(store.add({ name: 'more', address: 'https://example.com/' }))).code).toBe('too-many')
    })
    it('never writes over a file it cannot read, and does not quote it', async () => {
        fs.writeFileSync(file(), `{ "doors": [ "${SECRET}" `)
        const store = createHomeDoorStore({ dataDir })
        for (const attempt of [store.list(), store.add(LAMP), store.remove('x')]) {
            const error = await refused(attempt)
            expect(error).toMatchObject({ status: 500, code: 'list-damaged' })
            expect(`${error.message}${error.stack}`).not.toContain(SECRET)
        }
        expect(fs.readFileSync(file(), 'utf8')).toContain(SECRET)
    })
    it('a hand-made entry that is not http or https is not handed to a page', async () => {
        fs.writeFileSync(file(), JSON.stringify({ format: 'di.home-doors', version: 1, doors: [{ id: '1', name: 'x', address: 'javascript:alert(1)' }] }))
        expect(await createHomeDoorStore({ dataDir }).list()).toEqual([])
    })
})

describe('what may be a button', () => {
    it.each([['', 'empty'], ['   ', 'blank'], ['x'.repeat(25), 'too long'], ['a\u0007b', 'a control character'], ['\u200b\u200f\u2060', 'only hidden characters'], ['\u200d\ufe0f', 'only joiners'], ['\u2800', 'a blank that is no space'], [7, 'not text'], [undefined, 'missing']])('the name %j is refused (%s)', async (name) => {
        expect(await refused(createHomeDoorStore({ dataDir }).add({ ...LAMP, name }))).toMatchObject({ status: 400, code: 'bad-name' })
    })
    it('a name of 24 characters is fine, counted as a person counts them', async () => {
        await createHomeDoorStore({ dataDir }).add({ ...LAMP, name: '🎮'.repeat(24) })
    })
    it('hidden characters do not count, and two names that look the same are the same', async () => {
        const store = createHomeDoorStore({ dataDir })
        const [door] = await store.add({ ...LAMP, name: '\u200bLa\u200fmp\u202e' })
        expect(door.name).toBe('Lamp')
        expect((await refused(store.add({ ...LAMP, name: 'la\u200dmp' }))).code).toBe('name-taken')
        expect((await store.add({ ...LAMP, name: '👩‍🔧 ❤️' }))[1].name).toBe('👩‍🔧 ❤️')
    })
    it.each([
        ['two lines', `http://192.0.2.5:8080/?key=${SECRET}\nhttps://example.com/`], ['two lines from Windows', `http://192.0.2.5:8080/\r\n${SECRET}`],
        ['a tab', `http://192.0.2.5:8080/\t?key=${SECRET}`], ['a space', `http://192.0.2.5:8080/ ?key=${SECRET}`], ['a control character', `http://192.0.2.5:8080/\u0000${SECRET}`],
        ['a hidden character in the host', `http://exam\u200bple.com/?key=${SECRET}`]
    ])('an address with %s inside is refused, not mended', async (_, address) => {
        const store = createHomeDoorStore({ dataDir })
        const error = await refused(store.add({ name: 'Lamp', address }))
        expect(error).toMatchObject({ status: 400, code: 'address-has-space' })
        expect(error.message).not.toContain(SECRET)
        expect(await store.list()).toEqual([])
    })
    it.each([
        `javascript:alert("${SECRET}")`, `data:text/html,${SECRET}`, `file:///${SECRET}`, `ftp://example.com/${SECRET}`,
        `//example.com/${SECRET}`, SECRET, '', 'http://', `http://someone:${SECRET}@192.0.2.5/`, `http://someone@192.0.2.5/?key=${SECRET}`,
        `https://example.com/?key=${SECRET}${'x'.repeat(ADDRESS_MAX)}`, { toString: () => SECRET }, null
    ])('the address %j is refused, and the answer never repeats it', async (address) => {
        const error = await refused(createHomeDoorStore({ dataDir }).add({ name: 'Lamp', address }))
        expect(error.status).toBe(400)
        expect(error.message).not.toContain(SECRET)
    })
})

describe('who is let in', () => {
    const ask = ({ headers = {}, from = '127.0.0.1', auth = false, role = null, authState = undefined, names = [], encrypted = false }) => {
        const req = { headers: { host: 'localhost:4000', ...headers }, socket: { remoteAddress: from, encrypted }, authState }
        const res = { headers: {}, set(key, value) { this.headers[key] = value; return this }, status(code) { this.code = code; return this }, json(body) { this.body = body; return this } }
        let passed = false
        createHomeDoorGuard({
            requiresAuth: () => auth,
            requireAdminAlways: (_req, r, next) => (role === 'admin' ? next() : r.status(role ? 403 : 401).json({})),
            certificateNames: () => names
        })(req, res, () => { passed = true })
        expect(res.headers['Cache-Control']).toBe('no-store')
        return passed ? 'in' : res.code
    }

    describe('on an own install', () => {
        beforeEach(() => { process.env.DI_LOCAL = '1'; process.env.NODE_ENV = 'production' })
        it('the person at the machine, by one of its own names', () => {
            expect(ask({})).toBe('in')
            expect(ask({ headers: { host: 'diiii.localhost', origin: 'http://diiii.localhost' } })).toBe('in')
        })
        it('by the name its certificate carries, and only that exact name', () => {
            const names = ['hall.example.com', '*.example.com']
            expect(ask({ headers: { host: 'hall.example.com', origin: 'https://hall.example.com' }, names, encrypted: true })).toBe('in')
            expect(ask({ headers: { host: 'other.example.com' }, names, encrypted: true })).toBe(403)
            expect(ask({ headers: { host: 'hall.example.com', origin: 'https://elsewhere.example' }, names, encrypted: true })).toBe(403)
            expect(ask({ headers: { host: 'hall.example.com' }, names, from: '192.0.2.9', encrypted: true })).toBe(403)
        })
        it('nobody from the network, also when the device routes are open to it', () => {
            process.env.DI_ALLOW_LAN_DEVICES = '1'
            expect(ask({ from: '192.0.2.9', headers: { host: '192.0.2.5:4000' } })).toBe(403)
            expect(ask({ from: '192.0.2.9' })).toBe(403)
        })
        it('no page of another site, and nothing that came through a tunnel', () => {
            expect(ask({ headers: { origin: 'https://elsewhere.example' } })).toBe(403)
            expect(ask({ headers: { host: 'elsewhere.example' } })).toBe(403)
            expect(ask({ headers: { 'x-forwarded-for': '127.0.0.1' } })).toBe(403)
        })
        it.each(['cf-connecting-ip', 'via', 'tailscale-user-login', 'x-client-ip', 'true-client-ip'])('nothing with %s alone, by any of its names or with the install token', (mark) => {
            const marked = { [mark]: 'x' }
            const names = ['hall.example.com']
            process.env.ADMIN_API_TOKEN = 'install-token'
            const token = { authorization: 'Bearer install-token' }
            expect(ask({ headers: token })).toBe('in')
            expect(ask({ headers: { ...token, ...marked } })).toBe(403)
            expect(ask({ headers: marked })).toBe(403)
            expect(ask({ headers: { host: 'hall.example.com', ...marked }, names, encrypted: true })).toBe(403)
            process.env.NODE_ENV = 'development'
            expect(ask({ headers: marked })).toBe(403)
        })
        it('no borrowed key', () => {
            expect(ask({ authState: { role: 'admin', actor: 'di.bo' } })).toBe(403)
        })
    })

    describe('on a hosted server', () => {
        beforeEach(() => { process.env.NODE_ENV = 'production' })
        it('an admin; the answers of requireAdminAlways for everyone else', () => {
            expect(ask({ auth: true, role: 'admin', from: '192.0.2.9' })).toBe('in')
            expect(ask({ auth: true, role: 'editor' })).toBe(403)
            expect(ask({ auth: true })).toBe(401)
            expect(ask({ auth: true, role: 'admin', authState: { role: 'admin', actor: 'di.cli' } })).toBe(403)
        })
        it('nobody at all while auth is off there', () => {
            expect(ask({ auth: false, role: 'admin' })).toBe(403)
        })
    })

    describe('on a developer’s box', () => {
        beforeEach(() => { process.env.NODE_ENV = 'development' })
        const proxied = { 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': 'localhost:5173', 'x-forwarded-proto': 'http', origin: 'http://localhost:5173' }
        it('a browser on this machine, through the dev proxy too', () => {
            expect(ask({})).toBe('in')
            expect(ask({ headers: proxied })).toBe('in')
            process.env.DI_LOCAL = '1'
            expect(ask({ headers: proxied })).toBe('in')
        })
        it('not a page of another site, a tunnel, or the network', () => {
            expect(ask({ headers: { ...proxied, origin: 'https://elsewhere.example' } })).toBe(403)
            expect(ask({ headers: { ...proxied, 'x-forwarded-host': 'elsewhere.example' } })).toBe(403)
            expect(ask({ headers: { ...proxied, 'cf-connecting-ip': '198.51.100.7' } })).toBe(403)
            expect(ask({ headers: { ...proxied, 'x-forwarded-for': '198.51.100.7' } })).toBe(403)
            expect(ask({ from: '192.0.2.9' })).toBe(403)
        })
    })
})
