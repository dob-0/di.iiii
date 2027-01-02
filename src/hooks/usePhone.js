import { useSyncExternalStore } from 'react'

// A phone held upright: the width where Studio already turns into its phone self (MUI's `sm`, StudioEditor.jsx), so no
// width exists where half of a page is a phone and half is not. Tablets, desktops and a phone on its side keep theirs.
export const PHONE_QUERY = '(max-width: 599.95px)'

const query = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null)

// A page inside a page (a card's picture, a window in someone's room) is narrow, and it is not a phone.
const framed = () => { try { return window.self !== window.top } catch { return true } }

const subscribe = (changed) => {
    const asked = query()
    asked?.addEventListener?.('change', changed)
    return () => asked?.removeEventListener?.('change', changed)
}
const read = () => Boolean(query()?.matches) && !framed()

export default function usePhone() {
    return useSyncExternalStore(subscribe, read, () => false)
}
