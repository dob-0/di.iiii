// Sketch 2026-12-17: the first open notice di.bo has, as words on a wire.
export const computeOutput = (node, portId) => {
    if (portId !== 'notice') return undefined
    const first = (Array.isArray(node.values?.notices) ? node.values.notices : []).find((n) => !n.answered)
    return first ? String(first.say || '') : ''
}
