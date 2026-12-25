'use strict'
// What a right click on a page offers, as plain data (owner 2026-12-25, the
// six lists of the approved picture). Input: Electron's context-menu params
// and what the window knows; output: the rows the toolbar draws. No Electron
// import, so it unit-tests in plain Node. A page that has a right click of its
// own (the graph, the map, the 3D view) keeps it: Electron sends no event then.

const { isWebUrl, canOpenExternal } = require('./policy')

const MOD = Object.freeze({ Ctrl: '⌘', Shift: '⇧', Alt: '⌥', Left: '←' })
// "Ctrl+Shift+V" as that system writes it
const keyNote = (keys, isMac) => (isMac ? keys.split('+').map((k) => MOD[k] || k).join('') : keys)

const SUGGESTIONS = 4
const LATER = 'open your work first'

// "Put it in my work": into the open editor, a list when several are open.
const workRow = (id, label, works, hover) => {
    if (!works.length) return { id, label, line: true, disabled: true, note: LATER, hover: `${label}: open a project in a tab first, then this puts it there` }
    if (works.length === 1) return { id, arg: works[0].key, label, line: true, hover: `${hover}: ${works[0].title}` }
    return { id, label, line: true, hover, rows: works.map((w) => ({ id, arg: w.key, label: w.title })) }
}

// ctx: { isMac, canBack, locked, url, screens, works: [{ key, title, takes: ['picture','link','words'] }] }
const rowsFor = (params, ctx) => {
    const p = params || {}
    const { isMac = false, screens = [], works = [] } = ctx
    const flags = p.editFlags || {}
    const key = (keys) => keyNote(keys, isMac)
    const takes = (kind) => works.filter((w) => w.takes.includes(kind))
    const words = String(p.selectionText || '').trim()
    const groups = []

    if (p.isEditable) {
        const fixes = p.misspelledWord ? (p.dictionarySuggestions || []).slice(0, SUGGESTIONS) : []
        if (fixes.length) groups.push(fixes.map((word) => ({ id: 'spell', arg: word, label: word, hover: `Write "${word}" instead of "${p.misspelledWord}"` })))
        groups.push([
            { id: 'cut', label: 'Cut', note: key('Ctrl+X'), disabled: !flags.canCut },
            { id: 'copy', label: 'Copy', note: key('Ctrl+C'), disabled: !flags.canCopy },
            { id: 'paste', label: 'Paste', note: key('Ctrl+V'), disabled: !flags.canPaste },
            { id: 'pasteWords', label: 'Paste words only', note: key('Ctrl+Shift+V'), disabled: !flags.canPaste },
            { id: 'chooseAll', label: 'Choose all', note: key('Ctrl+A'), disabled: flags.canSelectAll === false }
        ])
    }
    const src = String(p.srcURL || '')
    if (p.mediaType === 'image' && (src || p.hasImageContents)) {
        groups.push([
            { id: 'copyPicture', label: 'Copy picture', disabled: !p.hasImageContents },
            { id: 'savePicture', label: 'Save picture…', disabled: !src },
            // a picture made inside the page (data:, blob:) has no address of its own
            { id: 'openPicture', label: 'Open it on its own', disabled: !isWebUrl(src) },
            { id: 'copyPictureAddress', label: 'Copy its address', disabled: !isWebUrl(src) },
            workRow('workPicture', 'Put it in my work', src ? takes('picture') : [], 'Puts this picture into')
        ])
    }
    const link = String(p.linkURL || '')
    if (link) {
        const web = isWebUrl(link)
        const others = screens.filter((s) => !s.current)
        groups.push([
            { id: 'openLink', label: 'Open in a new tab', disabled: !web },
            others.length && web
                ? { id: 'linkOnScreen', label: 'Open on another screen', rows: others.map((s) => ({ id: 'linkOnScreen', arg: s.id, label: s.name, pick: true, note: s.size, hover: `${s.name}, ${s.size}` })) }
                : { id: 'linkOnScreen', label: 'Open on another screen', disabled: true, note: web ? 'one screen now' : '' },
            { id: 'copyLink', label: 'Copy link' },
            { id: 'linkOutside', label: 'Open in my other browser', disabled: !canOpenExternal(link) },
            workRow('workLink', 'Put it in my work', web ? takes('link') : [], 'Puts this link into')
        ])
    }
    if (words && !p.isEditable) {
        groups.push([
            { id: 'copy', label: 'Copy', note: key('Ctrl+C') },
            { id: 'search', label: 'Search the web' },
            workRow('workWords', 'Put them in my work', takes('words'), 'Puts these words into')
        ])
    }
    if (!groups.length) {
        const why = ctx.locked ? 'The live desk is locked: click "locked" in the bar first' : ''
        groups.push([
            { id: 'back', label: 'Back', note: key('Alt+Left'), disabled: ctx.locked || !ctx.canBack, hover: why },
            { id: 'reload', label: 'Reload', note: key('Ctrl+R'), disabled: Boolean(ctx.locked), hover: why }
        ], [
            { id: 'find', label: 'Find on this page…', note: key('Ctrl+F'), disabled: Boolean(ctx.locked), hover: why },
            { id: 'print', label: 'Print or save as PDF…', note: key('Ctrl+P'), disabled: Boolean(ctx.locked), hover: why },
            { id: 'copyAddress', label: 'Copy this address' },
            { id: 'pageOutside', label: 'Open in my other browser', disabled: !canOpenExternal(ctx.url) }
        ])
    }
    // a line between two groups
    return groups.flatMap((rows, i) => rows.map((row, at) => (i > 0 && at === 0 ? { ...row, line: true } : row)))
}

const printRows = (printers) => [
    { id: 'savePdf', label: 'Save as PDF…' },
    printers > 0 ? { id: 'printPaper', label: 'Print…' } : { id: 'printPaper', label: 'Print…', disabled: true, note: 'no printer found' }
]

// A file name from a picture's address and kind: never a path, never empty.
const KINDS = Object.freeze({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' })
const safeName = (value, fallback) => {
    // eslint-disable-next-line no-control-regex
    const name = String(value || '').replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 120).trim()
    return name || fallback
}
const pictureName = (src, type) => {
    let last = ''
    if (isWebUrl(src)) { try { last = decodeURIComponent(new URL(src).pathname.split('/').pop()) } catch { last = '' } }
    const ending = KINDS[String(type || '').split(';')[0].trim().toLowerCase()] || ''
    const base = safeName(last, 'picture')
    const has = /\.([a-z0-9]{2,5})$/i.exec(base)
    const same = has && (has[1].toLowerCase() === ending || (ending === 'jpg' && /^jpe?g$/i.test(has[1])))
    return !ending || same ? base : `${has && Object.values(KINDS).includes(has[1].toLowerCase()) ? base.slice(0, -has[0].length) : base}.${ending}`
}

module.exports = { rowsFor, printRows, keyNote, pictureName, safeName, LATER }
