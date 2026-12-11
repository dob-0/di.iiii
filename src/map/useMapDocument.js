import { useEffect, useMemo, useRef } from 'react'
import { useOpHistory } from '../project/hooks/useOpHistory.js'
import { useProjectStore } from '../project/state/projectStore.js'
import { useProjectDocumentSync } from '../project/hooks/useProjectDocumentSync.js'
import { defaultMappingSurface, generateId } from '../shared/projectSchema.js'
import { fireCue as fireCueShared } from './cueFiring.js'
import { mapChannelName, useMapOpCourier } from './mapCourier.js'

// Both map routes talk to one project document through the ordinary op layer,
// so a mapping is a normal di.iiii document with normal history — not a file
// beside the platform, the way a Resolume composition is a file beside the
// work it shows.
//
// On top of that sits a BroadcastChannel, kept in src/map/mapCourier.js — the
// 3D scene writes to a mapping too now (it fires cues), and the courier had to
// stop being private to this hook.
export { mapChannelName }

export function useMapDocument(projectId, { role = 'desk' } = {}) {
    const store = useProjectStore()
    const { state } = store
    const { applyLocalOps, receiveCourierOps, syncState } = useProjectDocumentSync({
        projectId,
        store,
        clientIdPrefix: `map-${role}-client`,
        opIdPrefix: `map-${role}-op`
    })

    const document = state.document
    const mapping = document?.mappingState

    // Undo, the same history Studio and Nodes keep (src/project/hooks/useOpHistory.js),
    // laid OVER the courier so an undo reaches the output window exactly like an edit
    // does. Firing a cue is a performance, not an edit: it goes to the courier
    // directly and never onto the history (2026-09-28 — the desk had no undo at all;
    // Ctrl/Cmd was ignored outright).
    const courier = useMapOpCourier(projectId, applyLocalOps)
    const { applyLocalOps: recorded, undo, redo, canUndo, canRedo } = useOpHistory({ projectId, document: state.document, applyLocalOps: courier })
    const { applyOps, ...api } = useMapActions(recorded, courier)

    const surfaces = useMemo(() => mapping?.surfaces || [], [mapping])
    const surfaceById = useMemo(
        () => new Map(surfaces.map((surface) => [surface.id, surface])),
        [surfaces]
    )

    return { store, document, mapping, surfaces, surfaceById, syncState, receiveCourierOps, applyOps, undo, redo, canUndo, canRedo, ...api }
}

// What the desk can DO to a mapping, over any document's op layer — the
// map desk's own (useMapDocument above) or a surface that already holds the
// project, like the Perform desk's windows (src/perform/), which must not
// open a second sync of the same project in the same page. The courier comes
// along, so the output window hears every edit at once whichever surface made it.
export function useMapApi(projectId, applyLocalOps) {
    const applyOps = useMapOpCourier(projectId, applyLocalOps)
    return useMapActions(applyOps, applyOps)
}

// The desk's actions over two appliers: `applyOps` for edits (recorded for undo on
// the desk), `perform` for firing a cue (never recorded).
export function useMapActions(applyOps, perform = applyOps) {
    const api = useMemo(() => ({
        // The generated id goes LAST and always wins. Spreading the caller's
        // patch over it meant a duplicate — which passes the whole surface it
        // is copying, `id` included — kept the ORIGINAL id, so
        // createMappingSurface saw an id that already existed and dropped the
        // op on the floor. The button did nothing at all, silently.
        // The source is written out rather than left to the normalizer's
        // empty `ref`, so what a new surface shows is a fact in the document
        // every machine reads the same way — the dim identification card, not
        // the bright alignment grid. Duplicate passes a whole surface and so
        // overrides it with the original's own source, which is correct.
        addSurface: (patch = {}) => {
            const id = generateId('srf')
            applyOps({
                type: 'createMappingSurface',
                payload: { surface: { name: '', source: { ...defaultMappingSurface.source }, ...patch, id } }
            })
            return id
        },
        updateSurface: (surfaceId, patch) => {
            if (!surfaceId || !patch) return
            applyOps({ type: 'setMappingSurface', payload: { surfaceId, patch } })
        },
        deleteSurface: (surfaceId) => {
            if (!surfaceId) return
            applyOps({ type: 'deleteMappingSurface', payload: { surfaceId } })
        },
        reorderSurfaces: (surfaceIds) => applyOps({ type: 'reorderMappingSurfaces', payload: { surfaceIds } }),
        setOutput: (patch) => applyOps({ type: 'setMappingState', payload: { patch } }),

        // A video/image surface can point at a file brought in from this
        // machine. The bytes are uploaded straight to the project (same route
        // Studio and the node editor use); this only records the manifest
        // entry, through the same op layer every other change travels
        // through, so it reaches every other desk and the output window too.
        upsertAsset: (asset) => {
            if (!asset?.id) return
            applyOps({ type: 'upsertAsset', payload: { asset } })
        },

        addCue: (patch = {}) => {
            const id = generateId('cue')
            applyOps({ type: 'createMappingCue', payload: { cue: { ...patch, id } } })
            return id
        },
        updateCue: (cueId, patch) => {
            if (!cueId || !patch) return
            applyOps({ type: 'setMappingCue', payload: { cueId, patch } })
        },
        deleteCue: (cueId) => {
            if (!cueId) return
            applyOps({ type: 'deleteMappingCue', payload: { cueId } })
        },
        reorderCues: (cueIds) => applyOps({ type: 'reorderMappingCues', payload: { cueIds } }),

        // The visuals bank (src/map/wallScreens.js). Adding, renaming and
        // removing a visual are edits, recorded for undo. PLAYING one is a
        // performance, like firing a cue: it goes straight to the wall and
        // never onto the history, so Ctrl+Z after a show undoes the last edit
        // instead of walking back through every visual that was played.
        addVisual: (patch = {}) => {
            const id = generateId('vis')
            applyOps({ type: 'createMappingVisual', payload: { visual: { name: '', source: { kind: 'test', ref: 'card' }, ...patch, id } } })
            return id
        },
        updateVisual: (visualId, patch) => {
            if (!visualId || !patch) return
            applyOps({ type: 'setMappingVisual', payload: { visualId, patch } })
        },
        deleteVisual: (visualId) => {
            if (!visualId) return
            applyOps({ type: 'deleteMappingVisual', payload: { visualId } })
        },
        reorderVisuals: (visualIds) => applyOps({ type: 'reorderMappingVisuals', payload: { visualIds } }),
        play: (visualId) => perform({ type: 'setMappingState', payload: { patch: { playing: visualId || '' } } }),
        // A clip's thumbnail is captured by the desk on its own (MapDeskDock
        // Preview), not made by a person: like playing, it never goes onto the
        // undo history, so Ctrl+Z never takes a picture off a tile.
        setVisualThumb: (visualId, thumb) => {
            if (!visualId) return
            perform({ type: 'setMappingVisual', payload: { visualId, patch: { thumb: thumb || '' } } })
        },
        // The settings a clip announced about itself (visualParams.js). Like
        // the thumbnail, the clip said it, not a person: no undo step.
        setVisualParamSpec: (visualId, paramSpec) => {
            if (!visualId) return
            perform({ type: 'setMappingVisual', payload: { visualId, patch: { paramSpec: Array.isArray(paramSpec) ? paramSpec : [] } } })
        },

        // Firing a cue is ONE op batch, and the batch is built in
        // src/map/cueFiring.js — the same call the 3D scene's cue strip makes.
        // Nothing downstream of that function can tell which tool pressed the
        // key, which is the whole point of letting two tools press it.
        fireCue: (cue) => fireCueShared(cue, perform)
    }), [applyOps, perform])

    return useMemo(() => ({ applyOps, ...api }), [applyOps, api])
}

// The output window's side of the courier's channel: apply an edit the moment
// it is heard rather than waiting for the server to hand the same op back. (The
// courier's lane arrives on the project's own event stream, and takes the same
// door: useProjectDocumentSync.js receiveCourierOps.)
export function useMapChannelListener(projectId, receiveCourierOps) {
    const receiveRef = useRef(receiveCourierOps)
    useEffect(() => { receiveRef.current = receiveCourierOps })
    useEffect(() => {
        if (!projectId || typeof BroadcastChannel === 'undefined') return undefined
        const channel = new BroadcastChannel(mapChannelName(projectId))
        channel.onmessage = (event) => {
            const ops = event?.data?.kind === 'ops' ? event.data.ops : null
            if (Array.isArray(ops) && ops.length) receiveRef.current?.(ops)
        }
        return () => channel.close()
    }, [projectId])
}
