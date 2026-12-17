import { createContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { createMediaRack } from './mediaRack.js'
import { getMeshRenderer } from './meshRenderer.js'

// ONE COPY OF EACH SOURCE FOR THE WHOLE DESK (2026-12-04).
//
// Each MapStage keeps a media rack (mediaRack.js): one copy of every video,
// picture and clip page its slices draw. The desk shows the same clip in two
// stages at once — Output and Preview, and the Mapping window — so every clip
// page ran twice, each copy rendering and handing over every frame. Once
// Chrome stopped throttling those pages (mapSurface.css, .map-relay-rack) that
// doubled work kept Chrome's GPU thread at 96%. Under this host every stage
// shares one rack: one page per clip, uploaded once per frame however many
// monitors show it. A stage outside it (the wall, /out) keeps its own.
export const SharedRackContext = createContext(null)

export default function MapRackHost({ children }) {
    // 30 frames a second of a live picture are smooth in the desk's monitors;
    // the wall (its own rack, MapStage.jsx) takes every one.
    const rack = useMemo(() => createMediaRack({ onDispose: (key) => getMeshRenderer()?.forget(key), ndiFps: 30 }), [])
    useEffect(() => () => rack.destroy(), [rack])
    const hostRef = useRef(null)
    useLayoutEffect(() => { rack.setContainer(hostRef.current) }, [rack])
    return (
        <SharedRackContext.Provider value={rack}>
            {children}
            <div className="map-relay-rack map-relay-rack-shared" ref={hostRef} aria-hidden="true" />
        </SharedRackContext.Provider>
    )
}
