// A light or DMX wire carries only WHERE the light comes from; the values are cooked in lightEngineStore.js.
export const computeOutput = (node, portId) => (portId === 'light' || portId === 'dmx' ? { kind: 'light-ref', node: node.id } : undefined)
