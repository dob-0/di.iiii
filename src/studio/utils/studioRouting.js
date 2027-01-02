import { createBasePathHelpers, joinPath } from '../../project/routing/laneBasePath.js'
import { buildPerformPath } from '../../perform/performRouting.js'

export const STUDIO_PAGE_SPACES = 'spaces'
export const STUDIO_PAGE_HUB = 'hub'
export const STUDIO_PAGE_PROJECT = 'project'

// The authoring surface for a CODE space. Studio's editor opens a project
// document, and a code space has none — its scene is React, and the thing that
// authors it is the piece's own panel. So `/<space>/studio/director` is a
// Studio page that mounts that panel instead of the document editor.
//
// Under `/studio` deliberately, not beside the piece: it inherits the same
// ProtectedSurface gate every other Studio route has, which is the correct one
// for an authoring tool. The piece's own `?director` route stays as it is, for
// judging timing on the headset the work actually runs on.
export const STUDIO_PAGE_DIRECTOR = 'director'
// What visitors ordered on a space's pages: `/<space>/studio/orders` (components/SpaceOrders.jsx).
export const STUDIO_PAGE_ORDERS = 'orders'
export const STUDIO_RESERVED_SEGMENT = 'studio'
export const DEFAULT_STUDIO_SPACE_ID = 'main'

// The layered addresses, added 2026-08-21.
//
// A space's projects belong to the SPACE, not to whichever tool you happen to be
// holding — and the list of your spaces belongs to the root. Filing either under a
// tool's name is what made "back to projects" land on /{space}/raw/projects, a
// space's own list wearing the node editor's address.
//
// These are CANONICAL, not aliases: they stay in the bar rather than healing to the
// tool-named form, because the address is the part that was wrong. Every existing
// shape — /{space}/studio, /{space}/raw/projects, /studio — keeps working forever.
export const SPACES_SEGMENT = 'spaces'
export const PROJECTS_SEGMENT = 'projects'

// Friendly short entry for the communal jam. `/open_jam` is a QR-/flyer-sized
// alias for the full `/open/studio/projects/open-jam` path; it resolves to the
// same editor state without a redirect, so the short URL stays in the bar.
// Kept in sync with the server's OPEN_SPACE_ID ('open') + OPEN_JAM_PROJECT_ID.
export const OPEN_JAM_ALIAS_SEGMENT = 'open_jam'
export const OPEN_JAM_SPACE_ID = 'open'
export const OPEN_JAM_PROJECT_ID = 'open-jam'

const { getBasePrefix, stripBasePath } = createBasePathHelpers(import.meta.env.BASE_URL || '/')

export const buildStudioSpacesPath = () => {
    const prefix = getBasePrefix()
    return joinPath(prefix, STUDIO_RESERVED_SEGMENT)
}

// The address of a space's contents. Prefer this over buildStudioHubPath for any
// control whose label says "Projects" — it names the level it goes to, and since
// 2026-09-10 it is a page a visitor can actually open (src/pages/SpaceContentsPage.jsx).
// Kept here, under the name every call site already imports; the parser for it
// lives in spaceRouting.js with the rest of the app's own addresses.
export const buildSpaceProjectsPath = (spaceId) => {
    const prefix = getBasePrefix()
    if (!spaceId) return joinPath(prefix, SPACES_SEGMENT)
    return joinPath(prefix, spaceId, PROJECTS_SEGMENT)
}

// The address of your spaces. buildStudioSpacesPath ('/studio') stays as the
// legacy form and keeps working.
export const buildSpacesPath = () => joinPath(getBasePrefix(), SPACES_SEGMENT)

export const buildStudioHubPath = (spaceId = null) => {
    const prefix = getBasePrefix()
    if (!spaceId) {
        // spaceId is falsy in this branch, so `spaceId || DEFAULT_STUDIO_SPACE_ID`
        // always resolves to DEFAULT_STUDIO_SPACE_ID — preserved as-is from the
        // pre-extraction code rather than "fixed" here (out of scope for this pass).
        return joinPath(prefix, spaceId || DEFAULT_STUDIO_SPACE_ID, STUDIO_RESERVED_SEGMENT)
    }
    return joinPath(prefix, spaceId, STUDIO_RESERVED_SEGMENT)
}

export const buildStudioDirectorPath = (spaceId) =>
    joinPath(getBasePrefix(), spaceId, STUDIO_RESERVED_SEGMENT, STUDIO_PAGE_DIRECTOR)

export const buildStudioOrdersPath = (spaceId) =>
    joinPath(getBasePrefix(), spaceId, STUDIO_RESERVED_SEGMENT, STUDIO_PAGE_ORDERS)

export const buildStudioProjectPath = (projectId, spaceId = null) => {
    const prefix = getBasePrefix()
    if (!spaceId) {
        return joinPath(prefix, STUDIO_RESERVED_SEGMENT, 'projects', projectId)
    }
    return joinPath(prefix, spaceId, STUDIO_RESERVED_SEGMENT, 'projects', projectId)
}

// The deck's door from Studio. It names NO layout on purpose: the address
// carries only `from=studio`, so the deck opens the layout the show chose as its
// default, else the one last used on this device, and only on a fresh device
// the first one for a Studio visitor (src/perform/presets.js DEFAULT_PRESET_FROM).
// It used to force `preset=vj`, which overrode both.
export const buildStudioDeckPath = (spaceId, projectId) =>
    buildPerformPath(spaceId, projectId, { from: 'studio' })

export const getStudioLocationState = (
    locationLike = null,
    { defaultSpaceId = DEFAULT_STUDIO_SPACE_ID } = {}
) => {
    const resolvedLocation = locationLike || (typeof window !== 'undefined' ? window.location : null)
    if (!resolvedLocation) {
        return { isStudio: false, page: null, projectId: null, spaceId: null }
    }

    const relative = stripBasePath(resolvedLocation.pathname || '/')
        .replace(/^\/+/g, '')
        .replace(/\/+$/g, '')
    const segments = relative ? relative.split('/') : []

    // Short public alias: `/open_jam` -> the communal open-jam project editor.
    if (segments.length === 1 && segments[0] === OPEN_JAM_ALIAS_SEGMENT) {
        return {
            isStudio: true,
            page: STUDIO_PAGE_PROJECT,
            projectId: OPEN_JAM_PROJECT_ID,
            spaceId: OPEN_JAM_SPACE_ID
        }
    }

    // The layered addresses, checked before the tool-named ones so they are never
    // mistaken for a space called "spaces" or a project called "projects". Both
    // words are reserved (RESERVED_APP_SEGMENTS here, RESERVED_SPACE_SLUGS and
    // PROJECT_RESERVED_SLUGS on the server), and neither was in use on any tier
    // when they were reserved — checked against production and the dev tier first.
    if (segments[0] === SPACES_SEGMENT && segments.length === 1) {
        return { isStudio: true, page: STUDIO_PAGE_SPACES, projectId: null, spaceId: null }
    }

    // `/{space}/projects` used to return Studio's hub from here. It does not any
    // more: since 2026-09-10 that address is the SPACE's own contents, open to
    // whoever the space is open to (src/pages/SpaceContentsPage.jsx), parsed by
    // getAppLocationState and dispatched in RootApp ahead of this function.
    //
    // The 2026-08-21 reason for the address is unchanged and is why it moved
    // rather than why it was taken away: the list belongs to the space, not to
    // whichever tool you happen to be holding. Putting Studio's own hub there
    // made the one address that names a space's contents answer a visitor with a
    // login wall — 114 projects on the owner's copy were reachable by no click
    // from anywhere, and this was the door that should have led to them.
    // Studio's hub keeps `/{space}/studio`, which every existing link uses.

    // `/studio/projects` is Studio's own space-less form: the default space's
    // project list, the sibling of `/raw/projects`.
    if (segments[0] === STUDIO_RESERVED_SEGMENT && segments[1] === PROJECTS_SEGMENT && segments.length === 2) {
        return { isStudio: true, page: STUDIO_PAGE_HUB, projectId: null, spaceId: DEFAULT_STUDIO_SPACE_ID }
    }

    if (segments[0] !== STUDIO_RESERVED_SEGMENT) {
        if (segments[1] !== STUDIO_RESERVED_SEGMENT || !segments[0]) {
            return { isStudio: false, page: null, projectId: null, spaceId: null }
        }

        if (segments[2] === 'projects' && segments[3]) {
            return {
                isStudio: true,
                page: STUDIO_PAGE_PROJECT,
                projectId: segments[3],
                spaceId: segments[0]
            }
        }

        if ((segments[2] === STUDIO_PAGE_DIRECTOR || segments[2] === STUDIO_PAGE_ORDERS) && !segments[3]) {
            return {
                isStudio: true,
                page: segments[2],
                projectId: null,
                spaceId: segments[0]
            }
        }

        return {
            isStudio: true,
            page: STUDIO_PAGE_HUB,
            projectId: null,
            spaceId: segments[0]
        }
    }

    if (segments[1] === 'projects' && segments[2]) {
        return {
            isStudio: true,
            page: STUDIO_PAGE_PROJECT,
            projectId: segments[2],
            // No space segment in the URL — leave spaceId unset so StudioEditor
            // falls back to the project's own document.projectMeta.spaceId
            // instead of being forced onto 'main' (was the wrong-space bug).
            spaceId: null
        }
    }

    if (segments.length === 1) {
        return {
            isStudio: true,
            page: STUDIO_PAGE_SPACES,
            projectId: null,
            spaceId: null
        }
    }

    return {
        isStudio: true,
        page: STUDIO_PAGE_HUB,
        projectId: null,
        spaceId: defaultSpaceId,
        isDefaultSpace: true
    }
}

export const isStudioLocation = (locationState = null) => Boolean(locationState?.isStudio)

export { appNavigate as navigateToStudioPath } from '../../utils/appNavigate.js'
