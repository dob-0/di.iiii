import { useEffect } from 'react'
import { evaluateNodeInputs } from '../../graph/nodeGraphRuntime.js'
import { LIGHT_ENGINE_TYPES } from './types.js'
import { setLightGraph } from './lightEngineStore.js'

// Hands the graph to the light engine: which light nodes there are and what is on their inputs now.
export default function LightEngineFeed({ nodes, context, clockEpoch = 0, projectId = '' }) {
    useEffect(() => {
        setLightGraph(nodes.filter((n) => LIGHT_ENGINE_TYPES.has(n.typeId)).map((n) => ({ id: n.id, type: n.typeId, name: n.label || '', inputs: evaluateNodeInputs(n, context) })), { epoch: clockEpoch, projectId })
    }, [nodes, context, clockEpoch, projectId])
    useEffect(() => () => setLightGraph([]), [])
    return null
}
