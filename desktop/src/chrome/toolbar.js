'use strict'
// Draws the toolbar from the state the app sends (tabs.js view()) and sends the
// person's clicks back. Page titles are text, never HTML: every node is built
// with textContent. The two fit rules are the drawing's own (final.src.html).

const bar = window.diBar
const $ = (id) => document.getElementById(id)
const SVG = 'http://www.w3.org/2000/svg'
let state = null
let editing = false

const icon = (name, cls) => {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('aria-hidden', 'true')
    if (cls) svg.setAttribute('class', cls)
    const use = document.createElementNS(SVG, 'use')
    use.setAttribute('href', `#${name}`)
    svg.appendChild(use)
    return svg
}

const tabNode = (tab) => {
    const node = document.createElement('div')
    node.className = `tab${tab.active ? ' on' : ''}${tab.live ? ' live' : ''}`
    node.setAttribute('role', 'tab')
    node.setAttribute('aria-selected', String(tab.active))
    node.dataset.id = String(tab.id)
    node.title = tab.hover
    if (tab.locked) node.appendChild(icon('i-lock', 'lk'))
    if (tab.copy) {
        const cp = document.createElement('span')
        cp.className = 'cp'
        cp.textContent = 'copy'
        node.appendChild(cp)
    }
    const t = document.createElement('span')
    t.className = 't'
    t.textContent = tab.title
    node.appendChild(t)
    // A locked live desk has no close on its tab.
    if (!tab.locked) {
        const x = document.createElement('button')
        x.className = 'x'
        x.setAttribute('aria-label', 'Close tab')
        x.title = 'Close tab'
        x.appendChild(icon('i-close'))
        x.addEventListener('click', (event) => { event.stopPropagation(); bar.send('closeTab', tab.id) })
        node.appendChild(x)
    }
    node.addEventListener('mousedown', (event) => { if (event.button === 0) bar.send('activate', tab.id) })
    node.addEventListener('auxclick', (event) => { if (event.button === 1 && !tab.locked) bar.send('closeTab', tab.id) })
    return node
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
    const short = () => address.scrollWidth > address.clientWidth || tag.getBoundingClientRect().right > edge + 0.5
    if (!short()) return
    row.classList.add('tight')
    if (!short()) return
    row.classList.add('bare')
    if (short()) row.classList.remove('bare')
}

const fit = () => {
    if (!state || state.folded) return
    fitTabs()
    fitTools()
}

const draw = () => {
    if (!state) return
    document.body.classList.toggle('folded', state.folded)
    $('bar').hidden = state.folded
    const fold = $('fold')
    fold.hidden = !state.folded
    fold.classList.toggle('copy', Boolean(state.open && state.open.copy))
    if (state.folded) return

    const strip = $('tabs')
    strip.querySelectorAll('.tab').forEach((node) => node.remove())
    const more = $('more')
    for (const tab of state.tabs) strip.insertBefore(tabNode(tab), more)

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
    tag.hidden = !(open && open.tag) || (open && open.locked)
    if (open && open.tag) {
        tag.title = open.tag.hover
        tag.querySelector('.rest').textContent = open.tag.rest
    }
    $('lockb').hidden = !(open && open.locked)
    fit()
}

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
    } else if (event.key === 'Escape') {
        endEdit()
        bar.send('focusPage')
    }
})
$('in').addEventListener('blur', endEdit)
$('new').addEventListener('click', () => bar.send('newTab'))
$('back').addEventListener('click', () => bar.send('back'))
$('fwd').addEventListener('click', () => bar.send('forward'))
$('reload').addEventListener('click', () => bar.send('reload'))
$('lockb').addEventListener('click', () => bar.send('unlock'))
$('fold').addEventListener('click', () => bar.send('toggleBar'))
$('more').addEventListener('click', () => {
    const r = $('more').getBoundingClientRect()
    const ids = ($('more').dataset.ids || '').split(',').filter(Boolean).map(Number)
    bar.send('more', { ids, x: Math.round(r.left), y: Math.round(r.bottom) })
})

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
addEventListener('resize', fit)
document.fonts.ready.then(fit)
bar.send('ready')
