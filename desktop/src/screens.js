'use strict'
// The screens of the machine, as the person reads them, and where a window
// goes on them. Input is Electron's screen API data (Display: id, label,
// bounds, workArea, scaleFactor, rotation); no Electron import, so it
// unit-tests in plain Node with made-up screens.

const MIN_WIDTH = 480
const MIN_HEIGHT = 360

// Left to right, then top to bottom: "Screen 1" is the leftmost.
const ordered = (displays) => [...(displays || [])].sort((a, b) => (a.bounds.x - b.bounds.x) || (a.bounds.y - b.bounds.y))

// A readable name for each screen: its own label when the system gives one
// (Windows, macOS: the monitor's name; Linux often gives none), else
// "Screen N". The size is the screen in the page's pixels, as a person reads it.
const describeScreens = (displays, { primaryId = null, currentId = null } = {}) => ordered(displays).map((d, i) => ({
    id: d.id,
    name: String(d.label || '').trim() || `Screen ${i + 1}`,
    size: `${d.bounds.width}×${d.bounds.height}`,
    primary: d.id === primaryId,
    current: d.id === currentId
}))

// --screen <name or number>: a screen's label or "Screen N" (any case), or its
// number N counted from 1, left to right. Returns the display or null.
const findScreen = (displays, wanted) => {
    const raw = String(wanted === undefined || wanted === null ? '' : wanted).trim()
    if (!raw) return null
    const list = ordered(displays)
    const names = describeScreens(list)
    const byName = names.findIndex((s) => s.name.toLowerCase() === raw.toLowerCase())
    if (byName !== -1) return list[byName]
    if (/^\d+$/.test(raw)) {
        const n = Number(raw)
        if (n >= 1 && n <= list.length) return list[n - 1]
    }
    return null
}

const overlap = (a, b) => {
    const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
    const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
    return w > 0 && h > 0 ? w * h : 0
}

const validBounds = (b) => Boolean(b) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k])) && b.width > 0 && b.height > 0

// A window of `bounds` made to fit `area` (a workArea): never bigger than the
// area, never smaller than the app's minimum, inside it; centred when it was
// mostly off it.
const fitInto = (bounds, area) => {
    const width = Math.max(Math.min(MIN_WIDTH, area.width), Math.min(Math.round(bounds.width), area.width))
    const height = Math.max(Math.min(MIN_HEIGHT, area.height), Math.min(Math.round(bounds.height), area.height))
    const visible = overlap(bounds, area) / Math.max(1, bounds.width * bounds.height)
    let x = Math.round(bounds.x)
    let y = Math.round(bounds.y)
    if (visible < 0.5) {
        x = area.x + Math.round((area.width - width) / 2)
        y = area.y + Math.round((area.height - height) / 2)
    }
    x = Math.min(Math.max(x, area.x), area.x + area.width - width)
    y = Math.min(Math.max(y, area.y), area.y + area.height - height)
    return { x, y, width, height }
}

// Where a remembered window comes back: on its own screen when that screen is
// still there (same id, or the same name and size), else on the primary; always
// fitted inside the screen it lands on.
const placeWindow = (saved, displays, primary) => {
    const list = displays || []
    const want = saved && saved.display ? saved.display : {}
    let display = list.find((d) => d.id === want.id)
    if (!display && want.label) display = list.find((d) => d.label === want.label && d.bounds.width === (want.bounds || {}).width && d.bounds.height === (want.bounds || {}).height)
    const fellBack = !display
    if (!display) display = primary || list[0]
    const area = display.workArea || display.bounds
    const bounds = validBounds(saved && saved.bounds) ? saved.bounds : { x: area.x, y: area.y, width: 1440, height: 900 }
    return { display, fellBack, bounds: fitInto(bounds, area) }
}

// A window opened on a chosen screen (Move to screen): the size of the window
// it came from, fitted, in the middle of that screen.
const centreOn = (display, size) => {
    const area = display.workArea || display.bounds
    return fitInto({ x: area.x - 100000, y: area.y - 100000, width: size.width, height: size.height }, area)
}

module.exports = { describeScreens, findScreen, placeWindow, fitInto, centreOn, ordered, MIN_WIDTH, MIN_HEIGHT }
