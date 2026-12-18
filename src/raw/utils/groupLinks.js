// Wires whose two ends stand inside DIFFERENT cards of the canvas you are on
// (a decoder inside "Universe 2" feeding a lamp inside "Main room") are real
// wires the canvas cannot draw port to port: neither end is a card here. They
// are lifted to the cards that hold them and drawn once per pair of cards, with
// how many real wires they stand for (his N10462: "so u can see the whole
// mapping"). Nothing is invented: every link is a count of document edges.
export const buildGroupLinks = (edges = [], nodes = [], cardIds = new Set()) => {
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const liftCache = new Map()
    const lift = (id) => {
        if (liftCache.has(id)) return liftCache.get(id)
        let at = byId.get(id)
        let hops = 0
        while (at && !cardIds.has(at.id) && hops < 64) { at = byId.get(at.parentId); hops++ }
        const found = at && cardIds.has(at.id) ? at.id : null
        liftCache.set(id, found)
        return found
    }
    const links = new Map()
    for (const edge of edges) {
        if (cardIds.has(edge.fromNodeId) && cardIds.has(edge.toNodeId)) continue
        const from = lift(edge.fromNodeId)
        const to = lift(edge.toNodeId)
        if (!from || !to || from === to) continue
        const key = `${from}>${to}`
        const link = links.get(key) || { id: `group-link:${key}`, fromId: from, toId: to, count: 0 }
        link.count += 1
        links.set(key, link)
    }
    return [...links.values()]
}
