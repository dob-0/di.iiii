'use strict'
// Pure policy for the desktop app: which address to open, which origins are
// di, which permissions di gets. No Electron import, so it unit-tests in plain
// Node. Everything the window may do is decided here, in one place.

const crypto = require('node:crypto')

// Public address: README.md ("live site: diiii.xyz"); dev tier: README.md
// ("`dev` branch -> dev.diiii.xyz"); local: AGENTS.md ("diiii.localhost").
const DI_ORIGINS = Object.freeze({
    prod: 'https://diiii.xyz',
    dev: 'https://dev.diiii.xyz',
    local: 'http://diiii.localhost'
})

// midi and midiSysex are what the app exists for; they are granted on di
// origins without a question. 'media' (camera and microphone) is NOT here:
// di uses both, so the app asks once per origin and kind (handlers.js, answers
// kept by mediaStore.js). Screen share has its own display-media handler.
// The other three keep what a browser tab already does for di: full screen
// for the output, pointer lock for the 3D view, copying text out.
// screen-wake-lock: the screen stays awake in a show (useScreenWakeLock.js).
// window-management: the Projection page's list of screens (MapOutput.jsx);
// without it the list was refused, so no projector could be picked.
const GRANTED_PERMISSIONS = Object.freeze([
    'midi',
    'midiSysex',
    'fullscreen',
    'pointerLock',
    'clipboard-sanitized-write',
    'screen-wake-lock',
    'window-management'
])

// Every other web site (owner 2026-12-21: "build the di app to full that we
// not have any limit on it"). In a normal di window any http/https page opens
// inside, as in any browser; it gets only what a browser tab gets with no
// question: full screen, pointer lock, copying text out. Camera, microphone
// and MIDI are asked (handlers.js), screen share always asks. A show window,
// the toolbar and the --plain window stay on di only.
// The screen stays awake for a film too, as in a browser; the list of screens
// stays di's own.
const WEB_PERMISSIONS = Object.freeze([
    'fullscreen',
    'pointerLock',
    'clipboard-sanitized-write',
    'screen-wake-lock'
])
// MIDI on a site that is not di: asked once per site, kept like the camera
// answer. System messages (sysex) are their own question: they can change a
// device's settings and firmware (Chrome asks for them apart too).
const ASKED_ON_WEB = Object.freeze({ midi: 'midi', midiSysex: 'midiSysex' })

const EXTERNAL_PROTOCOLS = Object.freeze(['http:', 'https:', 'mailto:'])

const parseWebUrl = (value) => {
    let url
    try {
        url = new URL(String(value))
    } catch {
        return null
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    return url
}

const readFlag = (argv, name) => {
    const index = argv.findIndex((arg) => arg === name || arg.startsWith(`${name}=`))
    if (index === -1) return { present: false }
    const arg = argv[index]
    if (arg.includes('=')) return { present: true, value: arg.slice(name.length + 1) }
    return { present: true, value: argv[index + 1] }
}

// --test or DI_DESKTOP_TEST=1: the one test app (owner 2026-12-18).
const resolveTest = (argv = [], env = {}) => argv.includes('--test') || env.DI_DESKTOP_TEST === '1'

// Precedence: one of --url / --dev / --local, else DI_DESKTOP_URL, else prod.
// Two of the three flags together is an error, never a silent pick.
const resolveTarget = (argv = [], env = {}) => {
    const url = readFlag(argv, '--url')
    const dev = argv.includes('--dev')
    const local = argv.includes('--local')
    if ([url.present, dev, local].filter(Boolean).length > 1) {
        return { error: 'Use only one of --url, --dev, --local.' }
    }
    let raw
    if (url.present) raw = url.value
    else if (dev) raw = DI_ORIGINS.dev
    else if (local) raw = DI_ORIGINS.local
    else if (env.DI_DESKTOP_URL) raw = env.DI_DESKTOP_URL
    else raw = DI_ORIGINS.prod
    const parsed = parseWebUrl(raw)
    if (!parsed) return { error: `That address is not a web address: ${String(raw).slice(0, 80)}` }
    const origin = parsed.origin
    const known = Object.entries(DI_ORIGINS).find(([, value]) => value === origin)
    // Owner 2026-12-18: one show (main) app and one test app.
    //   --test (or DI_DESKTOP_TEST=1): the one test app, whatever its address;
    //     a new test start replaces it (takeoverOf below).
    //   a dev copy, <tree>.diiii.localhost, without --test: his main local di,
    //     where it opens as a tab (the local di trusts its copies), never an app
    //     of its own beside it.
    if (resolveTest(argv, env)) return { url: parsed.href, origin, channel: 'test', allowed: createAllowList(origin, { copies: !resolvePlain(argv, env) }), test: true }
    if (!known && !resolvePlain(argv, env) && localCopyName(origin, DI_ORIGINS.local) !== null) {
        return { url: parsed.href, origin: DI_ORIGINS.local, channel: 'local', allowed: createAllowList(DI_ORIGINS.local), copy: true }
    }
    const channel = known
        ? known[0]
        : `custom-${crypto.createHash('sha1').update(origin).digest('hex').slice(0, 8)}`
    // A window trusts its own target and nothing else: prod does not trust dev
    // or local, dev and local are trusted only when that is the target. One
    // family more, and only on your own machine: a local di (diiii.localhost)
    // also trusts its dev copies, <tree>.diiii.localhost, so they open as tabs.
    const allowed = resolvePlain(argv, env) ? createAllowList(origin, { copies: false }) : createAllowList(origin)
    return { url: parsed.href, origin, channel, allowed }
}

// Dev copies of a local di: `di-dev up <tree>` serves <tree>.diiii.localhost
// (AGENTS.md). One DNS label, letters, digits and '-', same scheme and port.
const LOCAL_HOST = 'diiii.localhost'
const COPY_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const isLocalMain = (main) => main.protocol === 'http:' && main.hostname === LOCAL_HOST

// The copy's name (<tree>) when `value` is a dev copy of a local main origin, else null.
const localCopyName = (value, mainOrigin) => {
    const url = parseWebUrl(value)
    const main = parseWebUrl(mainOrigin)
    if (!url || !main || !isLocalMain(main)) return null
    if (url.protocol !== 'http:' || url.port !== main.port) return null
    const suffix = `.${LOCAL_HOST}`
    if (!url.hostname.endsWith(suffix)) return null
    const label = url.hostname.slice(0, -suffix.length)
    return COPY_LABEL.test(label) ? label : null
}

// The set of trusted origins, as one object with .has(origin): the target's own
// origin, plus its dev copies when the target is a local di. `size` counts the
// exact origins (always 1); `copies` names the family, or null.
const createAllowList = (origin, { copies = true } = {}) => {
    const main = parseWebUrl(origin)
    const family = copies && main && isLocalMain(main)
    return Object.freeze({
        size: 1,
        copies: family ? `http://*.${LOCAL_HOST}${main.port ? `:${main.port}` : ''}` : null,
        has: (value) => {
            if (value === origin) return true
            if (!family || typeof value !== 'string') return false
            const url = parseWebUrl(value)
            // an origin, never a whole URL: the caller passes url.origin
            return Boolean(url) && url.origin === value && localCopyName(value, origin) !== null
        }
    })
}

// --plain or DI_DESKTOP_PLAIN=1: the plain window of before the toolbar.
const resolvePlain = (argv = [], env = {}) => argv.includes('--plain') || env.DI_DESKTOP_PLAIN === '1'

// --show or DI_DESKTOP_SHOW=1: show mode, the window of a show screen (full
// screen, no toolbar, locked against a stray key or close; Ctrl+Shift+F11
// leaves it). --screen <name or number> (or DI_DESKTOP_SCREEN) picks the screen
// (screens.js). Show mode is a mode of the di window, so not with --plain.
const resolveShow = (argv = [], env = {}) => {
    const show = argv.includes('--show') || env.DI_DESKTOP_SHOW === '1'
    const flag = readFlag(argv, '--screen')
    if (flag.present && (flag.value === undefined || flag.value === '' || String(flag.value).startsWith('--'))) return { error: '--screen needs a screen name or number.' }
    const screen = flag.present ? flag.value : env.DI_DESKTOP_SCREEN || null
    if (flag.present && !show) return { error: '--screen is for show mode: use it with --show.' }
    if (show && resolvePlain(argv, env)) return { error: 'Use --show without --plain: show mode is a mode of the di window.' }
    return { show, screen: show && screen ? String(screen) : null }
}

// --fresh or DI_DESKTOP_FRESH=1: start with the home address, not the tabs of
// last time (the file stays; the next normal quit writes it again).
const resolveFresh = (argv = [], env = {}) => argv.includes('--fresh') || env.DI_DESKTOP_FRESH === '1'

const originOf = (value) => {
    const parsed = parseWebUrl(value)
    return parsed ? parsed.origin : null
}

const isAllowedUrl = (value, allowed) => {
    const origin = originOf(value)
    return origin !== null && allowed.has(origin)
}

// Any http/https address with no user:password in it: a page a di window may open.
const isWebUrl = (value) => parseWebUrl(value) !== null

// `requesting` is a URL or an origin; an empty, file: or opaque origin is a no.
// di gets its own list; any other web site the browser-tab list.
const isPermissionGranted = (permission, requesting, allowed) => {
    if (isAllowedUrl(requesting, allowed)) return GRANTED_PERMISSIONS.includes(permission)
    return WEB_PERMISSIONS.includes(permission) && isWebUrl(requesting)
}

const canOpenExternal = (value) => {
    try {
        return EXTERNAL_PROTOCOLS.includes(new URL(String(value)).protocol)
    } catch {
        return false
    }
}

// DI_DESKTOP_CDP=<port>: a DevTools port only when asked, on loopback only.
const resolveCdpPort = (env = {}) => {
    const raw = env.DI_DESKTOP_CDP
    if (raw === undefined || raw === '') return null
    const port = Number(raw)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return { error: 'DI_DESKTOP_CDP must be a port from 1024 to 65535.' }
    return { port }
}

// A packaged macOS or Windows app never opens a DevTools port: a process of the
// same user could read the camera/microphone grant and the cookie key through it
// (on macOS the grant belongs to the app, not to the process). Linux keeps it,
// CI uses it. DI_DESKTOP_REFUSE_CDP=1 forces the guard on, for the test on
// Linux. Returns the message to print before exiting, or null.
// Chromium takes '-' and '--' (and '/' on Windows) as a switch prefix and, on
// Windows, ignores the case of the name, so the argument is normalised first.
const CDP_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe']
const switchName = (arg) => String(arg).replace(/^(--|-|\/)/, '').split('=')[0].toLowerCase()
const refuseCdp = ({ argv = [], env = {}, isPackaged = false, platform = process.platform, hasSwitch = () => false } = {}) => {
    const guarded = env.DI_DESKTOP_REFUSE_CDP === '1' || (isPackaged && (platform === 'darwin' || platform === 'win32'))
    if (!guarded) return null
    // hasSwitch is Chromium's own parser (app.commandLine.hasSwitch).
    const asked = CDP_SWITCHES.some((name) => hasSwitch(name))
        || (env.DI_DESKTOP_CDP !== undefined && env.DI_DESKTOP_CDP !== '')
        || argv.some((arg) => CDP_SWITCHES.includes(switchName(arg)))
    if (!asked) return null
    return 'this build does not open a debugging port (DI_DESKTOP_CDP, --remote-debugging-port): another process of the same user could read the camera and microphone grant and the cookie key through it.'
}

// Which build this is: the stamp CI writes into src/build.json (the commit, its
// time and the branch it was built from), else none (a start from the source tree). DI_DESKTOP_BUILD is a
// test double: a JSON stamp, so a test can start an "older" and a "newer" one.
const readBuild = ({ env = {}, file = '' } = {}) => {
    const parse = (text) => {
        try {
            const b = JSON.parse(text)
            return b && typeof b === 'object' && typeof b.time === 'string' && !Number.isNaN(Date.parse(b.time))
                ? { commit: String(b.commit || ''), time: b.time, ref: String(b.ref || '') }
                : null
        } catch { return null }
    }
    // the test double counts only with a scratch profile (DI_DESKTOP_DATA_DIR),
    // so a stamp typed once can never change which build his own app takes
    if (env.DI_DESKTOP_BUILD && env.DI_DESKTOP_DATA_DIR) return parse(env.DI_DESKTOP_BUILD)
    if (!file) return null
    try { return parse(require('node:fs').readFileSync(file, 'utf8')) } catch { return null }
}

const sameBuild = (a, b) => (!a && !b) || Boolean(a && b && a.commit === b.commit && a.time === b.time)

// A second start of the same profile met the running app. Owner 2026-12-18:
// one show (main) app and one test app; old ones never stay open beside the new.
//   test: a new build, or another address, takes the test app's place now
//     (take): the running test app quits and the new start runs instead.
//   main (prod, dev, local): never restarted under his hands (rule: do not
//     disturb what he uses). A NEWER build is armed (arm): the running app
//     goes on, and when it quits the newer build starts in its place. The new
//     start's address opens there as a tab now, as before.
// A test app is never replaced while a live desk is locked or a show is up.
const takeoverOf = ({ channel, mine = null, wish = {}, mineOrigin = '', held = false } = {}) => {
    const none = { take: false, arm: false }
    if (!wish || typeof wish.exe !== 'string' || !wish.exe || !Array.isArray(wish.args)) return { ...none, why: 'the new start is an older app that cannot take over' }
    const theirs = wish.build && typeof wish.build === 'object' ? wish.build : null
    if (channel === 'test') {
        const otherOrigin = Boolean(wish.url) && originOf(wish.url) !== mineOrigin
        const why = !sameBuild(mine, theirs) ? 'another build of the test app' : otherOrigin ? 'another address in the test app' : ''
        if (!why) return { ...none, why: 'the same test app: handed to the running one' }
        if (held) return { ...none, why: `${why} was not started: a live desk is locked or a show is up in the test app; quit it first` }
        return { take: true, arm: false, why }
    }
    // Only a MERGED build (built from dev or main) may become the show app; a
    // pull request's build is for the test app (--test).
    const merged = theirs && (theirs.ref === 'dev' || theirs.ref === 'main')
    if (theirs && !merged && (!mine || Date.parse(theirs.time) > Date.parse(mine.time))) return { ...none, why: 'a newer build that is not merged (not from dev or main) was not armed for the show app; start it with --test' }
    if (merged && (!mine || Date.parse(theirs.time) > Date.parse(mine.time))) return { take: false, arm: true, why: 'a newer build of the main app: it starts when this one quits' }
    return { ...none, why: 'the same or an older main app: handed to the running one' }
}

module.exports = {
    readBuild,
    takeoverOf,
    resolveTest,
    refuseCdp,
    createAllowList,
    resolvePlain,
    resolveShow,
    resolveFresh,
    localCopyName,
    parseWebUrl,
    DI_ORIGINS,
    GRANTED_PERMISSIONS,
    WEB_PERMISSIONS,
    ASKED_ON_WEB,
    isWebUrl,
    resolveTarget,
    originOf,
    isAllowedUrl,
    isPermissionGranted,
    canOpenExternal,
    resolveCdpPort
}
