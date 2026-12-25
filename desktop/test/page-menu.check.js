'use strict'
// The right-click lists as data (pageMenu.js), against the approved picture (2026-12-25).
const test = require('node:test')
const assert = require('node:assert/strict')
const { rowsFor, printRows, keyNote, pictureName, safeName, LATER } = require('../src/pageMenu')
const { keyAction, showAllows, createTabs } = require('../src/tabs')

const SCREENS = [{ id: 1, name: 'left', size: '1920 x 1080', current: true }, { id: 2, name: 'right', size: '1280 x 720', current: false }]
const FLAGS = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }
const ctx = (more = {}) => ({ isMac: false, canBack: true, locked: false, url: 'https://a.test/', screens: SCREENS, works: [], ...more })
const drawn = (rows) => rows.map((r) => `${r.line ? '— ' : ''}${r.label}${r.rows ? ' >' : ''}${r.note && !r.rows ? ` [${r.note}]` : ''}${r.disabled ? ' off' : ''}`)
const RAW = { key: 7, title: 'Hall', takes: ['picture', 'link', 'words'] }
const MAP = { key: 8, title: 'Map', takes: ['picture'] }

const { createPageActions, PLACES } = require('../src/pageActions')

test('the six lists say what the approved picture says', () => {
    assert.deepEqual(drawn(rowsFor({ mediaType: 'image', srcURL: 'https://a.test/p.png', hasImageContents: true }, ctx({ works: [RAW] }))),
        ['Copy picture', 'Save picture…', 'Open it on its own', 'Copy its address', '— Put it in my work'])
    assert.deepEqual(drawn(rowsFor({ linkURL: 'https://b.test/' }, ctx({ works: [RAW] }))),
        ['Open in a new tab', 'Open on another screen >', 'Copy link', 'Open in my other browser', '— Put it in my work'])
    assert.deepEqual(drawn(rowsFor({ selectionText: 'some words' }, ctx({ works: [RAW] }))),
        ['Copy [Ctrl+C]', 'Search the web', '— Put them in my work'])
    assert.deepEqual(drawn(rowsFor({ isEditable: true, editFlags: FLAGS }, ctx())),
        ['Cut [Ctrl+X]', 'Copy [Ctrl+C]', 'Paste [Ctrl+V]', 'Paste words only [Ctrl+Shift+V]', 'Choose all [Ctrl+A]'])
    assert.deepEqual(drawn(rowsFor({}, ctx())),
        ['Back [Alt+Left]', 'Reload [Ctrl+R]', '— Find on this page… [Ctrl+F]', 'Print or save as PDF… [Ctrl+P]', 'Copy this address', 'Open in my other browser'])
})

test('two things under one click: both groups, a line between', () => {
    const rows = drawn(rowsFor({ linkURL: 'https://b.test/', mediaType: 'image', srcURL: 'https://a.test/p.png', hasImageContents: true, selectionText: 'x' }, ctx({ works: [RAW] })))
    assert.equal(rows[0], 'Copy picture')
    assert.ok(rows.includes('— Open in a new tab') && rows.includes('— Copy [Ctrl+C]'))
})

test('typing: the right spellings first (four at most); only what can be done is on', () => {
    const rows = rowsFor({ isEditable: true, misspelledWord: 'helo', dictionarySuggestions: ['hello', 'help', 'held', 'hero', 'halo'], editFlags: { canPaste: true }, selectionText: 'helo' }, ctx())
    assert.deepEqual(drawn(rows), ['hello', 'help', 'held', 'hero', '— Cut [Ctrl+X] off', 'Copy [Ctrl+C] off', 'Paste [Ctrl+V]', 'Paste words only [Ctrl+Shift+V]', 'Choose all [Ctrl+A]'])
})

test('Put it in my work: said when no project is open, straight in when one is, a list when more', () => {
    const picture = { mediaType: 'image', srcURL: 'https://a.test/p.png', hasImageContents: true }
    const last = (works, params = picture) => rowsFor(params, ctx({ works })).at(-1)
    assert.deepEqual([last([]).disabled, last([]).note], [true, LATER])
    assert.deepEqual([last([RAW]).id, last([RAW]).arg, last([RAW]).rows], ['workPicture', 7, undefined])
    assert.deepEqual(last([RAW, MAP]).rows.map((r) => [r.id, r.arg, r.label]), [['workPicture', 7, 'Hall'], ['workPicture', 8, 'Map']])
    // words and links go on the canvas only
    assert.equal(last([MAP], { selectionText: 'w' }).disabled, true)
    assert.equal(last([RAW, MAP], { linkURL: 'https://b.test/' }).arg, 7)
})

test('what can not be done is off, never a line that does nothing', () => {
    const by = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]))
    const inside = by(rowsFor({ mediaType: 'image', srcURL: 'data:image/png;base64,AA', hasImageContents: true }, ctx()))
    assert.equal(inside.savePicture.disabled, false)
    assert.ok(inside.openPicture.disabled && inside.copyPictureAddress.disabled, 'a picture made in the page has no address')
    assert.ok(by(rowsFor({ mediaType: 'image', srcURL: 'https://a.test/broken.png', hasImageContents: false }, ctx())).copyPicture.disabled)
    const mail = by(rowsFor({ linkURL: 'mailto:a@b.test' }, ctx()))
    assert.ok(mail.openLink.disabled && mail.linkOnScreen.disabled && !mail.copyLink.disabled && !mail.linkOutside.disabled)
    const bad = by(rowsFor({ linkURL: 'javascript:alert(1)' }, ctx({ works: [RAW] })))
    assert.ok(bad.openLink.disabled && bad.linkOnScreen.disabled && bad.linkOutside.disabled && bad.workLink.disabled)
    assert.ok(by(rowsFor({ linkURL: 'https://b.test/' }, ctx({ screens: [SCREENS[0]] }))).linkOnScreen.disabled, 'one screen')
    assert.ok(by(rowsFor({}, ctx({ canBack: false }))).back.disabled)
    assert.ok(printRows(0)[1].disabled && !printRows(1)[1].disabled)
})

test('a locked live desk: its page is not moved, searched or printed; words may be copied', () => {
    const rows = Object.fromEntries(rowsFor({}, ctx({ locked: true })).map((r) => [r.id, Boolean(r.disabled)]))
    assert.deepEqual(rows, { back: true, reload: true, find: true, print: true, copyAddress: false, pageOutside: false })
    const m = createTabs({ mainOrigin: 'https://a.test', homeUrl: 'https://a.test/' })
    const desk = m.open('https://a.test/light/')
    for (const action of ['find', 'print', 'reload']) assert.equal(m.allows(action, desk), false, action)
})

test('a show window gets none of it', () => {
    for (const action of ['find', 'print', 'reopenTab', 'reloadTab', 'twice', 'closeOthers', 'showFull', 'pick']) assert.equal(showAllows(action), false, action)
})

test('keys: Ctrl+Shift+T opens the closed tab again; the notes are each system\'s own', () => {
    const press = (input) => keyAction({ type: 'keyDown', alt: false, shift: false, control: false, meta: false, ...input })
    assert.equal(press({ key: 'T', control: true, shift: true }), 'reopenTab')
    assert.equal(press({ key: 't', control: true }), 'newTab')
    assert.equal(keyNote('Ctrl+Shift+V', true), '⌘⇧V')
    assert.equal(keyNote('Alt+Left', true), '⌥←')
    assert.equal(keyNote('Ctrl+Shift+V', false), 'Ctrl+Shift+V')
})

test('a picture\'s file name: its own, with the ending of what it is, never a path', () => {
    assert.equal(pictureName('https://a.test/x/cat.png?w=2', 'image/png'), 'cat.png')
    assert.equal(pictureName('https://a.test/cat.jpeg', 'image/jpeg'), 'cat.jpeg')
    assert.equal(pictureName('https://a.test/cat.jpg', 'image/webp'), 'cat.webp')
    assert.equal(pictureName('https://a.test/photo.of.me', 'image/jpeg'), 'photo.of.me.jpg')
    assert.equal(pictureName('data:image/png;base64,AA', 'image/png'), 'picture.png')
    assert.equal(pictureName('https://a.test/..%2F..%2Fetc%2Fpasswd', 'image/png'), 'etc passwd.png')
    assert.equal(pictureName('https://a.test/%E0%A4%A', 'image/png'), 'picture.png')
    assert.equal(safeName('a/b:c', 'page'), 'a b c')
    assert.equal(safeName('...', 'page'), 'page')
})

test('put in my work: a tab that shows another site by now gets nothing', async () => {
    let open = true
    const got = []
    const contents = (name) => ({ id: name, getURL: () => 'https://a.test/hall', isDestroyed: () => false, executeJavaScriptInIsolatedWorld: async (world, [{ code }]) => { got.push([name, code.includes('dragenter')]); return code.includes('dragenter') ? true : PLACES[0] } })
    const hall = contents('hall')
    const said = []
    const actions = createPageActions({ electron: { clipboard: {}, dialog: {}, app: {} }, saveDir: '/unused', note: (line) => said.push(line), allTabs: () => (open ? [{ contents: hall, title: 'Hall', show: () => {} }] : []) })
    const [work] = await actions.works(null)
    await actions.putInWork(null, work, 'words', null, { selectionText: 'one' })
    assert.equal(got.filter(([, drop]) => drop).length, 1)
    open = false
    await actions.putInWork(null, work, 'words', null, { selectionText: 'two' })
    assert.equal(got.filter(([, drop]) => drop).length, 1, 'no second drop')
    assert.equal(said.length, 1)
})

test('a picture or a link inside a field with rich text goes to the open work too', () => {
    const rows = rowsFor({ isEditable: true, editFlags: {}, linkURL: 'https://a.test/x' }, { works: [{ key: 1, title: 'Hall', takes: ['picture', 'link', 'words'] }] })
    assert.equal(rows.find((r) => r.id === 'workLink').disabled, undefined)
})
