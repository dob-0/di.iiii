/* global __APP_VERSION__ */
// What stands on the phone's bar (PhoneBar.jsx) when a page says nothing of its own, and what waits behind More.
// The places are the top bar's own list (SurfaceBar.jsx), handed in, so a place is never named twice.

export const ADD_SPACE_HASH = '#new'
export const MORE_HASH = '#more'
export const WIFI_HASH = '#join'
export const JOIN_MACHINE_HASH = '#machine'

const IN_APP = ['spaces', 'studio', 'create', 'raw', 'tools', 'wiki']
const place = ({ key, label, href, clientSide }) => ({ key, label, href, inApp: Boolean(clientSide) || IN_APP.includes(key) })

/** A new space, from any page: the Spaces page opens its "Space name" line by itself (SpaceHub.jsx). `makesSpace`: only
 *  for a person who may make one (PhoneBar.jsx asks). */
export const addSpace = { key: 'add', label: '+', name: 'New space', href: `/spaces${ADD_SPACE_HASH}`, strong: true, inApp: true, makesSpace: true }

// Only on a machine of your own: its wifi, joining another di.iiii, its settings and the tour (LocalHome.jsx's doors).
const ownMachine = [
    { key: 'wifi', label: 'Wifi', href: `/${WIFI_HASH}` },
    { key: 'join', label: 'Join', href: `/${JOIN_MACHINE_HASH}` },
    { key: 'admin', label: 'Admin', href: '/admin', inApp: true },
    { key: 'tour', label: 'What is di.iiii?', href: '/?tour=1' }
]

/**
 * `own` is the page's word: `items` stand in for Tools and +, `more` comes first behind More. A page that makes
 * something itself (a space, a project) hands over its `add`; null where there is nothing this person may make. A tool
 * whose own three parts fill the bar (Studio) says `full`: Spaces is then the first place behind More.
 */
export function phoneParts({ destinations, own = null, isLocalInstall = false }) {
    const places = destinations.map(place)
    const spaces = own?.full ? [] : places.filter((item) => item.key === 'spaces')
    const items = [...spaces, ...(own?.items || [...places.filter((item) => item.key === 'tools'), own?.add === undefined ? addSpace : own.add])].filter(Boolean)
    const taken = new Set(items.map((item) => item.key))
    const more = [...(own?.more || []), ...places, ...(isLocalInstall ? ownMachine : [])].filter((item) => item && !taken.has(item.key) && taken.add(item.key))
    return { items, more }
}

/** Which di.iiii this is, for the last line behind More. */
export const phoneFacts = () => `di.iiii v${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''} · ${typeof window === 'undefined' ? '' : window.location.host}`
