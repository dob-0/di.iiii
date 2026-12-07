'use strict'
// Draws the toolbar from the state the app sends (tabs.js view() and the
// window's mode, diWindow.js) and sends the person's clicks back. Page titles
// are text, never HTML: every node is built with textContent. The two fit
// rules are the drawing's own (final.src.html). Every list ("N more", a tab's
// menu, "Move to screen") is drawn here in the bar's style, never a system menu.

const bar = window.diBar
const $ = (id) => document.getElementById(id)
const SVG = 'http://www.w3.org/2000/svg'
// the pointer has left the revealed bar: it goes after this long
const HIDE_AFTER_MS = 600
let state = null
let editing = false
let inside = false
let hideTimer = null

const icon = (name, cls) => {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('aria-hidden', 'true')
    if (cls) svg.setAttribute('class', cls)
    const use = document.createElementNS(SVG, 'use')
    use.setAttribute('href', `#${name}`)
    svg.appendChild(use)
    return svg
}
const text = (cls, value) => {
    const span = document.createElement('span')
    span.className = cls
    span.textContent = value
    return span
}

const mode = () => (state && state.mode) || {}
const collapsed = () => Boolean(mode().show || mode().fullScreen || mode().folded)

// ---- the drawn lists ----
const menu = $('menu')
const sub = $('sub')
let menuOpen = false

const closeMenu = () => {
    if (!menuOpen) return
    menuOpen = false
    menu.hidden = true
    sub.hidden = true
    for (const list of [menu, sub]) { list.style.minWidth = ''; list.style.maxWidth = '' }
    $('scrim').hidden = true
    menu.replaceChildren()
    sub.replaceChildren()
    bar.send('overlay', false)
    if (collapsed() && !inside && !editing) scheduleHide()
}

// The toolbar's view covers the window while a list is open (see-through
// outside it, the page does not move); the list is placed once it has.
const grown = () => new Promise((resolve) => {
    if (innerHeight > 80) return resolve()
    const done = () => { removeEventListener('resize', check); clearTimeout(timer); resolve() }
    const check = () => { if (innerHeight > 80) done() }
    const timer = setTimeout(done, 600)
    addEventListener('resize', check)
})

// x, y: the top left corner wanted; the list stays inside the window.
const place = (list, x, y) => {
    list.style.maxHeight = ''
    list.style.left = '0px'
    list.style.top = '0px'
    const r = list.getBoundingClientRect()
    const left = Math.max(4, Math.min(x, innerWidth - r.width - 4))
    const top = Math.max(4, Math.min(y, innerHeight - r.height - 4))
    list.style.left = `${Math.round(left)}px`
    list.style.top = `${Math.round(top)}px`
    if (r.height > innerHeight - top - 4) list.style.maxHeight = `${Math.max(60, Math.floor(innerHeight - top - 4))}px`
}

// One row: { label, mark, lock, note, disabled, more, act }
const item = (row) => {
    const node = document.createElement('button')
    node.className = 'mi'
    node.setAttribute('role', 'menuitem')
    if (row.pick) node.classList.add('pick')
    if (row.disabled) node.setAttribute('aria-disabled', 'true')
    if (row.lock) node.appendChild(icon('i-lock', 'lk'))
    if (row.mark) node.appendChild(text('cp', row.mark))
    node.appendChild(text('t', row.label))
    if (row.note) {
        const note = text('k', row.note)
        // a short form kept where the whole note has no room (dropNotes)
        if (row.short) { note.dataset.full = row.note; note.dataset.short = row.short }
        node.appendChild(note)
    }
    if (row.more) node.appendChild(icon('i-right'))
    node.title = row.hover || row.label
    node.addEventListener('click', (event) => {
        event.stopPropagation()
        if (row.disabled) return
        row.act(node)
    })
    if (row.more) node.addEventListener('mouseenter', () => row.act(node))
    else node.addEventListener('mouseenter', () => { if (node.parentElement === menu) closeSub() })
    return node
}
const head = (words) => {
    const node = document.createElement('div')
    node.className = 'mh'
    node.textContent = words
    node.title = words
    return node
}

const openMenu = async (rows, x, y, title = '') => {
    closeMenu()
    menuOpen = true
    clearTimeout(hideTimer)
    bar.send('overlay', true)
    await grown()
    if (!menuOpen) return
    $('scrim').hidden = false
    menu.replaceChildren(...(title ? [head(title)] : []), ...rows.map(item))
    menu.hidden = false
    place(menu, x, y)
    const first = menu.querySelector('.mi:not([aria-disabled="true"])')
    if (first) first.focus()
}

const closeSub = () => {
    for (const list of [menu, sub]) { list.style.minWidth = ''; list.style.maxWidth = '' }
    sub.hidden = true
    sub.replaceChildren()
    menu.querySelectorAll('.mi.open').forEach((n) => n.classList.remove('open'))
}
// A list beside its row: right of the list, else left of it; where neither
// side has room (a narrow window) the list moves left so both fit side by
// side; only where even that does not fit, under the row.
const openSub = (from, rows, title = '') => {
    closeSub()
    from.classList.add('open')
    sub.replaceChildren(...(title ? [head(title)] : []), ...rows.map(item))
    sub.hidden = false
    const m = menu.getBoundingClientRect()
    const r = from.getBoundingClientRect()
    const w = sub.getBoundingClientRect().width
    let x = m.right
    let y = r.top - 5
    if (x + w > innerWidth - 4) x = m.left - w
    if (x < 4) {
        // half the window each: the lists drop their 220 px minimum
        const half = `${Math.floor((innerWidth - 8) / 2)}px`
        for (const list of [menu, sub]) { list.style.minWidth = '0'; list.style.maxWidth = half }
    }
    const mw = menu.getBoundingClientRect().width
    const sw = sub.getBoundingClientRect().width
    if (x < 4 && mw + sw <= innerWidth - 8) {
        const left = Math.max(4, innerWidth - 4 - sw - mw)
        menu.style.left = `${Math.round(left)}px`
        x = left + mw
        y = from.getBoundingClientRect().top - 5
    } else if (x < 4) { x = m.left + 16; y = r.bottom }
    place(sub, x, y)
    dropNotes(sub)
}

// A screen's name is what a person picks by: it never gives way. Its size
// note shrinks first and drops where the row has no room for both (review r3).
// This window's own screen keeps a short "here" instead (review r5).
const dropNotes = (list) => {
    for (const note of list.querySelectorAll('.mi.pick .k')) {
        note.hidden = false
        note.classList.remove('short')
        if (note.dataset.full) note.textContent = note.dataset.full
        if (note.scrollWidth <= note.clientWidth + 1) continue
        if (note.dataset.short) {
            note.textContent = note.dataset.short
            note.classList.add('short')
        } else note.hidden = true
    }
}

const showMore = () => {
    const button = $('more')
    const r = button.getBoundingClientRect()
    const ids = (button.dataset.ids || '').split(',').filter(Boolean).map(Number)
    const rows = ids.map((id) => state.tabs.find((tab) => tab.id === id)).filter(Boolean).map((tab) => ({
        label: tab.title,
        hover: tab.hover,
        mark: tab.copy ? 'copy' : '',
        lock: tab.locked,
        act: () => { closeMenu(); bar.send('activate', tab.id) }
    }))
    if (rows.length) openMenu(rows, r.left, r.bottom)
}

// A tab's own menu: Move to screen ▸ <the screens>; Forget camera and microphone answers.
const showTabMenu = (tab, x, y) => {
    const screens = (state && state.screens) || []
    const rows = screens.map((s) => {
        // this window's own screen: a new window there, when this is not its only tab
        const here = s.current
        return {
            label: s.name,
            pick: true,
            note: here ? `${s.size} · this screen` : s.size,
            short: here ? 'here' : '',
            disabled: here && state.tabCount < 2,
            hover: here ? `${s.name}, ${s.size}: this window's screen. The tab goes to a new window on it.` : `${s.name}, ${s.size}`,
            act: () => { closeMenu(); bar.send('moveToScreen', { id: tab.id, screen: s.id }) }
        }
    })
    openMenu([{
        label: 'Move to screen',
        more: true,
        hover: 'Move this tab, as it is, to a di window on another screen',
        act: (node) => openSub(node, rows)
    }, {
        // the only place of this item in the di window: there is no menu row
        label: 'Forget camera & mic answers',
        hover: 'Forget camera and microphone answers: each address asks again next time',
        act: () => { closeMenu(); bar.send('forgetMedia') }
    }], x, y, tab.title)
}

// ---- the bar ----
// A tab's parts, kept in place while they stay: lock, copy tag, title, close.
// A node that is swapped between a person's press and release gets no click,
// so a redraw never replaces a tab or its close button (N8696, N8716).
const part = (node, cls, wanted, make, before) => {
    let child = node.querySelector(`:scope > .${cls}`)
    if (!wanted) { if (child) child.remove(); return null }
    if (!child) {
        child = make()
        node.insertBefore(child, before === 'first' ? node.firstChild : before ? node.querySelector(`:scope > .${before}`) : null)
    }
    return child
}

const closeButton = (node) => {
    const x = document.createElement('button')
    x.className = 'x'
    x.setAttribute('aria-label', 'Close tab')
    x.title = 'Close tab'
    x.appendChild(icon('i-close'))
    // the press on × is the close's own: it does not open the tab first (which redrew the bar under the pointer)
    x.addEventListener('mousedown', (event) => event.stopPropagation())
    x.addEventListener('click', (event) => { event.stopPropagation(); if (!node.tab.locked) bar.send('closeTab', node.tab.id) })
    return x
}

const fillTab = (node, tab) => {
    node.tab = tab
    node.className = `tab${tab.active ? ' on' : ''}${tab.live ? ' live' : ''}`
    node.setAttribute('aria-selected', String(tab.active))
    node.title = tab.hover
    part(node, 'lk', tab.locked, () => icon('i-lock', 'lk'), 'first')
    part(node, 'cp', tab.copy, () => text('cp', 'copy'), 't')
    const title = part(node, 't', true, () => text('t', ''), 'x')
    if (title.textContent !== tab.title) title.textContent = tab.title
    // A locked live desk has no close on its tab.
    part(node, 'x', !tab.locked, () => closeButton(node))
    return node
}

const tabNode = (tab) => {
    const node = document.createElement('div')
    node.setAttribute('role', 'tab')
    node.dataset.id = String(tab.id)
    node.addEventListener('mousedown', (event) => { if (event.button === 0) bar.send('activate', node.tab.id) })
    node.addEventListener('auxclick', (event) => { if (event.button === 1 && !node.tab.locked) bar.send('closeTab', node.tab.id) })
    node.addEventListener('contextmenu', (event) => { event.preventDefault(); showTabMenu(node.tab, event.clientX, event.clientY) })
    return fillTab(node, tab)
}

// The strip follows the state by tab id: a tab that stays keeps its node.
const drawTabs = (strip, more) => {
    const keep = new Set(state.tabs.map((tab) => String(tab.id)))
    const have = new Map()
    // closed tabs go first, so a tab that stays is never moved past them (a moved node loses a held click too)
    for (const n of strip.querySelectorAll('.tab')) { if (keep.has(n.dataset.id)) have.set(n.dataset.id, n); else n.remove() }
    let at = strip.firstElementChild
    for (const tab of state.tabs) {
        const node = have.get(String(tab.id))
        const next = node ? fillTab(node, tab) : tabNode(tab)
        if (next !== at) strip.insertBefore(next, at && at.classList.contains('tab') ? at : more)
        else at = at.nextElementSibling
    }
}

// Rule 3: tabs that do not fit go into "N more"; the live tab and the open tab always stay.
const fitTabs = () => {
    const strip = $('tabs')
    const tabs = [...strip.querySelectorAll('.tab')]
    const more = $('more')
    const plus = $('new')
    tabs.forEach((t) => { t.hidden = false })
    more.hidden = true
    more.dataset.ids = ''
    const edge = () => strip.getBoundingClientRect().right - parseFloat(getComputedStyle(strip).paddingRight)
    const over = () => plus.getBoundingClientRect().right > edge() + 0.5
    const moved = []
    while (over()) {
        const last = tabs.filter((t) => !t.hidden && !t.classList.contains('on') && !t.classList.contains('live')).pop()
        if (!last) break
        last.hidden = true
        moved.unshift(Number(last.dataset.id))
        more.hidden = false
        more.querySelector('.n').textContent = `${moved.length} more`
    }
    more.dataset.ids = moved.join(',')
}

// The tag gives way to the address: "dev copy · your di's data", then "dev copy", then nothing.
const fitTools = () => {
    const row = $('tools')
    const address = $('u')
    const tag = $('tag')
    row.classList.remove('tight', 'bare')
    if (tag.hidden || editing) return
    const edge = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight)
    const last = [...row.children].filter((n) => !n.hidden).pop()
    const short = () => address.scrollWidth > address.clientWidth || last.getBoundingClientRect().right > edge + 0.5
    if (!short()) return
    row.classList.add('tight')
    if (!short()) return
    row.classList.add('bare')
    if (short()) row.classList.remove('bare')
}

const fit = () => {
    if (!state || $('bar').hidden) return
    fitTabs()
    fitTools()
}

const draw = () => {
    if (!state) return
    const m = mode()
    const showBar = !m.show && (!collapsed() || m.revealed)
    const b = $('bar')
    b.hidden = !showBar
    b.classList.toggle('over', showBar && collapsed())
    const fold = $('fold')
    fold.hidden = !(m.folded && !m.fullScreen && !m.show && !m.revealed)
    fold.classList.toggle('copy', Boolean(state.open && state.open.copy))
    // show mode with no di window to ask in: the one question, as small as the hint, in its place
    const ask = $('ask')
    const asking = Boolean(m.show && m.question)
    $('askt').textContent = m.question || ''
    if (ask.hidden === asking) {
        ask.hidden = !asking
        if (asking) $('askKeep').focus()
    }
    const hint = $('hint')
    hint.hidden = !(m.show && m.hint) || asking
    hint.textContent = m.hint || ''
    if (!showBar) {
        closeMenu()
        return
    }

    const strip = $('tabs')
    drawTabs(strip, $('more'))

    const open = state.open
    $('back').disabled = !(open && open.canBack)
    $('fwd').disabled = !(open && open.canForward)
    $('reload').disabled = !(open && open.canReload)
    const u = $('u')
    if (open) {
        u.querySelector('b').textContent = open.address.bright
        u.querySelector('.after').textContent = open.address.after
        u.title = open.address.whole
    }
    if (!editing) $('in').value = open ? open.url : ''
    const tag = $('tag')
    tag.hidden = editing || !(open && open.tag) || (open && open.locked)
    if (open && open.tag) {
        tag.title = open.tag.hover
        tag.querySelector('.rest').textContent = open.tag.rest
    }
    $('lockb').hidden = !(open && open.locked)
    const zm = $('zm')
    zm.hidden = !state.zoom
    zm.textContent = state.zoom || ''
    zm.title = state.zoom ? `Zoom ${state.zoom}. Click for 100 % (Ctrl+0)` : ''
    $('fsx').hidden = !m.fullScreen
    fit()
}

// ---- revealed: the pointer at the top edge brings the bar over the page ----
const scheduleHide = () => {
    clearTimeout(hideTimer)
    hideTimer = setTimeout(() => {
        if (!inside && !editing && !menuOpen && collapsed() && mode().revealed) bar.send('reveal', false)
    }, HIDE_AFTER_MS)
}
let asked = 0
const pointerIn = () => {
    clearTimeout(hideTimer)
    inside = true
    // once per 300 ms at most while the app has not answered yet
    if (collapsed() && !mode().show && !mode().revealed && Date.now() - asked > 300) {
        asked = Date.now()
        bar.send('reveal', true)
    }
}
const pointerOut = () => {
    inside = false
    if (collapsed() && mode().revealed) scheduleHide()
}
document.addEventListener('mouseover', pointerIn)
document.addEventListener('mousemove', pointerIn)
document.documentElement.addEventListener('mouseleave', pointerOut)
document.addEventListener('mouseout', (event) => { if (!event.relatedTarget) pointerOut() })

const startEdit = () => {
    // The locked live desk's address takes no focus: the desk keeps the keys.
    if (editing || !state || !state.open || state.open.locked) return
    editing = true
    $('ad').classList.add('edit')
    $('u').hidden = true
    $('tag').hidden = true
    const input = $('in')
    input.hidden = false
    input.value = state.open.url
    input.focus()
    input.select()
}
const endEdit = () => {
    if (!editing) return
    editing = false
    $('ad').classList.remove('edit')
    $('u').hidden = false
    $('in').hidden = true
    draw()
    if (collapsed() && !inside) scheduleHide()
}

$('ad').addEventListener('mousedown', (event) => {
    if (editing) return
    event.preventDefault()
    // A refused click takes no focus: the click moved the keys to the toolbar, so they go back to the desk.
    if (state && state.open && state.open.locked) bar.send('focusPage')
    else startEdit()
})
$('in').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
        const value = $('in').value
        endEdit()
        bar.send('navigate', value)
    }
})
$('in').addEventListener('blur', endEdit)
// Esc in the toolbar: the open list first, then the address edit, then full screen.
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        event.preventDefault()
        // the corner question: Esc keeps the show
        if (!$('ask').hidden) return bar.send('answer', false)
        if (menuOpen) return closeMenu()
        if (editing) { endEdit(); return bar.send('focusPage') }
        return bar.send('escape')
    }
    if (!menuOpen) return
    const live = [...(sub.hidden ? menu : sub).querySelectorAll('.mi:not([aria-disabled="true"])')]
    const at = live.indexOf(document.activeElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const next = live[(at + (event.key === 'ArrowDown' ? 1 : live.length - 1)) % live.length]
        if (next) next.focus()
    } else if (event.key === 'ArrowRight' && sub.hidden && document.activeElement && document.activeElement.classList.contains('mi')) {
        document.activeElement.click()
        const first = sub.querySelector('.mi:not([aria-disabled="true"])')
        if (first) first.focus()
    } else if (event.key === 'ArrowLeft' && !sub.hidden) {
        const opener = menu.querySelector('.mi.open')
        closeSub()
        if (opener) opener.focus()
    }
})
$('scrim').addEventListener('mousedown', closeMenu)
$('scrim').addEventListener('contextmenu', (event) => { event.preventDefault(); closeMenu() })
$('new').addEventListener('click', () => bar.send('newTab'))
$('askKeep').addEventListener('click', () => bar.send('answer', false))
$('askEnd').addEventListener('click', () => bar.send('answer', true))
$('back').addEventListener('click', () => bar.send('back'))
$('fwd').addEventListener('click', () => bar.send('forward'))
$('reload').addEventListener('click', () => bar.send('reload'))
$('lockb').addEventListener('click', () => bar.send('unlock'))
$('zm').addEventListener('click', () => bar.send('zoomReset'))
$('fsx').addEventListener('click', () => bar.send('leaveFullScreen'))
$('fold').addEventListener('click', () => bar.send('toggleBar'))
$('more').addEventListener('click', showMore)
// the page under the toolbar keeps its own right click; the bar has no system menu
document.addEventListener('contextmenu', (event) => event.preventDefault())

bar.onState((next) => {
    state = next
    if (state.focusAddress) {
        state.focusAddress = false
        draw()
        startEdit()
        return
    }
    draw()
})
addEventListener('resize', () => { if (!menuOpen) fit() })
document.fonts.ready.then(fit)
bar.send('ready')
