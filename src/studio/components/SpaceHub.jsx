import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import SpaceDomainPanel from './SpaceDomainPanel.jsx'
import { Box, Container } from '@mui/material'
import useAuthSession, { announceSessionChanged } from '../../hooks/useAuthSession.js'
import useDocumentTitle from '../../hooks/useDocumentTitle.js'
import useLocalInstall from '../../hooks/useLocalInstall.js'
import usePhone from '../../hooks/usePhone.js'
import PhoneBar from '../../components/PhoneBar.jsx'
import { surfaceDestinations } from '../../components/SurfaceBar.jsx'
import { ADD_SPACE_HASH, addSpace, phoneFacts, phoneParts } from '../../components/phoneParts.js'
import { getApiAuthProviders, getOAuthUrl } from '../../services/apiClient.js'
import { telegramSignInUrl } from '../../utils/telegramSignIn.js'
import {
    fetchServerSpacesIndex,
    createServerSpace,
    updateServerSpace,
    listTrashedSpaces,
    getServerConfig,
    purgeStaleSandboxes,
    uploadServerAsset,
    getServerSpaceAssetUrl,
    mintSpaceInvite,
    listSpaceInvites,
    revokeSpaceInvite,
    saveSpaceToFile,
    openSpaceFromFile,
    listSpaceChanges,
    listSpaceSnapshots,
    restoreSpaceSnapshot
} from '../../services/serverSpaces.js'
import { listProjects, getProject, updateProject } from '../../project/services/projectsApi.js'
import GithubSyncSection from '../../components/preferences/GithubSyncSection.jsx'
import InviteAMachine from '../../sync/InviteAMachine.jsx'
import SpaceConstellation from './SpaceConstellation.jsx'
import { SpaceTrashPanel, useSpaceDelete } from './SpaceTrash.jsx'
import { useAsk } from '../../components/ui/useAsk.js'
import { HomeDoorLinks, HomeDoorsPanel, homeDoorParts, useHomeDoors } from '../../components/HomeDoors.jsx'
import { VISIBILITY_SWITCH_LABEL, goPublicQuestion, visibilityLine } from '../utils/spaceVisibility.js'
import { buildStudioHubPath, buildStudioOrdersPath, navigateToStudioPath } from '../utils/studioRouting.js'
import { enterFromElement } from '../../components/entryTransition/entryTransition.js'
import { buildScanPath, buildSpaceContentsPath } from '../../utils/spaceRouting.js'
import { doorTitleForCard, spaceName } from '../utils/spaceNames.js'
import { describeSpaceHolds } from '../utils/spaceHolds.js'
// The card's door. A space whose bare segment a work has taken (`/wcc`) is
// addressed through its published project instead, so the picture, the frame
// and the links all open the SPACE and not the code sharing its name.
import { buildSpaceDoorPath, buildSpaceFacePath } from '../../works/segments.js'
import { WORKS_HOST } from '../../works/works.js'
import { getSpaceShareUrl } from '../../storage/spaceStore.js'
import { createPreviewBootQueue } from '../../utils/previewBootQueue.js'
import {
    ARRANGE_MODES, FILTER_MODES, applyView, countStates, filterSpaces, isArchived, normalizeArrange, normalizeFilter, spaceState,
} from '../utils/spaceArrange.js'
import { lightingDeskPath, probeLightingDesk } from '../../map/lightingLink.js'
import { PREVIEW_POSTER_MESSAGE, PREVIEW_READY_MESSAGE, PREVIEW_STUB_MESSAGE } from '../../utils/previewMode.js'
import '../styles/studio-space-hub.css'
import { SPACE_BLURB_MAX } from '../utils/spaceBlurb.js'
import LoadingScreen from '../../components/LoadingScreen.jsx'
import { spaceAddressOf } from '../../utils/spaceAddress.js'
import { spaceCardPreviewMode } from '../utils/spaceCardMode.js'

// Every space card embeds the SAME app at a different route, and browsers
// coalesce overlapping requests for the same module: twelve cards booting
// together fetch each chunk once, while twelve staggered through a narrow
// queue each pay their own revalidation. Measured on this grid of twelve, dev
// server, guest session, counting cards that had actually painted at 20s:
//
//   2 slots  →  6 of 12      6 slots  →  6 of 12      12 slots  →  12 of 12
//
// So the cap is not a throttle any more, only a ceiling: it stops a very long
// grid from mounting an unbounded burst on a phone. The mapper keeps the
// tighter default (PREVIEW_BOOT_SLOTS) — its surfaces are DIFFERENT pages at
// full output resolution, with nothing to share.
const SPACE_CARD_BOOT_SLOTS = 4
const requestPreviewBoot = createPreviewBootQueue(SPACE_CARD_BOOT_SLOTS)

// The slot used to be freed by the iframe's `load` event. For an SPA that
// fires as soon as the shell HTML arrives — ~100ms — before its chunks, its
// scene document or a single asset. So the queue drained in about a second and
// twelve full app instances booted at once, starved each other for bandwidth,
// CPU and WebGL contexts, and eight of twelve cards sat on the black loading
// screen forever. Seen on a local /spaces, not reasoned about.
//
// The backstop is what `load` should have been: a card that never reports is
// eventually let go so a broken page cannot starve everyone behind it.
const PREVIEW_PAINT_BACKSTOP_MS = 12000

// Stills of the cards, for the grid's lifetime (and this tab's, via
// sessionStorage, so coming back to /spaces draws pictures at once). A card
// boots its frame ONCE to take the still, then drops the frame; the live frame
// comes back only under the pointer. See PREVIEW_POSTER_MESSAGE.
const posterMemory = new Map()
const posterKey = (doorPath) => `dii:space-poster:${doorPath}`
const readPoster = (doorPath) => {
    if (posterMemory.has(doorPath)) return posterMemory.get(doorPath)
    try {
        const stored = window.sessionStorage.getItem(posterKey(doorPath))
        if (stored) { posterMemory.set(doorPath, stored); return stored }
    } catch { /* storage may be blocked; the memory copy still works */ }
    return null
}
const writePoster = (doorPath, poster) => {
    posterMemory.set(doorPath, poster)
    try { window.sessionStorage.setItem(posterKey(doorPath), poster) } catch { /* quota or blocked */ }
}
export const resetSpaceCardPosters = () => {
    posterMemory.clear()
    try { window.sessionStorage.clear() } catch { /* blocked */ }
}
// Pointer-hover going live only where there is a hovering pointer; a phone
// has none, and the card's tap already makes it live (SpaceCardLive).
const HOVER_LIVE_DELAY_MS = 350

// History rows. A restore point is taken BEFORE somebody's change, so the name
// on it is whose change it guards against: "before Sample User B's change".
const formatRestorePointTime = (iso) => {
    const date = iso ? new Date(iso) : null
    if (!date || Number.isNaN(date.getTime())) return 'at an unknown time'
    return date.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const describeRestorePoint = (point) => {
    const who = point?.actor?.type === 'server' ? null : (point?.actor?.label || null)
    switch (point?.reason) {
        case 'before-change': return who ? `before ${who}'s change` : 'before a change'
        case 'before-scene-replace': return who ? `before ${who} replaced the scene` : 'before the scene was replaced'
        case 'before-document-replace': return who ? `before ${who} replaced a project` : 'before a project was replaced'
        case 'before-restore': return who ? `before ${who} restored an earlier point` : 'before an undo'
        case 'before-sync-pull': return who ? `before ${who} pulled from another copy` : 'before a pull from another copy'
        case 'before-bundle-import': return 'before a file was opened over it'
        case 'daily': return 'daily'
        default: return who ? `saved (${who})` : 'saved'
    }
}

// "What changed" rows. The server words each group "<who> · <space> (<where>)
// · <what>"; a row on the space's own card needs no space id, so it says who,
// where and what. The what is always the last part (its items join with commas).
export const describeChangeGroup = (group) => {
    const who = group?.actor?.type === 'server' ? 'The server' : (group?.actor?.label || 'Someone')
    const text = String(group?.text || '')
    const what = text.includes(' · ') ? text.slice(text.lastIndexOf(' · ') + 3) : text
    const where = (group?.projects || []).map(p => p.title || p.id).filter(Boolean)
    if (group?.scene) where.unshift('the scene')
    return `${who}${where.length ? ` — ${where.join(', ')}` : ''}: ${what || 'no visible change'}`
}

// Preview iframes lay out at this virtual desktop viewport and are scaled
// down with a CSS transform to fit the card — an iframe laid out at the
// card's real ~340px width renders the page's cramped mobile layout zoomed
// into the thumbnail instead of a miniature of the desktop view. 16:9 to
// match .ssh-card-preview's aspect-ratio, so the scaled height fits exactly.
const PREVIEW_VIEWPORT_WIDTH = 1024
const PREVIEW_VIEWPORT_HEIGHT = 576

// A phone's tile with nothing to show says so; its name stands right under it.
const NoPicture = () => <p className="ssh-card-none">no picture yet</p>

// Live thumbnail of a published space: embeds the real live route in preview
// mode (?preview=1 — static camera, no chrome, no XR offer, low-power render
// loop). The iframe only mounts while the card is near the viewport so
// off-screen spaces cost nothing, and unmounts again when scrolled away to
// free its WebGL context. Boots are queued through requestPreviewBoot above.
function SpaceCardPreview({ doorPath, label, blurb, brief = false }) {
    const hostRef = useRef(null)
    const frameRef = useRef(null)
    const [visible, setVisible] = useState(false)
    const [booted, setBooted] = useState(false)
    const [scale, setScale] = useState(0)
    // The frame said its route is a local-profile stub (a work that is not in
    // this copy). Sticky on purpose: the answer will not change while the
    // grid is open, so scrolling the card away and back must not boot the
    // frame again to hear it a second time.
    const [stub, setStub] = useState(false)
    const [poster, setPoster] = useState(() => readPoster(doorPath))
    const [hovered, setHovered] = useState(false)
    const [hoverPainted, setHoverPainted] = useState(false)
    const releaseRef = useRef(null)
    // Default: a calm still, no hidden app per card (see spaceCardMode.js).
    // The stored poster of the 'live' mode still wins when there is one.
    const [mode] = useState(() => spaceCardPreviewMode())
    const stillOnly = mode !== 'live' && !poster

    useEffect(() => {
        const node = hostRef.current
        if (!node) return undefined
        if (typeof IntersectionObserver !== 'function') {
            setVisible(true)
            return undefined
        }
        const observer = new IntersectionObserver(
            (entries) => setVisible(entries.some((entry) => entry.isIntersecting)),
            { rootMargin: '160px' }
        )
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        const node = hostRef.current
        if (!node) return undefined
        const measure = () => setScale(node.clientWidth / PREVIEW_VIEWPORT_WIDTH)
        measure()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        if (!visible || stub || poster || stillOnly) {
            setBooted(false)
            return undefined
        }
        const release = requestPreviewBoot(() => setBooted(true))
        releaseRef.current = release
        return () => {
            releaseRef.current = null
            release()
        }
    }, [visible, stub, poster, stillOnly])

    // The embedded app posts dii:preview-ready once it has painted, or
    // dii:preview-stub when there is nothing to paint (a work left out of a
    // local copy). Either frees the slot. Only this card's own frame may free
    // this card's slot, so the message is matched on the iframe's
    // contentWindow, not on the space id in the payload.
    useEffect(() => {
        if (!booted && !hovered) return undefined
        const onMessage = (event) => {
            if (event.origin !== window.location.origin) return
            const type = event.data?.type
            if (type !== PREVIEW_READY_MESSAGE && type !== PREVIEW_STUB_MESSAGE && type !== PREVIEW_POSTER_MESSAGE) return
            if (event.source !== frameRef.current?.contentWindow) return
            if (type === PREVIEW_STUB_MESSAGE) setStub(true)
            if (type === PREVIEW_READY_MESSAGE) setHoverPainted(true)
            if (type === PREVIEW_POSTER_MESSAGE) {
                const still = event.data?.poster
                if (typeof still === 'string' && still.startsWith('data:image/jpeg')) {
                    writePoster(doorPath, still)
                    setPoster(still)
                }
            }
            releaseRef.current?.()
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [booted, hovered, doorPath])

    // Under the pointer the card goes live again (after a short dwell, so a
    // wheel scroll that sweeps across cards starts nothing). Only one pointer,
    // so at most one hover-live frame beside the queue's few boots.
    useEffect(() => {
        const node = hostRef.current?.parentElement
        if (!node || !poster) return undefined
        if (typeof window.matchMedia === 'function' && !window.matchMedia('(hover: hover)').matches) return undefined
        let timer = null
        const enter = () => { clearTimeout(timer); timer = setTimeout(() => setHovered(true), HOVER_LIVE_DELAY_MS) }
        const leave = () => { clearTimeout(timer); setHovered(false); setHoverPainted(false) }
        node.addEventListener('pointerenter', enter)
        node.addEventListener('pointerleave', leave)
        return () => {
            clearTimeout(timer)
            node.removeEventListener('pointerenter', enter)
            node.removeEventListener('pointerleave', leave)
        }
    }, [poster])

    // Backstop: a page that never reports (network error, blocked, an old
    // build in the frame) must not hold the slot shut behind it.
    useEffect(() => {
        if (!booted) return undefined
        const timer = setTimeout(() => releaseRef.current?.(), PREVIEW_PAINT_BACKSTOP_MS)
        return () => clearTimeout(timer)
    }, [booted])

    // Fills its parent .ssh-card-preview rather than carrying that class
    // itself: SpaceHub now wraps this in a clickable .ssh-card-preview (the
    // picture is the "make it live" button), and two nested boxes of the
    // same class doubled the border/aspect-ratio frame.
    return (
        <div ref={hostRef} className={`ssh-card-preview-fill${stub ? ' ssh-card-preview-fill--stub' : ''}`} aria-hidden="true">
            {stub ? (
                <p className="ssh-card-preview-empty-line">not in this copy — this piece lives on {WORKS_HOST}</p>
            ) : null}
            {!stub && stillOnly && brief ? <NoPicture /> : null}
            {!stub && stillOnly && !brief ? (
                <div className="ssh-card-still" data-card-still="">
                    <span className="ssh-card-still-name">{label}</span>
                    {blurb ? <span className="ssh-card-still-blurb">{blurb}</span> : null}
                    <span className="ssh-card-still-hint">press to look inside</span>
                </div>
            ) : null}
            {!stub && poster ? <img className="ssh-card-poster" src={poster} alt="" draggable={false} /> : null}
            {stub ? null : visible && (poster ? hovered : booted) ? (
                <iframe
                    ref={frameRef}
                    src={`${doorPath}?preview=1`}
                    title={`${label} — live preview`}
                    loading="lazy"
                    tabIndex={-1}
                    style={{
                        width: `${PREVIEW_VIEWPORT_WIDTH}px`,
                        height: `${PREVIEW_VIEWPORT_HEIGHT}px`,
                        transform: `scale(${scale})`,
                        // over a still, stay invisible until painted: no black flash
                        opacity: poster && !hoverPainted ? 0 : 1
                    }}
                />
            ) : null}
        </div>
    )
}

// The single "live" card: a visitor clicked a picture to make this space
// interactive in place, so unlike SpaceCardPreview it is not gated behind
// requestPreviewBoot -- SpaceHub only ever holds one of these at a time, so
// there is no boot storm to queue. It loads the real live route with no
// ?preview=1, which is what tells PublicProjectSceneSurface to enable
// navigation and play authored timelines instead of sitting frozen -- the
// same flag the static thumbnail deliberately leaves off. Releases itself
// (calls onRelease) the moment it scrolls out of view: a WebGL scene left
// running off-screen is exactly the laptop-killer this feature exists to avoid.
function SpaceCardLive({ doorPath, label, onRelease }) {
    const hostRef = useRef(null)
    const [scale, setScale] = useState(0)

    useEffect(() => {
        const node = hostRef.current
        if (!node) return undefined
        const measure = () => setScale(node.clientWidth / PREVIEW_VIEWPORT_WIDTH)
        measure()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        const node = hostRef.current
        if (!node || typeof IntersectionObserver !== 'function') return undefined
        const observer = new IntersectionObserver(
            (entries) => { if (entries.some((entry) => !entry.isIntersecting)) onRelease() },
            { threshold: 0 }
        )
        observer.observe(node)
        return () => observer.disconnect()
    }, [onRelease])

    return (
        <div ref={hostRef} className="ssh-card-live-frame">
            <iframe
                src={doorPath}
                title={`${label} — live`}
                style={{
                    width: `${PREVIEW_VIEWPORT_WIDTH}px`,
                    height: `${PREVIEW_VIEWPORT_HEIGHT}px`,
                    transform: `scale(${scale})`
                }}
            />
            <div className="ssh-card-live-bar" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                <span className="ssh-card-live-label">{label}</span>
                <a
                    className="ssh-card-live-open"
                    href={doorPath}
                    target="_blank"
                    rel="noreferrer"
                    onClick={e => e.stopPropagation()}
                >
                    Open ↗
                </a>
            </div>
        </div>
    )
}

const OPEN_SPACE_HINT = 'everyone builds here, together'
const SANDBOX_HINT = 'private scratch — only you see it'

// `homeDoors`: LocalHome hands over the owner's buttons. It draws them in its own bar, just above; a phone has them behind More.
export default function SpaceHub({ homeDoors: handedDoors = null }) {
    // /spaces — the reserved address itself, not any one space's name.
    useDocumentTitle('Spaces — di.iiii')
    const { authenticated, type, role, canCreateSpace, ownedSpaceCount, spaceLimit, spaces: sessionScopes, openSpaceId, sandboxSpaceId } = useAuthSession()
    const [spaces, setSpaces] = useState([])
    const [sandboxSummary, setSandboxSummary] = useState(null)
    const [isPurging, setIsPurging] = useState(false)
    const [lightingHere, setLightingHere] = useState(false)
    const [status, setStatus] = useState('loading...')
    // "+" on a phone's bar leads here from any other page with the new space's line already open (phoneParts.js)
    const [creatingTitle, setCreatingTitle] = useState(() => (typeof window !== 'undefined' && window.location.hash === ADD_SPACE_HASH ? '' : null))
    useEffect(() => {
        // the word leaves the address once it is heard, so the same "+" works again after the line was closed
        const hear = () => {
            if (window.location.hash !== ADD_SPACE_HASH) return
            window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
            setCreatingTitle((title) => title ?? '')
        }
        hear()
        window.addEventListener('hashchange', hear)
        return () => window.removeEventListener('hashchange', hear)
    }, [])
    const onPhone = usePhone()
    const { isLocal: isLocalInstall } = useLocalInstall()
    const [isBusy, setIsBusy] = useState(false)
    const [defaultSpaceId, setDefaultSpaceId] = useState(null)
    // projectId → title map for linked projects
    const [projectTitles, setProjectTitles] = useState({})
    // project linker state: { spaceId, projects, loading, renamingId, renameValue }
    const [linker, setLinker] = useState(null)
    // GitHub sync panel state: { spaceId, projects, loading }
    const [github, setGithub] = useState(null)
    // card-preview manager panel state: { spaceId, busy, error }
    const [previewMgr, setPreviewMgr] = useState(null)
    // The invite links a space has out: the only way to stop one before its
    // week is up (2026-09-28 — the server could revoke, nothing here asked it to).
    const [invites, setInvites] = useState(null)
    // "Invite a machine": the four-word code for another di.iiii to follow this space (src/sync).
    const [machineInvite, setMachineInvite] = useState(null)
    // History: the space's restore points, opened from Manage.
    const [history, setHistory] = useState(null)
    const [providers, setProviders] = useState(null) // null until sign-in requested
    const [copiedLiveId, setCopiedLiveId] = useState(null)
    const [copiedDomainId, setCopiedDomainId] = useState(null)
    // Spaces whose cover image failed to load — see the card preview below.
    const [brokenCovers, setBrokenCovers] = useState(() => new Set())
    const [copiedInviteId, setCopiedInviteId] = useState(null)
    // Which card is showing its management buttons, or null. Eight buttons under
    // every card turned the grid into a wall of controls with the work squeezed
    // between them; they live behind "Manage" now, one card open at a time.
    const [manageId, setManageId] = useState(null)
    // The space whose own-domain panel is open (SpaceDomainPanel), or null.
    const [domainsSpaceId, setDomainsSpaceId] = useState(null)
    // Delete is a dialog that names what goes (SpaceTrash.jsx useSpaceDelete,
    // the same one the admin directory uses), and the Trash is where it goes:
    // spaces this account owns, restorable for 30 days.
    const [trash, setTrash] = useState({ spaces: [], ttlMs: 0 })
    const [showTrash, setShowTrash] = useState(false)
    // 'grid' = the card shelves (default); 'list' = one dense row per space, which
    // is the only view that stays readable past ~20 spaces; 'map' = the spatial lens.
    const [viewMode, setViewMode] = useState(() => {
        try {
            const saved = localStorage.getItem('di_spaces_view')
            return saved === 'map' || saved === 'list' ? saved : 'grid'
        } catch { return 'grid' }
    })
    const selectView = useCallback((mode) => {
        setViewMode(mode)
        try { localStorage.setItem('di_spaces_view', mode) } catch { /* private mode */ }
    }, [])

    // How the cards are ordered, and which of them are shown at all. Both are
    // remembered per browser: the arrangement someone works in is theirs, and
    // being dropped back into "everything, newest first" on every visit is what
    // made the page feel unmanageable once it held twenty spaces.
    const [arrange, setArrange] = useState(() => {
        try { return normalizeArrange(localStorage.getItem('di_spaces_arrange')) } catch { return 'recent' }
    })
    const [filterMode, setFilterMode] = useState(() => {
        try { return normalizeFilter(localStorage.getItem('di_spaces_filter')) } catch { return 'all' }
    })
    const selectArrange = useCallback((mode) => {
        setArrange(normalizeArrange(mode))
        try { localStorage.setItem('di_spaces_arrange', mode) } catch { /* private mode */ }
    }, [])
    const selectFilter = useCallback((mode) => {
        setFilterMode(normalizeFilter(mode))
        try { localStorage.setItem('di_spaces_filter', mode) } catch { /* private mode */ }
    }, [])

    // The one card currently running interactive in place, or null. At most
    // one at a time -- clicking a different picture reassigns this, which
    // unmounts the previous SpaceCardLive and frees its WebGL context.
    const [liveSpaceId, setLiveSpaceId] = useState(null)
    const releaseLive = useCallback((spaceId) => {
        setLiveSpaceId(current => (current === spaceId ? null : current))
    }, [])

    const isGuest = type === 'guest'
    const isAccount = authenticated && !isGuest
    // Guest session or signed out: the page is the public spaces, nothing else.
    const isVisitor = !isAccount
    const isAdmin = role === 'admin'
    const ownDoors = useHomeDoors(!handedDoors && isAdmin)
    const canManage = (space) => space.isOwner || isAdmin

    const loadSpaces = useCallback(async () => {
        setStatus('loading...')
        try {
            const [index, cfg] = await Promise.all([fetchServerSpacesIndex(), getServerConfig()])
            const list = index.spaces
            setSpaces(list)
            setSandboxSummary(index.sandboxSummary || null)
            setDefaultSpaceId(cfg.defaultSpaceId || null)
            setStatus('')
            // resolve titles for any linked projects
            const ids = [...new Set(list.map(s => s.publishedProjectId).filter(Boolean))]
            if (ids.length) {
                const results = await Promise.allSettled(ids.map(id => getProject(id)))
                const titles = {}
                results.forEach((r, i) => {
                    if (r.status === 'fulfilled') {
                        const p = r.value?.project || r.value
                        if (p?.id) titles[p.id] = p.title || p.id
                    } else {
                        titles[ids[i]] = ids[i]
                    }
                })
                setProjectTitles(titles)
            }
        } catch (e) {
            setStatus(e.message || 'error loading spaces')
        }
    }, [])

    useEffect(() => { loadSpaces() }, [loadSpaces])

    // The trash is worth knowing about before anyone asks for it: the button
    // shows only when something is in it. A server without the route (older
    // copy) simply has no trash to show.
    const loadTrash = useCallback(async () => {
        try { setTrash(await listTrashedSpaces()) } catch { setTrash({ spaces: [], ttlMs: 0 }) }
    }, [])
    useEffect(() => { if (isAccount) loadTrash() }, [isAccount, loadTrash])

    // The lighting desk is the one tool that lives beside the spaces rather
    // than inside one, and until now nothing anywhere led to it: it could only
    // be reached by typing its address. It exists on a di.iiii running on the
    // artist's own machine and nowhere else, so the row is not drawn from a
    // flag about which tier this is — it is drawn because the desk answered.
    // Asking is also the only honest test: a hosted tier hands back its own
    // index.html for an address it does not know, which is why the probe
    // insists on JSON.
    useEffect(() => {
        const stop = new AbortController()
        probeLightingDesk({ signal: stop.signal })
            .then((here) => { if (!stop.signal.aborted) setLightingHere(here) })
            .catch(() => {})
        return () => stop.abort()
    }, [])

    // A card opens the editor only when the session can actually work there.
    // The Open Space and your own sandbox are always enterable (the server
    // grants them implicitly, outside the cookie scope). Public spaces you
    // can't enter go straight to their live view instead of a login wall.
    const canEnter = (space) => canManage(space)
        || space.id === openSpaceId
        || space.id === sandboxSpaceId
        || space.kind === 'sandbox'
        || (Array.isArray(sessionScopes) && sessionScopes.includes(space.id))

    // Both routes out of a card go through the entry transition: the page
    // pushes toward the card, and it holds until the destination has painted
    // instead of cutting to black.
    // A card OPENS THE SPACE (the address it prints). The Studio is the card's
    // "Edit" button, kept as its own named route (UX S10, F012). A sandbox has
    // no front page, only its Studio, so it still opens there.
    const goFromCard = (href, element) => {
        enterFromElement(null, href, {
            element: element?.querySelector?.('.ssh-card-preview') || element
        })
    }
    const openCard = (space, element = null) => {
        goFromCard(
            space.kind === 'sandbox' ? buildStudioHubPath(space.id) : buildSpaceFacePath(space),
            element
        )
    }
    const editCard = (space, element = null) => goFromCard(buildStudioHubPath(space.id), element)

    // One creation, two doors. `born` decides where the new space OPENS, and
    // nothing else differs: a space made to be scanned is an ordinary space, and
    // a space made in the usual way can be scanned later from its own footage
    // room. The owner's words were "create new space and start to scan" — one
    // press, and the camera is already looking at the hall.
    const submitCreate = async (title, born = 'studio') => {
        const name = title.trim()
        if (!name) return
        setCreatingTitle(null)
        setIsBusy(true)
        setStatus(born === 'scan' ? 'creating, then opening the camera...' : 'creating...')
        try {
            const space = await createServerSpace({ label: name, isPermanent: true })
            announceSessionChanged()
            await loadSpaces()
            navigateToStudioPath(born === 'scan' ? buildScanPath(space.id) : buildStudioHubPath(space.id))
        } catch (e) {
            setStatus(e.message || 'error creating space')
            setIsBusy(false)
        }
    }

    const handlePurgeSandboxes = useCallback(async () => {
        setIsPurging(true)
        try {
            await purgeStaleSandboxes()
            await loadSpaces()
        } catch (err) {
            alert(err.message || 'Could not sweep sandboxes.')
        } finally {
            setIsPurging(false)
        }
    }, [loadSpaces])

    const handleRename = useCallback(async (space, e) => {
        e.stopPropagation()
        const next = window.prompt('Rename space:', space.label || space.id)?.trim()
        if (!next || next === space.label) return
        try {
            await updateServerSpace(space.id, { label: next })
            await loadSpaces()
        } catch (err) {
            alert(err.message || 'Could not rename space.')
        }
    }, [loadSpaces])

    // The space's one line for visitors (shared/spaceBlurb.cjs): shown under
    // its name on this card, and what its share card says. An empty answer
    // clears it; Cancel leaves it alone.
    const handleEditBlurb = useCallback(async (space, e) => {
        e.stopPropagation()
        const next = window.prompt(`One line for visitors — what is in this space? (up to ${SPACE_BLURB_MAX} characters, empty to clear)`, space.blurb || '')
        if (next === null) return
        const line = next.replace(/\s+/g, ' ').trim()
        if (line === (space.blurb || '')) return
        if (line.length > SPACE_BLURB_MAX) {
            alert(`That line is ${line.length} characters; the limit is ${SPACE_BLURB_MAX}.`)
            return
        }
        try {
            await updateServerSpace(space.id, { blurb: line })
            await loadSpaces()
        } catch (err) {
            alert(err.message || 'Could not save the line.')
        }
    }, [loadSpaces])

    // Work as files, the browser half. The same document `di save` writes and
    // `di open` reads: one file holding the space, its whole history and its
    // assets, openable on any di.iiii. Saving is a plain download; opening is a
    // file picker, because a browser has no other way to reach a disk.
    const fileInputRef = useRef(null)
    const [openingFile, setOpeningFile] = useState(false)

    const handleSaveToFile = useCallback((space, e) => {
        e?.stopPropagation?.()
        saveSpaceToFile(space.id)
    }, [])

    const handlePickFile = useCallback(() => {
        fileInputRef.current?.click()
    }, [])

    const handleFileChosen = useCallback(async (event) => {
        const file = event.target.files?.[0]
        // Cleared immediately so choosing the same file twice still fires a
        // change event — otherwise a failed open cannot be retried.
        event.target.value = ''
        if (!file) return
        setOpeningFile(true)
        setStatus('opening...')
        try {
            let result
            try {
                result = await openSpaceFromFile(file)
            } catch (clash) {
                // The one failure with a way out: this space is already here.
                // A terminal would say "--as <newId>"; a page can just ask.
                if (clash?.code !== 'space_exists') throw clash
                const suggested = `${clash.spaceId}-copy`
                const as = window.prompt(`${clash.message}\n\nOpen it under another name:`, suggested)?.trim()
                if (!as) { setStatus(''); return }
                result = await openSpaceFromFile(file, { as })
            }
            // The server just put the opened space in this session's scope.
            announceSessionChanged()
            await loadSpaces()
            // loadSpaces clears status on success, so this goes after it.
            if (result?.spaceId) setStatus(`opened ${result.spaceId}`)
        } catch (openError) {
            // Everything else: the server passed the bundle tool's own sentence
            // through, and showing it verbatim is the difference between "could
            // not open" and "this file was written by a newer di.iiii".
            setStatus(String(openError?.message || openError))
        } finally {
            setOpeningFile(false)
        }
    }, [loadSpaces])

    const { startDelete, deleteUi } = useSpaceDelete({
        isAdmin,
        onChanged: async () => {
            setManageId(null)
            await Promise.all([loadSpaces(), loadTrash()])
        },
        onMessage: setStatus
    })
    const handleDelete = useCallback((space, e) => {
        e?.stopPropagation?.()
        startDelete(space)
    }, [startDelete])
    // Going public asks first (it shows the space to people outside); going
    // private does not. A failure is said in the page's notice line.
    const { ask, askDialog } = useAsk()

    // `which`: 'share' (default, the constellation's one Copy link) hands out the
    // space's own domain when it has one; 'platform' / 'domain' are the card's
    // two explicit lines.
    const handleCopyLiveLink = useCallback(async (space, e, which = 'share') => {
        e.stopPropagation()
        const url = getSpaceShareUrl(space.id, which === 'platform' ? '' : (space.domain || ''))
        try {
            await navigator.clipboard.writeText(url)
            const [setCopied, mark] = which === 'domain' ? [setCopiedDomainId, space.id] : [setCopiedLiveId, space.id]
            setCopied(mark)
            setTimeout(() => setCopied(null), 2000)
        } catch {
            window.prompt('Copy live link', url)
        }
    }, [])

    // Invite = the space's studio URL + a one-week token the server mints;
    // AuthGate redeems it on arrival and the recipient lands in scope.
    const handleCopyInvite = useCallback(async (space, e) => {
        e.stopPropagation()
        try {
            const { token } = await mintSpaceInvite(space.id)
            const url = `${window.location.origin}${buildStudioHubPath(space.id)}?invite=${encodeURIComponent(token)}`
            try {
                await navigator.clipboard.writeText(url)
                setCopiedInviteId(space.id)
                setTimeout(() => setCopiedInviteId(null), 2000)
            } catch {
                window.prompt('Copy invite link (valid 7 days)', url)
            }
        } catch (err) {
            alert(err.message || 'Could not create invite link.')
        }
    }, [])

    const handleTogglePublic = useCallback(async (space, e) => {
        e?.stopPropagation?.()
        const next = !space.isPublic
        if (next && !(await ask(goPublicQuestion(space)))) return
        try {
            await updateServerSpace(space.id, { isPublic: next })
            await loadSpaces()
        } catch (err) {
            setStatus(`Could not change who can see “${spaceName(space)}”: ${err.message || 'try again'}.`)
        }
    }, [ask, loadSpaces])

    // Archive keeps the space whole (nothing is removed, the address still
    // answers) and takes it out of the default list; Unarchive is the same
    // one action back. Deleting is a different act (the Trash).
    const handleToggleArchive = useCallback(async (space, e) => {
        e?.stopPropagation?.()
        try {
            await updateServerSpace(space.id, { archived: !isArchived(space) })
            setManageId(null)
            await loadSpaces()
        } catch (err) {
            alert(err.message || 'Could not update space.')
        }
    }, [loadSpaces])

    const handleOpenLinker = useCallback(async (space, e) => {
        e.stopPropagation()
        if (linker?.spaceId === space.id) {
            setLinker(null)
            return
        }
        setLinker({ spaceId: space.id, projects: [], loading: true, renamingId: null, renameValue: '' })
        try {
            const projects = await listProjects(space.id)
            setLinker(prev => prev?.spaceId === space.id
                ? { ...prev, projects, loading: false }
                : prev
            )
        } catch (err) {
            setLinker(prev => prev?.spaceId === space.id
                ? { ...prev, projects: [], loading: false, error: err.message }
                : prev
            )
        }
    }, [linker])

    const handleOpenGithub = useCallback(async (space, e) => {
        e.stopPropagation()
        if (github?.spaceId === space.id) {
            setGithub(null)
            return
        }
        setGithub({ spaceId: space.id, projects: [], loading: true })
        try {
            const projects = await listProjects(space.id)
            setGithub(prev => prev?.spaceId === space.id ? { spaceId: space.id, projects, loading: false } : prev)
        } catch {
            setGithub(prev => prev?.spaceId === space.id ? { spaceId: space.id, projects: [], loading: false } : prev)
        }
    }, [github])

    const handleSignIn = useCallback(async () => {
        if (providers) {
            setProviders(null)
            return
        }
        try {
            setProviders(await getApiAuthProviders())
        } catch {
            setProviders({ github: false, google: false })
        }
    }, [providers])

    const handleLinkProject = useCallback(async (spaceId, projectId) => {
        try {
            // Linking only sets the live project. Visibility (isPublic) stays an
            // independent, explicit choice via the existing Public/Private toggle —
            // linking no longer silently flips a space public.
            await updateServerSpace(spaceId, { publishedProjectId: projectId || null })
            setLinker(null)
            await loadSpaces()
        } catch (err) {
            alert(err.message || 'Could not link project.')
        }
    }, [loadSpaces])

    const handleTogglePreviewMgr = useCallback((space, e) => {
        e.stopPropagation()
        setPreviewMgr(prev => prev?.spaceId === space.id ? null : { spaceId: space.id, busy: false, error: '' })
    }, [])

    const loadHistory = useCallback(async (spaceId) => {
        setHistory(prev => prev?.spaceId === spaceId ? { ...prev, loading: true, error: '' } : prev)
        try {
            // The changes list is a reading aid next to the restore points: if it
            // cannot load, the points still show and can still be used.
            const [items, changes] = await Promise.all([
                listSpaceSnapshots(spaceId),
                listSpaceChanges(spaceId).catch(() => [])
            ])
            setHistory(prev => prev?.spaceId === spaceId ? { ...prev, loading: false, items, changes: [...changes].reverse() } : prev)
        } catch (err) {
            setHistory(prev => prev?.spaceId === spaceId ? { ...prev, loading: false, error: err.message || 'Could not load the history.' } : prev)
        }
    }, [])

    const loadInvites = useCallback(async (spaceId) => {
        setInvites(prev => prev?.spaceId === spaceId ? { ...prev, loading: true, error: '' } : prev)
        try {
            const items = await listSpaceInvites(spaceId)
            setInvites(prev => prev?.spaceId === spaceId ? { ...prev, loading: false, items } : prev)
        } catch (err) {
            setInvites(prev => prev?.spaceId === spaceId ? { ...prev, loading: false, error: err.message || 'Could not load the invite links.' } : prev)
        }
    }, [])

    const handleToggleInvites = useCallback((space, e) => {
        e.stopPropagation()
        if (invites?.spaceId === space.id) { setInvites(null); return }
        setInvites({ spaceId: space.id, loading: true, error: '', items: [], busyId: null, notice: '' })
        loadInvites(space.id)
    }, [invites, loadInvites])

    const handleRevokeInvite = useCallback(async (space, invite) => {
        const made = formatRestorePointTime(invite.createdAt)
        if (!window.confirm(`Stop the invite link made ${made}?\n\nNobody new can join "${space.label || space.id}" with it. People who already joined through it keep their access.`)) return
        setInvites(prev => prev ? { ...prev, busyId: invite.id, error: '', notice: '' } : prev)
        try {
            await revokeSpaceInvite(space.id, invite.id)
            setInvites(prev => prev ? { ...prev, busyId: null, notice: `The link made ${made} no longer works.` } : prev)
            await loadInvites(space.id)
        } catch (err) {
            setInvites(prev => prev ? { ...prev, busyId: null, error: err.message || 'Could not revoke the link.' } : prev)
        }
    }, [loadInvites])

    const handleToggleHistory = useCallback((space, e) => {
        e.stopPropagation()
        if (history?.spaceId === space.id) { setHistory(null); return }
        setHistory({ spaceId: space.id, loading: true, error: '', items: [], changes: [], busyId: null, notice: '' })
        loadHistory(space.id)
    }, [history, loadHistory])

    const handleRestoreSnapshot = useCallback(async (space, point) => {
        const when = formatRestorePointTime(point.takenAt)
        if (!window.confirm(`Put "${space.label || space.id}" back to how it was ${when}?\n\nWhat is there now is kept as a restore point, so this can be undone too.`)) return
        setHistory(prev => prev ? { ...prev, busyId: point.id, error: '', notice: '' } : prev)
        try {
            await restoreSpaceSnapshot(space.id, point.id)
            setHistory(prev => prev ? { ...prev, busyId: null, notice: `Restored to ${when}.` } : prev)
            await loadHistory(space.id)
            await loadSpaces()
        } catch (err) {
            setHistory(prev => prev ? { ...prev, busyId: null, error: err.message || 'Could not restore.' } : prev)
        }
    }, [loadHistory, loadSpaces])

    const handleUseLivePreview = useCallback(async (space) => {
        setPreviewMgr(prev => prev ? { ...prev, busy: true, error: '' } : prev)
        try {
            await updateServerSpace(space.id, { previewImageAssetId: null })
            await loadSpaces()
            setPreviewMgr(prev => prev ? { ...prev, busy: false } : prev)
        } catch (err) {
            setPreviewMgr(prev => prev ? { ...prev, busy: false, error: err.message || 'Could not update preview.' } : prev)
        }
    }, [loadSpaces])

    const handlePreviewImageFile = useCallback(async (space, file) => {
        if (!file) return
        setPreviewMgr(prev => prev ? { ...prev, busy: true, error: '' } : prev)
        try {
            const uploaded = await uploadServerAsset(space.id, file)
            await updateServerSpace(space.id, { previewImageAssetId: uploaded.assetId })
            await loadSpaces()
            setPreviewMgr(prev => prev ? { ...prev, busy: false } : prev)
        } catch (err) {
            setPreviewMgr(prev => prev ? { ...prev, busy: false, error: err.message || 'Could not upload image.' } : prev)
        }
    }, [loadSpaces])

    const handleStartRenameProject = useCallback((project, e) => {
        e.stopPropagation()
        setLinker(prev => prev ? { ...prev, renamingId: project.id, renameValue: project.title || '' } : prev)
    }, [])

    const handleSubmitRenameProject = useCallback(async (projectId, e) => {
        e?.preventDefault?.()
        const newTitle = linker?.renameValue?.trim()
        if (!newTitle) return
        try {
            await updateProject(projectId, { title: newTitle })
            setLinker(prev => prev ? {
                ...prev,
                renamingId: null,
                renameValue: '',
                projects: prev.projects.map(p => p.id === projectId ? { ...p, title: newTitle } : p)
            } : prev)
            setProjectTitles(prev => ({ ...prev, [projectId]: newTitle }))
        } catch (err) {
            alert(err.message || 'Could not rename project.')
        }
    }, [linker])

    // Signed in: three shelves — the whole space model at a glance: where we
    // meet, what's mine, what I own. Anything not open/sandbox falls to the third.
    const openSpaceCard = spaces.find(s => s.id === openSpaceId) || null
    const sandboxCard = spaces.find(s => s.kind === 'sandbox') || null
    const restSpaces = spaces.filter(s => s !== openSpaceCard && s !== sandboxCard)

    // A visitor gets ONE shelf holding every space the server listed for them,
    // Open Space among the others, open on arrival. This page is the way in to
    // the public spaces; folding them behind an "N other spaces" line made the
    // page's whole point the one thing you had to click to find. The private
    // sandbox is not one of the places to visit, so it leaves the grid and
    // becomes a quiet line underneath it.
    // Everything the controls act on. A visitor never sees the private sandbox,
    // so it is not one of the spaces being counted or filtered for them.
    // An archived space is out of a visitor's page altogether; an account finds it under "Archived".
    const arrangeable = isVisitor ? spaces.filter(s => s !== sandboxCard && !isArchived(s)) : spaces
    // The chips count the whole set, not the filtered one — a count that changed
    // when you clicked it could never tell you what is behind the other chips.
    const stateCounts = countStates(arrangeable)
    // "Only you" (private) means a visitor meets a login wall — a state about
    // spaces belonging to an owner. The server only ever lists PUBLIC spaces
    // to a signed-out visitor (spaceRoutes.js), so that count is always 0 for
    // them: the chip could never do anything but read "Only you 0", an
    // owner-only concept surfaced to someone who owns nothing here. Hide the
    // chip for a visitor, and if their browser kept an old "private" pick from
    // a session where they were signed in, treat it as "all" rather than
    // silently filtering their whole page down to a filter that no longer
    // exists on screen.
    const visibleFilterModes = isVisitor ? FILTER_MODES.filter(mode => mode.key !== 'private' && mode.key !== 'archived') : FILTER_MODES
    const activeFilterMode = isVisitor && (filterMode === 'private' || filterMode === 'archived') ? 'all' : filterMode
    const passesFilter = (space) => filterSpaces([space], activeFilterMode).length > 0

    const visitorSpaces = applyView(arrangeable, { arrange, filter: activeFilterMode })
    const arrangedRest = applyView(restSpaces, { arrange, filter: activeFilterMode })
    // The two pinned shelves obey the filter as well: leaving Open Space on
    // screen under "needs a door" would make the filter a suggestion.
    const openShelfCard = openSpaceCard && passesFilter(openSpaceCard) ? openSpaceCard : null
    const sandboxShelfCard = sandboxCard && passesFilter(sandboxCard) ? sandboxCard : null
    // The list is one flat run of rows, in the arranged order, pinned shelves included.
    const listSpaces = applyView(arrangeable, { arrange, filter: activeFilterMode })

    // The Manage panel and the panels it opens (rename… delete, preview, invites,
    // history, GitHub sync, project linker). One body for the card AND the list row,
    // so the two views can never offer different things.
    const renderManage = (space) => {
        const isLinking = linker?.spaceId === space.id
        return (
            <>
            {canManage(space) && manageId === space.id && (
                <div className="ssh-card-actions ssh-manage" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    <div className="ssh-manage-group" role="group" aria-label="Name">
                        <p className="ssh-manage-heading" aria-hidden="true">Name</p>
                        <div className="ssh-manage-row">
                            <button className="ssh-card-btn" onClick={e => handleRename(space, e)}>
                                Rename
                            </button>
                            <button
                                className="ssh-card-btn"
                                onClick={e => handleEditBlurb(space, e)}
                                title="One line, shown on this card and on every link to the space that is shared"
                            >
                                One line for visitors
                            </button>
                        </div>
                    </div>
                    <div className="ssh-manage-group" role="group" aria-label="Who can see it">
                        <p className="ssh-manage-heading" aria-hidden="true">Who can see it</p>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(space.isPublic)}
                            className={`ssh-switch${space.isPublic ? ' is-on' : ''}`}
                            onClick={e => handleTogglePublic(space, e)}
                        >
                            <span className="ssh-switch-track" aria-hidden="true"><span className="ssh-switch-knob" /></span>
                            <span className="ssh-switch-label">{VISIBILITY_SWITCH_LABEL}</span>
                            <span className="ssh-switch-state" aria-hidden="true">{space.isPublic ? 'On' : 'Off'}</span>
                        </button>
                        <p className="ssh-manage-hint">{visibilityLine(space)}</p>
                    </div>
                    <div className="ssh-manage-group" role="group" aria-label="Invite people">
                        <p className="ssh-manage-heading" aria-hidden="true">Invite people</p>
                        <div className="ssh-manage-row">
                            <button className="ssh-card-btn" onClick={e => handleCopyInvite(space, e)}>
                                {copiedInviteId === space.id ? 'Invite copied' : 'Invite'}
                            </button>
                            <button
                                className={`ssh-card-btn${invites?.spaceId === space.id ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => handleToggleInvites(space, e)}
                                title="The invite links this space has handed out, and a way to stop one"
                            >
                                Invite links
                            </button>
                            <button
                                className={`ssh-card-btn${machineInvite === space.id ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => { e.stopPropagation(); setMachineInvite(id => (id === space.id ? null : space.id)) }}
                                title="Four words that let another di.iiii follow this space, live — valid 10 minutes"
                            >
                                Invite a machine
                            </button>
                        </div>
                    </div>
                    {space.kind !== 'sandbox' && space.id !== openSpaceId && (
                        <div className="ssh-manage-row">
                            <button className="ssh-card-btn" onClick={() => navigateToStudioPath(buildStudioOrdersPath(space.id))}>Orders from visitors</button>
                        </div>
                    )}
                    <div className="ssh-manage-group" role="group" aria-label="History and backup">
                        <p className="ssh-manage-heading" aria-hidden="true">History and backup</p>
                        <div className="ssh-manage-row">
                            <button
                                className={`ssh-card-btn${history?.spaceId === space.id ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => handleToggleHistory(space, e)}
                                title="Restore points: who changed this space, and a way back to before"
                            >
                                History
                            </button>
                            <button
                                className="ssh-card-btn"
                                onClick={e => handleSaveToFile(space, e)}
                                title="One file holding this space, its history and its assets — open it on any di.iiii"
                            >
                                Save to file
                            </button>
                        </div>
                    </div>
                    <details className="ssh-manage-group ssh-manage-more">
                        <summary className="ssh-manage-heading">More: address, project, card picture, GitHub</summary>
                        <div className="ssh-manage-row">
                            <button
                                className={`ssh-card-btn${domainsSpaceId === space.id ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => { e.stopPropagation(); setDomainsSpaceId(id => (id === space.id ? null : space.id)) }}
                                title="Show this space on a domain of your own"
                            >
                                Own domain
                            </button>
                            <button
                                className={`ssh-card-btn${isLinking ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => handleOpenLinker(space, e)}
                            >
                                {space.publishedProjectId ? 'Change project' : 'Link project'}
                            </button>
                            <button
                                className={`ssh-card-btn${previewMgr?.spaceId === space.id ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => handleTogglePreviewMgr(space, e)}
                            >
                                Preview
                            </button>
                            <button
                                className={`ssh-card-btn${github?.spaceId === space.id ? ' ssh-card-btn--active' : ''}`}
                                onClick={e => handleOpenGithub(space, e)}
                            >
                                GitHub sync
                            </button>
                        </div>
                    </details>
                    {space.id !== defaultSpaceId && space.kind !== 'sandbox' && (
                        <div className="ssh-manage-group" role="group" aria-label="Put away">
                            <p className="ssh-manage-heading" aria-hidden="true">Put away</p>
                            <div className="ssh-manage-row">
                                <button
                                    className="ssh-card-btn"
                                    data-act="archive"
                                    onClick={e => handleToggleArchive(space, e)}
                                    title={isArchived(space)
                                        ? 'Bring this space back into the list'
                                        : 'Keep this space whole and take it out of the list. It stays under Archived.'}
                                >
                                    {isArchived(space) ? 'Unarchive' : 'Archive'}
                                </button>
                            </div>
                        </div>
                    )}
                    <div className="ssh-manage-group ssh-manage-danger" role="group" aria-label="Delete">
                        <div className="ssh-manage-row">
                            <button
                                className="ssh-card-btn ssh-card-btn--danger"
                                onClick={e => handleDelete(space, e)}
                            >
                                Delete
                            </button>
                            <span className="ssh-manage-hint">Moves it to the Trash for 30 days.</span>
                        </div>
                    </div>
                </div>
            )}

            {previewMgr?.spaceId === space.id && (
                <div className="ssh-project-linker" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    <p className="ssh-linker-status">
                        {space.previewImageAssetId
                            ? 'Card shows a custom image.'
                            : space.isPublic && space.publishedProjectId
                                ? 'Card shows a live miniature of the published project.'
                                : 'No live preview yet (needs a public space with a linked project) — you can set an image.'}
                    </p>
                    {previewMgr.error && <p className="ssh-linker-status ssh-linker-error">{previewMgr.error}</p>}
                    <div className="ssh-linker-footer">
                        <label className="ssh-card-btn">
                            {previewMgr.busy ? 'Working…' : space.previewImageAssetId ? 'Replace image' : 'Upload image'}
                            <input
                                type="file"
                                accept="image/*"
                                style={{ display: 'none' }}
                                disabled={previewMgr.busy}
                                onChange={e => {
                                    const file = e.target.files?.[0]
                                    e.target.value = ''
                                    handlePreviewImageFile(space, file)
                                }}
                            />
                        </label>
                        {space.previewImageAssetId && (
                            <button
                                className="ssh-card-btn"
                                disabled={previewMgr.busy}
                                onClick={() => handleUseLivePreview(space)}
                            >
                                Use live preview
                            </button>
                        )}
                        <button className="ssh-card-btn" onClick={() => setPreviewMgr(null)}>
                            Close
                        </button>
                    </div>
                </div>
            )}

            {invites?.spaceId === space.id && (
                <div className="ssh-project-linker" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    {invites.loading && <LoadingScreen variant="inline" label="Loading invite links" text="loading invite links" />}
                    {invites.error && <p className="ssh-linker-status ssh-linker-error">{invites.error}</p>}
                    {invites.notice && <p className="ssh-linker-status">{invites.notice}</p>}
                    {!invites.loading && !invites.error && invites.items.length === 0 && (
                        <p className="ssh-linker-status">No invite links out. Invite makes one, good for 7 days.</p>
                    )}
                    {!invites.loading && invites.items.length > 0 && (
                        <div className="ssh-linker-list">
                            {invites.items.map(invite => {
                                const made = formatRestorePointTime(invite.createdAt)
                                const expired = Boolean(invite.expiresAt) && invite.expiresAt < Date.now()
                                const used = invite.useCount === 1 ? 'used once' : invite.useCount > 1 ? `used ${invite.useCount} times` : 'not used yet'
                                const until = expired ? 'expired' : invite.expiresAt ? `works until ${formatRestorePointTime(invite.expiresAt)}` : 'no end date'
                                return (
                                    <div key={invite.id} className="ssh-linker-item">
                                        <span className="ssh-linker-select" title={`made ${made} · ${used} · ${until}`}>
                                            <span>made {made} · {used}<br />{until}</span>
                                        </span>
                                        {!expired && (
                                            <button
                                                className="ssh-linker-rename-btn"
                                                disabled={Boolean(invites.busyId)}
                                                onClick={() => handleRevokeInvite(space, invite)}
                                                title="Stop this link working"
                                            >
                                                {invites.busyId === invite.id ? 'Revoking…' : 'Revoke'}
                                            </button>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                    <div className="ssh-linker-footer">
                        <button className="ssh-card-btn" onClick={() => setInvites(null)}>
                            Close
                        </button>
                    </div>
                </div>
            )}

            {history?.spaceId === space.id && (
                <div className="ssh-project-linker" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    {history.loading && <LoadingScreen variant="inline" label="Loading history" text="loading history" />}
                    {history.error && <p className="ssh-linker-status ssh-linker-error">{history.error}</p>}
                    {history.notice && <p className="ssh-linker-status">{history.notice}</p>}
                    {!history.loading && history.changes?.length > 0 && (
                        <>
                            <p className="ssh-linker-status">What changed · last 7 days</p>
                            <div className="ssh-linker-list ssh-changes-list">
                                {history.changes.map(group => {
                                    const when = formatRestorePointTime(new Date(group.to).toISOString())
                                    const what = describeChangeGroup(group)
                                    return (
                                        <div key={`${group.actor?.subject || 'unknown'}-${group.from}`} className="ssh-linker-item ssh-change-item">
                                            <span className="ssh-linker-select" title={`${when} · ${what}`}>
                                                <span>{when}<br />{what}</span>
                                            </span>
                                        </div>
                                    )
                                })}
                            </div>
                            <p className="ssh-linker-status">Restore points</p>
                        </>
                    )}
                    {!history.loading && !history.error && history.items.length === 0 && (
                        <p className="ssh-linker-status">No restore points yet — one is kept before every change someone makes here.</p>
                    )}
                    {!history.loading && history.items.length > 0 && (
                        <div className="ssh-linker-list">
                            {history.items.map(point => {
                                const when = formatRestorePointTime(point.takenAt)
                                const what = describeRestorePoint(point)
                                // Two lines, not one ellipsis: on a card this narrow a
                                // single line cut off the one thing a row is for — whose.
                                return (
                                    <div key={point.id} className="ssh-linker-item">
                                        <span className="ssh-linker-select" title={`${when} · ${what}`}>
                                            <span>{when}<br />{what}</span>
                                        </span>
                                        <button
                                            className="ssh-linker-rename-btn"
                                            disabled={Boolean(history.busyId)}
                                            onClick={() => handleRestoreSnapshot(space, point)}
                                            title="Put the space back to this point"
                                        >
                                            {history.busyId === point.id ? 'Restoring…' : 'Restore'}
                                        </button>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                    <div className="ssh-linker-footer">
                        <button className="ssh-card-btn" onClick={() => setHistory(null)}>
                            Close
                        </button>
                    </div>
                </div>
            )}

            {machineInvite === space.id && (
                <div
                    className="ssh-project-linker"
                    role="presentation"
                    // The panel opens under eight rows of buttons, below the fold on a normal screen: bring it into view.
                    ref={el => { if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' }) }}
                    onClick={e => e.stopPropagation()}
                    onKeyDown={e => e.stopPropagation()}
                >
                    <InviteAMachine space={space.id} onBack={() => setMachineInvite(null)} />
                </div>
            )}

            {github?.spaceId === space.id && (
                <div className="ssh-github-panel" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    {github.loading
                        ? <p className="ssh-linker-status">Loading…</p>
                        : <GithubSyncSection space={space} projects={github.projects} />}
                </div>
            )}

            {isLinking && (
                <div className="ssh-project-linker" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    {linker.loading && <LoadingScreen variant="inline" label="Loading projects" text="loading projects" />}
                    {linker.error && <p className="ssh-linker-status ssh-linker-error">{linker.error}</p>}
                    {!linker.loading && !linker.error && linker.projects.length === 0 && (
                        <p className="ssh-linker-status">No projects yet — open this space to make one.</p>
                    )}
                    {!linker.loading && linker.projects.length > 0 && (
                        <div className="ssh-linker-list">
                            {linker.projects.map(p => (
                                <div key={p.id} className={`ssh-linker-item${space.publishedProjectId === p.id ? ' is-linked' : ''}`}>
                                    {linker.renamingId === p.id ? (
                                        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
                                        <form
                                            className="ssh-linker-rename-form"
                                            onSubmit={e => { e.preventDefault(); handleSubmitRenameProject(p.id) }}
                                            onClick={e => e.stopPropagation()}
                                            onKeyDown={e => e.stopPropagation()}
                                        >
                                            <input
                                                className="ssh-linker-rename-input"
                                                ref={el => el?.focus()}
                                                value={linker.renameValue}
                                                onChange={e => setLinker(prev => prev ? { ...prev, renameValue: e.target.value } : prev)}
                                                onKeyDown={e => e.key === 'Escape' && setLinker(prev => prev ? { ...prev, renamingId: null } : prev)}
                                            />
                                            <button className="ssh-card-btn" type="submit">Save</button>
                                            <button className="ssh-card-btn" type="button" onClick={() => setLinker(prev => prev ? { ...prev, renamingId: null } : prev)}>✕</button>
                                        </form>
                                    ) : (
                                        <>
                                            <button
                                                className="ssh-linker-select"
                                                onClick={() => handleLinkProject(space.id, p.id)}
                                                title="Use as published project"
                                            >
                                                <span className="ssh-linker-label">{p.title || 'Untitled'}</span>
                                                {space.publishedProjectId === p.id && <span className="ssh-linker-check">linked</span>}
                                            </button>
                                            <button
                                                className="ssh-linker-rename-btn"
                                                onClick={e => handleStartRenameProject(p, e)}
                                                title="Rename project"
                                            >
                                                Rename
                                            </button>
                                        </>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="ssh-linker-footer">
                        {!linker.loading && space.publishedProjectId && (
                            <button
                                className="ssh-card-btn ssh-card-btn--danger"
                                onClick={() => handleLinkProject(space.id, null)}
                            >
                                Unlink
                            </button>
                        )}
                        <button className="ssh-card-btn" onClick={() => setLinker(null)}>
                            Close
                        </button>
                    </div>
                </div>
            )}
                {canManage(space) && domainsSpaceId === space.id && (
                    <SpaceDomainPanel space={space} onClose={() => setDomainsSpaceId(null)} />
                )}
            </>
        )
    }

    // The two featured shelves are a PAIR — the room everyone shares beside the one
    // that is yours — and only earn their own row when both are there. Alone, a
    // single card claimed a half-width row with the whole rest of the screen empty
    // beside it, which is what made the first thing on the page the worst-looking
    // thing on it. On its own it joins the grid as the first card instead, exactly
    // as it already does on a visitor's page, and carries its line on the card.
    const featuredCards = [openShelfCard, sandboxShelfCard].filter(Boolean)
    const pairFeatured = featuredCards.length === 2
    const mergedRest = pairFeatured ? arrangedRest : [...featuredCards, ...arrangedRest]

    const shelves = isVisitor
        ? [visitorSpaces.length > 0 && { key: 'spaces', label: null, hint: null, items: visitorSpaces }].filter(Boolean)
        : [
            pairFeatured && { key: 'open', label: 'Open Space', hint: OPEN_SPACE_HINT, items: [openShelfCard] },
            pairFeatured && { key: 'sandbox', label: 'Your sandbox', hint: SANDBOX_HINT, items: [sandboxShelfCard] },
            mergedRest.length > 0 && { key: 'spaces', label: 'Your spaces', hint: null, items: mergedRest }
        ].filter(Boolean)

    // On a phone the top is one line, and what it has no room for waits behind More.
    const bar = onPhone ? phoneParts({
        destinations: surfaceDestinations({ isLocalInstall }),
        isLocalInstall,
        own: {
            add: isAccount && canCreateSpace ? { ...addSpace, makesSpace: false, href: undefined, disabled: isBusy, onPress: () => setCreatingTitle('') } : null,
            more: isAccount ? [
                ...homeDoorParts(handedDoors || ownDoors),
                { key: 'open-file', label: openingFile ? 'Opening…' : 'Open a file', disabled: isBusy || openingFile, onPress: handlePickFile },
                trash.spaces.length > 0 ? { key: 'trash', label: `Trash · ${trash.spaces.length}`, on: showTrash, onPress: () => setShowTrash(v => !v) } : null
            ] : []
        }
    }) : null

    return (
        <Box component="main" className="studio-shell-root ssh-root">
            {bar && <PhoneBar {...bar} here="spaces" facts={phoneFacts()} />}
            <Container maxWidth="xl" sx={{ py: { xs: 3, md: 4 } }}>
                <div className="ssh-top-row">
                    <div>
                        <p className="ssh-eyebrow">di.iiii</p>
                        <h1 className="ssh-title">spaces</h1>
                    </div>
                    <div className="ssh-actions">
                        {!onPhone && <HomeDoorLinks home={ownDoors} className="ssh-card-btn" />}
                        {spaces.length > 0 && (
                            <div className="ssh-view-toggle" role="group" aria-label="Spaces view">
                                <button type="button" className={viewMode === 'grid' ? 'on' : ''} onClick={() => selectView('grid')} aria-pressed={viewMode === 'grid'}>Grid</button>
                                <button type="button" className={viewMode === 'list' ? 'on' : ''} onClick={() => selectView('list')} aria-pressed={viewMode === 'list'}>List</button>
                                <button type="button" className={viewMode === 'map' ? 'on' : ''} onClick={() => selectView('map')} aria-pressed={viewMode === 'map'}>Map</button>
                            </div>
                        )}
                        {!onPhone && isAccount && trash.spaces.length > 0 && (
                            <button
                                type="button"
                                className={`ssh-card-btn${showTrash ? ' ssh-card-btn--active' : ''}`}
                                aria-expanded={showTrash}
                                onClick={() => setShowTrash(v => !v)}
                                title="Spaces you deleted, held for 30 days"
                            >
                                Trash · {trash.spaces.length}
                            </button>
                        )}
                        {isAccount && (
                            <>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".diiii,.tar.gz"
                                    onChange={handleFileChosen}
                                    style={{ display: 'none' }}
                                />
                                {!onPhone && (
                                    <button
                                        className="ssh-card-btn"
                                        onClick={handlePickFile}
                                        disabled={isBusy || openingFile}
                                        title="Open a space someone saved as a file"
                                    >
                                        {openingFile ? 'Opening…' : 'Open a file'}
                                    </button>
                                )}
                            </>
                        )}
                        {isAccount ? (
                            creatingTitle === null || !canCreateSpace ? (
                                onPhone && canCreateSpace ? null : canCreateSpace ? (
                                    <button
                                        className="ssh-btn-create"
                                        onClick={() => setCreatingTitle('')}
                                        disabled={isBusy}
                                    >
                                        + New space
                                        {Number.isFinite(spaceLimit) && (
                                            <span className="ssh-quota"> · {ownedSpaceCount}/{spaceLimit}</span>
                                        )}
                                    </button>
                                ) : (
                                    <span className="ssh-quota-full" title="Delete a space to make room">
                                        Space limit reached ({ownedSpaceCount}/{spaceLimit})
                                    </span>
                                )
                            ) : (
                                <form
                                    className="ssh-new-form"
                                    onSubmit={e => { e.preventDefault(); submitCreate(creatingTitle) }}
                                >
                                    <input
                                        className="ssh-new-input"
                                        ref={el => el?.focus()}
                                        placeholder="Space name"
                                        value={creatingTitle}
                                        onChange={e => setCreatingTitle(e.target.value)}
                                        onKeyDown={e => e.key === 'Escape' && setCreatingTitle(null)}
                                    />
                                    <button className="ssh-btn-create" type="submit">Create</button>
                                    <button
                                        className="ssh-btn-create ssh-btn-scan"
                                        type="button"
                                        onClick={() => submitCreate(creatingTitle, 'scan')}
                                        title="Make the space and open the camera, so the place walks straight in"
                                    >Scan a place</button>
                                    <button className="ssh-btn-cancel" type="button" onClick={() => setCreatingTitle(null)}>✕</button>
                                </form>
                            )
                        ) : providers === null ? (
                            <button className="ssh-btn-signin" onClick={handleSignIn}>
                                Sign in to create
                            </button>
                        ) : (
                            <div className="ssh-actions">
                                {providers.github && (
                                    <a className="ssh-btn-signin" href={getOAuthUrl('github')}>Continue with GitHub</a>
                                )}
                                {providers.google && (
                                    <a className="ssh-btn-signin" href={getOAuthUrl('google')}>Continue with Google</a>
                                )}
                                {telegramSignInUrl(providers) && (
                                    <a
                                        className="ssh-btn-signin"
                                        href={telegramSignInUrl(providers)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >Continue with Telegram</a>
                                )}
                                {!providers.github && !providers.google && !telegramSignInUrl(providers) && (
                                    <span className="ssh-quota-full">No sign-in providers configured.</span>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                <HomeDoorsPanel home={ownDoors} />
                {isAccount && showTrash && (
                    <SpaceTrashPanel
                        trash={trash}
                        onClose={() => setShowTrash(false)}
                        onChanged={async () => { await Promise.all([loadSpaces(), loadTrash()]) }}
                    />
                )}
                {deleteUi}
                {askDialog}

                {isGuest && (
                    <p className="ssh-guest-banner">
                        Guest session — step into any space here, or sign in to make one that is yours.
                    </p>
                )}

                {status === 'loading...' && <LoadingScreen variant="inline" label="Loading" text="loading" />}
                {status && status !== 'loading...' && (
                    <p className={`ssh-status${/error|could not/i.test(status) ? ' ssh-status-error' : ''}`} role="status">
                        {status}
                    </p>
                )}

                {/* Arrange and filter. Hidden on the map (which has its own spatial
                    ordering) and while there are few enough spaces that the
                    controls would be more work than the looking. */}
                {viewMode !== 'map' && (arrangeable.length > 3 || stateCounts.archived > 0) && (
                    <div className="ssh-arrange-bar">
                        <div className="ssh-arrange" role="group" aria-label="Arrange spaces">
                            <span className="ssh-arrange-label">Arrange</span>
                            {ARRANGE_MODES.map(mode => (
                                <button
                                    key={mode.key}
                                    type="button"
                                    className={arrange === mode.key ? 'on' : ''}
                                    aria-pressed={arrange === mode.key}
                                    onClick={() => selectArrange(mode.key)}
                                >{mode.label}</button>
                            ))}
                        </div>
                        <div className="ssh-filter" role="group" aria-label="Show which spaces">
                            {visibleFilterModes.map(mode => (
                                <button
                                    key={mode.key}
                                    type="button"
                                    className={activeFilterMode === mode.key ? 'on' : ''}
                                    aria-pressed={activeFilterMode === mode.key}
                                    disabled={stateCounts[mode.key] === 0 && mode.key !== 'all'}
                                    onClick={() => selectFilter(mode.key)}
                                >{mode.label}<span className="ssh-filter-count">{stateCounts[mode.key]}</span></button>
                            ))}
                        </div>
                    </div>
                )}

                {viewMode !== 'map' && arrangeable.length > 0 && listSpaces.length === 0 && (
                    <p className="ssh-empty-filter">
                        Nothing is in that state.{' '}
                        <button type="button" className="ssh-link-btn" onClick={() => selectFilter('all')}>Show all {stateCounts.all}</button>
                    </p>
                )}

                {/* Same set the grid counts and lists — `arrangeable`, not the
                    raw `spaces` state. A visitor's own private sandbox is
                    excluded from the grid ("not one of the spaces to visit",
                    above); the map drew straight from `spaces` and so held one
                    more node than the grid showed cards, the same page
                    reporting two different totals for what should be one set. */}
                {viewMode === 'map' && arrangeable.length > 0 && (
                    <SpaceConstellation
                        spaces={arrangeable.filter(s => !isArchived(s))}
                        defaultSpaceId={defaultSpaceId}
                        openSpaceId={openSpaceId}
                        canManage={canManage}
                        onOpen={(space) => openCard(space)}
                        onRename={async (space, next) => {
                            try {
                                await updateServerSpace(space.id, { label: next })
                                await loadSpaces()
                            } catch (err) {
                                alert(err.message || 'Could not rename space.')
                            }
                        }}
                        onDelete={handleDelete}
                        onTogglePublic={handleTogglePublic}
                        onCopyLink={handleCopyLiveLink}
                        onLinkProject={handleLinkProject}
                        copiedLiveId={copiedLiveId}
                    />
                )}

                {/* .ssh-shelves-grid places Open Space / Your sandbox side by
                    side from ~1024px up via grid-column on .ssh-shelf--open /
                    .ssh-shelf--sandbox (see the CSS) -- they're a pair, the one
                    everyone shares and the one that is yours, and stacking them
                    in a single 480px column left roughly 900px of nothing beside
                    them on a wide screen. The rest/collapsed shelf always spans
                    both columns, sitting under the pair. Below 1024 all three
                    stack exactly as before (grid-template-columns: 1fr). */}
                {/* The list. Same spaces, same order as the grid — one row each, so
                    twenty-two of them can be read without scrolling past pictures.
                    State is the word a visitor would use, not the flag name. */}
                {viewMode === 'list' && listSpaces.length > 0 && (
                    <div className="ssh-list">
                        <div className="ssh-list-head" aria-hidden="true">
                            <span>space</span><span>what opens</span><span>state</span><span></span>
                        </div>
                        {listSpaces.map(space => {
                            const state = spaceState(space)
                            // One name per space (utils/spaceNames.js): the row
                            // names the space once, and says the door's title only
                            // to an account, only where it differs from the name.
                            // A card whose face is a coded work shows that work's front page, so
                            // naming the published project under it would caption the wrong thing.
                            const doorTitle = buildSpaceFacePath(space) !== buildSpaceDoorPath(space)
                                ? null
                                : doorTitleForCard({ space, projectTitle: projectTitles[space.publishedProjectId], isVisitor })
                            const stateWord = isArchived(space) ? 'archived'
                                : state === 'open' ? 'open to anyone'
                                : state === 'nodoor' ? 'no door' : 'only you'
                            return (
                                <Fragment key={space.id}>
                                <div
                                    data-space-id={space.id}
                                    className="ssh-list-row"
                                    role="button"
                                    tabIndex={0}
                                    onClick={(event) => openCard(space, event.currentTarget)}
                                    onKeyDown={e => e.key === 'Enter' && openCard(space, e.currentTarget)}
                                >
                                    <span className="ssh-list-name">
                                        <b>{spaceName(space)}</b>
                                        {/* The id was a second copy of the name on
                                            almost every row ("Drum Rhythms" over
                                            "drum-rhythms"). The map dropped it first;
                                            the address is one click away on Live. A
                                            sandbox keeps its word: that is its kind,
                                            not its name. */}
                                        {space.kind === 'sandbox' && <span className="ssh-list-id">sandbox</span>}
                                    </span>
                                    <span className="ssh-list-project">
                                        {doorTitle
                                            || (space.publishedProjectId
                                                ? <span className="ssh-list-none">the space itself</span>
                                                : <span className="ssh-list-none">nothing published</span>)}
                                    </span>
                                    <span className={`ssh-list-state ssh-list-state--${state}`}>{stateWord}</span>
                                    <span className="ssh-list-acts" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                                        {/* on a phone the row itself is the button, and its two others need the width */}
                                        {!onPhone && <button type="button" className="ssh-card-btn" onClick={() => openCard(space)}>Open</button>}
                                        {canManage(space) && (
                                            <button
                                                type="button"
                                                className={`ssh-card-btn${manageId === space.id ? ' ssh-card-btn--active' : ''}`}
                                                data-act="manage"
                                                aria-expanded={manageId === space.id}
                                                onClick={() => setManageId(id => (id === space.id ? null : space.id))}
                                            >{manageId === space.id ? 'Done' : 'Manage'}</button>
                                        )}
                                        {space.isPublic && (
                                            <a className="ssh-card-btn" href={buildSpaceDoorPath(space)} onClick={e => e.stopPropagation()}>Live</a>
                                        )}
                                    </span>
                                </div>
                                {canManage(space) && manageId === space.id && (
                                    <div className="ssh-list-manage" data-space-id={space.id}>{renderManage(space)}</div>
                                )}
                                </Fragment>
                            )
                        })}
                    </div>
                )}

                {viewMode === 'grid' && (
                <div className="ssh-shelves-grid">
                {shelves.map(({ key, label, hint, items }) => {
                    const featured = key === 'open' || key === 'sandbox'

                    return (
                    <section key={key} className={`ssh-shelf ssh-shelf--${key}`}>
                        {label && (
                            <p className="ssh-shelf-label">
                                {label}
                                {hint ? <span className="ssh-shelf-hint"> — {hint}</span> : null}
                            </p>
                        )}
                        <div className={`ssh-spaces-grid${featured ? ' ssh-featured-grid' : ''}${isVisitor ? ' ssh-spaces-grid--visitor' : ''}`}>
                        {items.map((space) => {
                            const isMain = space.id === defaultSpaceId
                            // A card whose face is a coded work shows that work's front page, so
                            // naming the published project under it would caption the wrong thing.
                            const doorTitle = buildSpaceFacePath(space) !== buildSpaceDoorPath(space)
                                ? null
                                : doorTitleForCard({ space, projectTitle: projectTitles[space.publishedProjectId], isVisitor })
                            const showViewOnly = space.isPublic && !canEnter(space) && !isVisitor

                            // On a phone a space is its picture and its name; its dots open the whole card.
                            const opened = manageId === space.id
                            const brief = onPhone && !opened

                            return (
                                <div
                                    key={space.id}
                                    data-space-id={space.id}
                                    className={`ssh-space-card${brief ? ' ssh-space-card--brief' : ''}`}
                                    role="presentation"
                                    onClick={(event) => openCard(space, event.currentTarget)}
                                >
                                    {/* One name per space (utils/spaceNames.js). The header
                                        used to open with the id in mono — "drum-rhythms"
                                        above "Drum Rhythms" above "Project: Drum Rhythms",
                                        the same words three times on six of thirteen cards.
                                        The name below is the one name; the address is
                                        printed, as an address, on the live-link row. A
                                        sandbox keeps its word, which is a kind, not a name. */}
                                    {!brief && (space.kind === 'sandbox' || isMain || space.isPublic || showViewOnly) && (
                                        <div className="ssh-card-header">
                                            {space.kind === 'sandbox' && <span className="ssh-space-id">sandbox</span>}
                                            {isMain && <span className="ssh-badge-main" title="This space is what opens at the site’s own address">Front door</span>}
                                            {space.isPublic && <span className="ssh-badge-live">Live</span>}
                                            {/* "View live" tells an account which of the spaces on
                                                its page it cannot edit. On a visitor's page that is
                                                every card, so it says nothing and wraps the header
                                                onto two lines — Live alone carries it there. */}
                                            {showViewOnly && <span className="ssh-badge-viewonly">View live</span>}
                                        </div>
                                    )}
                                    {(() => {
                                        const isLive = !onPhone && liveSpaceId === space.id
                                        // isPublic alone, NOT isPublic && publishedProjectId.
                                        // SpaceCardPreview embeds the SPACE's own live route
                                        // (its door path + `?preview=1`) — it never
                                        // needed a published project, and the extra condition
                                        // blanked exactly one card: the Open Space, which is the
                                        // first card a visitor sees and the room the whole
                                        // product points at. It has no published project because
                                        // it is the communal scene itself, and /open renders it
                                        // fine. Every other public space happened to have one,
                                        // so the gate looked correct for two years of cards.
                                        // isPublic is also what makes a picture clickable: only a
                                        // public space has a live route worth making interactive.
                                        // On a phone the picture is the way in, like the rest of the tile: a room
                                        // running inside half a phone's width is no use to a thumb.
                                        const canGoLive = space.isPublic
                                        const canPress = canGoLive && !onPhone
                                        // A sandbox is never public, so it never gets a live
                                        // preview or (short of the owner uploading one, which the
                                        // card actions never offer a sandbox) a custom image — next
                                        // to the Open Space's picture it read as broken rather than
                                        // as "empty on purpose". Draw the absence instead: same
                                        // frame, one muted line, no image request.
                                        // A cover image whose asset is gone (algovrithm's is
                                        // 404 on prod) drew the browser's broken-image glyph in
                                        // the card. Fall back to the space's own live preview
                                        // the moment the image fails, so the grid never shows a
                                        // torn picture to a visitor.
                                        const coverAssetId = brokenCovers.has(space.id) ? null : space.previewImageAssetId
                                        const isEmptySandbox = space.kind === 'sandbox' && !canGoLive && !coverAssetId
                                        if (!isLive && !canGoLive && !coverAssetId && (!isEmptySandbox || brief)) {
                                            return brief ? <div className="ssh-card-preview" aria-hidden="true"><NoPicture /></div> : null
                                        }
                                        return (
                                            <div
                                                className={`ssh-card-preview${isLive ? ' ssh-card-preview--live' : ''}${isEmptySandbox ? ' ssh-card-preview--empty' : ''}`}
                                                aria-hidden={!isLive && !canGoLive && !isEmptySandbox ? 'true' : undefined}
                                                role={!isLive && canPress ? 'button' : undefined}
                                                tabIndex={!isLive && canPress ? 0 : undefined}
                                                aria-label={!isLive && canPress ? `Make ${space.label || space.id} interactive` : undefined}
                                                onClick={!isLive && canPress ? (e) => { e.stopPropagation(); setLiveSpaceId(space.id) } : undefined}
                                                onKeyDown={!isLive && canPress ? (e) => { if (e.key === 'Enter') { e.stopPropagation(); setLiveSpaceId(space.id) } } : undefined}
                                            >
                                                {isLive ? (
                                                    <SpaceCardLive
                                                        doorPath={buildSpaceFacePath(space)}
                                                        label={space.label || space.id}
                                                        onRelease={() => releaseLive(space.id)}
                                                    />
                                                ) : coverAssetId ? (
                                                    <img
                                                        src={getServerSpaceAssetUrl(space.id, coverAssetId, { width: 480 })}
                                                        alt=""
                                                        loading="lazy"
                                                        onError={() => setBrokenCovers(prev => {
                                                            if (prev.has(space.id)) return prev
                                                            const next = new Set(prev)
                                                            next.add(space.id)
                                                            return next
                                                        })}
                                                    />
                                                ) : isEmptySandbox ? (
                                                    <p className="ssh-card-preview-empty-line">nothing in it yet — open it and put something in</p>
                                                ) : (
                                                    <SpaceCardPreview doorPath={buildSpaceFacePath(space)} label={space.label || space.id} blurb={space.blurb} brief={brief} />
                                                )}
                                            </div>
                                        )
                                    })()}
                                    <p className="ssh-space-label">
                                        {/* The card's one link (keyboard and screen reader).
                                            A click anywhere else on the card is a mouse bonus. */}
                                        <a
                                            className="ssh-space-open"
                                            href={space.kind === 'sandbox' ? buildStudioHubPath(space.id) : buildSpaceFacePath(space)}
                                            onClick={e => {
                                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return
                                                e.preventDefault()
                                                e.stopPropagation()
                                                openCard(space, e.currentTarget.closest('.ssh-space-card'))
                                            }}
                                        >{spaceName(space)}</a>
                                        {onPhone && (
                                            <button
                                                type="button"
                                                className="ssh-card-dots"
                                                aria-label={`${opened ? 'Close' : 'More about'} ${spaceName(space)}`}
                                                aria-expanded={opened}
                                                onClick={e => { e.stopPropagation(); setManageId(opened ? null : space.id) }}
                                            >{opened ? '✕' : '⋯'}</button>
                                        )}
                                    </p>
                                    {!brief && <>
                                    {/* What the space is, in its owner's words. 10 of 11
                                        public cards said nothing about what was inside
                                        (audit 2026-10-21, G23). */}
                                    {space.blurb && (
                                        <p className="ssh-space-tagline ssh-space-blurb">{space.blurb}</p>
                                    )}
                                    {/* In a visitor's single grid the Open Space is one card
                                        among the others, so it carries its own line instead of
                                        a shelf heading above it. */}
                                    {(featured && hint) || space.id === openSpaceId || space.kind === 'sandbox' ? (
                                        <p className="ssh-space-tagline">
                                            {featured ? hint : (space.kind === 'sandbox' ? SANDBOX_HINT : OPEN_SPACE_HINT)}
                                        </p>
                                    ) : null}
                                    {/* The door's title, to its owner, only where it is
                                        not the space's name again. A visitor never sees
                                        it: a card is the way into the SPACE, and a space
                                        that opens straight into one piece has nothing to
                                        add by naming the piece. */}
                                    {doorTitle && (
                                        <p className="ssh-space-project">Opens on: {doorTitle}</p>
                                    )}
                                    {/* What the space HOLDS: "26 projects · 2 published".
                                        A card named only the project its door opens on,
                                        so a space with none — the Open Space above all —
                                        read as empty with everything made in it hidden.
                                        The server sends the counts only for a space this
                                        person may enter; zero is an answer too. */}
                                    {Number.isFinite(space.projectCount) && (
                                        <p className="ssh-space-project">
                                            {describeSpaceHolds(space)}
                                        </p>
                                    )}
                                    {/* A card opens the space's one door. Everything
                                        else the space holds had no address anybody
                                        would click — 114 projects on this copy, most
                                        of them behind front pages nothing linked to.
                                        One line, under the name, on every card whose
                                        space this visitor is allowed into. */}
                                    {(space.isPublic || canEnter(space)) && (
                                        <p className="ssh-space-inside">
                                            <a
                                                href={buildSpaceContentsPath(spaceAddressOf(space))}
                                                onClick={e => e.stopPropagation()}
                                            >Everything inside</a>
                                        </p>
                                    )}
                                    {space.publishedProjectId && !space.isPublic && (
                                        <p className="ssh-space-warning">
                                            ⚠ Not public — visitors will see a login wall, not the project.
                                            {canManage(space) && (
                                                <button className="ssh-card-btn" onClick={e => handleTogglePublic(space, e)}>
                                                    Make public
                                                </button>
                                            )}
                                        </p>
                                    )}
                                    {space.isPublic && (
                                        <div className="ssh-live-link" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                                            <a
                                                className="ssh-live-url"
                                                href={getSpaceShareUrl(space.id)}
                                                target="_blank"
                                                rel="noreferrer"
                                            >
                                                {getSpaceShareUrl(space.id)}
                                            </a>
                                            <button className="ssh-card-btn" onClick={e => handleCopyLiveLink(space, e, 'platform')}>
                                                {copiedLiveId === space.id ? 'Copied' : 'Copy'}
                                            </button>
                                        </div>
                                    )}
                                    {space.isPublic && space.domain && (
                                        <div className="ssh-live-link ssh-live-link--domain" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                                            <a
                                                className="ssh-live-url"
                                                href={getSpaceShareUrl(space.id, space.domain)}
                                                target="_blank"
                                                rel="noreferrer"
                                            >
                                                {getSpaceShareUrl(space.id, space.domain)}
                                            </a>
                                            <button className="ssh-card-btn" onClick={e => handleCopyLiveLink(space, e, 'domain')}>
                                                {copiedDomainId === space.id ? 'Copied' : 'Copy'}
                                            </button>
                                        </div>
                                    )}

                                    </>}
                                    {!brief && (canManage(space) || (canEnter(space) && space.kind !== 'sandbox')) && (
                                        <div className="ssh-card-manage" role="presentation" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                                            {canEnter(space) && space.kind !== 'sandbox' && (
                                                <button
                                                    className="ssh-card-btn"
                                                    title="Open the Studio for this space to change what is in it"
                                                    onClick={e => editCard(space, e.currentTarget.closest('.ssh-space-card'))}
                                                >
                                                    Edit
                                                </button>
                                            )}
                                            {!onPhone && canManage(space) && (
                                            <button
                                                className={`ssh-card-btn${manageId === space.id ? ' ssh-card-btn--active' : ''}`}
                                                aria-expanded={manageId === space.id}
                                                onClick={() => setManageId(id => (id === space.id ? null : space.id))}
                                            >
                                                {manageId === space.id ? 'Done' : 'Manage'}
                                            </button>
                                            )}
                                        </div>
                                    )}
                                {renderManage(space)}
                                </div>
                            )
                        })}
                        </div>
                    </section>
                    )
                })}
                </div>
                )}

                {/* The sandbox is a scratch place of your own, not one of the
                    spaces to visit — one line under the grid, not half the
                    first screen announcing that it is empty. */}
                {viewMode === 'grid' && isVisitor && sandboxCard && (
                    <p className="ssh-sandbox-line">
                        <button
                            type="button"
                            className="ssh-sandbox-link"
                            onClick={() => openCard(sandboxCard)}
                        >
                            Your private sandbox
                        </button>
                        <span className="ssh-sandbox-line-hint">— only you see it</span>
                    </p>
                )}

                {lightingHere && (
                    <p className="ssh-tools-line">
                        <span className="ssh-tools-label">On this machine</span>
                        <a className="ssh-tools-link" href={lightingDeskPath()} target="_blank" rel="noreferrer">
                            Light
                            <span className="ssh-tools-newtab"> (opens in a new tab)</span>
                        </a>
                        <span className="ssh-tools-hint">— the lighting desk, for the rig in the room</span>
                    </p>
                )}

                {isAdmin && sandboxSummary && sandboxSummary.total > 0 && (
                    <div className="ssh-sandbox-row">
                        <span>
                            Guest sandboxes — {sandboxSummary.total} active
                            {sandboxSummary.stale > 0 ? `, ${sandboxSummary.stale} expired` : ''}
                        </span>
                        {sandboxSummary.stale > 0 && (
                            <button className="ssh-card-btn" onClick={handlePurgeSandboxes} disabled={isPurging}>
                                {isPurging ? 'Sweeping…' : 'Sweep expired'}
                            </button>
                        )}
                    </div>
                )}
            </Container>
        </Box>
    )
}
