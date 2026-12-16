/**
 * dev-quest.mjs — `npm run dev:quest`. The running dev server, inside a Meta
 * Quest headset, with no certificate and no shared wifi.
 *
 * How: `adb reverse` makes the headset's own `localhost:<port>` reach this
 * computer's dev server through the adb link (USB cable, or adb over wifi).
 * `localhost` is a secure context, so WebXR (Enter VR) is on, and vite's
 * live reload runs over the same port — every save shows in the headset.
 *
 * Compared with `npm run dev:xr` (HTTPS on the LAN): that one needs the
 * headset on the same wifi and a "not private" tap each session; this one
 * needs the headset in developer mode and plugged in once. Both stay.
 *
 * Start the dev server first (`npm run dev`, or `di-dev up <tree>`), then:
 *   npm run dev:quest                       open /algovrithm on port 5173
 *   npm run dev:quest -- --port 5306 --path /some/page
 *   npm run dev:quest -- --stop             remove the link again
 *
 * The headset, once: developer mode on (Meta Horizon app on the phone →
 * Devices → the headset → Headset settings → Developer Mode), then plug it in
 * and answer "Allow USB debugging" with "Always allow from this computer".
 * On Windows, adb sees the headset only with the Meta Quest ADB driver installed
 * (developers.meta.com/horizon/downloads/package/oculus-adb-drivers).
 *
 * Note: through adb reverse every headset request reaches the dev server from
 * 127.0.0.1, so "this machine only" routes treat the headset as this computer.
 *
 * Undo: `npm run dev:quest -- --stop`; the script changes nothing else.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const BROWSER_ACTIVITY = 'com.oculus.browser/.PanelActivity'

/** Where adb may live, in the order we try them. */
export function adbCandidates(env = process.env, platform = process.platform, home = os.homedir()) {
    const exe = platform === 'win32' ? 'adb.exe' : 'adb'
    const list = []
    if (env.ADB) list.push(env.ADB)
    list.push(exe) // on PATH
    for (const sdk of [env.ANDROID_HOME, env.ANDROID_SDK_ROOT]) {
        if (sdk) list.push(path.join(sdk, 'platform-tools', exe))
    }
    if (platform === 'win32' && env.LOCALAPPDATA) {
        list.push(path.join(env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', exe))
    }
    if (platform === 'win32' && env.ProgramFiles) {
        // Meta Quest Developer Hub ships its own adb
        list.push(path.join(env.ProgramFiles, 'Meta Quest Developer Hub', 'resources', 'bin', exe))
    }
    if (platform === 'darwin') list.push(path.join(home, 'Library', 'Android', 'sdk', 'platform-tools', exe))
    if (platform === 'linux') list.push(path.join(home, 'Android', 'Sdk', 'platform-tools', exe))
    return [...new Set(list)]
}

/** `adb devices -l` text → [{ serial, state, model, transport }] */
export function parseDevices(text) {
    return String(text)
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const [serial, state, ...rest] = line.split(/\s+/)
            const fields = Object.fromEntries(
                rest.filter((p) => p.includes(':')).map((p) => [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)])
            )
            return {
                serial,
                state,
                model: fields.model || '',
                transport: fields.usb ? 'usb' : serial.includes(':') ? 'wifi' : 'other'
            }
        })
}

/** The one headset to use, or a plain reason why there is none. */
export function pickQuest(devices, wanted = '', platform = process.platform) {
    const quests = devices.filter((d) => /quest/i.test(d.model) || (wanted && d.serial === wanted))
    const ready = quests.filter((d) => d.state === 'device')
    if (wanted) {
        const one = ready.find((d) => d.serial === wanted)
        return one ? { device: one } : { reason: `headset ${wanted} is not connected and allowed` }
    }
    if (ready.length) return { device: ready.find((d) => d.transport === 'usb') || ready[0] }
    const asking = devices.find((d) => d.state === 'unauthorized')
    if (asking) {
        return { reason: `device ${asking.serial} asks for permission: put the headset on and press "Always allow from this computer"` }
    }
    const offline = devices.find((d) => d.state === 'offline')
    if (offline) {
        return { reason: `device ${offline.serial} is offline: unplug and plug it back in, or run "adb kill-server" and try again` }
    }
    const driver =
        platform === 'win32'
            ? '; on Windows also install the Meta Quest ADB driver (developers.meta.com/horizon/downloads/package/oculus-adb-drivers)'
            : ''
    return {
        reason:
            'no headset found: plug it in with a USB-C cable and check developer mode is on ' +
            '(Meta Horizon app → Devices → the headset → Headset settings → Developer Mode)' +
            driver
    }
}

export function parseArgs(argv) {
    const args = { port: 5173, path: '/algovrithm', stop: false, serial: '' }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--port') args.port = Number(argv[++i])
        else if (a === '--path') args.path = argv[++i]
        else if (a === '--serial') args.serial = argv[++i]
        else if (a === '--stop') args.stop = true
        else if (a === '--help' || a === '-h') args.help = true
        else throw new Error(`unknown option ${a}`)
    }
    if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535) throw new Error('--port needs a number 1–65535')
    if (!args.path.startsWith('/')) args.path = `/${args.path}`
    return args
}

export function headsetUrl(port, pagePath) {
    return `http://localhost:${port}${pagePath}`
}

function findAdb() {
    for (const candidate of adbCandidates()) {
        try {
            execFileSync(candidate, ['version'], { stdio: 'ignore' })
            return candidate
        } catch {
            // next one
        }
    }
    return null
}

function portAnswers(port) {
    return new Promise((resolve) => {
        const socket = net.connect({ host: '127.0.0.1', port })
        socket.setTimeout(1500)
        socket.once('connect', () => (socket.destroy(), resolve(true)))
        socket.once('timeout', () => (socket.destroy(), resolve(false)))
        socket.once('error', () => resolve(false))
    })
}

function fail(message) {
    console.error(`dev:quest: ${message}`)
    process.exit(1)
}

async function main() {
    let args
    try {
        args = parseArgs(process.argv.slice(2))
    } catch (error) {
        fail(error.message)
    }
    if (args.help) {
        console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0])
        return
    }

    const adb = findAdb()
    if (!adb) {
        fail(
            'adb not found: install Android platform-tools (developer.android.com/tools/releases/platform-tools), ' +
                'or set ADB to its full path'
        )
    }
    const run = (...a) => execFileSync(adb, a, { encoding: 'utf8' }).trim()

    const picked = pickQuest(parseDevices(run('devices', '-l')), args.serial)
    if (!picked.device) fail(picked.reason)
    const { serial } = picked.device

    if (args.stop) {
        try {
            run('-s', serial, 'reverse', '--remove', `tcp:${args.port}`)
        } catch {
            // already gone
        }
        console.log(`dev:quest: link on port ${args.port} removed from ${serial}`)
        return
    }

    if (!(await portAnswers(args.port))) {
        const how = process.platform === 'linux' ? 'npm run dev, or di-dev up <tree>' : 'npm run dev'
        fail(`nothing answers on port ${args.port} here: start the dev server first (${how})`)
    }

    run('-s', serial, 'reverse', `tcp:${args.port}`, `tcp:${args.port}`)
    const url = headsetUrl(args.port, args.path)
    run('-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-n', BROWSER_ACTIVITY, '-d', `'${url}'`)

    console.log('')
    console.log(`  Headset ${serial} (${picked.device.transport}) now opens:  ${url}`)
    console.log('  Saves here show in the headset at once. Enter VR works (localhost is secure).')
    console.log('  Unplugging ends the link; run this again after plugging back in.')
    console.log(`  Remove the link:  npm run dev:quest -- --stop${args.port === 5173 ? '' : ` --port ${args.port}`}`)
    console.log('')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => fail(error.message))
}
