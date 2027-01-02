/**
 * Everything the CLI needs to ask the machine. All the I/O lives here so
 * detect.mjs can stay pure and exhaustively testable.
 *
 * Every probe answers, or gives up on a short timer. A stranger's first
 * install must not hang on a DNS lookup behind a captive portal.
 */

import { execFile, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { NODE_FLOOR, parseVersion, satisfiesFloor } from './detect.mjs'
import { isWindows, paths } from './paths.mjs'

const execFileAsync = promisify(execFile)

// The one local address (docs/ai/one-local-address.md): the same link on every
// machine with di, opening that machine's own di.iiii. Defined here, the layer
// below state.mjs, so the pretty-name probe below can default to it; state.mjs
// re-exports both for everything that imports them from there.
export const ONE_LOCAL_NAME = 'diiii.localhost'
export const oneLocalUrl = (name = ONE_LOCAL_NAME) => `http://${name}/`

const GHCR_IMAGE = 'dob-0/di.iiii/dii-server'
const NET_TIMEOUT_MS = 3000

const quiet = async (fn, fallback = null) => {
    try {
        return await fn()
    } catch {
        return fallback
    }
}

/** Does `docker info` succeed — the daemon is up, not merely installed. */
export const probeDocker = async () => quiet(async () => {
    await execFileAsync('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 8000 })
    return true
}, false)

/**
 * Can an anonymous client actually pull the images. False today: the GHCR
 * packages are private and return 403 without a token. Probing rather than
 * assuming means the docker path lights up by itself the day they are made
 * public, with no new release.
 */
export const probeImagesPullable = async () => quiet(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), NET_TIMEOUT_MS)
    try {
        const tokenResponse = await fetch(
            `https://ghcr.io/token?scope=repository:${GHCR_IMAGE}:pull&service=ghcr.io`,
            { signal: controller.signal }
        )
        if (!tokenResponse.ok) return false
        const { token } = await tokenResponse.json()
        if (!token) return false
        const manifest = await fetch(`https://ghcr.io/v2/${GHCR_IMAGE}/manifests/latest`, {
            method: 'HEAD',
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json'
            },
            signal: controller.signal
        })
        return manifest.ok
    } finally {
        clearTimeout(timer)
    }
}, false)

export const probeSystemNode = () => {
    // Not process.version — the CLI may be running under a Node we vendored,
    // which says nothing about what is on the artist's PATH.
    const result = spawnSync(isWindows ? 'node.exe' : 'node', ['-v'], { encoding: 'utf8', timeout: 5000 })
    if (result.status !== 0) return null
    const version = String(result.stdout || '').trim()
    return version || null
}

export const probeVendoredNode = (home) => {
    const p = paths(home)
    const binary = isWindows
        ? path.join(p.nodeRuntime, 'node.exe')
        : path.join(p.nodeRuntime, 'bin', 'node')
    if (!fs.existsSync(binary)) return null
    const result = spawnSync(binary, ['-v'], { encoding: 'utf8', timeout: 5000 })
    if (result.status !== 0) return null
    return String(result.stdout || '').trim() || null
}

export const probeNodeOrg = async () => quiet(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), NET_TIMEOUT_MS)
    try {
        const response = await fetch('https://nodejs.org/dist/index.json', {
            method: 'HEAD',
            signal: controller.signal
        })
        return response.ok
    } finally {
        clearTimeout(timer)
    }
}, false)

/**
 * Is there a `di` on PATH that is not ours. Debian and Fedora package a disk
 * information utility by that name; taking it out from under someone is not
 * a decision an installer gets to make silently.
 */
export const probeForeignDi = (home) => {
    const which = isWindows ? 'where' : 'which'
    const result = spawnSync(which, ['di'], { encoding: 'utf8', timeout: 5000 })
    if (result.status !== 0) return { found: false, foreign: false, path: null }
    const resolved = String(result.stdout || '').split('\n')[0].trim()
    if (!resolved) return { found: false, foreign: false, path: null }
    const ours = path.resolve(resolved).startsWith(path.resolve(paths(home).home))
    return { found: true, foreign: !ours, path: resolved }
}

/** Is something already listening there. */
export const probePort = async (port, host = '127.0.0.1') => quiet(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1500)
    try {
        await fetch(`http://${host}:${port}/`, { signal: controller.signal })
        return true
    } finally {
        clearTimeout(timer)
    }
}, false)

/**
 * Is the thing on that port ours, and healthy.
 *
 * `scheme` because an install with a certificate answers https and nothing
 * else — asking it over http would say "the server never came up" about a
 * server that is up and correct.
 */
export const probeHealth = async (port, host = '127.0.0.1', basePath = '/serverXR', scheme = 'http') => quiet(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2000)
    try {
        const response = await fetch(`${scheme}://${host}:${port}${basePath}/api/health`, { signal: controller.signal })
        return response.ok
    } finally {
        clearTimeout(timer)
    }
}, false)

/**
 * The addresses a phone on tonight's wifi could type: non-internal IPv4, one
 * per interface. Pure over the interface table so a test can hand it one; the
 * default asks the machine.
 */
export const probeLanAddresses = (interfaces = os.networkInterfaces()) => {
    const out = []
    for (const [iface, entries] of Object.entries(interfaces || {})) {
        for (const entry of entries || []) {
            if (entry.internal) continue
            if (entry.family !== 'IPv4' && entry.family !== 4) continue
            out.push({ iface, address: entry.address })
        }
    }
    return out
}

/**
 * How the running server listens — asked, not remembered, because `--lan` is
 * per start and nothing writes it down. Null when it cannot say: not running,
 * or a server from before the field existed.
 */
export const probeListen = async (port, host = '127.0.0.1', basePath = '/serverXR', scheme = 'http') => quiet(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2000)
    try {
        const response = await fetch(`${scheme}://${host}:${port}${basePath}/api/config`, { signal: controller.signal })
        if (!response.ok) return null
        const config = (await response.json())?.config
        const listen = config?.listen
        if (!listen || typeof listen.lan !== 'boolean') return null
        return { lan: listen.lan, guests: config.requireAuth === true, addresses: Array.isArray(listen.addresses) ? listen.addresses : [] }
    } finally {
        clearTimeout(timer)
    }
}, null)

/**
 * Can the other di.iiii on this network see this one — the server's own answer
 * (serverXR/src/rig/visibility.js), asked over loopback like everything else
 * `status` asks. Null when it cannot say: not running, `DI_RIG=0`, or a server
 * from before the route existed. A 403 means the route exists and refused the
 * address we asked on — which only a private copy does.
 */
export const probeRig = async (port, host = '127.0.0.1', basePath = '/serverXR', scheme = 'http') => quiet(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2000)
    try {
        const response = await fetch(`${scheme}://${host}:${port}${basePath}/api/rig/visibility`, { signal: controller.signal })
        if (response.status === 403) return { visible: false, refused: true }
        if (!response.ok) return null
        const body = await response.json()
        return body && typeof body.visible === 'boolean' ? body : null
    } finally {
        clearTimeout(timer)
    }
}, null)

/** Everything decideMode needs, gathered concurrently. */
export const probeAll = async ({ home, forcedMode = null } = {}) => {
    const [dockerRunning, imagesPullable, canReachNodeOrg] = await Promise.all([
        probeDocker(),
        probeImagesPullable(),
        probeNodeOrg()
    ])
    return {
        dockerRunning,
        imagesPullable,
        canReachNodeOrg,
        systemNode: probeSystemNode(),
        vendoredNode: probeVendoredNode(home),
        forcedMode
    }
}

export { NODE_FLOOR, parseVersion, satisfiesFloor }

/**
 * A name to type instead of an address.
 *
 * Two of them, and neither needs a root password or a file in /etc:
 *
 *   diiii.localhost — this machine only, and the SAME word as the one local
 *     address (docs/ai/one-local-address.md): a machine that may not hold :80
 *     yet still prints the one name, with its port. Every current browser and
 *     every resolver that follows RFC 6761 sends *.localhost to loopback, but
 *     "every" is not "all", so it is asked before it is printed. A pretty
 *     address that does not answer is worse than an ugly one that does.
 *
 *   di.local — the room. Published over mDNS by avahi-publish, which any Linux
 *     desktop with avahi running can do as an ordinary user; phones resolve it
 *     natively. Only offered with --lan: putting a name on the network is a
 *     network act, and the loopback default is nobody's business but this
 *     machine's.
 */
export const probePrettyLocalName = async (port, name = ONE_LOCAL_NAME, scheme = 'http', { ask = probeHealth } = {}) => {
    const answered = await ask(port, name, '/serverXR', scheme)
    return answered ? name : null
}

export const probeCanPublishName = async () => quiet(async () => {
    await execFileAsync('avahi-publish', ['--version'], { timeout: NET_TIMEOUT_MS })
    return true
}, false)

/**
 * Ask the one local address who it is: GET /serverXR/api/config on loopback
 * :80 with `Host: diiii.localhost`, the request a browser on this machine
 * sends for http://diiii.localhost/. Connected by address, not by name: Node
 * asks the OS resolver, and only some systems map *.localhost (systemd's
 * nss-myhostname does, to ::1 only; macOS and Windows do not), while every
 * browser maps it itself. Resolves to { status, config } or null when nothing
 * answers on :80.
 */
export const probeDoorConfig = (name, { port = 80, address = '127.0.0.1', basePath = '/serverXR', request = http.request } = {}) => new Promise((resolve) => {
    let done = false
    const finish = (value) => { if (!done) { done = true; resolve(value) } }
    try {
        const req = request({ host: address, port, path: `${basePath}/api/config`, headers: { host: name, accept: 'application/json' }, timeout: 2000 }, (res) => {
            let body = ''
            res.setEncoding('utf8')
            res.on('data', (chunk) => { if (body.length < 65536) body += chunk })
            res.on('end', () => {
                let config = null
                try { config = JSON.parse(body)?.config ?? null } catch { /* not di.iiii */ }
                finish({ status: res.statusCode, config })
            })
            res.on('error', () => finish(null))
        })
        req.on('timeout', () => { req.destroy(); finish(null) })
        req.on('error', () => finish(null))
        req.end()
    } catch {
        finish(null)
    }
})
