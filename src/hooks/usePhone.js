import { useSyncExternalStore } from 'react'

// A phone held upright: the width where Studio already turns into its phone self (MUI's `sm`, StudioEditor.jsx), so no
// width exists where half of a page is a phone and half is not. Tablets, desktops and a phone on its side keep theirs.
export const PHONE_QUERY = '(max-width: 599.95px)'
// A phone on its side: wide enough for the page as it is, too low for a column of buttons.
export const LOW_QUERY = '(max-height: 440px)'

const ask = (query) => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null)

// A page inside a page (a card's picture, a window in someone's room) is narrow, and it is not a phone.
const framed = () => { try { return window.self !== window.top } catch { return true } }

const watch = (query) => [
    (changed) => {
        const asked = ask(query)
        asked?.addEventListener?.('change', changed)
        return () => asked?.removeEventListener?.('change', changed)
    },
    () => Boolean(ask(query)?.matches) && !framed(),
    () => false
]
const phone = watch(PHONE_QUERY)
const low = watch(LOW_QUERY)

export default function usePhone() {
    return useSyncExternalStore(...phone)
}

export const useLowScreen = () => useSyncExternalStore(...low)
