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
 * Linux only for now (main-desk, studio-laptop, test-pi). Any other system, and any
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

/**
 * Two sensors of one webcam, or two keyboards of one make, carry one name: the
 * second becomes "… · 2". Its id gets the same number when the id repeats too,
 * so a wire can still tell the two apart.
 */
const numberRepeats = (things) => {
    const count = new Map()
    const ids = new Set()
    return things.map((thing) => {
        const key = `${thing.kind}:${thing.label}`
        const n = (count.get(key) || 0) + 1
        count.set(key, n)
        const idKey = `${thing.kind}:${thing.id}`
        const id = ids.has(idKey) ? `${thing.id}#${n}` : thing.id
        ids.add(idKey)
        return n === 1 ? thing : { ...thing, id, label: `${thing.label} · ${n}` }
    })
}

/**
 * "Built-in Audio Analog Stereo" → "Built-in Audio": the plumbing is not the
 * device. Chromium's own prefixes ("Default - …") go too, so the page's name
 * and the machine's name for one device compare equal.
 */
const plainSoundName = (text) => String(text || '')
    .replace(/^(Default|Communications) - /, '')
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

const OUTPUT_KIND = [[/^HDMI/, 'HDMI'], [/^DP/, 'DisplayPort'], [/^DVI/, 'DVI'], [/^VGA/, 'VGA']]

/**
 * One screen per output in use. `connectors`: [{ name: 'card0-HDMI-A-1',
 * status, modes (text), edid (Buffer) }]. The outputs with nothing plugged in
 * come last as ONE line ("Free outputs"): a free HDMI out is a thing to plan a
 * show with, but an Intel card names one socket twice (DP-1 and HDMI-A-1), so
 * a line each would count sockets the machine does not have. A built-in panel
 * that is off is not free. The id is the output name ("DP-3"), or the full
 * name when two graphics cards each have an output of that name.
 */
const parseScreens = (connectors, current = {}) => {
    const short = (c) => c.name.replace(/^card\d+-/, '')
    const repeats = new Map()
    for (const c of connectors) repeats.set(short(c), (repeats.get(short(c)) || 0) + 1)
    const screens = connectors.map((c) => {
        const output = short(c)
        const id = repeats.get(output) > 1 ? c.name : output
        const builtIn = /^eDP|^LVDS|^DSI/.test(output)
        if (String(c.status || '').trim() !== 'connected') {
            const plain = OUTPUT_KIND.find(([test]) => test.test(output))?.[1]
            return builtIn || !plain ? null : { free: output }
        }
        // What the screen runs at now (from the compositor) beats the first mode
        // its EDID prefers: the TV prefers 1360×768 and is driven at 1920×1080.
        const [width, height] = current[output]
            ? [current[output].width, current[output].height]
            : (String(c.modes || '').split('\n')[0].match(/^(\d+)x(\d+)/) || []).slice(1).map(Number)
        const monitor = edidName(c.edid)
        return {
            kind: 'screen',
            id,
            label: `${builtIn ? 'Built-in screen' : monitor || 'Screen'} · ${output}`,
            ...(width ? { width, height } : {})
        }
    }).filter(Boolean)
    const inUse = screens.filter((s) => !s.free)
    const free = screens.filter((s) => s.free).map((s) => s.free).sort()
    return free.length ? [...inUse, { kind: 'screen', id: 'free-outputs', label: `Free outputs: ${free.join(' · ')}`, detail: 'nothing plugged in' }] : inUse
}

// USB ids of HDMI capture chips: the card calls itself "USB Video", which says
// nothing. MacroSilicon MS2109 (534d:2109, the studio-laptop card) and MS2130
// (345f:2130), from the linux-usb.org usb.ids list.
const CAPTURE_CHIPS = new Set(['534d:2109', '345f:2130'])

/**
 * Cameras and capture cards. `nodes`: [{ name: 'video0', card, index, usbId,
 * virtual, byId }]. Only index 0 of a device carries pictures (the others are
 * metadata). The label matches what Chromium shows for the same device
 * ("USB Video: USB Video (534d:2109)"), so the desk can tell they are one.
 * The id is the /dev/v4l/by-id path when there is one: /dev/videoN changes
 * order on a reboot or a replug, a stored wire must not.
 */
const parseVideo = (nodes) => numberRepeats(nodes
    .filter((n) => String(n.index ?? '0').trim() === '0' && n.card)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map((n) => {
        const card = String(n.card).trim()
        const detail = n.virtual ? 'virtual camera' : CAPTURE_CHIPS.has(n.usbId) ? 'HDMI capture card' : null
        return {
            kind: 'camera',
            id: n.byId || `/dev/${n.name}`,
            label: n.usbId ? `${card} (${n.usbId})` : card,
            ...(detail ? { detail } : {})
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
    const finish = () => numberRepeats(out)
    let client = null
    for (const line of String(text || '').split('\n')) {
        const head = line.match(/^Client\s+(\d+) : "([^"]*)"/)
        if (head) { client = { id: head[1], name: head[2] }; continue }
        const port = line.match(/^\s+Port\s+(\d+) : "([^"]*)" \((.{4})\)/)
        if (!port || !client || MIDI_SKIP.test(client.name)) continue
        const name = port[2].trim()
        const label = name && !name.startsWith(client.name) ? `${client.name} · ${name}` : name || client.name
        // By name, not by the client number ALSA hands out again on every replug.
        const id = `${client.name}/${name || port[1]}`
        if (port[3][0] === 'R') out.push({ kind: 'midi-in', id, label })
        if (port[3][1] === 'W') out.push({ kind: 'midi-out', id, label })
    }
    return finish()
}

/**
 * The name the public USB id list (linux-usb.org usb.ids, shipped as hwdata)
 * gives a vendor:product, for a device that names nothing itself. '' when the
 * list is missing or does not know it.
 */
const usbIdsName = (idsText, vendor, product) => {
    const text = String(idsText || '')
    const at = text.search(new RegExp(`^${vendor}  `, 'm'))
    if (at < 0) return ''
    const lines = text.slice(at).split('\n')
    const maker = lines[0].slice(vendor.length + 2).trim()
    for (const line of lines.slice(1)) {
        if (!line.startsWith('\t')) break
        if (line.startsWith(`\t${product}  `)) return `${maker} ${line.slice(product.length + 3).trim()}`
    }
    return maker
}

/**
 * USB devices, not hubs. `devices`: [{ name: '1-1', idVendor, idProduct,
 * manufacturer, product, serial, deviceClass }]. The id is vendor:product and
 * the serial number when the device has one (it follows the device to any
 * socket), else the socket it is in.
 */
const parseUsb = (devices, idsText = '') => devices
    .filter((d) => d.idVendor && !/^usb\d+$/.test(d.name) && String(d.deviceClass || '').trim() !== '09')
    .map((d) => {
        const vendor = String(d.idVendor).trim()
        const productId = String(d.idProduct || '').trim()
        const id = `${vendor}:${productId}`
        const product = String(d.product || '').trim()
        // Some makers put a serial number where their name belongs.
        const maker = /^(?=.*\d)[A-Z0-9]{12,}$/.test(String(d.manufacturer || '').trim()) ? '' : String(d.manufacturer || '').trim()
        const label = product ? (maker && !product.includes(maker) ? `${maker} ${product}` : product) : usbIdsName(idsText, vendor, productId) || `USB device ${id}`
        const serial = String(d.serial || '').trim()
        return { kind: 'usb', id: serial ? `${id}#${serial}` : `${id}@${d.name}`, label }
    })

const INPUT_SKIP = /Host Controller|fake|virtual|Power Button|Sleep Button|Lid Switch|Video Bus|PC Speaker|HDA |Headphone|\bMic\b|HDMI|Consumer Control|System Control|Wireless Radio|ydotool|Intel HID|WMI|Avrcp|Accelerometer|LED controller/i
/** The laptop's own devices call themselves after their chips. */
const plainInputName = (name, phys) => {
    if (/^AT Translated Set \d keyboard$/.test(name) || /^Apple Inc\. Apple Internal Keyboard/.test(name)) return 'Built-in keyboard'
    if (name === 'bcm5974') return 'Built-in trackpad'
    // An I2C touchpad: "DELL0A73:00 06CB:CE62 Touchpad".
    if (/^i2c-/.test(phys) && / Touchpad$/.test(name)) return 'Built-in touchpad'
    return name
}

/** Keyboards and mice from /proc/bus/input/devices. */
const parseInput = (text) => {
    const out = []
    const seen = new Set()
    for (const block of String(text || '').split(/\n\s*\n/)) {
        const name = (block.match(/^N: Name="([^"]*)"/m) || [])[1]
        const phys = (block.match(/^P: Phys=(.*)$/m) || [])[1] || ''
        const handlers = (block.match(/^H: Handlers=(.*)$/m) || [])[1] || ''
        const ev = (block.match(/^B: EV=(\w+)/m) || [])[1] || ''
        if (!name || INPUT_SKIP.test(name)) continue
        // A typing keyboard reports keys, scan codes and auto-repeat (EV_KEY |
        // EV_MSC | EV_REP); a volume knob or a lid switch reports keys alone.
        const typing = (parseInt(ev, 16) & 0x100012) === 0x100012
        const kind = /\bmouse\d+/.test(handlers) ? 'mouse' : /\bkbd\b/.test(handlers) && typing ? 'keyboard' : null
        if (!kind) continue
        const key = `${kind}:${name.trim()}:${phys}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ kind, name: name.trim(), phys, label: plainInputName(name.trim(), phys) })
    }
    const names = new Set(out.map((d) => d.name))
    const mice = new Set(out.filter((d) => d.kind === 'mouse').map((d) => d.name))
    const touchpad = out.some((d) => d.kind === 'mouse' && /touchpad|trackpad/i.test(d.label))
    return numberRepeats(out.filter((d) => {
        // A gaming mouse also says it is a keyboard (for its macro buttons): a
        // mouse. A receiver for a keyboard AND a mouse keeps both.
        if (d.kind === 'keyboard') return !mice.has(d.name) || /keyboard|receiver/i.test(d.name)
        // A touchpad also reports a plain "… Mouse" of itself.
        if (/ Mouse$/.test(d.name) && names.has(d.name.replace(/ Mouse$/, ' Touchpad'))) return false
        // The PS/2 stand-in a laptop's touchpad leaves behind, when the touchpad is listed.
        if (d.name === 'PS/2 Generic Mouse' && touchpad) return false
        return true
    }).map(({ kind, label }) => ({ kind, id: label, label })))
}

/**
 * Graphics cards: [{ slot, lspci, driver }] where lspci is `lspci -mm -s slot`.
 * A board without PCI (a Raspberry Pi) has no lspci line: its driver names it.
 */
const parseGpus = (cards) => cards
    .map((c) => {
        if (!c.lspci && c.driver) return { kind: 'gpu', id: c.slot, label: `Graphics (${c.driver})` }
        const fields = [...String(c.lspci || '').matchAll(/"([^"]*)"/g)].map((m) => m[1])
        // -mm: slot, "class", "vendor", "device", …
        const vendor = (fields[1] || '').replace(/ Corporation$/, '')
        const device = fields[2] || ''
        const plain = (device.match(/\[([^\]]+)\]/) || [])[1] || device
        return plain ? { kind: 'gpu', id: c.slot, label: vendor ? `${vendor} ${plain}` : plain } : null
    })
    .filter(Boolean)

// ── readers (this machine) ───────────────────────────────────────────────────

const run = (file, args, options = {}) => new Promise((resolve) => {
    execFile(file, args, { timeout: READ_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, ...options }, (error, stdout) => resolve(error ? '' : String(stdout)))
})
const readText = (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
const readBytes = (file) => { try { return fs.readFileSync(file) } catch { return null } }
const list = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }

/** `hyprctl monitors -j` → { 'DP-3': { width, height } }; {} without Hyprland. */
const parseHyprMonitors = (json) => {
    try {
        const out = {}
        for (const m of JSON.parse(json || '[]')) if (m?.name && m.width) out[m.name] = { width: m.width, height: m.height }
        return out
    } catch { return {} }
}

// A server started over ssh or by a unit may have no session around it: no
// XDG_RUNTIME_DIR (pactl then cannot find PipeWire and every speaker vanishes,
// seen on main-desk 2026-12-04) and no HYPRLAND_INSTANCE_SIGNATURE. The user's own
// runtime dir holds both; the newest Hyprland there is the one on the screens.
const runtimeDir = () => process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 1000}`
const sessionEnv = () => {
    const runtime = runtimeDir()
    const env = { ...process.env, XDG_RUNTIME_DIR: runtime }
    if (env.HYPRLAND_INSTANCE_SIGNATURE) return env
    const newest = list(path.join(runtime, 'hypr'))
        .map((name) => { try { return { name, at: fs.statSync(path.join(runtime, 'hypr', name)).mtimeMs } } catch { return null } })
        .filter(Boolean).sort((a, b) => b.at - a.at)[0]
    return newest ? { ...env, HYPRLAND_INSTANCE_SIGNATURE: newest.name } : env
}

const readScreens = async () => parseScreens(list('/sys/class/drm')
    .filter((name) => /^card\d+-/.test(name))
    .map((name) => {
        const dir = path.join('/sys/class/drm', name)
        return { name, status: readText(path.join(dir, 'status')), modes: readText(path.join(dir, 'modes')), edid: readBytes(path.join(dir, 'edid')) }
    }), parseHyprMonitors(await run('hyprctl', ['monitors', '-j'], { env: sessionEnv() })))

const usbIdAbove = (dir) => {
    let at = dir
    for (let i = 0; i < 4 && at && at !== '/'; i += 1) {
        const vendor = readText(path.join(at, 'idVendor')).trim()
        if (vendor) return `${vendor}:${readText(path.join(at, 'idProduct')).trim()}`
        at = path.dirname(at)
    }
    return null
}

// /dev/v4l/by-id/<stable name> → video0
const byIdLinks = () => {
    const out = new Map()
    for (const link of list('/dev/v4l/by-id')) {
        try { out.set(path.basename(fs.realpathSync(path.join('/dev/v4l/by-id', link))), path.join('/dev/v4l/by-id', link)) } catch { /* a dangling link */ }
    }
    return out
}

const readVideo = () => { const byId = byIdLinks(); return parseVideo(list('/sys/class/video4linux').map((name) => {
    const dir = path.join('/sys/class/video4linux', name)
    let real = ''
    try { real = fs.realpathSync(path.join(dir, 'device')) } catch { /* virtual devices may have none */ }
    return {
        name,
        card: readText(path.join(dir, 'name')),
        index: readText(path.join(dir, 'index')) || '0',
        usbId: real ? usbIdAbove(real) : null,
        virtual: !real || real.includes('/virtual/') || real.includes('v4l2loopback'),
        byId: byId.get(name) || null
    }
})) }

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
            serial: readText(path.join(dir, 'serial')),
            deviceClass: readText(path.join(dir, 'bDeviceClass'))
        }
    }), readText('/usr/share/hwdata/usb.ids'))

const readGpus = async () => {
    const cards = []
    for (const name of list('/sys/class/drm').filter((n) => /^card\d+$/.test(n))) {
        let slot
        try { slot = path.basename(fs.realpathSync(path.join('/sys/class/drm', name, 'device'))) } catch { continue }
        const driver = (readText(path.join('/sys/class/drm', name, 'device', 'uevent')).match(/^DRIVER=(.*)$/m) || [])[1] || null
        cards.push({ slot, driver, lspci: (await run('lspci', ['-mm', '-s', slot])).split('\n')[0] })
    }
    return parseGpus(cards)
}

const hasCommand = (name) => (process.env.PATH || '').split(':').some((dir) => { try { fs.accessSync(path.join(dir, name), fs.constants.X_OK); return true } catch { return false } })

/** Everything this machine has, in one list. Never throws. */
const readMachineThings = async ({ platform = process.platform } = {}) => {
    if (platform !== 'linux') return []
    const parts = await Promise.all([
        readScreens(),
        Promise.resolve().then(readVideo),
        Promise.all([run('pactl', ['-f', 'json', 'list', 'sinks'], { env: sessionEnv() }), run('pactl', ['-f', 'json', 'list', 'sources'], { env: sessionEnv() })]).then(([a, b]) => parseSound(a, b)),
        Promise.resolve().then(() => parseMidi(readText('/proc/asound/seq/clients'))),
        Promise.resolve().then(readUsb),
        Promise.resolve().then(() => parseInput(readText('/proc/bus/input/devices'))),
        readGpus(),
        // A clipboard to share needs the tool AND a desktop session to hold it.
        Promise.resolve(hasCommand('wl-copy') && list(runtimeDir()).some((n) => /^wayland-\d+$/.test(n)) ? [{ kind: 'clipboard', id: 'clipboard', label: 'Clipboard' }] : [])
    ].map((p) => p.catch(() => [])))
    // Marked as read by the machine: a guest is never shown them (routes.js).
    return parts.flat().map((thing) => ({ ...thing, from: 'machine' }))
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

/** One device under two names (the page's, the machine's) compares equal. */
const sameKey = (d) => `${d.kind}:${d.kind === 'speaker' || d.kind === 'mic' ? plainSoundName(d.label) : d.label}`

/**
 * The page's list and the machine's, as one. The machine is right about its
 * own screens (a page knows only the one it is on), so its screens replace the
 * page's. For cameras, mics and speakers the page's entry wins when both name
 * the same device (the page's id is the one a Camera In can open) and takes
 * the machine's detail ("HDMI capture card"). Network sources go last, so a
 * crowded network never pushes a machine's own things out of the message cap.
 */
const mergeThings = (pageDevices, machineThings) => {
    const page = Array.isArray(pageDevices) ? pageDevices : []
    const machine = Array.isArray(machineThings) ? machineThings : []
    if (!machine.length) return page
    const machineHasScreens = machine.some((d) => d.kind === 'screen')
    const byKey = new Map(machine.map((d) => [sameKey(d), d]))
    const kept = page
        .filter((d) => !(machineHasScreens && d.kind === 'screen'))
        .map((d) => (byKey.get(sameKey(d))?.detail && !d.detail ? { ...d, detail: byKey.get(sameKey(d)).detail } : d))
    const named = new Set(kept.map(sameKey))
    const all = [...kept, ...machine.filter((d) => !named.has(sameKey(d)))]
    return [...all.filter((d) => d.kind !== 'ndi'), ...all.filter((d) => d.kind === 'ndi')]
}

module.exports = {
    plainSoundName,
    numberRepeats,
    edidName,
    parseScreens,
    parseHyprMonitors,
    parseVideo,
    parseSound,
    parseMidi,
    parseUsb,
    usbIdsName,
    parseInput,
    parseGpus,
    readMachineThings,
    createMachineThings,
    mergeThings
}
