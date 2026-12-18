// Which card is ON AIR on the desk right now (his N10723, show night 12-18): a look card carries the
// look's id in values.lookId; the desk's on-air look id comes from the read-only desk overview
// (/api/light-mirror/desk, already polled for the Light Desk card: no new desk read). Pure, so tested.
export const onAirLookIdOf = (desk) => (desk?.ok && !desk?.summary?.blackout ? String(desk?.onair?.lookId || '') : '')

export const isOnAirCard = (node, onAirLookId) => Boolean(onAirLookId && node?.values?.lookId && String(node.values.lookId) === onAirLookId)

// The name to print on the Light Desk card: the look card's title for that id, else the id itself.
export const onAirNameOf = (onAirLookId, nodes) => {
    if (!onAirLookId) return ''
    const card = (Array.isArray(nodes) ? nodes : []).find((n) => isOnAirCard(n, onAirLookId))
    return String(card?.label || onAirLookId)
}

export const deskOnAirLine = (desk, nodes) => {
    if (!desk?.ok) return ''
    if (desk?.summary?.blackout) return 'BLACKOUT'
    const name = onAirNameOf(onAirLookIdOf(desk), nodes)
    return name ? `ON AIR · ${name}` : ''
}
