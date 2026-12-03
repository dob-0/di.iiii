import { useEffect, useState } from 'react'
import { listServerSpaces } from '../services/serverSpaces.js'
import { getProjectDocument } from '../project/services/projectsApi.js'
import { buildAssetMap } from '../project/viewport/buildAssetMap.js'
import { worldFromDocument } from './worldData.js'

const PREFERRED_SPACE_ID = 'main'

// The public room behind the front page, read once: its works, doors, pieces and words.
// Shared by the 3D walk (?world=new) and the start walk (?world=start).
export default function useRoomWorld() {
    const [state, setState] = useState({ world: null, error: false })
    useEffect(() => {
        let cancelled = false
        ;(async () => {
            const spaces = await listServerSpaces()
            const withProject = spaces.filter((space) => space.publishedProjectId)
            const home = withProject.find((space) => space.id === PREFERRED_SPACE_ID) || withProject[0]
            if (!home) throw new Error('no public room')
            const response = await getProjectDocument(home.publishedProjectId)
            const doc = response?.document || response || {}
            const world = worldFromDocument(doc, buildAssetMap(doc, home.publishedProjectId), spaces)
            if (!cancelled) setState({ world, spaces, error: false })
        })().catch(() => { if (!cancelled) setState({ world: null, spaces: [], error: true }) })
        return () => { cancelled = true }
    }, [])
    return state
}
