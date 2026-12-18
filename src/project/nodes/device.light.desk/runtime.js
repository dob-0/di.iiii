// The sending half of Light Desk lives in LightDeskFeed (src/raw/components):
// the desk is a machine on this computer (/light), not something a graph can
// compute. What the graph CAN read back is the feed's report — the scene it
// last recalled and its status line. No feed (tests, /out) reads as empty
// string, the keeper convention.
export const computeOutput = (node, portId, { context }) => {
    if (portId !== 'scene' && portId !== 'status') return undefined
    return context?.liveOutputs?.get(`${node.id}:${portId}`) ?? ''
}
