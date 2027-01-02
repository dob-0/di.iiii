// Home doors: the buttons a person adds to di's home page, each a name and an
// address ("Lamp" → http://192.0.2.5:8080/). The page draws them beside its own
// links (src/components/HomeDoors.jsx); `di door` does the same from a terminal.
//
// An address can hold a secret (`?key=…`), so the list is the owner's alone:
//   - an own install (DI_LOCAL=1): the person at this machine, by one of its own
//     names — the wifi door's rule (routes/wifiDoorRoutes.js isOwnerRequest),
//     plus the name in the certificate this server serves. Narrower than the
//     guest address on purpose: `di up --lan` opens the device routes to the
//     wifi, and a key must not go out with them;
//   - a hosted server: an admin, by requireAdminAlways, and nobody at all when
//     auth is off there;
//   - a developer's box (not production, auth off): a browser on this machine,
//     also through the dev proxy, whose X-Forwarded-For then names loopback.
// A borrowed key (di.bo, a terminal login) never reads it, whoever it acts for, and on an
// own install neither does anything a tunnel or a proxy brought in.
// No answer is cacheable, and no log line or error repeats an address.
const crypto = require('node:crypto')
const fsp = require('node:fs/promises')
const path = require('node:path')

const { createKeyedLock } = require('./asyncLock')
const { isOwnerAtTheMachine } = require('./localOwner')
const { hasLocalRuntime, isLoopbackRequest, isOwnHost, sameOriginAsHost } = require('./localRuntimeGuard')
const { isOwnerRequest } = require('./routes/wifiDoorRoutes')

const FILE = 'home-doors.json'
const FORMAT = 'di.home-doors'
const NAME_MAX = 24
const ADDRESS_MAX = 2048
const DOORS_MAX = 24

const filePath = (dataDir) => path.join(dataDir, FILE)

/** An answer for the person: a code, a sentence, never the address they sent. */
const refusal = (status, code, message) => Object.assign(new Error(message), { status, code, refusal: true })

// What takes no room on the line: zero-width characters, the marks that turn text around, fillers.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/gu
// The few of them that shape a visible character beside them: emoji, Persian, Hindi.
const JOINERS = new Set(['\u200c', '\u200d', '\ufe0e', '\ufe0f'])

/** A name as an eye reads it: what two names are compared by, and empty when nothing shows. */
const seenName = (name) => name.normalize('NFC').replace(INVISIBLE, '').trim().toLowerCase()

const cleanName = (value) => {
    const name = typeof value === 'string'
        ? value.replace(INVISIBLE, (mark) => (JOINERS.has(mark) ? mark : '')).replace(/\s+/g, ' ').trim()
        : ''
    if (!seenName(name) || [...name].length > NAME_MAX || /\p{Cc}/u.test(name)) {
        throw refusal(400, 'bad-name', `Give the button a name of 1 to ${NAME_MAX} characters.`)
    }
    return name
}

const cleanAddress = (value) => {
    const text = typeof value === 'string' ? value.trim() : ''
    const tooLong = () => refusal(400, 'address-too-long', `The address is too long: ${ADDRESS_MAX} characters at most.`)
    if (text.length > ADDRESS_MAX) throw tooLong()
    // new URL() drops line breaks and tabs, so two pasted lines would become one wrong address.
    if (/[\s\p{Cc}]/u.test(text) || text.replace(INVISIBLE, '') !== text) {
        throw refusal(400, 'address-has-space', 'The address has a space, a line break or a hidden character in it. Give one address on one line.')
    }
    let url = null
    try { url = new URL(text) } catch { /* said below, without the text */ }
    if (!url || !['http:', 'https:'].includes(url.protocol)) {
        throw refusal(400, 'bad-address', 'The address must start with http:// or https://.')
    }
    if (url.username || url.password) {
        throw refusal(400, 'address-has-password', 'Leave the user name and password out of the address.')
    }
    if (url.href.length > ADDRESS_MAX) throw tooLong()
    return url.href
}

const isDoor = (door) => Boolean(door) && ['id', 'name', 'address'].every((key) => typeof door[key] === 'string')
    && /^https?:\/\//i.test(door.address)

/** The list on disk: one small file in the data folder, mode 0600, replaced whole. */
const createHomeDoorStore = ({ dataDir }) => {
    const withLock = createKeyedLock()

    const read = async () => {
        let raw
        try {
            raw = await fsp.readFile(filePath(dataDir), 'utf8')
        } catch (error) {
            if (error.code === 'ENOENT') return []
            throw error
        }
        let parsed = null
        try { parsed = JSON.parse(raw) } catch { /* JSON.parse quotes the text it read, so its error stays here */ }
        // Never written over: an empty list saved on top would lose every button.
        if (parsed?.format !== FORMAT || !Array.isArray(parsed.doors)) {
            throw refusal(500, 'list-damaged', `The list of buttons is damaged. It is kept as it is: ${FILE} in the data folder.`)
        }
        return parsed.doors.filter(isDoor).map(({ id, name, address }) => ({ id, name, address }))
    }

    const write = async (doors) => {
        await fsp.mkdir(dataDir, { recursive: true })
        const file = filePath(dataDir)
        const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`
        try {
            const handle = await fsp.open(temp, 'wx', 0o600)
            try {
                await handle.writeFile(`${JSON.stringify({ format: FORMAT, version: 1, doors }, null, 2)}\n`)
                await handle.sync()
            } finally {
                await handle.close()
            }
            await fsp.rename(temp, file)
        } catch (error) {
            await fsp.rm(temp, { force: true }).catch(() => {})
            throw error
        }
        return doors
    }

    return {
        list: read,
        add: ({ name, address } = {}) => withLock(FILE, async () => {
            const door = { id: crypto.randomUUID(), name: cleanName(name), address: cleanAddress(address) }
            const doors = await read()
            if (doors.some((d) => seenName(d.name) === seenName(door.name))) {
                throw refusal(409, 'name-taken', 'There is already a button with that name.')
            }
            if (doors.length >= DOORS_MAX) {
                throw refusal(409, 'too-many', `There are already ${DOORS_MAX} buttons. Remove one first.`)
            }
            return write([...doors, door])
        }),
        remove: (id) => withLock(FILE, async () => {
            const doors = await read()
            const left = doors.filter((d) => d.id !== id)
            if (left.length === doors.length) throw refusal(404, 'no-such-button', 'That button is not there any more.')
            return write(left)
        })
    }
}

const isLocalInstall = () => process.env.DI_LOCAL === '1'

const hostOf = (value) => { try { return new URL(value).host } catch { return '' } }

// https://<the certificate's own name>/ typed on this machine.
const isOwnerByCertificateName = (req, names) => {
    const host = String(req.headers?.host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
    if (!host || !names.some((name) => !name.includes('*') && name.toLowerCase() === host)) return false
    if (!isOwnerAtTheMachine(req)) return false
    const origin = req.headers.origin
    return origin === undefined || sameOriginAsHost(origin, req.headers.host, 'https:')
}

// Marks a tunnel leaves that the dev proxy (vite.config.js, xfwd) never does. localOwner.js knows
// only four marks; an address with a key deserves the longer list.
const TUNNEL_MARKS = ['forwarded', 'via', 'x-real-ip', 'x-client-ip', 'cf-connecting-ip', 'true-client-ip', 'tailscale-user-login']
const cameThroughATunnel = (req) => TUNNEL_MARKS.some((mark) => req.headers?.[mark] !== undefined)

const isDeveloperHere = (req) => {
    const headers = req.headers || {}
    if (!isLoopbackRequest(req) || cameThroughATunnel(req)) return false
    // A dev server opened to the wifi passes a phone on from loopback, and names it here.
    const hops = headers['x-forwarded-for'] === undefined ? [] : String(headers['x-forwarded-for']).split(',')
    if (!hops.every((hop) => isLoopbackRequest({ ip: hop.trim() }))) return false
    return isOwnHost(headers.host)
        && (headers['x-forwarded-host'] === undefined || isOwnHost(headers['x-forwarded-host']))
        && (headers.origin === undefined || isOwnHost(hostOf(headers.origin)))
}

const createHomeDoorGuard = ({ requiresAuth, requireAdminAlways, certificateNames = () => [] }) => (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const refuse = () => res.status(403).json({ error: 'owner-only', message: 'Only the owner of this di can see or change its buttons.' })
    if (req.authState?.actor) return refuse()
    const production = (process.env.NODE_ENV || '').toLowerCase() === 'production'
    if (isLocalInstall()) {
        const here = !cameThroughATunnel(req) && (isOwnerRequest(req)
            || isOwnerByCertificateName(req, certificateNames())
            || (!production && isDeveloperHere(req)))
        return here ? next() : refuse()
    }
    if (requiresAuth()) return requireAdminAlways(req, res, next)
    return hasLocalRuntime() && isDeveloperHere(req) ? next() : refuse()
}

/**
 * GET, POST and DELETE /api/home-doors. Every good answer is the whole list, and `shared`: true
 * where it belongs to every admin of a hosted server and not to one person.
 */
function registerHomeDoorRoutes(router, { dataDir, logger = console, store = createHomeDoorStore({ dataDir }), ...guardOptions }) {
    const guard = createHomeDoorGuard(guardOptions)
    const shared = () => !isLocalInstall() && guardOptions.requiresAuth()
    const answer = (work, status = 200) => async (req, res, next) => {
        try {
            res.status(status).json({ doors: await work(req), shared: shared() })
        } catch (error) {
            if (!error.refusal) return next(error)
            if (error.status >= 500) logger.error(`[home-doors] ${error.message}`)
            res.status(error.status).json({ error: error.code, message: error.message })
        }
    }
    router.get('/api/home-doors', guard, answer(() => store.list()))
    router.post('/api/home-doors', guard, answer((req) => store.add({ name: req.body?.name, address: req.body?.address }), 201))
    router.delete('/api/home-doors/:doorId', guard, answer((req) => store.remove(req.params.doorId)))
}

module.exports = { ADDRESS_MAX, DOORS_MAX, FILE, NAME_MAX, cleanAddress, cleanName, createHomeDoorGuard, createHomeDoorStore, registerHomeDoorRoutes }
