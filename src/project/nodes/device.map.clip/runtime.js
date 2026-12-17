// The playing half of Clip lives in ClipFeed (src/raw/components), which
// writes the mapping desk's document. The graph reads back the clip the desk
// is playing now (from the document itself, so every window agrees) and the
// feed's status line. No feed (tests, /out) reads status as empty string.
export const computeOutput = (node, portId, { context }) => {
    if (portId === 'clip') {
        const ms = context?.mappingState
        const playing = ms?.playing
        if (!playing) return ''
        const visual = Array.isArray(ms?.visuals) ? ms.visuals.find((v) => v?.id === playing) : null
        return visual?.name || playing
    }
    if (portId === 'status') return context?.liveOutputs?.get(`${node.id}:status`) ?? ''
    return undefined
}
