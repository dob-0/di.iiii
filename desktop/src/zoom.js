'use strict'
// Zoom of a page, remembered per site (the page's origin) in one small file
// in the channel's profile. The steps are the ones every Chromium browser uses.
// No Electron import, so it unit-tests in plain Node.

const fs = require('node:fs')
const path = require('node:path')

const ZOOM_STEPS = Object.freeze([0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5])

// The next step in a direction (+1 in, -1 out) from any factor.
const stepZoom = (factor, direction) => {
    const f = Number.isFinite(factor) && factor > 0 ? factor : 1
    if (direction > 0) return ZOOM_STEPS.find((s) => s > f + 0.001) || ZOOM_STEPS[ZOOM_STEPS.length - 1]
    return [...ZOOM_STEPS].reverse().find((s) => s < f - 0.001) || ZOOM_STEPS[0]
}

// "110 %" as drawn; null at 100 % (nothing is drawn then).
const zoomLabel = (factor) => {
    const pct = Math.round((Number(factor) || 1) * 100)
    return pct === 100 ? null : `${pct} %`
}

const siteOf = (value) => {
    try {
        const url = new URL(String(value))
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
    } catch {
        return null
    }
}

const createZoomStore = ({ file }) => {
    let sites = {}
    try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (data && data.v === 1 && data.sites && typeof data.sites === 'object') {
            for (const [site, f] of Object.entries(data.sites)) if (siteOf(site) === site && ZOOM_STEPS.includes(f)) sites[site] = f
        }
    } catch {
        sites = {}
    }
    const write = () => {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        const tmp = `${file}.tmp`
        fs.writeFileSync(tmp, JSON.stringify({ v: 1, sites }, null, 1))
        fs.renameSync(tmp, file)
    }
    return {
        get: (url) => {
            const site = siteOf(url)
            return site && sites[site] ? sites[site] : 1
        },
        set: (url, factor) => {
            const site = siteOf(url)
            if (!site || !ZOOM_STEPS.includes(factor)) return false
            if (factor === 1) delete sites[site]
            else sites[site] = factor
            write()
            return true
        },
        all: () => ({ ...sites })
    }
}

module.exports = { ZOOM_STEPS, stepZoom, zoomLabel, siteOf, createZoomStore }
