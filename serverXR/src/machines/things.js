/**
 * What THIS machine has that another machine could use — read by its own
 * serverXR, not by a web page.
 *
 * A page only knows what a browser may know (cameras, mics, speakers, the
 * screen it is on). The machine knows more: every screen output plugged in,
 * capture cards, MIDI ports, USB devices, its graphics card, its keyboard and
 * mouse, its clipboard. Those are the things the owner wants to wire from one
 * machine to another (docs/architecture/SPEC_machine_share.md).
 *
 * Linux only for now (aylmo, studio-mac, r-di). Any other system, and any
 * reader that fails, gives an empty list: a machine that cannot tell says
 * nothing, it never guesses. Every reader is a pure parser over text it is
 * handed, so the tests run on fixtures copied from the real machines.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')

const READ_TIMEOUT_MS = 2000
const REFRESH_MS = 15_000

// ── pure parsers ─────────────────────────────────────────────────────────────

/** Two sensors of one webcam carry one name: the second becomes "… · 2". */
const numberRepeats = (things) => {
    const count = new Map()
    return things.map((thing) => {
        const key = `${thing.kind}:${thing.label}`
        const n = (count.get(key) || 0) + 1
        count.set(key, n)
        return n === 1 ? thing : { ...thing, label: `${thing.label} · ${n}` }
    })
}

/** "Built-in Audio Analog Stereo" → "Built-in Audio": the plumbing is not the device. */
const plainSoundName = (text) => String(text || '')
    .replace(/\s*\((Stereo|Mono)\)$/, '')
    .replace(/ (Analog|Digital) (Stereo|Mono|Surround [\d.]+)/, '')
    .trim()

/** The monitor name from an EDID block (descriptor tag 0xFC), or null. */
const edidName = (edid) => {
    if (!edid || edid.length < 128) return null
    for (let at = 54; at <= 108; at += 18) {
        if (edid[at] === 0 && edid[at + 1] === 0 && edid[at + 3] === 0xfc) {
            const text = Buffer.from(edid.subarray(at + 5, at + 18)).toString('latin1').split('\n')[0].trim()
            return text || null
        }
    }
    return null
}

/**
 * One screen per connected output. `connectors`: [{ name: 'card0-HDMI-A-1',
 * status, modes (text), edid (Buffer) }].
 */
const parseScreens = (connectors) => connectors
    .filter((c) => String(c.status || '').trim() === 'connected')
    .map((c) => {
        const output = c.name.replace(/^card\d+-/, '')
        const [width, height] = (String(c.modes || '').split('\n')[0].match(/^(\d+)x(\d+)/) || []).slice(1).map(Number)
        const monitor = edidName(c.edid)
        const builtIn = /^eDP|^LVDS|^DSI/.test(output)
        return {
            kind: 'screen',
            id: output,
            label: `${builtIn ? 'Built-in screen' : monitor || 'Screen'} · ${output}`,
            ...(width ? { width, height } : {})
        }
    })

/**
 * Cameras and capture cards. `nodes`: [{ name: 'video0', card, index, usbId,
 * virtual }]. Only index 0 of a device carries pictures (the others are
 * metadata). The label matches what Chromium shows for the same device
 * ("USB Video: USB Video (534d:2109)"), so the desk can tell they are one.
 */
const parseVideo = (nodes) => numberRepeats(nodes
    .filter((n) => String(n.index ?? '0').trim() === '0' && n.card)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map((n) => {
        const card = String(n.card).trim()
        return {
            kind: 'camera',
            id: `/dev/${n.name}`,
            label: n.usbId ? `${card} (${n.usbId})` : card,
            ...(n.virtual ? { detail: 'virtual' } : {})
        }
    }))

/** PipeWire outputs (speaker) and inputs (mic) from `pactl -f json list sinks|sources`. */
const parseSound = (sinksJson, sourcesJson) => {
    const list = (text) => { try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
    const out = []
    for (const sink of list(sinksJson)) out.push({ kind: 'speaker', id: sink.name, label: plainSoundName(sink.description) || sink.name })
    for (const source of list(sourcesJson)) {
        if (source.monitor_source || /\.monitor$/.test(source.name || '') || source.properties?.['device.class'] === 'monitor') continue
        out.push({ kind: 'mic', id: source.name, label: plainSoundName(source.description) || source.name })
    }
    return out.filter((d) => d.id)
}

const MIDI_SKIP = /^(System|Midi Through|PipeWire-|Chrome |Chromium |Firefox )/
/**
 * MIDI ports from /proc/asound/seq/clients (no tool needed). A port others may
 * read from (capital R) sends notes: midi-in for whoever listens. A port others
 * may write to (capital W) plays them: midi-out. Ports of our own bridges stay:
 * a controller that already arrived from another machine is still a thing here.
 */
const parseMidi = (text) => {
    const out = []
    let client = null
    for (const line of String(text || '').split('\n')) {
        const head = line.match(/^Client\s+(\d+) : "([^"]*)"/)
        if (head) { client = { id: head[1], name: head[2] }; continue }
        const port = line.match(/^\s+Port\s+(\d+) : "([^"]*)" \((.{4})\)/)
        if (!port || !client || MIDI_SKIP.test(client.name)) continue
        const name = port[2].trim()
        const label = name && !name.startsWith(client.name) ? `${client.name} · ${name}` : name || client.name
        const id = `${client.id}:${port[1]}`
        if (port[3][0] === 'R') out.push({ kind: 'midi-in', id, label })
        if (port[3][1] === 'W') out.push({ kind: 'midi-out', id, label })
    }
    return out
}

/**
 * USB devices, not hubs. `devices`: [{ name: '1-1', idVendor, idProduct,
 * manufacturer, product, deviceClass }].
 */
const parseUsb = (devices) => devices
    .filter((d) => d.idVendor && !/^usb\d+$/.test(d.name) && String(d.deviceClass || '').trim() !== '09')
    .map((d) => {
        const id = `${String(d.idVendor).trim()}:${String(d.idProduct || '').trim()}`
        const product = String(d.product || '').trim()
        // Some makers put a serial number where their name belongs.
        const maker = /^(?=.*\d)[A-Z0-9]{12,}$/.test(String(d.manufacturer || '').trim()) ? '' : String(d.manufacturer || '').trim()
        const label = product ? (maker && !product.includes(maker) ? `${maker} ${product}` : product) : id
        return { kind: 'usb', id: `${d.name}@${id}`, label }
    })

const INPUT_SKIP = /Host Controller|fake|virtual|Power Button|Sleep Button|Lid Switch|Video Bus|PC Speaker|HDA |Headphone|Mic|HDMI|Consumer Control|System Control|Wireless Radio|ydotool|Intel HID|WMI|Avrcp|Accelerometer|LED controller/i
/** Keyboards and mice from /proc/bus/input/devices. */
const parseInput = (text) => {
    const out = []
    const seen = new Set()
    for (const block of String(text || '').split(/\n\s*\n/)) {
        const name = (block.match(/^N: Name="([^"]*)"/m) || [])[1]
        const handlers = (block.match(/^H: Handlers=(.*)$/m) || [])[1] || ''
        const ev = (block.match(/^B: EV=(\w+)/m) || [])[1] || ''
        if (!name || INPUT_SKIP.test(name)) continue
        // A typing keyboard reports keys, scan codes and auto-repeat (EV_KEY |
        // EV_MSC | EV_REP); a volume knob or a lid switch reports keys alone.
        const typing = (parseInt(ev, 16) & 0x100012) === 0x100012
        const kind = /\bmouse\d+/.test(handlers) ? 'mouse' : /\bkbd\b/.test(handlers) && typing ? 'keyboard' : null
        if (!kind) continue
        // The laptop's own keyboard calls itself after the 1984 PC/AT chip.
        const label = /^AT Translated Set \d keyboard$/.test(name.trim()) ? 'Built-in keyboard' : name.trim()
        const key = `${kind}:${label}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ kind, id: label, label })
    }
    // A gaming mouse also says it is a keyboard (for its macro buttons). It is a mouse.
    const mice = new Set(out.filter((d) => d.kind === 'mouse').map((d) => d.label))
    return out.filter((d) => d.kind !== 'keyboard' || !mice.has(d.label) || /keyboard/i.test(d.label))
}

/** Graphics cards: [{ slot, lspci }] where lspci is `lspci -mm -s slot`. */
const parseGpus = (cards) => cards
    .map((c) => {
        const fields = [...String(c.lspci || '').matchAll(/"([^"]*)"/g)].map((m) => m[1])
        // -mm: slot, "class", "vendor", "device", …
        const vendor = (fields[1] || '').replace(/ Corporation$/, '')
        const device = fields[2] || ''
        const plain = (device.match(/\[([^\]]+)\]/) || [])[1] || device
        return plain ? { kind: 'gpu', id: c.slot, label: vendor ? `${vendor} ${plain}` : plain } : null
    })
    .filter(Boolean)

// ── readers (this machine) ───────────────────────────────────────────────────

const run = (file, args) => new Promise((resolve) => {
    execFile(file, args, { timeout: READ_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => resolve(error ? '' : String(stdout)))
})
const readText = (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
const readBytes = (file) => { try { return fs.readFileSync(file) } catch { return null } }
const list = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }

const readScreens = () => parseScreens(list('/sys/class/drm')
    .filter((name) => /^card\d+-/.test(name))
    .map((name) => {
        const dir = path.join('/sys/class/drm', name)
        return { name, status: readText(path.join(dir, 'status')), modes: readText(path.join(dir, 'modes')), edid: readBytes(path.join(dir, 'edid')) }
    }))

const usbIdAbove = (dir) => {
    let at = dir
    for (let i = 0; i < 4 && at && at !== '/'; i += 1) {
        const vendor = readText(path.join(at, 'idVendor')).trim()
        if (vendor) return `${vendor}:${readText(path.join(at, 'idProduct')).trim()}`
        at = path.dirname(at)
    }
    return null
}

const readVideo = () => parseVideo(list('/sys/class/video4linux').map((name) => {
    const dir = path.join('/sys/class/video4linux', name)
    let real = ''
    try { real = fs.realpathSync(path.join(dir, 'device')) } catch { /* virtual devices may have none */ }
    return {
        name,
        card: readText(path.join(dir, 'name')),
        index: readText(path.join(dir, 'index')) || '0',
        usbId: real ? usbIdAbove(real) : null,
        virtual: !real || real.includes('/virtual/') || real.includes('v4l2loopback')
    }
}))

const readUsb = () => parseUsb(list('/sys/bus/usb/devices')
    .filter((name) => !name.includes(':'))
    .map((name) => {
        const dir = path.join('/sys/bus/usb/devices', name)
        return {
            name,
            idVendor: readText(path.join(dir, 'idVendor')),
            idProduct: readText(path.join(dir, 'idProduct')),
            manufacturer: readText(path.join(dir, 'manufacturer')),
            product: readText(path.join(dir, 'product')),
            deviceClass: readText(path.join(dir, 'bDeviceClass'))
        }
    }))

const readGpus = async () => {
    const cards = []
    for (const name of list('/sys/class/drm').filter((n) => /^card\d+$/.test(n))) {
        let slot
        try { slot = path.basename(fs.realpathSync(path.join('/sys/class/drm', name, 'device'))) } catch { continue }
        cards.push({ slot, lspci: (await run('lspci', ['-mm', '-s', slot])).split('\n')[0] })
    }
    return parseGpus(cards)
}

const hasCommand = (name) => (process.env.PATH || '').split(':').some((dir) => { try { fs.accessSync(path.join(dir, name), fs.constants.X_OK); return true } catch { return false } })

/** Everything this machine has, in one list. Never throws. */
const readMachineThings = async ({ platform = process.platform } = {}) => {
    if (platform !== 'linux') return []
    const parts = await Promise.all([
        Promise.resolve().then(readScreens),
        Promise.resolve().then(readVideo),
        Promise.all([run('pactl', ['-f', 'json', 'list', 'sinks']), run('pactl', ['-f', 'json', 'list', 'sources'])]).then(([a, b]) => parseSound(a, b)),
        Promise.resolve().then(() => parseMidi(readText('/proc/asound/seq/clients'))),
        Promise.resolve().then(readUsb),
        Promise.resolve().then(() => parseInput(readText('/proc/bus/input/devices'))),
        readGpus(),
        Promise.resolve(hasCommand('wl-copy') ? [{ kind: 'clipboard', id: 'clipboard', label: 'Clipboard' }] : [])
    ].map((p) => p.catch(() => [])))
    return parts.flat()
}

/**
 * A cached reader: the hello route asks often (every page, every few seconds),
 * the hardware changes rarely. The first call waits for one read; later calls
 * get the last list at once and refresh it in the background.
 */
const createMachineThings = ({ read = readMachineThings, refreshMs = REFRESH_MS, now = () => Date.now() } = {}) => {
    let things = null
    let readAt = 0
    let pending = null
    const refresh = () => {
        if (!pending) {
            pending = read().then((next) => { things = Array.isArray(next) ? next : []; readAt = now() })
                .catch(() => { things = things || [] })
                .finally(() => { pending = null })
        }
        return pending
    }
    return async () => {
        if (things === null) await refresh()
        else if (now() - readAt > refreshMs) refresh()
        return things || []
    }
}

/**
 * The page's list and the machine's, as one. The machine is right about its
 * own screens (a page knows only the one it is on), so its screens replace the
 * page's. For cameras, mics and speakers the page's entry wins when both name
 * the same device: the page's id is the one a Camera In can open.
 */
const mergeThings = (pageDevices, machineThings) => {
    const page = Array.isArray(pageDevices) ? pageDevices : []
    const machine = Array.isArray(machineThings) ? machineThings : []
    if (!machine.length) return page
    const machineHasScreens = machine.some((d) => d.kind === 'screen')
    const kept = page.filter((d) => !(machineHasScreens && d.kind === 'screen'))
    const named = new Set(kept.map((d) => `${d.kind}:${d.label}`))
    return [...kept, ...machine.filter((d) => !named.has(`${d.kind}:${d.label}`))]
}

module.exports = {
    plainSoundName,
    numberRepeats,
    edidName,
    parseScreens,
    parseVideo,
    parseSound,
    parseMidi,
    parseUsb,
    parseInput,
    parseGpus,
    readMachineThings,
    createMachineThings,
    mergeThings
}
