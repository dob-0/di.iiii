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
 *   npm run dev:quest                       open /algovrithm on port 5173
 *   npm run dev:quest -- --start            start the dev server first if nothing answers
 *   npm run dev:quest -- --port 5306 --path /some/page
 *   npm run dev:quest -- --connect 192.168.1.40:5555   the headset over wifi (adb connect first)
 *   npm run dev:quest -- --stop             remove the link, let the display sleep again
 *   DEV_QUEST_OPEN=devtools npm run dev:quest   open through devtools only (skip the browser start)
 *
 * What one run does, so the headset is ready the moment it is picked up:
 *   - by cable, it also opens the headset's wifi door (`adb tcpip 5555`) when a
 *     restart has closed it (unit-tested; not yet seen on a headset), so `--connect <headset ip>:5555` works without the cable;
 *   - it keeps the display awake while you develop (Meta's virtual proximity
 *     sensor, `prox_close`); `--stop` hands it back (`automation_disable`);
 *   - it checks through the headset browser's devtools that the page really
 *     opened; when a system dialog in front swallows the browser start, it opens
 *     the page as a new tab through devtools instead.
 *
 * With di-dev installed (`di-dev up <tree>`) the port is this folder's tree's port
 * (no --port needed), and --start runs `di-dev up <tree>`; otherwise it runs the dev stack
 * (`node scripts/dev-stack.mjs`) and stays in front until Ctrl-C.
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
 * Undo: `npm run dev:quest -- --stop`. The wifi door closes by itself at the
 * next headset restart.
 */

import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const BROWSER_ACTIVITY = 'com.oculus.browser/.PanelActivity'
export const DEVTOOLS_SOCKET = 'localabstract:chrome_devtools_remote'
export const WIFI_PORT = 5555
export const AWAKE_ON = 'com.oculus.vrpowermanager.prox_close'
export const AWAKE_OFF = 'com.oculus.vrpowermanager.automation_disable'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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
    if (platform === 'darwin')
        list.push(path.join(home, 'Library', 'Android', 'sdk', 'platform-tools', exe))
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
                rest
                    .filter((p) => p.includes(':'))
                    .map((p) => [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)])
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
        return {
            reason: `device ${asking.serial} asks for permission: put the headset on and press "Always allow from this computer"`
        }
    }
    const offline = devices.find((d) => d.state === 'offline')
    if (offline) {
        return {
            reason: `device ${offline.serial} is offline: unplug and plug it back in, or run "adb kill-server" and try again`
        }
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
    const args = {
        port: 5173,
        portGiven: false,
        path: '/algovrithm',
        stop: false,
        start: false,
        connect: '',
        serial: ''
    }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--port') ((args.port = Number(argv[++i])), (args.portGiven = true))
        else if (a === '--path') args.path = argv[++i]
        else if (a === '--serial') args.serial = argv[++i]
        else if (a === '--connect') args.connect = argv[++i] || ''
        else if (a === '--start') args.start = true
        else if (a === '--stop') args.stop = true
        else if (a === '--help' || a === '-h') args.help = true
        else throw new Error(`unknown option ${a}`)
    }
    if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535)
        throw new Error('--port needs a number 1–65535')
    if (!args.path.startsWith('/')) args.path = `/${args.path}`
    if (args.connect) {
        args.connect = parseConnect(args.connect)
        if (!args.serial) args.serial = args.connect
    }
    return args
}

/** "host" or "host:port" → "host:port" (adb's wifi port by default). */
export function parseConnect(value) {
    const m = /^([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/.exec(String(value).trim())
    if (!m) throw new Error('--connect needs host or host:port, e.g. 192.168.1.40:5555')
    const port = m[2] ? Number(m[2]) : WIFI_PORT
    if (port < 1 || port > 65535) throw new Error('--connect port must be 1–65535')
    return `${m[1]}:${port}`
}

export function headsetUrl(port, pagePath) {
    return `http://localhost:${port}${pagePath}`
}

/** Did the page land? A tab with the address that was not there before (devtools /json/list). */
export function landedTab(before, after, url) {
    const known = new Set(before.map((t) => t.id))
    return (
        after.find((t) => t.type === 'page' && String(t.url).startsWith(url) && !known.has(t.id)) ||
        null
    )
}

/** By cable, open the wifi door when a restart closed it (adb's tcp port property is empty after boot). */
export function needsWifiDoor(transport, tcpPortProp) {
    return transport === 'usb' && String(tcpPortProp || '').trim() !== String(WIFI_PORT)
}

/** di-dev's registry + this repo's folder → { tree, port } of this folder, or null. */
export function devTreeFor(registry, rootDir) {
    const trees = (registry && registry.trees) || {}
    const real = (p) => {
        try {
            return fs.realpathSync(p)
        } catch {
            return path.resolve(p)
        }
    }
    const root = real(rootDir)
    for (const [tree, entry] of Object.entries(trees)) {
        if (entry && entry.path && real(entry.path) === root && Number.isInteger(entry.web))
            return { tree, port: entry.web }
    }
    const base = path.basename(root)
    const tree =
        base === 'di.iiii'
            ? 'main'
            : base.startsWith('di.iiii-')
              ? base.slice('di.iiii-'.length)
              : ''
    return tree && trees[tree] && Number.isInteger(trees[tree].web)
        ? { tree, port: trees[tree].web }
        : tree
          ? { tree, port: null }
          : null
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

function onPath(cmd) {
    try {
        execFileSync(
            process.platform === 'win32' ? 'where' : 'sh',
            process.platform === 'win32' ? [cmd] : ['-c', `command -v ${cmd}`],
            {
                stdio: 'ignore'
            }
        )
        return true
    } catch {
        return false
    }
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

async function waitForPort(port, seconds) {
    for (let i = 0; i < seconds; i++) {
        if (await portAnswers(port)) return true
        await sleep(1000)
    }
    return false
}

// undo steps for a failure or Ctrl-C after something was started (dev stack, link, awake display)
const undo = []
function runUndo() {
    while (undo.length) {
        try {
            undo.pop()()
        } catch {
            // best effort
        }
    }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => (runUndo(), process.exit(130)))

function fail(message) {
    console.error(`dev:quest: ${message}`)
    runUndo()
    process.exit(1)
}

/** This folder's di-dev tree ({ tree, port }), when di-dev is installed here; else null. */
function diDevTree() {
    if (process.platform !== 'linux' || !onPath('di-dev')) return null
    try {
        const registry = JSON.parse(
            fs.readFileSync(path.join(os.homedir(), '.config', 'di-dev', 'ports.json'), 'utf8')
        )
        return devTreeFor(registry, ROOT_DIR) || { tree: '', port: null }
    } catch {
        return { tree: '', port: null }
    }
}

/** Start the dev server. Returns { port, child } (child only for the dev stack, which we keep in front). */
async function startDevServer(args) {
    const found = diDevTree()
    if (found) {
        if (!found.tree)
            fail(
                `--start: this folder is not a di-dev tree; run di-dev up <tree> --path ${ROOT_DIR}`
            )
        console.log(`dev:quest: starting the dev server: di-dev up ${found.tree}`)
        execFileSync('di-dev', ['up', found.tree], { stdio: 'inherit' })
        const port = diDevTree()?.port
        if (!port) fail(`--start: di-dev gave tree ${found.tree} no web port`)
        if (args.portGiven && args.port !== port)
            console.log(`dev:quest: di-dev serves this tree on port ${port}, not ${args.port}`)
        if (!(await waitForPort(port, 90)))
            fail(`--start: nothing answers on port ${port} after 90 s (di-dev logs ${found.tree})`)
        return { port, child: null }
    }
    if (args.port !== 5173)
        fail(
            '--start without di-dev runs the dev stack, which serves port 5173 only: leave out --port'
        )
    console.log('dev:quest: starting the dev server: node scripts/dev-stack.mjs')
    const child = spawn(process.execPath, [path.join(ROOT_DIR, 'scripts/dev-stack.mjs')], {
        stdio: 'inherit',
        cwd: ROOT_DIR,
        env: { ...process.env, VITE_PORT: String(args.port) }
    })
    undo.push(() => child.kill('SIGTERM'))
    child.on('exit', (code) => process.exit(code ?? 0))
    if (!(await waitForPort(args.port, 120)))
        fail(`--start: the dev server did not answer on port ${args.port} in 120 s`)
    return { port: args.port, child }
}

/** The headset browser's devtools, reached through an adb forward on a free local port. */
async function withDevtools(run, serial, fn) {
    const local = run('-s', serial, 'forward', 'tcp:0', DEVTOOLS_SOCKET).trim()
    const base = `http://127.0.0.1:${local}`
    try {
        return await fn(base)
    } finally {
        try {
            run('-s', serial, 'forward', '--remove', `tcp:${local}`)
        } catch {
            // already gone
        }
    }
}

async function listTabs(base) {
    const res = await fetch(`${base}/json/list`)
    if (!res.ok) throw new Error(`devtools answered ${res.status}`)
    return res.json()
}

/** Open a new tab through the browser target (Target.createTarget). */
async function devtoolsNewTab(base, url) {
    const version = await (await fetch(`${base}/json/version`)).json()
    const wsUrl = String(version.webSocketDebuggerUrl || '').replace(
        /^ws:\/\/[^/]+/,
        base.replace(/^http/, 'ws')
    )
    if (typeof WebSocket === 'function' && wsUrl) {
        await new Promise((resolve, reject) => {
            const ws = new WebSocket(wsUrl)
            const timer = setTimeout(
                () => (ws.close(), reject(new Error('devtools did not answer in 10 s'))),
                10000
            )
            ws.onopen = () =>
                ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url } }))
            ws.onmessage = (event) => {
                const msg = JSON.parse(String(event.data))
                if (msg.id !== 1) return
                clearTimeout(timer)
                ws.close()
                return msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
            }
            ws.onerror = () => (
                clearTimeout(timer),
                reject(new Error('devtools connection failed'))
            )
        })
        return
    }
    const res = await fetch(`${base}/json/new?${encodeURI(url)}`, { method: 'PUT' })
    if (!res.ok) throw new Error(`devtools new tab answered ${res.status}`)
}

/** am start, then devtools as the check and the fallback. Returns how the page landed. */
async function openPage(run, serial, url) {
    return withDevtools(run, serial, async (base) => {
        let before = []
        try {
            before = await listTabs(base)
        } catch {
            // browser not running yet: am start starts it
        }
        // DEV_QUEST_OPEN=devtools skips the browser start: the fallback on its own (to check it, or when am start misbehaves)
        if (process.env.DEV_QUEST_OPEN !== 'devtools') {
            run(
                '-s',
                serial,
                'shell',
                'am',
                'start',
                '-a',
                'android.intent.action.VIEW',
                '-n',
                BROWSER_ACTIVITY,
                '-d',
                `'${url}'`
            )
        }
        for (let i = 0; i < (process.env.DEV_QUEST_OPEN === 'devtools' ? 0 : 8); i++) {
            await sleep(750)
            try {
                if (landedTab(before, await listTabs(base), url)) return 'the browser opened it'
            } catch {
                // browser still starting
            }
        }
        const top = run(
            '-s',
            serial,
            'shell',
            'dumpsys activity activities | grep -m1 topResumedActivity || true'
        )
        const inFront = /ActivityRecord\{\S+ \S+ ([^ }]+)/.exec(top)?.[1] || 'something else'
        try {
            await devtoolsNewTab(base, url)
        } catch (error) {
            throw new Error(
                `the page did not open (in front: ${inFront}; devtools: ${error.message}); put the headset on and look for a dialog`,
                {
                    cause: error
                }
            )
        }
        for (let i = 0; i < 8; i++) {
            await sleep(500)
            if (landedTab(before, await listTabs(base), url))
                return `opened as a new tab through devtools (in front: ${inFront})`
        }
        throw new Error(
            `the page did not open (in front: ${inFront}); put the headset on and look for a dialog`
        )
    })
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

    if (args.connect) {
        let out
        try {
            out = run('connect', args.connect)
        } catch (error) {
            out = String(error.stdout || error.message)
        }
        if (/connected to/.test(out)) {
            let state = ''
            for (let i = 0; i < 6 && state !== 'device'; i++) {
                try {
                    state = run('-s', args.connect, 'get-state')
                } catch {
                    state = ''
                }
                if (state !== 'device') await sleep(1000)
            }
            if (state !== 'device') {
                fail(
                    `${args.connect} is ${state || 'not ready'}` +
                        (/unauthorized|^$/.test(state)
                            ? ': put the headset on and press "Always allow from this computer"'
                            : '')
                )
            }
        } else {
            fail(
                `adb connect ${args.connect}: ${out || 'no answer'} — is the headset awake, on a network this computer reaches, ` +
                    'and was its wifi door opened by cable since its last restart (npm run dev:quest once by cable)?'
            )
        }
    }

    const picked = pickQuest(parseDevices(run('devices', '-l')), args.serial)
    if (!picked.device) fail(picked.reason)
    const { serial, transport } = picked.device

    // with di-dev, this folder's tree has its own port for life: use it unless --port says otherwise;
    // a tree di-dev has no port for yet is "not running" (never 5173, which may be another tree)
    const tree = diDevTree()
    let port = args.portGiven ? args.port : tree ? tree.port : args.port

    if (args.stop) {
        try {
            if (port) run('-s', serial, 'reverse', '--remove', `tcp:${port}`)
        } catch {
            // already gone
        }
        run('-s', serial, 'shell', 'am', 'broadcast', '-a', AWAKE_OFF)
        console.log(
            `dev:quest: link on port ${port} removed from ${serial}; the display sleeps again as usual`
        )
        return
    }

    if (needsWifiDoor(transport, run('-s', serial, 'shell', 'getprop', 'service.adb.tcp.port'))) {
        // restarts adbd on the headset: links made before this would drop, so it comes first
        run('-s', serial, 'tcpip', String(WIFI_PORT))
        await sleep(1500)
        try {
            execFileSync(adb, ['-s', serial, 'wait-for-device'], {
                stdio: 'ignore',
                timeout: 20000
            })
        } catch {
            fail(
                'the headset did not come back in 20 s after opening its wifi door (adb tcpip): unplug, plug back in, run again'
            )
        }
        console.log(
            `dev:quest: opened the headset's wifi door (port ${WIFI_PORT}); it stays open until the headset restarts`
        )
    }

    let startedChild = false
    if (!port || !(await portAnswers(port))) {
        if (!args.start) {
            const how = tree?.tree ? `di-dev up ${tree.tree}` : 'npm run dev'
            fail(
                `nothing answers on port ${port || "this tree's port"} here: add --start, or start the dev server first (${how})`
            )
        }
        const started = await startDevServer(args)
        port = started.port
        startedChild = Boolean(started.child)
    }

    run('-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`)
    undo.push(() => run('-s', serial, 'reverse', '--remove', `tcp:${port}`))
    run('-s', serial, 'shell', 'am', 'broadcast', '-a', AWAKE_ON)
    undo.push(() => run('-s', serial, 'shell', 'am', 'broadcast', '-a', AWAKE_OFF))
    const url = headsetUrl(port, args.path)
    const how = await openPage(run, serial, url)

    // success: the link and the awake display stay for the work; only a dev stack in front undoes them at Ctrl-C
    if (!startedChild) undo.length = 0

    console.log('')
    console.log(`  Headset ${serial} (${transport}) shows:  ${url}  — ${how}`)
    console.log('  Saves here show in the headset at once. Enter VR works (localhost is secure).')
    console.log('  The display stays awake until --stop.')
    if (transport === 'usb')
        console.log('  Unplugging ends the link; run this again after plugging back in.')
    console.log(
        `  Remove the link:  npm run dev:quest -- --stop${args.portGiven ? ` --port ${port}` : ''}${transport === 'usb' ? '' : ` --serial ${serial}`}`
    )
    console.log('')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => fail(error.message))
}
