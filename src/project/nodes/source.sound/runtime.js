// The listening half of Sound lives in SoundFeed (src/raw/components): the
// engine is a machine on this computer, heard over its stream, not something
// a graph can compute. The graph reads the feed's report. No feed (tests,
// /out, a preview card) reads as null, so nothing downstream moves.
const PORTS = new Set(['bass', 'look', 'drops', 'bpm', 'sound', 'status'])

export const computeOutput = (node, portId, { context }) => {
    if (!PORTS.has(portId)) return undefined
    return context?.liveOutputs?.get(`${node.id}:${portId}`) ?? null
}
