import { isTypingTarget } from '../components/walkKeyboard.js'

// Words on a di page can be chosen and copied (owner 2026-12-25: "i can't
// select and copy"). base.css had selection off on every page since June,
// because a drag on the graph, a window header or the 3D view also chose the
// words around it. The CSS now lets words be chosen with a mouse; this file
// keeps the June fix: a press that starts a drag, a press on a control and a
// press on empty space choose nothing.
const CONTROLS = 'button, select, summary, canvas, svg, video, [draggable="true"], [role="button"], [role="tab"], [role="slider"], [role="switch"], [role="menuitem"], [role="option"]'
const DRAG_CURSOR = /grab|move|resize|scroll|crosshair|none/
const elementOf = (node) => (node && node.nodeType === 3 ? node.parentElement : node)

// A surface that takes pointer drags says so to touch screens: touch-action is
// none (or one direction only) on it. The same sign holds for the mouse.
const isDragSurface = (element, styleOf) => {
    for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
        const touch = styleOf(node).touchAction
        if (touch === 'none' || /^pan-[a-z]+$/.test(touch || '')) return true
    }
    return false
}
const hasOwnWords = (element) => Array.from(element.childNodes || []).some((node) => node.nodeType === 3 && node.textContent.trim())

// What a press on this element may do: 'words' (choose), 'none' or 'drag'
// (nothing; words chosen before are let go).
export const pressMeaning = (target, { pointerType = 'mouse', styleOf = (node) => getComputedStyle(node) } = {}) => {
    const element = elementOf(target)
    if (!element || element.nodeType !== 1) return 'words'
    if (isTypingTarget(element)) return 'words'
    if (pointerType === 'touch') return 'none'
    if (element.closest('canvas') || DRAG_CURSOR.test(styleOf(element).cursor || '') || isDragSurface(element, styleOf)) return 'drag'
    if (element.closest(CONTROLS)) return 'none'
    return hasOwnWords(element) ? 'words' : 'none'
}

// A press on an element's own scrollbar scrolls; it picks nothing.
const onScrollbar = (event) => {
    const node = event.target
    if (!node?.getBoundingClientRect || !node.clientWidth) return false
    if (node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight) return false
    const box = node.getBoundingClientRect()
    return event.clientX > box.left + node.clientLeft + node.clientWidth || event.clientY > box.top + node.clientTop + node.clientHeight
}

const chosenWords = (view) => {
    const chosen = view.getSelection?.()
    return chosen && !chosen.isCollapsed && String(chosen).trim() ? chosen : null
}

export function installTextSelection(view = window, options = {}) {
    const doc = view.document
    let press = null
    const onDown = (event) => {
        press = pressMeaning(event.target, { ...options, pointerType: event.pointerType || 'mouse' })
        // A press on a surface or a control (a row of a list, a button) may leave
        // the old words chosen: the next Ctrl+C would copy them, not the object
        // just picked. A finger chooses and lets go by the browser's own rules.
        if (press !== 'words' && event.button === 0 && event.pointerType !== 'touch' && !event.shiftKey && !onScrollbar(event) && !isTypingTarget(doc.activeElement)) chosenWords(view)?.removeAllRanges()
    }
    // the choice by keys (Ctrl+A) comes with no press
    const onKey = (event) => {
        press = null
        // Words are chosen: Ctrl+C copies them. The editors' own Ctrl+C (copy
        // the object) is for when none are.
        const copies = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && String(event.key).toLowerCase() === 'c'
        if (copies && !isTypingTarget(event.target) && chosenWords(view)) event.stopImmediatePropagation()
    }
    const onSelectStart = (event) => {
        if (press && press !== 'words' && !isTypingTarget(elementOf(event.target))) event.preventDefault()
    }
    view.addEventListener('pointerdown', onDown, true)
    view.addEventListener('keydown', onKey, true)
    doc.addEventListener('selectstart', onSelectStart, true)
    return () => {
        view.removeEventListener('pointerdown', onDown, true)
        view.removeEventListener('keydown', onKey, true)
        doc.removeEventListener('selectstart', onSelectStart, true)
    }
}
