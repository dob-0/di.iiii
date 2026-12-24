// What MIDI gives a wire, from the live values the feeds put there (MidiFeeds.jsx). Nothing heard: 0, and a
// MIDI Control reads "At start".
const live = (context, node, port) => context?.liveOutputs?.get(`${node.id}:${port}`)
export const computeMidiIn = (node, portId, { context }) => live(context, node, portId) ?? 0
export const computeMidiControl = (node, portId, { context }) => {
    if (portId === 'value') return live(context, node, 'value') ?? Number(node.values?.start ?? 0)
    if (portId === 'on') return live(context, node, 'on') ?? false
    return portId === 'count' ? live(context, node, 'count') ?? 0 : undefined
}
