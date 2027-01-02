import { useEffect, useSyncExternalStore } from 'react'

// The floating account button (AccountButton.jsx) has no corner of its own on a phone. It hands its "open" over here and
// the phone's bar (PhoneBar.jsx) shows it as "Account" behind More. One button at a time: the last one on the page.
let door = null
const listeners = new Set()
const set = (next) => { door = next; listeners.forEach((tell) => tell()) }
const subscribe = (tell) => { listeners.add(tell); return () => listeners.delete(tell) }

/** `open` must keep its identity between renders (useCallback). Nothing is offered for a button that stands in a bar. */
export function useOfferAccount(open, offered = true) {
    useEffect(() => {
        if (!offered) return undefined
        set(open)
        return () => { if (door === open) set(null) }
    }, [open, offered])
}

export const useAccountDoor = () => useSyncExternalStore(subscribe, () => door, () => null)
