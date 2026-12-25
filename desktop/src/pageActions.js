'use strict'
// What the right-click lines do outside the window's own tabs: the clipboard,
// files, paper, and "Put it in my work". diWindow.js calls these after a
// person's pick in the drawn list (pageMenu.js); a page can not call them.

const fs = require('node:fs')
const path = require('node:path')
const { isWebUrl } = require('./policy')
const { pictureName, safeName } = require('./pageMenu')

// 40 MB: a picture larger than this is not one a person puts in a page
const PICTURE_MAX = 40 * 1024 * 1024
const WORK_WORLD = 1001
const LOOK_MS = 400

// The editors that take a drop, by the element that takes it (RawEditor,
// StudioShell, MapSurface). The canvas takes words and links too.
const PLACES = Object.freeze([
    { selector: '.raw-surface-shell', takes: ['picture', 'link', 'words'] },
    { selector: '.studio-viewport-shell', takes: ['picture'] },
    { selector: '.map-desk', takes: ['picture'] }
])
const LOOK = `(() => (${JSON.stringify(PLACES)}).find((p) => document.querySelector(p.selector)) || null)()`

// The same drop a person makes by hand, in the middle of the place: the
// editor's own code takes it in, with its own undo, its own refusals.
const dropCode = (selector, given) => `(() => {
    const place = document.querySelector(${JSON.stringify(selector)})
    if (!place) return false
    const given = ${JSON.stringify(given)}
    const data = new DataTransfer()
    if (given.base64) {
        const raw = atob(given.base64)
        const bytes = new Uint8Array(raw.length)
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
        data.items.add(new File([bytes], given.name, { type: given.type }))
    }
    if (given.url) data.setData('text/uri-list', given.url)
    if (given.words) data.setData('text/plain', given.words)
    const box = place.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, composed: true, dataTransfer: data, clientX: Math.round(box.left + box.width / 2), clientY: Math.round(box.top + box.height / 2) }
    for (const name of ['dragenter', 'dragover']) place.dispatchEvent(new DragEvent(name, at))
    return !place.dispatchEvent(new DragEvent('drop', at))
})()`

const withTime = (promise, ms, otherwise) => {
    let timer = null
    return Promise.race([Promise.resolve(promise).catch(() => otherwise), new Promise((resolve) => { timer = setTimeout(() => resolve(otherwise), ms) })]).finally(() => clearTimeout(timer))
}

// `saveDir`: a test double for the system's save question (main.js).
const createPageActions = ({ electron, allTabs = () => [], saveDir = '', note = () => {} }) => {
    const { clipboard, dialog, app } = electron
    const say = (win, message) => {
        note(`said ${message}`)
        if (!saveDir && !win.isDestroyed()) dialog.showMessageBox(win, { type: 'info', title: 'di.iiii', message, buttons: ['OK'] }).catch(() => {})
    }
    const saveFile = async (win, name, bytes) => {
        let file = saveDir ? path.join(saveDir, name) : ''
        if (!file) {
            const answer = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), name) })
            if (answer.canceled || !answer.filePath) return false
            file = answer.filePath
        }
        await fs.promises.writeFile(file, bytes)
        return true
    }

    // The picture's own bytes: asked for again with the page's sign-in (its
    // address), or read inside the page when only the page has it (blob:).
    const pictureOf = async (contents, params) => {
        const src = String(params.srcURL || '')
        if (src.startsWith('blob:')) {
            const frame = params.frame || contents.mainFrame
            const got = await frame.executeJavaScript(`fetch(${JSON.stringify(src)}).then((r) => r.blob()).then((b) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok({ type: b.type, data: String(f.result) }); f.onerror = no; f.readAsDataURL(b) }))`)
            const type = String((got && got.type) || '')
            const bytes = Buffer.from(String((got && got.data) || '').split(',')[1] || '', 'base64')
            return check(bytes, type, src)
        }
        if (!isWebUrl(src) && !/^data:image\//i.test(src)) throw new Error('no picture address')
        const headers = {}
        // what a page sends for a picture on another site: its address without the path
        const page = String(params.frameURL || params.pageURL || '')
        if (isWebUrl(page) && isWebUrl(src) && !(page.startsWith('https:') && src.startsWith('http:'))) headers.Referer = new URL(page).origin + '/'
        const answer = await contents.session.fetch(src, { headers })
        if (!answer.ok) throw new Error(`answer ${answer.status}`)
        if (Number(answer.headers.get('content-length')) > PICTURE_MAX) throw new Error('too large')
        return check(Buffer.from(await answer.arrayBuffer()), String(answer.headers.get('content-type') || ''), src)
    }
    const check = (bytes, type, src) => {
        const kind = type.split(';')[0].trim().toLowerCase()
        if (!bytes.length || bytes.length > PICTURE_MAX || !kind.startsWith('image/')) throw new Error('not a picture')
        return { bytes, type: kind, name: pictureName(src, kind) }
    }

    return {
        copyWords: (words) => Promise.resolve(clipboard.writeText(String(words))).catch(() => {}),
        savePicture: async (win, contents, params) => {
            try {
                const picture = await pictureOf(contents, params)
                await saveFile(win, picture.name, picture.bytes)
            } catch { say(win, 'The picture could not be saved.') }
        },
        savePdf: async (win, contents, title) => {
            try {
                const bytes = await contents.printToPDF({ printBackground: true, preferCSSPageSize: true })
                await saveFile(win, `${safeName(title, 'page')}.pdf`, bytes)
            } catch { say(win, 'The page could not be saved as PDF.') }
        },
        printers: async (contents) => (await withTime(contents.getPrintersAsync(), 1500, [])).length,
        printPaper: (win, contents) => contents.print({ printBackground: true }, (done, why) => {
            if (!done && !/cancel/i.test(String(why))) say(win, 'The page could not be printed.')
        }),
        // The open editors, in any di window: { key, title, takes }.
        works: async (self) => {
            const tabs = allTabs().filter((tab) => tab.contents !== self && !tab.contents.isDestroyed())
            const seen = await Promise.all(tabs.map((tab) => withTime(tab.contents.executeJavaScriptInIsolatedWorld(WORK_WORLD, [{ code: LOOK }]), LOOK_MS, null)))
            return tabs.map((tab, i) => ({ ...tab, place: seen[i] })).filter((tab) => tab.place && Array.isArray(tab.place.takes))
                .map((tab) => ({ key: tab.contents.id, title: tab.title, takes: tab.place.takes, place: PLACES.find((p) => p.selector === tab.place.selector), show: tab.show, contents: tab.contents }))
                .filter((work) => work.place)
        },
        // Into the editor the person chose, which then comes forward.
        putInWork: async (win, work, kind, contents, params) => {
            try {
                let given
                if (kind === 'picture') {
                    const picture = await pictureOf(contents, params)
                    given = { base64: picture.bytes.toString('base64'), type: picture.type, name: picture.name }
                } else if (kind === 'link') given = { url: String(params.linkURL), words: String(params.linkURL) }
                else given = { words: String(params.selectionText || '') }
                work.show()
                const taken = await work.contents.executeJavaScriptInIsolatedWorld(WORK_WORLD, [{ code: dropCode(work.place.selector, given) }], true)
                if (taken !== true) throw new Error('not taken')
            } catch { say(win, 'It could not be put in your work.') }
        }
    }
}

module.exports = { createPageActions, PLACES, dropCode }
