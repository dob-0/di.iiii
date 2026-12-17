import './styles/raw.css'
import { useEffect } from 'react'
import RawEditor from './components/RawEditor.jsx'
import SurfaceBar from '../components/SurfaceBar.jsx'
import useLocalInstall from '../hooks/useLocalInstall.js'
import { isEmbedRequest } from '../utils/previewMode.js'
import { hasServerApi } from '../services/apiClient.js'
import { listSpaceContents } from '../project/services/projectsApi.js'
import { readLastProjectOf } from '../components/lastProject.js'
import { buildRawProjectPath } from './utils/rawRouting.js'
import { pickLatestProjectId } from './utils/brickCards.js'
import { appNavigate } from '../utils/appNavigate.js'

export default function BlankNodeWorkspaceApp({ spaceId = 'main', scratch = false }) {
    const resolvedSpaceId = spaceId || 'main'
    const localInstall = useLocalInstall()
    const isEmbed = isEmbedRequest()

    // Top-bar Nodes door: unless scratch was requested explicitly (?scratch=1),
    // jump straight to the space's most recent project when one exists instead
    // of stranding the user on an unsaved blank scratch canvas.
    useEffect(() => {
        if (scratch || isEmbed || !hasServerApi || typeof window === 'undefined') return undefined
        const params = new URLSearchParams(window.location.search)
        if (params.get('scratch') === '1') return undefined
        let alive = true
        const remembered = readLastProjectOf(resolvedSpaceId)
        Promise.resolve()
            .then(() => listSpaceContents(resolvedSpaceId))
            .then((projects) => {
                if (!alive || !Array.isArray(projects) || !projects.length) return
                const target = (remembered && projects.some((p) => p?.id === remembered))
                    ? remembered
                    : pickLatestProjectId(projects)
                if (target) appNavigate(buildRawProjectPath(target, resolvedSpaceId), { replace: true })
            })
            .catch(() => {})
        return () => { alive = false }
    }, [scratch, isEmbed, resolvedSpaceId])

    // The space-scoped node editor next door carries a full menu; this one had a
    // wordmark and nothing else, so every other surface was two Back presses away.
    return (
        <>
        <SurfaceBar here="raw" float space={resolvedSpaceId} isLocalInstall={localInstall.isLocal} hidden={isEmbed} />
        <RawEditor
            projectId={null}
            spaceId={resolvedSpaceId}
            localStorageKey={`dii.localNodeWorkspace.${resolvedSpaceId}`}
            seedOnFirstVisit
        />
        </>
    )
}
