import { nextRaiseOf } from '../utils/cardOrder.js'
import { useNotAnswering } from '../../sync/useSyncStatus.js'
import { HEADER_HEIGHT as CARD_HEADER_HEIGHT, PORT_ROW_HEIGHT as CARD_ROW_HEIGHT } from '../utils/cardGeometry.js'
import {
    DEVICE_TYPE, INSTALLATION_INTRO, INTRO_INSET, KIND_CARD_WIDTH, KIND_TYPE, FIRST_ARRANGEMENT, arrangementName, deviceNodeValues, edgeInArrangement, installationCount, installationCountText,
    installationSyncOps, installationWireStatus, isInstallationNode, isJoinedRecently, listArrangements, nextArrangementId,
    foundByKind, foldThings, installationMarker, isInstallationWriter, showsInstallationMenu, machineNodeId, NETWORK_NODE_ID
} from '../../project/installation/installation.js'
import { THING_GROUPS, createKindBook, documentKinds } from '../../project/installation/kinds.js'
import { OPENING_NARROW_WIDTH } from '../utils/openingView.js'
import { Fragment, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import PropertyInspector from './PropertyInspector.jsx'
import { useCueNodeFiring } from './useCueNodeFiring.js'
import { COLUMN_OPEN_DELAY_MS, clampColumnWidth, isPhoneWidth, readColumnWidth, writeColumnWidth } from '../utils/settingsColumn.js'
import DesktopWindow from './DesktopWindow.jsx'
import NodeAnatomyPanel from './NodeAnatomyPanel.jsx'
import NodePorts from './NodePorts.jsx'
import NodeInsideView, { insideMetaLine } from './NodeInsideView.jsx'
import { insideShowsGraph, insideViewKind } from '../utils/insideView.js'
import RawViewport from './RawViewport.jsx'
import RawGraphSurface from './RawGraphSurface.jsx'
import NodePalette from './NodePalette.jsx'
import TextPanelWindow from './TextPanelWindow.jsx'
import ListPanelWindow from './ListPanelWindow.jsx'
import ImagePanelWindow from './ImagePanelWindow.jsx'
import MonitorPanelWindow from './MonitorPanelWindow.jsx'
import WorldPanelWindow from './WorldPanelWindow.jsx'
import OutlinerPanelWindow from './OutlinerPanelWindow.jsx'
import CreatePanelWindow from './CreatePanelWindow.jsx'
import PublishPanelWindow from './PublishPanelWindow.jsx'
import ChatPanelWindow from './ChatPanelWindow.jsx'
import AgentChatPanelWindow from './AgentChatPanelWindow.jsx'
import WebcamSourcePanel from './WebcamSourcePanel.jsx'
import VideoFrameFeed from './VideoFrameFeed.jsx'
import TopNetworkFeed from './TopNetworkFeed.jsx'
import DeskPanelWindow from './DeskPanelWindow.jsx'
import TopInsidePanel from './topInside/TopInsidePanel.jsx'
import { isTopType } from '../../project/tops/topOperators.js'
import { DECK_INPUTS, VJ_DECK_TYPE, isPictureType, normalizeDeck, pictureIdOf, setBpm } from '../../project/tops/vjDeck.js'
import { useMachinePresence } from '../../project/tops/useMachinePresence.js'
import SoundAnalysisFeed from './SoundAnalysisFeed.jsx'
import LaserFileFeed from './LaserFileFeed.jsx'
import KeyboardFeed from './KeyboardFeed.jsx'
import VisitorFeed from './VisitorFeed.jsx'
import TiltFeed from './TiltFeed.jsx'
import { VISITOR_DEFAULTS } from '../../project/nodes/device.visitor/runtime.js'
import MidiOutFeed from './MidiOutFeed.jsx'
import BeatFeed from './BeatFeed.jsx'
import { MeshInFeed, MeshOutFeed } from './MeshFeeds.jsx'
import ButtonPanelWindow from './ButtonPanelWindow.jsx'
import PadPanelWindow from './PadPanelWindow.jsx'
import SliderPanelWindow from './SliderPanelWindow.jsx'
import MicSourcePanel from './MicSourcePanel.jsx'
import WorkStatusPanel from './WorkStatusPanel.jsx'
import AgentRunPanel from './AgentRunPanel.jsx'
import TimelinePanelWindow from './TimelinePanelWindow.jsx'
import KeeperPanelWindow from './KeeperPanelWindow.jsx'
import DmxOutPanelWindow from './DmxOutPanelWindow.jsx'
import DmxInPanelWindow from './DmxInPanelWindow.jsx'
import OscInPanelWindow from './OscInPanelWindow.jsx'
import OscOutPanelWindow from './OscOutPanelWindow.jsx'
import LaserOutPanelWindow from './LaserOutPanelWindow.jsx'
import RecorderPanelWindow from './RecorderPanelWindow.jsx'
import StillPanelWindow from './StillPanelWindow.jsx'
import MidiInputPanel from './MidiInputPanel.jsx'
import DirectorPanelWindow from './DirectorPanelWindow.jsx'
import VjDeckView from './vjDeck/VjDeckView.jsx'
import PerformDesk from '../../perform/PerformDesk.jsx'
import DeskPerformSwitch from '../../perform/DeskPerformSwitch.jsx'
import WindowsMenu from './WindowsMenu.jsx'
import useShowClock, { ShowClockContext } from '../../perform/useShowClock.js'
import RawHelpDialog from './RawHelpDialog.jsx'

const BarAccount = lazy(() => import('./BarAccount.jsx'))
import SurfaceBar from '../../components/SurfaceBar.jsx'
import { useProjectLayers } from '../../project/useProjectLayers.js'
import useLocalInstall from '../../hooks/useLocalInstall.js'
import useSpaceIdentity from '../../hooks/useSpaceIdentity.js'
import { isEmbedRequest, isPreviewRequest, signalPreviewReady } from '../../utils/previewMode.js'
import { useProjectStore } from '../../project/state/projectStore.js'
import { useProjectDocumentSync } from '../../project/hooks/useProjectDocumentSync.js'
import { useOpHistory } from '../../project/hooks/useOpHistory.js'
import { splitSelectionOps } from '../utils/localSelection.js'
import { cascadeCoincidentWindows, pickEscapeWindow } from '../utils/windowCascade.js'
import { useProjectPresence } from '../../project/hooks/useProjectPresence.js'
import { createEntityOfType, getInspectorSections } from '../../project/entityRegistry.js'
import { currentAuthor } from '../../project/authorship.js'
import useDeleteConfirm from '../../hooks/useDeleteConfirm.jsx'
import { createEdge, createNode, getCardMainField, getNodeFamily, getNodeType, isNodeMadeOfCode, operationLabelPatch } from '../../project/nodeRegistry.js'
import { deriveNodeInspectorSections } from '../../project/graph/nodeInspectorSections.js'
import { readNode } from '../../project/graph/nodeReading.js'
import { createFrameMemory, createNodeGraphContext, evaluateNodeInput, evaluateNodeInputs } from '../../project/graph/nodeGraphRuntime.js'
import { resolveScopeWorldNode } from '../utils/viewportWorldState.js'
import { hasClockNode } from '../../project/graph/useGraphClock.js'
import { useDocumentClock } from '../../project/graph/useDocumentClock.js'
import { useLampTypeVersion } from '../../project/nodes/light.lamp/useLampTypeVersion.js'
import { installClockSeek } from '../../project/graph/clockSeek.js'
import { isNodeInScope, useNodeGraphScope } from '../../project/graph/useNodeGraphScope.js'
import { buildNodeValues as buildNodeValuesForType } from '../../project/graph/nodeGraphAuthoring.js'
import { buildAllNodesExample } from '../../project/graph/examples/allNodesExample.js'
import { buildSceneExample } from '../../project/graph/examples/sceneExample.js'
import { STUDIO_TYPE_ID, buildStudioInterior } from '../../project/graph/studioNode.js'
import { buildStudioProjectPath, buildSpacesPath } from '../../studio/utils/studioRouting.js'
import { buildStudioGeoPath } from '../../studio/utils/geoScopeAddress.js'
import { buildWikiPath } from '../../utils/spaceRouting.js'

const getNodeRender = (node) => getNodeType(node?.typeId)?.render || 'hidden'
const isPanelNode = (node) => getNodeRender(node) === 'panel-2d'
// Which space a panel window lives in. Unpinned = the world, with the cards.
// Pinned = the screen, the old behaviour. On a phone everything is the
// screen: the clamp that fits a 680-wide default into 390px IS the layout
// there (the camp desks were authored against it), and a world window would
// walk straight out of it. Before the surface has published a viewport there
// is nothing to place through, so screen until then. One rule, read both
// where a window is rendered and where a new one is placed.
const isNarrowViewport = () => typeof window !== 'undefined' && window.innerWidth < RAW_NARROW_VIEWPORT
const panelWindowSpace = (frame, viewport) => (frame?.pinned || isNarrowViewport() || !viewport) ? 'screen' : 'world'

import { buildRawOutPath, buildRawProjectPath, buildRawProjectsPath, navigateToRawPath } from '../utils/rawRouting.js'
import { buildPerformPath } from '../../perform/performRouting.js'
import { buildObjectCards, buildScopeItems, thingBandBounds } from '../utils/objectCards.js'
import { DEFAULT_PROJECT_SPACE_ID, createProject, updateProjectDocument, uploadProjectAsset } from '../../project/services/projectsApi.js'
import { saveAssetFromFile } from '../../storage/assetStore.js'
import { describeRejectedFiles, partitionDroppedFiles, resolveDropScopeId } from '../utils/dropAsset.js'
import { RAW_NARROW_VIEWPORT, RAW_WINDOW_MINIMIZED_HEIGHT, RAW_WINDOW_PADDING, clampWindowFrame, getBottomReserve, getGraphEdgeInsets, getScopeMarkerTop, getWorkspaceTopInset, centreWindowFrame, placeNewWindowFrame, selectMountedPanelNodes } from '../utils/windowLayout.js'
import { CARD_WIDTH, cardHeight, getCardBox } from '../utils/cardGeometry.js'
import { settleCardStacks } from '../utils/cardStacks.js'
import { placeNewCard } from '../utils/cardPlacement.js'
import { pushBelowOpenFolds } from '../utils/foldPush.js'
import { FLOW_MIN_GAP, FLOW_ROW_GAP, flowColumns, flowInstallation, holdsSince, isFlowingCard, pinFlowOps, storedMoveTo } from '../utils/installationFlow.js'
import { readView, viewStoreKey } from '../utils/canvasView.js'
import { isPaletteSummons, readChosenZen, resolveZenPreference, writeZenPreference, liftAutoZen, isAutoZen } from '../utils/zenMode.js'
import {
    clearLocalWorkspaceDocument,
    readLocalWorkspaceDocument,
    writeLocalWorkspaceDocument
} from '../utils/localWorkspaceStorage.js'
import useWorkspaceLayout from '../utils/useWorkspaceLayout.js'
import { cycleFocus, isMaximised, maximiseFrame, restoreFrame } from '../utils/workspaceLayout.js'
import { peekRawEnterNode, clearRawEnterNode } from '../utils/rawEnterNodeHandoff.js'
import {
    detectDeviceType,
    getDefaultNodeScale,
    getAvailableScales
} from '../utils/deviceDetection.js'

const DISPLAY_NAME_KEY = 'dii.raw.displayName'
const NODE_SCALE_KEY = 'dii.raw.nodeScale'
const USER_ID_KEY = 'dii.raw.userId'

// The lane was called Seed until 2026-07-30, so anyone who used it before then
// has their display name, scale and stable presence id under `dii.seed.*`.
// Carry them over once instead of silently resetting the identity they picked.
const LEGACY_KEY_PREFIX = 'dii.seed.'
function migrateLegacyRawStorage() {
    // Runs at import time: blocked storage must not stop the whole bundle loading.
    try {
        if (typeof window === 'undefined' || !window.localStorage) return
        for (const key of [DISPLAY_NAME_KEY, NODE_SCALE_KEY, USER_ID_KEY]) {
            if (window.localStorage.getItem(key) !== null) continue
            const legacy = window.localStorage.getItem(LEGACY_KEY_PREFIX + key.slice('dii.raw.'.length))
            if (legacy !== null) window.localStorage.setItem(key, legacy)
        }
    } catch { /* storage blocked: identity just is not carried over */ }
}
migrateLegacyRawStorage()
const ROOT_WORLD_CARD_WIDTH = 160
const ROOT_WORLD_CARD_HEIGHT = 120
// Exported for the guard test: every key must name a REGISTERED type. The map
// used to carry six phantoms (view.assets/activity/project, legacy-world.*)
// naming Studio panels that were never made into node types.
export const WINDOW_DEFAULT_POSITIONS = {
    'universe.world':  { x: 120,  y: 60, width: 680, height: 480 },
    'view.inspector':  { x: 24,   y: 56, width: 320, height: 480 },
    'agent':           { x: 96,   y: 140, width: 420, height: 480 },
    'view.outliner':   { x: 24,   y: 56, width: 240, height: 360 },
    'view.library':    { x: 24,   y: 56, width: 260, height: 380 },
    'view.publish':    { x: 24,   y: 56, width: 300, height: 430 },
    'view.list':       { x: 24,   y: 56, width: 660, height: 560 },
}

const ACTIVE_MARKER_TYPE_IDS = ['world.light', 'world.environment', 'world.background', 'world.grid', 'world.camera']

// `frame` is passed in rather than read off the node: where a window sits is
// the person's own arrangement laid over the document's seed, and only the
// editor holds both halves. See utils/workspaceLayout.js.
const buildWindowStateFromNode = (node, index = 0, graphContext = null, windowFrame = null) => {
    const def = WINDOW_DEFAULT_POSITIONS[node.typeId] || { x: 96, y: 140, width: 360, height: 280 }
    const frame = windowFrame || node.values?.frame || {}
    const hasSavedPos = frame.x != null && frame.y != null
    // Cascade unpositioned windows by a STABLE per-node offset, not the list
    // index — index shifts when a sibling closes, which made every later
    // unpositioned window hop 32px.
    // …and spread in TWO dimensions over 16 slots: the old 8-slot 32px
    // staircase left concurrently-open windows ~90% overlapped whenever two
    // ids hashed near each other (audit 08-21, desk-07: three windows, one
    // pile). Still the stable per-node hash — never the list index.
    const cascadeSlot = hasSavedPos
        ? 0
        : Array.from(String(node.id)).reduce((sum, ch) => sum + ch.charCodeAt(0), index) % 16
    const cascadeX = hasSavedPos ? 0 : (cascadeSlot % 4) * 72
    const cascadeY = hasSavedPos ? 0 : Math.floor(cascadeSlot / 4) * 56
    return {
        id: node.id,
        title: frame.title || evaluateNodeInput(node, 'title', graphContext) || node.label,
        x: (frame.x ?? def.x) + cascadeX,
        y: (frame.y ?? def.y) + cascadeY,
        width: frame.width || def.width,
        height: frame.height || def.height,
        zIndex: frame.zIndex || 6,
        visible: frame.visible !== false,
        minimized: Boolean(frame.minimized),
        pinned: Boolean(frame.pinned),
        maximized: Boolean(frame.maximized)
    }
}

function BrowserPanelWindow({ node }) {
    const title = node.values?.title || node.label
    const url = node.values?.url || 'https://example.com'
    return (
        <div className="raw-browser-panel-window">
            <div className="raw-browser-panel-bar">
                <strong>{title}</strong>
                <span>{url}</span>
            </div>
            <iframe
                title={title}
                src={url}
                sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-modals"
            />
        </div>
    )
}

// The right region's updater for one occupant: true (or a toggle that comes
// out true) puts it there, replacing whatever stood there; false takes it away
// only if it is the one there.
const REGION_LABELS = { settings: 'Settings', help: 'Help', chat: 'Chat', outliner: 'Outliner', reading: 'Reading' }

const WINDOWLESS = new Set(['view.list', 'view.text'])

const regionUpdate = (id, value) => (current) => {
    const next = typeof value === 'function' ? value(current === id) : value
    if (next) return id
    return current === id ? null : current
}

export default function RawEditor({
    projectId,
    spaceId = DEFAULT_PROJECT_SPACE_ID,
    localStorageKey = '',
    seedOnFirstVisit = false,
    // The Perform line (src/perform/): { preset, from } from the address.
    // Set, the editor is the Perform desk — the same project, windows and op
    // log, with the patch canvas taken away and a preset choosing the windows.
    perform = null,
    // How long the settings column waits before it opens (see
    // settingsColumn.js). A prop so a test can hold the real delay.
    columnOpenDelayMs = COLUMN_OPEN_DELAY_MS
}) {
    const [displayName] = useState(() => {
        try {
            return window.localStorage.getItem(DISPLAY_NAME_KEY) || ''
        } catch {
            return ''
        }
    })
    const [paletteState, setPaletteState] = useState({
        open: false,
        placement: null
    })
    const [overflowOpen, setOverflowOpen] = useState(false)
    // The right region holds ONE occupant (audit 2026-10-05 §3.5): the
    // selected node's settings, or the outliner, chat or help. Opening one
    // replaces whatever stood there; it is a column in the layout, so nothing
    // floats over the canvas. null = the settings, when something is selected.
    const [regionPanel, setRegionPanel] = useState(null)
    const setHelpOpen = useCallback((value) => setRegionPanel(regionUpdate('help', value)), [])
    const setOutlinerOpen = useCallback((value) => setRegionPanel(regionUpdate('outliner', value)), [])
    const setChatOpen = useCallback((value) => setRegionPanel(regionUpdate('chat', value)), [])
    const helpOpen = regionPanel === 'help'
    const outlinerOpen = regionPanel === 'outliner'
    const chatOpen = regionPanel === 'chat'
    // N / F2 (input/keymap.js): each press opens the panel's name for typing.
    const [renameRequest, setRenameRequest] = useState(0)
    // Zen: nothing resident on the workspace. Read once, from this device's
    // preference, defaulting to on only for a workspace with no work in it —
    // see zenMode.js for why it is not document state.
    const zenWorkspaceKey = projectId || localStorageKey || 'default'
    const [zen, setZen] = useState(false)
    const zenReadRef = useRef(false)
    // The "what is it made of" sheet is a right-region occupant too
    // (audit 2026-10-05 §3.5), no longer a floating window.
    const anatomyOpen = regionPanel === 'reading'
    // Which node the sheet reads: null = the node you are inside (as before);
    // an id = a card middle-clicked on the canvas (TouchDesigner: middle-click
    // a node for its info). input/keymap.js 'reading'.
    const [anatomyNodeId, setAnatomyNodeId] = useState(null)
    // The canvas viewport as the graph surface publishes it — pan, zoom and
    // where the surface's box begins. Unpinned panel windows are placed
    // through it, which is what makes them part of the world.
    const [graphViewport, setGraphViewport] = useState(null)
    const handleViewportChange = useCallback((viewport) => setGraphViewport(viewport), [])
    const [readChatCount, setReadChatCount] = useState(0)
    const [readSpaceChatCount, setReadSpaceChatCount] = useState(0)
    // Where the windows are, for this person, on this device. The document
    // keeps the seed; this keeps the arrangement. utils/workspaceLayout.js.
    const workspaceLayout = useWorkspaceLayout({
        spaceId,
        projectId: projectId || localStorageKey || null,
        viewportWidth: typeof window === 'undefined' ? 1280 : window.innerWidth
    })
    const { frameOf, setLocalFrame: setLayoutFrame, forgetNodes: forgetWindowFrames } = workspaceLayout
    // The windows the person opened or raised in this session, oldest first —
    // the ones Escape may close, front-most first (Nodes audit F8). A window
    // the project opened with is its arrangement; Escape leaves it alone.
    const touchedWindowIdsRef = useRef([])
    const setLocalFrame = useCallback((nodeId, patch = {}) => {
        const touched = touchedWindowIdsRef.current.filter((id) => id !== nodeId)
        if (patch.visible === false) touchedWindowIdsRef.current = touched
        else if (patch.visible === true || patch.zIndex != null) touchedWindowIdsRef.current = [...touched, nodeId]
        setLayoutFrame(nodeId, patch)
    }, [setLayoutFrame])
    const [isWorldFullscreen, setIsWorldFullscreen] = useState(false)
    // Bumped after inserting a whole graph at once — tells the surface this
    // is the one moment a forced re-fit is a kindness, not a yank.
    const [fitSignal, setFitSignal] = useState(0)
    // Declared here because hostInspector's JSX is built partway down the
    // component and needs it; the effect that measures it lives further down,
    // next to the selection state it depends on.
    const scaffoldRef = useRef(null)
    // The settings column's width, remembered per browser, and whether the
    // window is phone-wide (then the column is a bottom sheet instead).
    const [columnWidth, setColumnWidth] = useState(() => readColumnWidth())
    const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 1280 : window.innerWidth))
    useEffect(() => {
        const onResize = () => setViewportWidth(window.innerWidth)
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    }, [])
    const columnPhone = isPhoneWidth(viewportWidth)
    const columnPx = clampColumnWidth(columnWidth, viewportWidth)

    const initialStoreState = useMemo(() => {
        if (projectId || !localStorageKey) return undefined
        const savedDocument = readLocalWorkspaceDocument(localStorageKey)
        if (savedDocument) return { document: savedDocument, version: 0 }
        // NO starter seed any more. The audit measured it: 71 words, two open
        // windows and a four-node demo installed as if they were your work —
        // while the true-empty state (13 words, one offer) was the cleanest
        // screen in the product and the one first-timers never saw. On a phone
        // the seeded windows collided with the cards outright. The demo lives
        // one tap away behind "Make me a scene", where choosing it is the
        // person's own act. seedOnFirstVisit stays accepted for compatibility;
        // it now means only "this route is a local canvas".
        return undefined
    }, [localStorageKey, projectId])

    const store = useProjectStore(initialStoreState)
    const { state, dispatch } = store
    const projectSync = useProjectDocumentSync({
        projectId,
        store,
        clientIdPrefix: 'raw-client',
        opIdPrefix: 'raw-op'
    })
    const { applyLocalOps: _applyLocalOps } = projectSync
    // Only a project that actually lives in a space has a space room. A local
    // canvas has no server document and no neighbours, so it gets no tabs.
    const chatSpaceId = projectId ? (spaceId || DEFAULT_PROJECT_SPACE_ID) : ''
    // ?preview=1 — this canvas is a PICTURE on somebody else's page (a Kit
    // card on /tools), not a person at work. It draws the project and follows
    // its edits, but announces nobody: a presence joined from a thumbnail is a
    // stranger who is not there, standing in the room for as long as the card
    // is on screen.
    const [isPreview] = useState(() => isPreviewRequest())
    const presence = useProjectPresence({
        projectId: isPreview ? '' : projectId,
        spaceId: chatSpaceId,
        displayName,
        displayNameStorageKey: DISPLAY_NAME_KEY,
        userIdStorageKey: USER_ID_KEY,
        anonymousLabel: 'Guest',
        userIdPrefix: 'raw-user'
    })
    const { requestDelete, deleteConfirm } = useDeleteConfirm()
    const spaceChatMessages = chatSpaceId ? (presence.spaceMessages || []) : null
    // Space first: alone in your own project, the four people you mean are in
    // the other projects.
    const [chatChannel, setChatChannel] = useState(chatSpaceId ? 'space' : 'project')
    const spaceChatCount = spaceChatMessages ? spaceChatMessages.length : 0
    useEffect(() => {
        if (chatOpen && chatChannel === 'project') setReadChatCount(presence.messages.length)
    }, [chatOpen, chatChannel, presence.messages.length])
    useEffect(() => {
        if (chatOpen && chatChannel === 'space') setReadSpaceChatCount(spaceChatCount)
    }, [chatOpen, chatChannel, spaceChatCount])
    // One badge over both rooms — the question the number answers is "is anyone
    // talking to me", and which of two tabs it landed in is the tab strip's job.
    // The room you are looking at is read by definition; the other one is not,
    // which is why the open panel can still carry a count.
    const unreadChatCount = ((chatOpen && chatChannel === 'project')
        ? 0
        : Math.max(0, presence.messages.length - readChatCount))
        + ((chatOpen && chatChannel === 'space')
            ? 0
            : Math.max(0, spaceChatCount - readSpaceChatCount))
    const localSaveFailedRef = useRef(false)
    const topbarRef = useRef(null)
    const [workspaceTop, setWorkspaceTop] = useState(168)
    const [nodeScale, setNodeScale] = useState(() => {
        try {
            const saved = window.localStorage.getItem(NODE_SCALE_KEY)
            if (saved) return parseFloat(saved)
        } catch {
            // Ignore
        }
        const deviceType = detectDeviceType()
        return getDefaultNodeScale(deviceType)
    })
    // Which card is selected is this viewer's, never the project's: the
    // selection half of every batch is held here and only the rest is synced
    // (see utils/localSelection.js — Nodes audit F4). Wrapped BELOW the history,
    // so an undo's inverse ops are split the same way.
    const [localSelectedNodeId, setLocalSelectedNodeId] = useState(null)
    const applySharedOps = useCallback((ops = [], options = {}) => {
        const { ops: shared, selection } = splitSelectionOps(ops)
        if (selection !== undefined) setLocalSelectedNodeId(selection)
        if (!shared.length) return undefined
        return _applyLocalOps(shared, options)
    }, [_applyLocalOps])
    const { applyLocalOps: applyHistoryOps, undo, redo } = useOpHistory({
        projectId,
        document: state.document,
        applyLocalOps: applySharedOps,
        ignoreTypes: ['setWorkspaceState', 'setShowState']
    })
    // The cards as the installation flow draws them now (null when nothing
    // flows). A batch that places a card first stores where every other card
    // is drawn, so nothing jumps (round 6 of #1430, installationFlow.js).
    const flowedRef = useRef(null)
    const applyLocalOps = useCallback((ops, options) => applyHistoryOps(pinFlowOps(ops, flowedRef.current), options), [applyHistoryOps])

    const document = state.document
    const isLocalWorkspace = !projectId
    const resolvedSpaceId = spaceId || document.projectMeta?.spaceId || DEFAULT_PROJECT_SPACE_ID
    // The one bar, on a project's canvas (the bare canvas draws its own, in
    // BlankNodeWorkspaceApp). Read here, drawn below once chrome is known.
    const localInstall = useLocalInstall()
    // A preview hides the same navigation an embedded window does.
    const [isEmbed] = useState(() => isEmbedRequest() || isPreviewRequest())
    const spaceIdentity = useSpaceIdentity(isLocalWorkspace ? null : resolvedSpaceId)
    // The node canvas is cards, not a WebGL canvas, so the app-wide paint
    // watcher (index.jsx) has nothing to see; the picture says itself when
    // the project it shows has arrived.
    useEffect(() => {
        if (isPreview && state.hasLoaded) signalPreviewReady(resolvedSpaceId)
    }, [isPreview, state.hasLoaded, resolvedSpaceId])
    // Memoized like `nodes`: the thing cards and the outliner rows are built
    // from it, and a fresh `[]` every render rebuilt both every render.
    const entities = useMemo(() => document.entities || [], [document.entities])
    const nodes = useMemo(() => document.nodes || [], [document.nodes])
    // The installation (src/project/installation/): this document's kinds (the
    // built-in ones and its own add-ons, read, never registered globally), and
    // the machines of the space kept in line with what each one lists.
    const kindBook = useMemo(() => createKindBook(documentKinds(nodes)), [nodes])
    const kindFound = useMemo(() => foundByKind(nodes), [nodes])
    const hasInstallation = useMemo(() => nodes.some(isInstallationNode), [nodes])
    const [installationWanted, setInstallationWanted] = useState(false)
    const [arrangement, setArrangement] = useState(FIRST_ARRANGEMENT)
    const [newArrangements, setNewArrangements] = useState([])
    // "new" marks what was plugged in since this canvas was last looked at.
    // Read when the canvas opens; written when it is LEFT (closed, hidden or
    // another project opened), so what arrived while it was in view is not
    // "new" on the next visit.
    const lookedKey = `di.installation.looked.${projectId || 'local'}`
    const [lookedAt] = useState(() => {
        let before
        try { before = Number(window.localStorage.getItem(lookedKey)) || 0 } catch { before = 0 }
        return before || Date.now()
    })
    useEffect(() => {
        const leave = () => { try { window.localStorage.setItem(lookedKey, String(Date.now())) } catch { /* private mode */ } }
        const onHide = () => { if (window.document.visibilityState === 'hidden') leave() }
        window.addEventListener('pagehide', leave)
        window.document.addEventListener('visibilitychange', onHide)
        return () => {
            window.removeEventListener('pagehide', leave)
            window.document.removeEventListener('visibilitychange', onHide)
            leave()
        }
    }, [lookedKey])
    const selectedEntity = entities.find((entity) => entity.id === state.selectedEntityId) || null
    // A selection whose node is gone (deleted here or by someone else) is no
    // selection — the document used to clear this inside deleteNodes.
    const selectedNode = nodes.find((node) => node.id === localSelectedNodeId) || null
    const selectedNodeId = selectedNode ? selectedNode.id : null
    const authoredNodes = nodes
    // Node-graph scope has no forced root type — the true document root
    // (currentScopeId === null) is a plain, always-available scope you can
    // place any node type directly into, same as any node's interior. Node 0
    // is an ordinary node, not an auto-created/auto-entered singleton (product
    // decision 2026-07-17 — see nodeRegistry.js/projectSchema.js comments).
    const scope = useNodeGraphScope({ nodes: authoredNodes })
    const { navStack, currentScopeId, enterNode: scopeEnterNode, navigateToScope: scopeNavigateToScope, reset: scopeReset, goToRoot: scopeGoToRoot } = scope

    // A shortcut can hand off a node to land inside via
    // sessionStorage (see rawEnterNodeHandoff.js for why this can't live in
    // the synced document). Peeked (non-destructive — StrictMode's dev-mode
    // double-invoke of lazy initializers means a destructive read here would
    // consume the value on the throwaway first pass and never see it on the
    // real one) once per mount, then re-checked on every `nodes` change until
    // the handed-off node actually shows up, since the document may still be
    // syncing from the server on first render. Cleared only once applied.
    const [pendingEnterNodeId, setPendingEnterNodeId] = useState(() => peekRawEnterNode(projectId))
    useEffect(() => {
        if (!pendingEnterNodeId) return
        if (authoredNodes.some((node) => node.id === pendingEnterNodeId)) {
            scopeGoToRoot(pendingEnterNodeId)
            clearRawEnterNode()
            setPendingEnterNodeId(null)
        }
    }, [pendingEnterNodeId, authoredNodes, scopeGoToRoot])
    // Panel windows are scoped exactly like graph cards. Before, this filtered
    // the whole document, so every universe.world node at any depth kept a live
    // <Canvas> mounted in every scope — see selectMountedPanelNodes.
    // A phone shows one window at a time (selectMountedPanelNodes' frontOnly).
    const [narrowWindows, setNarrowWindows] = useState(() => isNarrowViewport())
    useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onResize = () => setNarrowWindows(isNarrowViewport())
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    }, [])
    // List and Text windows no longer exist (audit 2026-10-05 §3.5): the card
    // is their read view and the inside view their editor, so no window can
    // stand over the column or a card. Not on a phone either: there the List
    // window opened with its × under the top bar, uncloseable, over the cards
    // (seen at 390×844, 2026-10-05).
    const visibleViewNodes = useMemo(
        () => selectMountedPanelNodes({
            nodes,
            isPanel: (node) => isPanelNode(node) && !WINDOWLESS.has(node.typeId),
            currentScopeId,
            isWorldFullscreen,
            frameOf,
            frontOnly: narrowWindows
        }),
        [nodes, currentScopeId, isWorldFullscreen, frameOf, narrowWindows]
    )
    // A layout outlives the windows it describes. Prune against what the
    // document actually holds, so a deleted node cannot keep a slot forever.
    const panelNodeIds = useMemo(
        () => nodes.filter((node) => isPanelNode(node)).map((node) => node.id).join(','),
        [nodes]
    )
    useEffect(() => {
        forgetWindowFrames(panelNodeIds ? panelNodeIds.split(',') : [])
    }, [panelNodeIds, forgetWindowFrames])

    const topZIndex = useMemo(
        () => Math.max(6, ...visibleViewNodes.map((node) => frameOf(node).zIndex || 1)),
        [visibleViewNodes, frameOf]
    )
    // Selection is visible only where it STANDS. The old filter was by node
    // TYPE against a retired World/View/Graph axis — with activeSurface
    // defaulting to 'world', selecting a panel node (Text, Image, Monitor)
    // yielded no inspector and no Delete at all, and a node selected in one
    // scope kept an armed Delete FAB after you walked somewhere it is not.
    const scopedSelectedNode = useMemo(
        () => (isNodeInScope(selectedNode, currentScopeId) ? selectedNode : null),
        [selectedNode, currentScopeId]
    )
    // Objects (document.entities) are root-scope citizens: the room draws them
    // at root, so that is where they can be picked and deleted.
    const scopedSelectedEntity = currentScopeId === null ? selectedEntity : null
    // Every node in the current scope gets a card, panel types included.
    //
    // Panel nodes used to be excluded here, which meant they had NO
    // representation on the canvas: they could not be selected, wired, moved or
    // deleted from the graph, and because graphCardEdges below drops any edge
    // whose endpoints are not both cards, a wire into `view.text`'s content was
    // invisible even though it was real and carrying a value. A node the graph
    // cannot draw is not really in the graph.
    //
    // It also made containers impossible: entering a node whose contents are
    // all panels showed an empty scope. The window and the card are two views
    // of one node — the window is the panel, the card is the node — which is
    // the same split TouchDesigner draws between a Panel COMP in the network
    // editor and the panel it renders.
    // How many nodes each node contains. A card with contents is a place you
    // can go; one without is not, and until now they looked identical — every
    // card wore the same chevron, so the chevron said nothing.
    const childCounts = useMemo(() => {
        const counts = new Map()
        for (const node of authoredNodes) {
            const parentId = node.parentId || null
            if (!parentId) continue
            counts.set(parentId, (counts.get(parentId) || 0) + 1)
        }
        return counts
    }, [authoredNodes])

    // A machine with a long list folds to its wired and new things and "N more"
    // (drawing only: the document keeps every row); a click on that row opens it.
    const [openCards, setOpenCards] = useState(() => new Set())
    const toggleCardFold = useCallback((nodeId) => setOpenCards((open) => {
        const next = new Set(open)
        if (next.has(nodeId)) next.delete(nodeId)
        else next.add(nodeId)
        return next
    }), [])
    // The flow spreads over the canvas's own width (its free band: a docked or
    // settings column narrows it), not the window's (round 6 of #1430).
    const canvasWidth = graphViewport?.width > 0 ? graphViewport.width : viewportWidth
    // The cards a person had placed when this canvas opened at this width: a
    // card moved since keeps its old slot held (nothing jumps under the hand,
    // here or on another screen); the next open or a resize closes the hole
    // (installationFlow.js holdsSince, round 7b of #1430, part 2).
    const flowOpenRef = useRef({ width: null, scope: undefined, holds: null })
    const graphFlow = useMemo(() => {
        const wired = new Map()
        for (const edge of document.edges || []) {
            for (const [nodeId, portId] of [[edge.fromNodeId, edge.fromPort], [edge.toNodeId, edge.toPort]]) {
                if (!wired.has(nodeId)) wired.set(nodeId, new Set())
                wired.get(nodeId).add(portId)
            }
        }
        const inScope = nodes.filter((node) => (node.parentId || null) === currentScopeId)
        const folded = inScope.map((node) => foldThings(node, wired.get(node.id), { open: openCards.has(node.id), lookedAt }))
        // The machines di laid out fill this screen's width in reading order
        // (round 5 of #1430), drawn only; the stored layout stays.
        // The flow places by each card's FOLDED height: an opened fold pushes the
        // cards under it (pushBelowOpenFolds, drawn only) and never sends its own
        // card to another slot round a person's card (round 7b of #1430).
        const closed = new Map(inScope.filter((node) => openCards.has(node.id))
            .map((node) => [node.id, foldThings(node, wired.get(node.id), { open: false, lookedAt })]))
        if (flowOpenRef.current.width !== canvasWidth || flowOpenRef.current.scope !== currentScopeId) {
            // When this screen kept its view of the scope, read once per open: a
            // machine that joined since does not take the first slot (below).
            const keptAt = readView(viewStoreKey(projectId || localStorageKey, currentScopeId))?.at || 0
            flowOpenRef.current = { width: canvasWidth, scope: currentScopeId, holds: holdsSince(inScope), keptAt }
        }
        // A phone opens with the machine that joined most recently first in its
        // column, so it is whole in view under the top bars at the open; the
        // others follow in reading order, a pan down away (round 7c of #1430,
        // part 2, S3). Only cards di placed flow; a person's card never moves.
        // A reopen at a kept view keeps the column the person kept: a machine
        // that joined SINCE does not take the first slot (it would push the cards
        // they were looking at down: review #7 of #1430, S2, "Machine C" lost on
        // the phone); it follows in reading order, a pan away with its mark.
        const keptAt = flowOpenRef.current.keptAt || 0
        const newest = canvasWidth < OPENING_NARROW_WIDTH
            ? folded.filter((card) => isFlowingCard(card) && isJoinedRecently(card) && (!keptAt || Number(card.values?.joinedAt) <= keptAt))
                .sort((a, b) => Number(b.values?.joinedAt) - Number(a.values?.joinedAt))[0]
            : null
        const measure = {
            first: newest?.id || null,
            holds: flowOpenRef.current.holds,
            width: canvasWidth,
            heightOf: (card) => cardHeight(closed.get(card.id) || card, nodes),
            widthOf: (card) => getCardBox(card).width
        }
        const flowed = flowInstallation(folded, measure)
        // A person's card is drawn where it is stored on EVERY screen, a phone
        // too (review #5 of #1430, B1; N8564 "yes", N8642 "desk is desk look is
        // look"): a screen too narrow for the layout frames it by its own view
        // (zoom, pan), never by moving the card. Only the cards di placed flow
        // (round 5). fitLayoutToWidth (squeeze, wrap) stays in
        // installationFlow.js, no longer drawn here. The canvas names what is
        // drawn (data-layout-fit), so the check fails if a card is ever away.
        const fitted = flowed
        // Named from what is drawn: every person-placed card at its stored place or not.
        const storedAt = new Map(inScope.map((node) => [node.id, node]))
        const moved = fitted.filter((card) => !isFlowingCard(card) && (card.graphX !== storedAt.get(card.id)?.graphX || card.graphY !== storedAt.get(card.id)?.graphY))
        const fit = !moved.length ? 'as placed'
            : `away (${moved.length} of ${folded.filter((card) => !isFlowingCard(card)).length} away from their place: ${moved.map((card) => card.label || card.id).join(', ')})`
        return { wired, inScope, drawn: fitted, fit, flowing: inScope.filter(isFlowingCard) }
    }, [nodes, currentScopeId, document.edges, openCards, lookedAt, canvasWidth, hasInstallation])
    useEffect(() => { flowedRef.current = graphFlow.flowing }, [graphFlow])
    const graphCardNodes = useMemo(() => {
        const { wired, inScope, drawn } = graphFlow
        // An opened fold pushes the cards under it down, drawn only (round 3c of #1430).
        if (!openCards.size) return drawn
        const stored = new Map(inScope.map((node) => [node.id, node]))
        return pushBelowOpenFolds(drawn, (card) => ({
            width: getCardBox(card).width,
            height: cardHeight(card, nodes),
            storedHeight: openCards.has(card.id)
                ? cardHeight(foldThings(stored.get(card.id), wired.get(card.id), { open: false, lookedAt }), nodes)
                : undefined
        }))
    }, [graphFlow, nodes, openCards, lookedAt])
    // Edges are scoped along with nodes — an edge whose endpoints aren't both
    // in the current scope's card set has no business rendering here.
    const graphCardEdges = useMemo(() => {
        const cardIds = new Set(graphCardNodes.map((node) => node.id))
        const byId = new Map(graphCardNodes.map((node) => [node.id, node]))
        return (document.edges || []).filter((edge) => cardIds.has(edge.fromNodeId) && cardIds.has(edge.toNodeId)
            // An installation wire shows in its own arrangement only.
            && edgeInArrangement(edge, byId, arrangement))
    }, [document.edges, graphCardNodes, arrangement])
    // Every thing in the room, as a card below the nodes and a row in the
    // outliner — grouped things under their group (objectCards.js). Things
    // stand in the top room only, so they are drawn and counted there alone.
    // Positions are worked out here, every render, and never written to the
    // project: opening a canvas on somebody's room must not edit it.
    const objectCards = useMemo(
        () => (currentScopeId ? [] : buildObjectCards(entities, {
            nodes: graphCardNodes,
            heightOf: (node) => cardHeight(node, authoredNodes)
        })),
        [currentScopeId, entities, graphCardNodes, authoredNodes]
    )
    const outlinerItems = useMemo(
        () => buildScopeItems({ nodes: authoredNodes, entities, scopeId: currentScopeId }),
        [authoredNodes, entities, currentScopeId]
    )
    // The topbar counts THIS room; the empty-state logic asks about the whole
    // document (a zen desk inside a full project is not "empty").
    const nodeCount = graphCardNodes.length
    const thingCount = currentScopeId ? 0 : entities.length
    // "Where did my cube go?" The desk is deliberately clear (owner, 2026-08-20:
    // "i mean clear desk"), so a spatial node you just placed is standing in a
    // room you are not looking at — and the button to that room said the same
    // word whether it held nothing or held your whole scene. Counting what
    // stands there makes placing the first thing visibly change something
    // besides the card, without putting the room back as wallpaper.
    // Entities are root-scope citizens, same rule the viewport draws by.
    const roomCount = useMemo(() => {
        const standing = authoredNodes.filter((node) => (node.parentId || null) === (currentScopeId || null)
            && getNodeType(node.typeId)?.render === 'spatial-3d').length
        return standing + (currentScopeId ? 0 : entities.length)
    }, [authoredNodes, currentScopeId, entities.length])
    const hasAnyNodes = authoredNodes.length > 0
    const hasGraphNodes = hasAnyNodes
    // universe.world is not a singleton (product decision 2026-07-19) — a scope
    // can hold more than one. Hierarchy-as-connection (Kantan Mapper pattern):
    // being a sibling of the current scope is the only "connection" needed, no
    // wire — but exactly one World needs to be "the" one for viewport/panel
    // purposes, so pick the explicitly-marked-live one (workspaceState.
    // liveWorldNodeIdByScope, set via the World panel's own live toggle — see
    // WorldPanelWindow's onSetLive below), defaulting to first-created when
    // nothing's been marked yet.
    const worldNode = useMemo(
        () => resolveScopeWorldNode(authoredNodes, currentScopeId, document.workspaceState?.liveWorldNodeIdByScope),
        [authoredNodes, currentScopeId, document.workspaceState?.liveWorldNodeIdByScope]
    )
    const hasWorldNode = Boolean(worldNode)
    // Generalizes the World live-toggle above to any scope-repeatable type
    // where exactly one "active" result is wanted (world.light/world.
    // background/world.grid) — same hierarchy-as-connection idea, same
    // workspaceState side-channel, just keyed by type as well as scope since
    // there's no dedicated map per type the way World has its own.
    const activeMarkerTypeIds = ACTIVE_MARKER_TYPE_IDS
    const getActiveNodeId = useCallback((typeId, scopeId) => {
        const candidates = authoredNodes.filter((node) => node.typeId === typeId && (node.parentId || null) === scopeId)
        if (!candidates.length) return null
        const key = `${typeId}::${scopeId || ''}`
        const markedId = (document.workspaceState?.activeNodeIdByTypeScope || {})[key]
        const marked = candidates.find((node) => node.id === markedId)
        return (marked || candidates[0]).id
    }, [authoredNodes, document.workspaceState?.activeNodeIdByTypeScope])
    const setActiveNodeId = useCallback((typeId, scopeId, nodeId) => {
        const key = `${typeId}::${scopeId || ''}`
        applyLocalOps({
            type: 'setWorkspaceState',
            payload: { patch: { activeNodeIdByTypeScope: { [key]: nodeId } } }
        })
    }, [applyLocalOps])
    // Per-universe chrome control (product decision 2026-07-17): walk up from
    // the current scope to the nearest ancestor universe.space node and read
    // its showChrome value — lets one universe be a normal authoring space
    // (full topbar) and another a chromeless embed/kiosk view. No ancestor
    // universe.space anywhere in the stack (e.g. true document root, or
    // inside a non-universe container with no universe ancestor) always
    // shows chrome. Esc already pops the scope stack unconditionally
    // (existing handler below), so chromeless scopes are never a dead end.
    const chromeVisible = useMemo(() => {
        // Zen wins over the scope rule: a scope that would show chrome still
        // shows none while the workspace is zen. The palette is the way back,
        // and Esc still pops the scope stack, so this is never a dead end.
        if (zen) return false
        for (let i = navStack.length - 1; i >= 1; i--) {
            const scopeNode = authoredNodes.find((n) => n.id === navStack[i])
            if (scopeNode?.typeId === 'universe.space') {
                return scopeNode.values?.showChrome !== false
            }
        }
        return true
    }, [zen, navStack, authoredNodes])
    // Zen, a chromeless scope, the fullscreen room and a window are the work
    // showing, not the tool: the bar goes wherever the rest of the chrome goes.
    // One exception: the zen an EMPTY canvas opens in was not chosen by anyone,
    // and a newcomer's first project is exactly that canvas — the bar stays so
    // the way to Studio, Projection and Light is never hidden on the first screen.
    const barStaysInZen = zen && isAutoZen(zenWorkspaceKey)
    const showBar = !isLocalWorkspace && (chromeVisible || barStaysInZen) && !isWorldFullscreen && !isEmbed
    // The bar grows with the project (src/project/layers.js): which layers are open, once it has loaded.
    const barLayers = useProjectLayers(document, projectId, state.hasLoaded).open
    // Computed once: pointer type doesn't change mid-session on the devices this
    // matters for, and re-checking on every render would just be wasted work.
    const [pointerVerb] = useState(() => (
        typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
            ? 'Double-tap'
            : 'Double-click'
    ))
    // Truly empty only: a canvas holding thing cards is not asking for its
    // first anything, and "place your first node" above a row of cards read
    // as if the cards were not there.
    const showEmptyHint = !hasGraphNodes && !hasWorldNode && entities.length === 0
    const topbarLocationText = showEmptyHint ? `${pointerVerb} to place your first node` : ''

    // Only when the project holds nothing at all: a room of things with no
    // nodes still has an outliner and a room worth keeping open.
    const hasAnyWork = hasAnyNodes || entities.length > 0
    useEffect(() => {
        if (hasAnyWork) return
        setIsWorldFullscreen(false)
        setOutlinerOpen(false)
        scopeReset()
    }, [hasAnyWork, scopeReset, setOutlinerOpen])



    const pendingLocalSaveRef = useRef(null)
    useEffect(() => {
        if (!isLocalWorkspace || !localStorageKey) return undefined
        // Debounced: the whole node document is stringified per write, and an
        // undebounced effect ran that synchronously on EVERY op — including
        // every rAF-gated drag frame, which is exactly when jank hurts most.
        // The pending ref + unload flush below make the debounce lossless.
        pendingLocalSaveRef.current = document
        const timer = setTimeout(() => {
            pendingLocalSaveRef.current = null
            // Quota exhaustion is realistic. Discarding the result meant saving
            // stayed silently dead for the session — same one-time-alert shape
            // as the asset-store quota path in useAssetRestore.
            if (writeLocalWorkspaceDocument(localStorageKey, document)) return
            if (localSaveFailedRef.current) return
            localSaveFailedRef.current = true
            console.error('[local-workspace] save failed — browser storage is full or unavailable')
            alert('This canvas can no longer be saved to browser storage (it is full or unavailable). Export your work — reloading will lose changes made from now on.')
        }, 400)
        return () => clearTimeout(timer)
    }, [document, isLocalWorkspace, localStorageKey])
    useEffect(() => {
        if (!isLocalWorkspace || !localStorageKey || typeof window === 'undefined') return undefined
        const flush = () => {
            if (pendingLocalSaveRef.current) {
                writeLocalWorkspaceDocument(localStorageKey, pendingLocalSaveRef.current)
                pendingLocalSaveRef.current = null
            }
        }
        window.addEventListener('beforeunload', flush)
        return () => {
            window.removeEventListener('beforeunload', flush)
            flush()
        }
    }, [isLocalWorkspace, localStorageKey])

    useEffect(() => {
        try {
            window.localStorage.setItem(NODE_SCALE_KEY, String(nodeScale))
        } catch {
            // Ignore localStorage errors
        }
    }, [nodeScale])

    useLayoutEffect(() => {
        const updateWorkspaceTop = () => {
            setWorkspaceTop(getWorkspaceTopInset({
                topbarRect: (showBar ? window.document.querySelector('.raw-editor-shell > .sbar') : topbarRef.current)?.getBoundingClientRect?.(),
                padding: showBar ? 0 : 8
            }))
        }

        updateWorkspaceTop()
        window.addEventListener('resize', updateWorkspaceTop)

        let resizeObserver = null
        if (typeof ResizeObserver !== 'undefined' && topbarRef.current) {
            resizeObserver = new ResizeObserver(updateWorkspaceTop)
            resizeObserver.observe(topbarRef.current)
        }

        return () => {
            window.removeEventListener('resize', updateWorkspaceTop)
            resizeObserver?.disconnect?.()
        }
        // pendingSyncError, because the sync alert pushes the topbar down 40px and a
        // ResizeObserver never fires for that: the bar MOVES, it does not resize. Without
        // this the workspace keeps the old inset and the scope pill lands on the toolbar.
        // showBar for the same reason: the one bar above moves the topbar by --sbar-h.
    }, [presence.users.length, state.pendingSyncError, showBar])

    const selectNode = (nodeId, patch = {}) => {
        dispatch({ type: 'select-entity', entityId: null })
        applyLocalOps({
            type: 'setWorkspaceState',
            payload: {
                patch: {
                    selectedNodeId: nodeId || null,
                    ...patch
                }
            }
        })
    }

    const selectEntity = (entityId) => {
        dispatch({ type: 'select-entity', entityId })
        applyLocalOps({
            type: 'setWorkspaceState',
            payload: { patch: { selectedNodeId: null } }
        })
    }

    // universe.world is not a singleton, and the fullscreen/overlay renders
    // always show the scope's live-marked world — so anything that opens a
    // specific world must make that world the live one first.
    const markWorldLive = (node) => {
        if ((document.workspaceState?.liveWorldNodeIdByScope || {})[node.parentId || ''] === node.id) return
        applyLocalOps({
            type: 'setWorkspaceState',
            payload: { patch: { liveWorldNodeIdByScope: { [node.parentId || '']: node.id } } }
        })
    }

    const clearSelection = useCallback(() => {
        dispatch({ type: 'select-entity', entityId: null })
        applyLocalOps({
            type: 'setWorkspaceState',
            payload: { patch: { selectedNodeId: null } }
        })
    }, [applyLocalOps, dispatch])

    const handleEnterNode = useCallback((nodeId) => {
        const node = authoredNodes.find((n) => n.id === nodeId)
        if (!node) return
        // One meaning (audit 2026-10-05 B2): Open goes INSIDE the node, every
        // time, whatever state its window is in. It used to open a closed
        // window the first time and the empty inside the second. A closed
        // window comes back through the palette (hiddenPanelNodes), not here.
        if (node.typeId === 'universe.world') setIsWorldFullscreen(true)
        // Selection dies at the door. It used to survive every scope walk,
        // keeping a red Delete armed for a node no longer on screen — the
        // scope clamp above hides it, and this stops the stale id from
        // travelling in the shared workspace state at all.
        if (selectedNodeId || selectedEntity) clearSelection()
        scopeEnterNode(nodeId)
    }, [authoredNodes, scopeEnterNode, selectedNodeId, selectedEntity, clearSelection])

    const handleNavigateToScope = useCallback((targetIndex) => {
        // Fullscreen SURVIVES scope navigation now: walking through a door
        // swaps which room fills the screen, which is the TouchDesigner
        // go-inside/come-out feel. It used to cancel on every step — the
        // render and the graph could never both be part of one journey.
        if (selectedNodeId || selectedEntity) clearSelection()
        scopeNavigateToScope(targetIndex)
    }, [scopeNavigateToScope, selectedNodeId, selectedEntity, clearSelection])

    // Browser/hardware BACK pops one scope level. This is the only exit on a
    // phone when a space hides the chrome (showChrome:false removes the back
    // button and breadcrumb, and the Escape fallback needs a keyboard) —
    // without it a chromeless scope is a dead end on touch.
    const scopeDepthRef = useRef(0)
    const navigateUpRef = useRef(() => {})
    useEffect(() => {
        scopeDepthRef.current = navStack.length
        navigateUpRef.current = () => handleNavigateToScope(navStack.length - 2)
    }, [navStack, handleNavigateToScope])
    useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onPop = () => {
            // Depth 1 IS the root ([null]) — the old `> 0` guard was always
            // true, so Back at root navigated to stack index -1 and rendered
            // a false-empty canvas that read as total data loss on a phone
            // (the document was intact all along; measured on the phone).
            if (scopeDepthRef.current > 1) {
                navigateUpRef.current()
                window.history.pushState({ rawScope: true }, '')
            } else {
                // At root, Back stays put: re-arm the guard entry so the app
                // neither blanks nor silently exits mid-edit. Leaving is what
                // ← Projects and the tab are for.
                window.history.pushState({ rawScope: true }, '')
            }
        }
        window.addEventListener('popstate', onPop)
        return () => window.removeEventListener('popstate', onPop)
    }, [])
    useEffect(() => {
        if (typeof window === 'undefined') return
        // arm one history entry when entering the first scope level
        if (navStack.length === 1) window.history.pushState({ rawScope: true }, '')
    }, [navStack.length])

    const handleInspectorChange = (component, nextComponentValue) => {
        if (scopedSelectedNode) {
            applyLocalOps({
                type: 'updateNode',
                payload: {
                    nodeId: scopedSelectedNode.id,
                    patch: {
                        [component]: nextComponentValue,
                        // An operator family's card is named by the operation
                        // it is set to, so changing the menu renames the card
                        // — unless the person has typed their own name, which
                        // is theirs and is never overwritten.
                        ...operationLabelPatch(scopedSelectedNode, component, nextComponentValue)
                    }
                }
            })
            return
        }

        if (scopedSelectedEntity) {
            applyLocalOps({
                type: 'updateComponent',
                payload: {
                    entityId: scopedSelectedEntity.id,
                    component,
                    patch: nextComponentValue
                }
            })
            return
        }

        if (component === 'worldState') {
            applyLocalOps({
                type: 'setWorldState',
                payload: { patch: nextComponentValue }
            })
        }
    }

    // Raw could render entities and edit them (the inspector has handled a
    // selected entity since the lane was forked) and delete them — it simply
    // had no way to make one. `createEntity` is a shared-schema op, so this is
    // the missing verb, not a new model: the same op Studio's Create window
    // sends, into the same document, undoable through the same history.
    //
    // Placement is the plain grid, not Studio's look-where-the-camera-is
    // version: the orbit controls live inside RawViewport's Canvas and are not
    // reachable from here. A ring around a target this component cannot read
    // would just be origin with extra steps.
    // Publish state is two plain document ops, the same ones Studio's publish
    // panel writes. Undoable like any other edit, and they sync through the
    // ordinary op path, so a guest with a redeemed invite can make them.
    const handlePresentationPatch = useCallback((patch) => {
        applyLocalOps({ type: 'setPresentationState', payload: { patch } })
    }, [applyLocalOps])

    const handlePublishPatch = useCallback((patch) => {
        applyLocalOps({ type: 'setPublishState', payload: { patch } })
    }, [applyLocalOps])

    // Two doors use it: the Studio node's Create window and the palette's
    // "things" group (layers unit 7). `position` is the floor point when the
    // palette was summoned by a double-click in the room.
    //
    // WHERE IT LANDS, said out loud. A thing stands in the top room only — it
    // cannot stand inside a node until question 2 of the layers decision is
    // answered — so one made while standing inside a Geo or a Studio node lands
    // outside it, where none of that node's own windows show it. Nodes has no
    // activity list on screen, so the sentence goes on the status line too.
    const [thingNotice, setThingNotice] = useState('')
    useEffect(() => {
        if (!thingNotice) return undefined
        const timer = setTimeout(() => setThingNotice(''), 6000)
        return () => clearTimeout(timer)
    }, [thingNotice])
    const handleCreateEntity = useCallback((type, { position = null } = {}) => {
        const count = (state.document.entities || []).length
        const entity = createEntityOfType(type, {
            createdBy: currentAuthor(displayName),
            components: {
                transform: { position: position || [((count % 4) - 1.5) * 1.4, 0, Math.floor(count / 4) * -1.8] }
            }
        })
        if (!entity) return
        const kind = entity.name || entity.type
        const insideLabel = currentScopeId
            ? (authoredNodes.find((node) => node.id === currentScopeId)?.label || 'this node')
            : null
        const landed = insideLabel
            ? `${kind} added to the top scene — an object cannot stand inside ${insideLabel} yet.`
            : `${kind} added to the room.`
        applyLocalOps({
            type: 'createEntity',
            payload: { entity }
        }, { activityMessage: landed })
        setThingNotice(landed)
        dispatch({ type: 'select-entity', entityId: entity.id })
    }, [applyLocalOps, authoredNodes, currentScopeId, dispatch, state.document.entities])

    // Nothing is applied until the confirm comes back: a delete is the one
    // edit the person who loses the work cannot undo, because undo history is
    // per-client.
    const handleDeleteSelected = useCallback(() => {
        if (scopedSelectedNode) {
            requestDelete(
                { id: scopedSelectedNode.id, name: scopedSelectedNode.label, author: scopedSelectedNode.createdBy },
                () => applyLocalOps([
                    {
                        type: 'deleteNode',
                        payload: { nodeId: scopedSelectedNode.id }
                    },
                    {
                        type: 'setWorkspaceState',
                        payload: { patch: { selectedNodeId: null } }
                    }
                ], { activityMessage: `Deleted ${scopedSelectedNode.label}.`, activityLevel: 'warning' })
            )
            return
        }
        if (!scopedSelectedEntity) return
        requestDelete(
            { id: scopedSelectedEntity.id, name: scopedSelectedEntity.name, author: scopedSelectedEntity.createdBy },
            () => {
                applyLocalOps({
                    type: 'deleteEntity',
                    payload: { entityId: scopedSelectedEntity.id }
                }, { activityMessage: `Deleted ${scopedSelectedEntity.name}.`, activityLevel: 'warning' })
                dispatch({ type: 'select-entity', entityId: null })
            }
        )
    }, [applyLocalOps, dispatch, requestDelete, scopedSelectedEntity, scopedSelectedNode])

    const handleResetLocalWorkspace = () => {
        if (!isLocalWorkspace) return
        if (!window.confirm('Clear this canvas? This wipes everything you have made here — every node, wire and window, including anything nested inside them — and cannot be undone.')) return
        clearLocalWorkspaceDocument(localStorageKey)
        dispatch({ type: 'replace-document', document: {}, version: 0 })
        dispatch({
            type: 'append-activity',
            level: 'warning',
            message: 'Cleared the canvas.'
        })
    }

    // The bridge out of the local canvas.
    //
    // The landing's only call to action sends every first-time visitor to
    // `/{space}/raw` — a canvas kept in this one browser. Until now nothing
    // made there could become a project: no second device, no collaborator, no
    // public link, and a cleared browser took it. The canvas was a dead end by
    // construction, and it was the front door.
    //
    // Deliberately a copy, not a move: the local canvas is left exactly as it
    // was. Someone who saves and then wants the scratch surface back still has
    // it, and a failed save cannot cost them the work — the one thing this
    // must never do.
    const [isSavingToSpace, setIsSavingToSpace] = useState(false)
    const handleSaveCanvasToSpace = useCallback(async () => {
        if (!isLocalWorkspace || isSavingToSpace) return
        const title = (window.prompt('Name this project', 'Canvas') || '').trim()
        if (!title) return
        setIsSavingToSpace(true)
        dispatch({ type: 'append-activity', level: 'info', message: `Saving “${title}” to ${resolvedSpaceId}…` })
        try {
            const response = await createProject(resolvedSpaceId, { title, slug: title, source: 'raw-v2' })
            const newId = response.project.id
            await updateProjectDocument(newId, {
                ...document,
                projectMeta: {
                    ...(document.projectMeta || {}),
                    id: newId,
                    spaceId: resolvedSpaceId,
                    title,
                    source: 'raw-v2'
                }
            })
            navigateToRawPath(buildRawProjectPath(newId, resolvedSpaceId))
        } catch (error) {
            // Stay on the canvas with the work intact and say why. A failure
            // here is usually scope — a guest can write to the open space and
            // its own sandbox, and nowhere else.
            dispatch({
                type: 'append-activity',
                level: 'error',
                message: error?.message || `Could not save to ${resolvedSpaceId}. Your canvas is untouched.`
            })
            setIsSavingToSpace(false)
        }
    }, [dispatch, document, isLocalWorkspace, isSavingToSpace, resolvedSpaceId])

    // An input port with a wire into it takes its value from the wire; a typed
    // value there was accepted and silently ignored. The sheet marks it.
    const wiredPortIds = scopedSelectedNode
        ? (document.edges || [])
            .filter((edge) => edge.toNodeId === scopedSelectedNode.id)
            .map((edge) => edge.toPort)
        : []
    // A picture operator's Runs on lists the machines this space can see right
    // now; the registry only knows "where the page is open".
    // Presence only on a desk that uses it: picture operators or a Desk panel.
    const usesDesk = installationWanted || hasInstallation || nodes.some((node) => isPictureType(node.typeId) || node.typeId === 'view.desk')
    const { machines: knownMachines, link: machineLink, ready: presenceReady } = useMachinePresence(usesDesk ? resolvedSpaceId : '')
    // The machines the sync light says are not answering: the same answer, clock
    // and rule as the light, so card, count and light agree (round 7h of #1430).
    const notAnswering = useNotAnswering(hasInstallation ? resolvedSpaceId : '')
    // ONE page writes the machines into the shared document (S2 of the review
    // of #1430): every page with the installation open says so in its presence,
    // the smallest peer id writes (isInstallationWriter).
    const installationOpen = hasInstallation || installationWanted
    const writerMarker = installationMarker(projectId)
    useEffect(() => {
        if (!installationOpen || !machineLink?.runProject) return undefined
        return machineLink.runProject(writerMarker)
    }, [installationOpen, machineLink, writerMarker])
    // New cards fill a grid in reading order (round 5 of #1430): as many
    // columns as this screen's width holds (installationFlow.js), each row
    // under the tallest card of the row before as drawn (a folded machine is
    // short), the first free slot taken. The old rule put a card under the
    // shortest column and measured a folded card at its full height: six
    // machines left a hole under the first and the sixth far below it. A card
    // a person placed is never covered: its slot is skipped.
    const placeInColumns = (left, existing = []) => {
        const MARGIN = 20
        const boxes = existing.map((node) => ({
            x: node.graphX ?? 0,
            y: node.graphY ?? 0,
            w: Math.max(node.values?.cardSize?.w || 0, CARD_WIDTH),
            h: cardHeight(foldThings(node))
        }))
        const meets = (a) => boxes.some((b) => a.x < b.x + b.w + MARGIN && b.x < a.x + a.w + MARGIN && a.y < b.y + b.h + MARGIN && b.y < a.y + a.h + MARGIN)
        return (slot, { width = 300, probe = null } = {}) => {
            const w = Math.max(width, CARD_WIDTH)
            const h = probe ? cardHeight(foldThings(probe)) : CARD_HEADER_HEIGHT + CARD_ROW_HEIGHT
            const { count } = flowColumns(canvasWidth, w, { left })
            let top = 40
            for (let guard = 0; guard < 400; guard += 1) {
                for (let column = 0; column < count; column += 1) {
                    const at = { x: left + column * (w + FLOW_MIN_GAP), y: top, w, h }
                    if (!meets(at)) {
                        boxes.push(at)
                        return { x: at.x, y: at.y }
                    }
                }
                // The next row: under the tallest card that reaches into this one.
                const reach = boxes.filter((b) => b.y <= top + h && b.y + b.h + FLOW_ROW_GAP > top).map((b) => b.y + b.h + FLOW_ROW_GAP)
                top = reach.length ? Math.max(...reach) : top + h + FLOW_ROW_GAP
            }
            return { x: left, y: top }
        }
    }
    useEffect(() => {
        if (!hasInstallation && !installationWanted) return
        // Nobody writes from a partial view (its own devices not read yet, the
        // server not answered): S6 of #1430.
        if (!presenceReady) return
        // "Every machine" waits for the first answer of the presence it just started.
        if (installationWanted && !knownMachines.length) return
        // The person who asked for "Every machine" makes the first nodes; after
        // that only the elected page writes (a machine leaving included).
        if (!installationWanted && !isInstallationWriter(machineLink?.peers, machineLink?.peerId, writerMarker)) return
        const rootNodes = nodes.filter((node) => !node.parentId)
        // A machine joining goes before the network node di placed (machines
        // first in reading order); that node is placed again after it.
        const joining = knownMachines.some((machine) => machine?.id && !nodes.some((node) => node.id === machineNodeId(machine.id)))
        const placeAmong = rootNodes.filter((node) => !(joining && node.id === NETWORK_NODE_ID && node.values?.autoPlaced))
        const ops = installationSyncOps({
            nodes,
            machines: knownMachines,
            edges: document.edges || [],
            kinds: kindBook,
            start: installationWanted && !hasInstallation,
            createNode,
            place: placeInColumns(40, placeAmong),
            relocateNetwork: joining
        })
        if (installationWanted) setInstallationWanted(false)
        if (ops.length) applySharedOps(ops)
    }, [knownMachines, nodes, document.edges, hasInstallation, installationWanted, applySharedOps, kindBook, machineLink, writerMarker, presenceReady])
    const withMachines = (sections) => (isTopType(scopedSelectedNode?.typeId)
        ? sections.map((section) => ({
            ...section,
            fields: section.fields.map((field) => {
                if (field.path?.[0] === 'machine') {
                    return { ...field, options: [...field.options, ...knownMachines.map((machine) => ({ value: machine.id, label: machine.self ? `${machine.name} (this one)` : machine.name }))] }
                }
                if (field.path?.[0] === 'device') {
                    // The cameras of the machine this operator runs on.
                    const owner = knownMachines.find((machine) => machine.id === scopedSelectedNode.values?.machine)
                        || knownMachines.find((machine) => machine.self)
                    const cameras = (owner?.devices || []).filter((device) => device.kind === 'camera')
                    return { ...field, options: [...field.options, ...cameras.map((device) => ({ value: device.id, label: device.label }))] }
                }
                return field
            })
        }))
        : sections)
    const inspectorSections = scopedSelectedNode
        ? withMachines(deriveNodeInspectorSections(scopedSelectedNode, { wiredPortIds }))
        : (scopedSelectedEntity
            ? getInspectorSections(scopedSelectedEntity)
            : [
                {
                    id: 'worldState',
                    label: 'World',
                    fields: [
                        { label: 'Background', component: 'worldState', path: ['backgroundColor'], type: 'color' },
                        { label: 'Grid Visible', component: 'worldState', path: ['gridVisible'], type: 'checkbox' },
                        { label: 'Grid Size', component: 'worldState', path: ['gridSize'], type: 'number', min: 1, step: 1 }
                    ]
                }
            ])

    // Renaming exists only for nodes — entities and the world keep their
    // own naming stories. Empty names are refused upstream in TitleField.
    const handleRenameSelected = useCallback((label) => {
        const nodeId = selectedNodeId
        if (!nodeId) return
        applyLocalOps({
            type: 'updateNode',
            payload: { nodeId, patch: { label } }
        }, { activityMessage: `Renamed a node to “${label}”.` })
    }, [applyLocalOps, selectedNodeId])

    const inspectorValues = scopedSelectedNode
        ? { values: { ...(scopedSelectedNode.values || {}) } }
        : (scopedSelectedEntity ? scopedSelectedEntity.components : { worldState: document.worldState })
    const inspectorTitle = scopedSelectedNode ? scopedSelectedNode.label : (scopedSelectedEntity ? scopedSelectedEntity.name : 'World')
    // The type's NAME ("Text"), never its id ("view.text") — docs/ai/vocabulary.md:
    // no identifiers on screen. The owner saw the id under a Text's name (2026-10-02).
    const inspectorSubtitle = scopedSelectedNode
        ? (getNodeType(scopedSelectedNode.typeId)?.label || 'Node')
        : (scopedSelectedEntity ? scopedSelectedEntity.type : 'Scene defaults')

    // Entering the fullscreen room with a node selected kept the inspector
    // sheet over 38% of it — with an armed Delete floating over the stage
    // (audit 08-21, phone-61). Fullscreen means the room, whole; a selection
    // made INSIDE it (arranging) is untouched — this runs on entry only.
    useEffect(() => {
        if (!isWorldFullscreen) return
        clearSelection()
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isWorldFullscreen])

    // Has the project's own document arrived? Before it does, the store holds
    // an empty stand-in (projectStore.js), and every count reads 0 — so a
    // default decided on the first render was decided about nothing. `!document`
    // was the old guard and is never true: the stand-in is a real, empty
    // object. A local canvas is read synchronously from this browser, so it
    // has loaded at mount; a server project, when the store says so.
    const projectLoaded = !projectId || state.hasLoaded

    // Read the zen preference ONCE. A zen somebody CHOSE on this device is
    // honoured at once — it does not depend on what the project holds, and
    // waiting for the load would flash the toolbar under them. The DERIVED
    // default waits for the load: it depends on whether the project already
    // has work in it, and before the load it always looks empty. Work is both
    // kinds: a room of Studio things with no nodes is not an empty canvas.
    useEffect(() => {
        if (zenReadRef.current) return
        if (!projectLoaded && readChosenZen(zenWorkspaceKey) === null) return
        zenReadRef.current = true
        setZen(resolveZenPreference(zenWorkspaceKey, {
            workCount: (document.nodes || []).length + (document.entities || []).length
        }))
    }, [document, projectLoaded, zenWorkspaceKey])

    const setZenPreference = useCallback((next) => {
        setZen(next)
        writeZenPreference(zenWorkspaceKey, next)
    }, [zenWorkspaceKey])

    // The canvas stopped being empty: if zen was only the derived
    // empty-canvas default, lift it so the topbar — and its Scene button —
    // exist the moment there is a scene to look at. An explicit zen choice
    // is never touched (audit 08-21: entering the scene took a 4-step
    // palette incantation because the chrome never came back).
    // Both kinds: a thing added from the palette is work as much as a node.
    const documentWorkCount = (document?.nodes || []).length + (document?.entities || []).length
    useEffect(() => {
        if (!zenReadRef.current || documentWorkCount === 0) return
        if (liftAutoZen(zenWorkspaceKey)) setZen(false)
    }, [documentWorkCount, zenWorkspaceKey])

    // Cmd/Ctrl+K or a bare `/` opens the palette at the middle of the screen.
    // Touch already has this: double-tapping empty canvas opens the same
    // palette, which is why there is no second gesture to learn and no new
    // chrome for a finger to reach.
    useEffect(() => {
        const onKeyDown = (event) => {
            if (!isPaletteSummons(event)) return
            event.preventDefault()
            setPaletteState({
                open: true,
                placement: {
                    clientX: Math.round(window.innerWidth / 2) - 140,
                    clientY: Math.round(window.innerHeight / 3)
                }
            })
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [])

    const openPalette = (placement = null) => {
        setPaletteState({
            open: true,
            placement
        })
    }

    // What an empty canvas MEANS depends on where you are standing.
    //
    // Entering a Cube used to show the same blank grid as an empty workspace,
    // with nothing to say that a Cube has no insides — it is a case in a
    // JavaScript switch, not a graph. An empty room and a thing that cannot
    // have a room are not the same fact, and showing one screen for both is the
    // lie that made entering a node feel broken.
    const scopeNode = useMemo(
        () => (currentScopeId ? authoredNodes.find((node) => node.id === currentScopeId) || null : null),
        [authoredNodes, currentScopeId]
    )

    const scopeEmptyHint = useMemo(() => {
        // At the root of an empty LOCAL canvas, say which canvas this is before
        // saying what to do in it. The only other place that says so is the
        // topbar title ('Local canvas'), and an empty workspace opens in zen,
        // which hides the topbar — so at the exact moment a first-time visitor
        // arrives from "Step inside", nothing on screen distinguishes a
        // browser-only scratch surface from a space that will keep their work.
        // Crossing from Studio's ⇄ Nodes landed on exactly this screen, which is
        // what made the two editors look unconnected: the door worked, the room
        // it opened onto looked blank.
        //
        // A project with things and no nodes never reaches this sentence any
        // more: its things are cards, so the canvas is not empty. The old
        // "Built in Studio — N objects in the room, no nodes yet" line
        // (emptyCanvasHint.js) was retired with unit 6 of the layers decision.
        if (!currentScopeId) {
            return isLocalWorkspace
                ? `A canvas in this browser — nothing here is saved to a space yet. ${pointerVerb} to place your first node.`
                : `${pointerVerb} to place your first node.`
        }
        const label = scopeNode?.label || 'this node'
        // The old sentence for a code-made node — "there is nothing inside it
        // to see" — taught the owner's exact wrong belief: children placed
        // inside a spatial node DO render and DO travel with it, and the one
        // sentence a first-timer read was the one denying it. Say the true
        // thing, by kind: a spatial node carries what you put in it; only a
        // non-spatial code node (a colour, a math step) genuinely has no room.
        if (isNodeMadeOfCode(scopeNode?.typeId)) {
            const spatial = getNodeType(scopeNode?.typeId)?.render === 'spatial-3d'
            return spatial
                ? `Inside ${label}. What you place here becomes part of it.`
                : `Inside ${label}: its code.`
        }
        return `Inside ${label}. ${pointerVerb} to place the first node in it.`
    }, [currentScopeId, isLocalWorkspace, pointerVerb, scopeNode])

    // A card's reading (middle-click, or the scope itself) takes the right
    // region, replacing whatever stood there.
    const openAnatomy = useCallback((nodeId = null) => {
        setAnatomyNodeId(typeof nodeId === 'string' ? nodeId : null)
        setRegionPanel('reading')
    }, [])

    // Leaving the node closes the sheet. A sheet describing the node you have
    // walked out of is worse than no sheet: it looks current and is not.
    useEffect(() => {
        setRegionPanel((current) => (current === 'reading' ? null : current))
        setAnatomyNodeId(null)
    }, [currentScopeId])

    const buildNodeValues = (definitionId, params, place) =>
        buildNodeValuesForType(definitionId, params, place, {
            workspaceTop,
            topZIndex,
            // What is already standing in the room this node is joining, so a
            // new object steps aside instead of landing inside the last one.
            occupied: authoredNodes
                .filter((node) => (node.parentId || null) === (currentScopeId || null)
                    && getNodeType(node.typeId)?.render === 'spatial-3d')
                .map((node) => node.values?.position)
                .filter(Boolean)
        })

    // A new panel window opens against its card and wholly on screen. The
    // frame buildNodeValues hands over is screen arithmetic around the click;
    // an unpinned window is graph units placed through the viewport, and near
    // the bottom or right of the screen the guess opened partly outside it
    // (festival-machine inventory 2026-09-06). Only creation comes through
    // here — a window a person has dragged is never re-placed.
    const placeFrameForNewNode = useCallback((frame, node, place, obstacles = []) => placeNewWindowFrame({
        frame,
        card: getCardBox(node),
        // Every other card in the scope, as boxes: a window must not open over
        // the cards wired to it either (the deck over its Clip In, 2026-09-24).
        obstacles,
        anchor: place,
        space: panelWindowSpace(frame, graphViewport),
        viewport: graphViewport,
        viewportWidth: typeof window === 'undefined' ? undefined : window.innerWidth,
        viewportHeight: typeof window === 'undefined' ? undefined : window.innerHeight,
        workspaceTop: chromeVisible ? workspaceTop : RAW_WINDOW_PADDING
    }), [chromeVisible, graphViewport, workspaceTop])

    const handlePaletteCreate = ({ definition, params, placement: palettePlace }) => {
        if (!definition) return
        const place = palettePlace || {}
        const values = buildNodeValues(definition.id, params, place)
        // Step aside until the card lands CLEAR of every existing card in this
        // scope. New cards used to land square on old ones — the audit watched
        // a Merge bury a Cube's whole header, and a card land over another's
        // door, which left that door silently unclickable forever. Same idea
        // as findFreeSpot in the room, in card coordinates.
        // The card is centred on the point, at its real size — cardPlacement.js
        // (a spatial node's card steps below the click instead, so the thing
        // it just placed in the room stays visible above it).
        const siblings = authoredNodes.filter((node) => (node.parentId || null) === (currentScopeId || null))
        // …and clear of the thing cards: their band stays where it is only
        // while no node stands on it (objectCards.js), so a node landing on it
        // would move every thing card at once.
        const band = thingBandBounds(objectCards)
        const newCardHeight = cardHeight({ typeId: definition.id, values }, authoredNodes)
        const onBand = (x, y) => Boolean(band) && x < band.maxX && x + CARD_WIDTH > band.minX
            && y < band.maxY && y + newCardHeight > band.minY
        const placed = placeNewCard({
            point: { x: place.graphX ?? place.clientX ?? 280, y: place.graphY ?? place.clientY ?? 160 },
            height: newCardHeight,
            below: getNodeType(definition.id)?.render === 'spatial-3d',
            taken: [
                ...siblings.map((node) => getCardBox(node, authoredNodes)),
                ...(band ? [{ x: band.minX, y: band.minY, width: band.maxX - band.minX, height: band.maxY - band.minY }] : [])
            ]
        })
        let cardX = placed.x
        let cardY = placed.y
        if (onBand(cardX, cardY)) cardY = band.maxY + 16
        if (values.frame) {
            values.frame = placeFrameForNewNode(values.frame, { typeId: definition.id, graphX: cardX, graphY: cardY, values }, place, siblings.map((node) => getCardBox(node, authoredNodes)))
        }
        const nextNode = createNode(definition.id, {
            values,
            graphX: cardX,
            graphY: cardY,
            parentId: currentScopeId,
            createdBy: currentAuthor(displayName)
        })
        if (!nextNode) return
        const workspacePatch = { selectedNodeId: nextNode.id }
        // A container arrives with its contents. `studio` is one palette entry;
        // entering it has to reveal the subgraph it is made of, so the interior
        // is created in the SAME op batch — otherwise a single undo would leave
        // an empty container behind, and entering a freshly-placed Studio would
        // show nothing.
        const interior = definition.id === STUDIO_TYPE_ID
            ? buildStudioInterior({ studioNodeId: nextNode.id, workspaceTop })
            : []
        dispatch({ type: 'select-entity', entityId: null })
        applyLocalOps([
            { type: 'createNode', payload: { node: nextNode } },
            ...interior.map((node) => ({ type: 'createNode', payload: { node } })),
            { type: 'setWorkspaceState', payload: { patch: workspacePatch } }
        ], {
            activityMessage: interior.length
                ? `Created ${definition.label} with ${interior.length} panels inside.`
                : `Created ${definition.label}.`
        })
        setPaletteState({ open: false, placement: null })
    }

    // The palette's "things" group. The same add path the Studio node's
    // Create window uses; a double-click on the room's floor hands a point,
    // and the thing stands there.
    const handlePaletteCreateThing = ({ type, placement: palettePlace }) => {
        const point = Array.isArray(palettePlace?.point) ? palettePlace.point : null
        handleCreateEntity(type, { position: point ? [point[0], 0, point[2]] : null })
        setPaletteState({ open: false, placement: null })
    }

    const handleWorldSurfaceDoubleClick = (placement) => {
        openPalette(placement)
    }

    // --- Bringing a file in -------------------------------------------------
    // Dropping a model/video/sound/image onto the surface stores it and places
    // the node that plays it. Two storage routes, one behaviour: a server-
    // backed project uploads (content-addressed, shared with collaborators), a
    // local workspace keeps the bytes in this browser's IndexedDB — which is
    // the same place ModelObject/useAssetUrl already look first, so the node
    // renders identically either way.
    const [dropState, setDropState] = useState({ over: false, busy: false, notice: '' })
    // "Studio now has a Colour socket" — because the socket it is talking about
    // is one scope up and nowhere on screen.
    const [promotedNotice, setPromotedNotice] = useState(null)
    const dropDepthRef = useRef(0)

    useEffect(() => {
        if (!dropState.notice) return undefined
        const timer = setTimeout(() => setDropState((prev) => ({ ...prev, notice: '' })), 6000)
        return () => clearTimeout(timer)
    }, [dropState.notice])

    const handleFilesDropped = useCallback(async (fileList, place = {}, dropScopeId = undefined) => {
        const targetScopeId = dropScopeId === undefined ? currentScopeId : dropScopeId
        const { accepted, rejected } = partitionDroppedFiles(fileList)
        const rejectedNotice = describeRejectedFiles(rejected)
        if (!accepted.length) {
            setDropState({ over: false, busy: false, notice: rejectedNotice })
            return
        }
        setDropState({ over: false, busy: true, notice: '' })

        const ops = []
        const created = []
        const failed = []
        for (const [index, { file, typeId }] of accepted.entries()) {
            try {
                const asset = projectId
                    ? await uploadProjectAsset(projectId, file)
                    : await saveAssetFromFile(file)
                if (!asset?.id) throw new Error('no asset id')
                const values = buildNodeValuesForType(typeId, {}, place, { workspaceTop, topZIndex })
                // Fan them out so a multi-file drop doesn't stack cards.
                const graphX = (place.graphX ?? 280) - (ROOT_WORLD_CARD_WIDTH / 2) + (index * 32)
                const graphY = Math.max(20, (place.graphY ?? 160) - (ROOT_WORLD_CARD_HEIGHT / 2) + (index * 32))
                if (values.frame) {
                    values.frame = placeFrameForNewNode(values.frame, { typeId, graphX, graphY, values }, place)
                }
                const node = createNode(typeId, {
                    values: { ...values, src: asset.id },
                    graphX,
                    graphY,
                    parentId: targetScopeId,
                    createdBy: currentAuthor(displayName)
                })
                if (!node) throw new Error(`unknown node type ${typeId}`)
                ops.push({ type: 'upsertAsset', payload: { asset } })
                ops.push({ type: 'createNode', payload: { node } })
                created.push({ node, file })
            } catch (error) {
                failed.push({ file, error })
            }
        }

        if (ops.length) {
            const last = created[created.length - 1]
            // Only follow the selection when the node landed in the scope the
            // graph is showing — otherwise the inspector would describe a node
            // that isn't on screen.
            if (targetScopeId === currentScopeId) {
                ops.push({ type: 'setWorkspaceState', payload: { patch: { selectedNodeId: last.node.id } } })
            }
            applyLocalOps(ops, {
                activityMessage: created.length === 1
                    ? `Brought in ${created[0].file.name}.`
                    : `Brought in ${created.length} files.`
            })
        }

        const failureNotice = failed.length
            ? `Could not bring in ${failed.map(({ file }) => file?.name || 'file').join(', ')}.`
            : ''
        setDropState({
            over: false,
            busy: false,
            notice: [failureNotice, rejectedNotice].filter(Boolean).join(' ')
        })
    }, [applyLocalOps, currentScopeId, placeFrameForNewNode, projectId, topZIndex, workspaceTop])

    // The inspector's "＋" on an asset port: same storage as a drop, but the
    // node already exists, so this only fills that port in.
    const handlePickAssetFile = useCallback(async (file, field) => {
        if (!file || !scopedSelectedNode) return
        setDropState({ over: false, busy: true, notice: '' })
        try {
            const asset = projectId
                ? await uploadProjectAsset(projectId, file)
                : await saveAssetFromFile(file)
            if (!asset?.id) throw new Error('no asset id')
            applyLocalOps([
                { type: 'upsertAsset', payload: { asset } },
                {
                    type: 'updateNode',
                    payload: {
                        nodeId: scopedSelectedNode.id,
                        patch: { values: { [field?.path?.[0] || 'src']: asset.id } }
                    }
                }
            ], { activityMessage: `Brought in ${file.name}.` })
            setDropState({ over: false, busy: false, notice: '' })
        } catch {
            setDropState({ over: false, busy: false, notice: `Could not bring in ${file.name}.` })
        }
    }, [applyLocalOps, projectId, scopedSelectedNode])

    const handleSurfaceDragEnter = (event) => {
        if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return
        event.preventDefault()
        dropDepthRef.current += 1
        setDropState((prev) => (prev.over ? prev : { ...prev, over: true }))
    }

    const handleSurfaceDragOver = (event) => {
        if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return
        // Without this the browser navigates away to the dropped file — the
        // default that makes an unhandled drop look like a crash.
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
    }

    const handleSurfaceDragLeave = () => {
        dropDepthRef.current = Math.max(0, dropDepthRef.current - 1)
        if (dropDepthRef.current === 0) setDropState((prev) => ({ ...prev, over: false }))
    }

    const handleSurfaceDrop = (event) => {
        const files = event.dataTransfer?.files
        if (!files?.length) return
        event.preventDefault()
        dropDepthRef.current = 0
        const scopeId = resolveDropScopeId(
            (x, y) => window.document.elementFromPoint(x, y),
            event.clientX,
            event.clientY,
            currentScopeId
        )
        handleFilesDropped(files, { graphX: event.clientX, graphY: event.clientY }, scopeId)
    }

    // Every palette-creatable node type in one graph, with the maths chain
    // actually driving the geometry. Unlike the streaming preset below, this one
    // builds nothing that isn't implemented — see the module for which ports are
    // deliberately left unwired and why.
    const handleCreateAllNodesExample = () => {
        const built = buildAllNodesExample({
            parentId: currentScopeId || null,
            workspaceTop
        })
        // Tall cards outgrow their grid row and hid the next card's ports and
        // wires — settled by real card height (cardStacks.js).
        const exampleNodes = settleCardStacks(built.nodes, (node) => cardHeight(node, built.nodes))
        const exampleEdges = built.edges
        if (!exampleNodes.length) return

        dispatch({ type: 'select-entity', entityId: null })
        applyLocalOps([
            ...exampleNodes.map((node) => ({ type: 'createNode', payload: { node } })),
            ...exampleEdges.map((edge) => ({ type: 'createEdge', payload: { edge } })),
            {
                type: 'setWorkspaceState',
                payload: { patch: { selectedNodeId: null } }
            }
        ], {
            activityMessage: `Created the all-nodes example (${exampleNodes.length} nodes, ${exampleEdges.length} edges).`
        })
        // 94 nodes had just landed mostly off-screen with the view unmoved —
        // spaghetti in the visible corner and no sign of the rest (audit
        // 08-21). The person asked to SEE every node; show them every node.
        setFitSignal((token) => token + 1)
    }

    // A scene made the way a person makes one: a room, a light, a shape, a place
    // for your own file, and a note saying the moves in plain words. This is the
    // answer to "I cannot understand how it works" — something to open and copy,
    // rather than another feature.
    const handleCreateSceneExample = () => {
        const { nodes: sceneNodes, edges: sceneEdges } = buildSceneExample({
            parentId: currentScopeId || null,
            workspaceTop
        })
        if (!sceneNodes.length) return

        dispatch({ type: 'select-entity', entityId: null })
        applyLocalOps([
            ...sceneNodes.map((node) => ({ type: 'createNode', payload: { node } })),
            ...sceneEdges.map((edge) => ({ type: 'createEdge', payload: { edge } })),
            {
                type: 'setWorkspaceState',
                payload: { patch: { selectedNodeId: null } }
            }
        ], { activityMessage: 'Made a scene: a room, a light, a cube and a place for your own model.' })
    }


    // The scaffold's offset is published as a custom property rather than an
    // inline `top`, because an inline declaration outranks every media query:
    // the phone bottom-sheet rule in raw.css could not override it, so the
    // panel stayed pinned over the very node it was inspecting. CSS decides
    // where this sits; JS only supplies the measured offset.
    const closeColumn = useCallback(() => {
        const id = selectedNodeId
        clearSelection()
        // Escape and the button hand focus back to the card they came from.
        requestAnimationFrame(() => {
            const card = id ? window.document.querySelector(`[data-card-id="${id}"]`) : null
            ;(card || window.document.querySelector('.raw-graph-surface'))?.focus?.({ preventScroll: true })
        })
    }, [clearSelection, selectedNodeId])
    const handleColumnKeyDown = (event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        if (regionPanel) setRegionPanel(null)
        else closeColumn()
    }
    const changeColumnWidth = useCallback((next) => {
        const width = clampColumnWidth(next, window.innerWidth)
        setColumnWidth(width)
        writeColumnWidth(width)
    }, [])
    const startColumnResize = (event) => {
        event.preventDefault()
        const move = (e) => changeColumnWidth(window.innerWidth - e.clientX)
        const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
    }
    // The node's one main field is typed IN the card (RawGraphSurface); the
    // column keeps everything else. Same op the column's own fields send.
    const handleEditMainValue = useCallback((nodeId, key, value) => {
        const node = authoredNodes.find((n) => n.id === nodeId)
        if (!node) return
        applyLocalOps({
            type: 'updateNode',
            payload: { nodeId, patch: { values: { ...(node.values || {}), [key]: value } } }
        })
    }, [authoredNodes, applyLocalOps])
    const mainField = scopedSelectedNode ? getCardMainField(scopedSelectedNode.typeId) : null
    const inspectorSkipField = mainField ? (field) => field.path?.[0] === mainField.key : null

    // The selected node's settings: a fixed column on the right, a sibling of
    // the canvas (the canvas gives the width up and re-fits); on a phone, a
    // bottom sheet. CSS decides which; JS only supplies the measured offset and
    // the remembered width as custom properties.
    /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- focus target and window splitter, see above */
    const renderColumn = () => (
        // A focus target, not a control: select moves focus here and Escape
        // closes it (the keyboard contract in the brief), hence the handler.
        <aside
            ref={scaffoldRef}
            className="raw-selection-scaffold"
            data-testid="raw-settings-column"
            data-occupant={regionOccupant}
            aria-label={REGION_LABELS[regionOccupant] || 'Settings'}
            tabIndex={-1}
            onKeyDown={handleColumnKeyDown}
            style={{ '--raw-scaffold-top': workspaceTop + 'px', '--raw-column-w': `${columnPx}px` }}
        >
            {!columnPhone ? (
                // A focusable separator is the WAI-ARIA window-splitter pattern.
                <div
                    className="raw-column-resize"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize settings column"
                    aria-valuenow={columnPx}
                    tabIndex={0}
                    title="Drag to resize"
                    onPointerDown={startColumnResize}
                    onKeyDown={(event) => {
                        if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); changeColumnWidth(columnPx + 24) }
                        if (event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); changeColumnWidth(columnPx - 24) }
                    }}
                />
            ) : null}
            {/* The scene beside what you are editing. Selecting a thing, or a
                spatial node, used to show its numbers and no picture of it: the
                room was one button away, fullscreen, and covered the graph
                (owner, 2026-10-05: "where is the preview"). Beside the
                settings, the same RawViewport, the selection drawn as selected. */}
            {regionOccupant === 'settings' && !columnPhone && (scopedSelectedEntity || (scopedSelectedNode && getNodeRender(scopedSelectedNode) === 'spatial-3d')) ? (
                <div className="raw-column-scene" data-testid="raw-column-scene" aria-label="Scene preview">
                    <RawViewport
                        topInset={0}
                        document={document}
                        selectedEntityId={scopedSelectedEntity?.id || null}
                        selectedNodeId={scopedSelectedNode?.id || null}
                        onSelectEntity={selectEntity}
                        onSelectNode={selectNode}
                        onClearSelection={clearSelection}
                        onMoveNode={handleMoveWorldNode}
                        onMoveEntity={handleMoveWorldEntity}
                        nodeScale={nodeScale}
                        showEmptyHint={false}
                        scopeId={currentScopeId}
                        worldNode={worldNode}
                        liveOutputs={liveOutputs}
                    />
                </div>
            ) : null}
            {regionOccupant === 'settings' ? <PropertyInspector
                title={inspectorTitle}
                onRename={scopedSelectedNode ? handleRenameSelected : null}
                onOpen={scopedSelectedNode ? () => handleEnterNode(scopedSelectedNode.id) : null}
                openLabel={scopedSelectedNode && insideViewKind(scopedSelectedNode.typeId) === 'graph'
                    ? `Open: ${childCounts.get(scopedSelectedNode.id) || 0} ${(childCounts.get(scopedSelectedNode.id) || 0) === 1 ? 'node' : 'nodes'} inside`
                    : 'Open'}
                renameRequest={renameRequest}
                subtitle={inspectorSubtitle}
                sections={inspectorSections}
                values={inspectorValues}
                assetOptions={document.assets || []}
                onSectionChange={handleInspectorChange}
                onPickAssetFile={handlePickAssetFile}
                onClose={closeColumn}
                skipField={inspectorSkipField}
                showHeaderWhenEmpty
                emptyMessage="Nothing to set here."
                footer={(
                    // Delete lives in the column's footer (B5): never a float
                    // over the canvas, never covered by the column.
                    <button type="button" className="raw-column-delete" onClick={handleDeleteSelected}>
                        <span>Delete</span>
                        <kbd aria-hidden="true">Del</kbd>
                    </button>
                )}
            >
                {scopedSelectedNode ? (
                    <NodePorts reading={columnReading} nodeId={scopedSelectedNode.id} edges={document.edges || []} nodes={authoredNodes} />
                ) : null}
            </PropertyInspector> : null}
            {regionOccupant === 'outliner' || regionOccupant === 'chat' ? (
                <div className="raw-region-panel">
                    <header className="raw-region-head">
                        <h4>{regionOccupant === 'outliner' ? 'Outliner' : 'Chat'}</h4>
                        <button type="button" className="raw-property-close" aria-label={`Close ${regionOccupant}`} title="Close (Esc)" onClick={() => setRegionPanel(null)}>×</button>
                    </header>
                    <div className="raw-region-body">
                        {regionOccupant === 'outliner' ? (
                            <OutlinerPanelWindow
                                items={outlinerItems}
                                selectedNodeId={selectedNodeId || null}
                                onSelectNode={(nodeId) => selectNode(nodeId)}
                                selectedEntityId={scopedSelectedEntity?.id || null}
                                onSelectEntity={selectEntity}
                            />
                        ) : (
                            <ChatPanelWindow
                                messages={presence.messages}
                                onSend={presence.sendChatMessage}
                                spaceMessages={spaceChatMessages}
                                onSendSpace={presence.sendSpaceChatMessage}
                                spaceLabel={chatSpaceId || 'Space'}
                                canModerate={Boolean(presence.canModerateSpaceChat)}
                                onRemoveSpaceMessage={presence.removeSpaceChatMessage}
                                channel={chatChannel}
                                onChannelChange={setChatChannel}
                            />
                        )}
                    </div>
                </div>
            ) : null}
            {regionOccupant === 'reading' && anatomyReading ? (
                <div className="raw-region-panel">
                    <header className="raw-region-head">
                        <h4>What {anatomyReading.label} is made of</h4>
                        <button type="button" className="raw-property-close" aria-label="Close reading" title="Close (Esc)" onClick={() => setRegionPanel(null)}>×</button>
                    </header>
                    <div className="raw-region-body">
                        <NodeAnatomyPanel reading={anatomyReading} onShowCard={handleShowFeedingCard} />
                    </div>
                </div>
            ) : null}
            {regionOccupant === 'help' ? (
                <RawHelpDialog
                    inline
                    open
                    onClose={() => setHelpOpen(false)}
                    nodeCount={nodeCount}
                    wireCount={graphCardEdges.length}
                    thingCount={thingCount}
                />
            ) : null}
        </aside>
    )
    /* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */

    const assetMap = useMemo(() => new Map((document.assets || []).map((asset) => [asset.id, asset])), [document.assets])
    // Rebuilt every frame while a Time node exists — the per-pass outputCache
    // must not survive a tick or the clock would freeze at its first sample.
    const clockNow = useDocumentClock(document)
    const lampTypes = useLampTypeVersion()
    // A test browser cuts any project frame-exact: __seek(t), __ready, __play
    // (clockSeek.js). Nothing is held until a script asks.
    useEffect(() => installClockSeek(typeof window === 'undefined' ? null : window), [])
    // Stamp the show clock ONCE, the first time a Time node lands in the
    // document. From then on every window — editor, second tab, /out —
    // derives the same elapsed time from the document instead of its own
    // page-load clock. Never re-stamped, never in undo history.
    const hasShowClock = hasClockNode(document.nodes)
    const showClockEpoch = document.showState?.clockEpoch || 0
    useEffect(() => {
        if (!hasShowClock || showClockEpoch > 0) return
        applyLocalOps({ type: 'setShowState', payload: { patch: { clockEpoch: Date.now() } } })
    }, [hasShowClock, showClockEpoch, applyLocalOps])
    // Live, non-serializable node outputs (a captured webcam's VideoTexture)
    // that can't live in node.values — see createNodeGraphContext's liveOutputs.
    const [liveOutputs, setLiveOutputs] = useState(() => new Map())
    const handleLiveOutputChange = useCallback((nodeId, portId, value) => {
        setLiveOutputs((prev) => {
            const key = `${nodeId}:${portId}`
            // null/undefined clears the port (unmount, capture failed); any
            // other value — including 0, an empty array — is set as-is, so a
            // real "silent microphone" reading doesn't get treated as unset.
            const clear = value === null || value === undefined
            if (clear && !prev.has(key)) return prev
            // identical value re-reported (mic at a steady level, the same
            // texture instance) must not re-render the whole editor
            if (!clear && prev.get(key) === value) return prev
            const next = new Map(prev)
            if (clear) next.delete(key)
            else next.set(key, value)
            return next
        })
    }, [])
    // Stable per-port wrappers for the capture panels. These MUST NOT be
    // inline lambdas at the call site: the panels' effects depend on the
    // callback identity, and a fresh lambda per render makes cleanup fire
    // every render — with a live capture that is set→delete→set on
    // liveOutputs, an infinite update loop (hit with an active webcam,
    // 2026-08-08).
    const handleFrameOutputChange = useCallback((nodeId, texture) => {
        handleLiveOutputChange(nodeId, 'frame', texture)
    }, [handleLiveOutputChange])
    // A Scene's Picture — what its window draws (ScenePictureFeed.jsx). Stable
    // for the same reason as the Frame handler above.
    const handleScenePictureChange = useCallback((nodeId, texture) => {
        handleLiveOutputChange(nodeId, 'picture', texture)
    }, [handleLiveOutputChange])
    const handleKeyState = useCallback((nodeId, pressed, count) => {
        handleLiveOutputChange(nodeId, 'pressed', pressed)
        handleLiveOutputChange(nodeId, 'count', count)
    }, [handleLiveOutputChange])
    // null facts (the feed unmounting) clear every port back to the defaults.
    const handleVisitor = useCallback((nodeId, facts) => {
        for (const portId of Object.keys(VISITOR_DEFAULTS)) {
            handleLiveOutputChange(nodeId, portId, facts ? facts[portId] : null)
        }
    }, [handleLiveOutputChange])
    const handleTilt = useCallback((nodeId, reading) => {
        handleLiveOutputChange(nodeId, 'x', reading ? reading.x : null)
        handleLiveOutputChange(nodeId, 'y', reading ? reading.y : null)
        handleLiveOutputChange(nodeId, 'live', reading ? reading.live : null)
    }, [handleLiveOutputChange])
    const handleMidiOutStatus = useCallback((nodeId, status) => {
        handleLiveOutputChange(nodeId, 'status', status)
    }, [handleLiveOutputChange])
    // A Laser File's bytes (LaserFileFeed.jsx). Stable for the same reason as the Frame handler above.
    const handleLaserFileBytes = useCallback((nodeId, bytes) => {
        handleLiveOutputChange(nodeId, 'bytes', bytes)
    }, [handleLiveOutputChange])

    // Recorder and Still: their windows report what they did, and hand over
    // the file they made. The file takes the same road a dropped file does —
    // the project's own upload when there is a project, this browser's store
    // when there is not — and lands as a project file (upsertAsset).
    const handleTakeReport = useCallback((nodeId, report) => {
        for (const [portId, value] of Object.entries(report || {})) handleLiveOutputChange(nodeId, portId, value)
    }, [handleLiveOutputChange])
    const handleTakeSave = useCallback(async (nodeId, file) => {
        const asset = projectId ? await uploadProjectAsset(projectId, file) : await saveAssetFromFile(file)
        if (!asset?.id) return null
        applyLocalOps({ type: 'upsertAsset', payload: { asset } }, { activityMessage: `Saved ${file.name}.` })
        return asset
    }, [applyLocalOps, projectId])
    const handleSoundOutputChange = useCallback((nodeId, levels) => {
        handleLiveOutputChange(nodeId, 'volume', levels?.volume ?? null)
        handleLiveOutputChange(nodeId, 'low', levels?.low ?? null)
        handleLiveOutputChange(nodeId, 'mid', levels?.mid ?? null)
        handleLiveOutputChange(nodeId, 'high', levels?.high ?? null)
    }, [handleLiveOutputChange])
    const handleMicOutputChange = useCallback((nodeId, volume, frequency) => {
        handleLiveOutputChange(nodeId, 'volume', volume)
        handleLiveOutputChange(nodeId, 'frequency', frequency)
    }, [handleLiveOutputChange])
    // Stable graph-surface callbacks: as inline lambdas these re-registered
    // RawGraphSurface's window-level drag/key listeners on every parent
    // render, and a teardown mid-drag dropped the queued final frame.
    // RawGraphSurface's wire-drop handler reports a bare
    // {fromNodeId, fromPort, toNodeId, toPort} — it never minted an id, so
    // this used to forward the payload straight through as the edge and the
    // server's findIdlessCreateOp (serverXR/src/opValidation.js) rejected
    // the whole op batch with op_missing_id. Mint the id here, at the one
    // place a raw wire-drop payload becomes an edge op.
    const handleCreateEdge = useCallback((payload) => {
        const edge = createEdge(payload.fromNodeId, payload.fromPort, payload.toNodeId, payload.toPort)
        const touches = [payload.fromNodeId, payload.toNodeId].some((id) => isInstallationNode(nodes.find((node) => node.id === id)))
        return applyLocalOps({
            type: 'createEdge',
            payload: { edge: touches && arrangement ? { ...edge, arrangement } : edge }
        })
    }, [applyLocalOps, nodes, arrangement])
    // Right-click on the canvas: every machine, a device by kind or by its
    // address, and "+ a new kind" (one add-on: a Kind node to fill in).
    const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
    const wireStatusOf = useCallback((edge) => installationWireStatus(edge, nodesById), [nodesById])
    const addInstallationNode = useCallback((typeId, values, label, point) => {
        const node = createNode(typeId, {
            values,
            graphX: point.x,
            graphY: point.y,
            parentId: currentScopeId || null,
            createdBy: currentAuthor(displayName)
        })
        if (!node) return
        applyLocalOps([
            { type: 'createNode', payload: { node: { ...node, label } } },
            { type: 'setWorkspaceState', payload: { patch: { selectedNodeId: node.id } } }
        ], { activityMessage: `Added ${label}.` })
    }, [applyLocalOps, currentScopeId, displayName])
    // Only on a canvas that holds the installation or is still empty: a show's
    // canvas keeps its own menu (S4 of the review of #1430).
    const installationMenuOn = useMemo(() => showsInstallationMenu(nodes), [nodes])
    const installationMenuItems = useCallback((point) => {
        const kindItems = (kinds, prefix) => kinds.map((kind) => ({
            id: `${prefix}-${kind.id}`,
            label: kind.label,
            hint: kind.find || undefined,
            run: () => addInstallationNode(DEVICE_TYPE, deviceNodeValues(kind.id, '', kindBook), kind.label, point)
        }))
        const groups = THING_GROUPS
            .map((group) => ({ group, kinds: kindBook.inGroup(group.id).filter((kind) => kind.side !== 'none') }))
            .filter(({ kinds }) => kinds.length)
        return [
            { heading: 'installation' },
            hasInstallation ? null : { id: 'every-machine', label: 'Every machine in this space', run: () => setInstallationWanted(true) },
            // Each group says what it holds, from its kinds' examples (an add-on's too).
            ...groups.map(({ group, kinds }) => ({ id: `group-${group.id}`, label: group.label, note: kindBook.examples(group.id), items: kindItems(kinds, 'kind') })),
            { id: 'by-address', label: 'By address', note: 'saved · not looked for yet', hint: 'a device di cannot find: its address is saved with the space; no machine looks for it yet', items: kindItems(kindBook.list().filter((kind) => kind.side !== 'none'), 'address') },
            { id: 'new-kind', label: '+ a new kind', note: 'one add-on', hint: 'one add-on: its name, what it fits, and a rule a machine\'s list is checked against (e.g. usb 1209:*)', run: () => addInstallationNode(KIND_TYPE, { cardSize: { w: KIND_CARD_WIDTH, h: 1 } }, 'New kind', point) },
            { sep: true }
        ].filter(Boolean)
    }, [addInstallationNode, hasInstallation, kindBook])
    const arrangementIds = useMemo(() => listArrangements(document.edges || [], newArrangements), [document.edges, newArrangements])
    const selfMachineId = knownMachines.find((machine) => machine.self)?.id || null
    const installationTotals = useMemo(() => installationCount(nodes, selfMachineId, notAnswering), [nodes, selfMachineId, notAnswering])
    // Put an interior port on the container's face: place the doorway node and
    // its wire in ONE op batch, so a single undo takes both away and no
    // intermediate state exists where a door sits there wired to nothing.
    //
    // Honest about what this is: a long press advertises itself to nobody. This
    // is a shortcut for the gesture, not the way anyone DISCOVERS it — placing
    // an In/Out node from the palette by hand remains that.
    const handlePromotePort = useCallback(({ node, port, dir }) => {
        if (!node || !port) return
        const container = currentScopeId ? authoredNodes.find((n) => n.id === currentScopeId) : null
        if (!container) {
            setDropState({
                over: false,
                busy: false,
                notice: 'Go inside a container first — a doorway makes a socket on the container it is in.'
            })
            return
        }
        // An OUT door carries a value from an interior output to the outside; an
        // IN door brings a value from outside into an interior input.
        const doorTypeId = dir === 'out' ? 'port.out' : 'port.in'
        const door = createNode(doorTypeId, {
            values: {
                // ONLY values.label. The card keeps the type's own name ("In"/
                // "Out"); the socket's name lives here and the inspector edits
                // exactly this field. Writing both would let a rename diverge
                // them permanently, and the socket would then be named by
                // whichever one happened to be read.
                label: port.label || port.id,
                // Inherited from the port it came from, so most doors never
                // need the type picker touched.
                portType: port.type || 'any'
            },
            graphX: (node.graphX ?? 0) + (dir === 'out' ? 260 : -260),
            graphY: node.graphY ?? 0,
            parentId: currentScopeId,
            createdBy: currentAuthor(displayName)
        })
        if (!door) return
        const edge = dir === 'out'
            ? createEdge(node.id, port.id, door.id, 'value')
            : createEdge(door.id, 'value', node.id, port.id)
        applyLocalOps([
            { type: 'createNode', payload: { node: door } },
            { type: 'createEdge', payload: { edge } },
            { type: 'setWorkspaceState', payload: { patch: { selectedNodeId: door.id } } }
        ], { activityMessage: `Exposed ${port.label || port.id} on ${container.label}.` })
        // The new socket is one level up, off-screen from here — say so, or the
        // gesture appears to have done nothing.
        setPromotedNotice({
            containerId: container.id,
            containerLabel: container.label,
            portLabel: port.label || port.id
        })
    }, [applyLocalOps, authoredNodes, currentScopeId])

    const handleDeleteEdge = useCallback((edgeId) => applyLocalOps({
        type: 'deleteEdge',
        payload: { edgeId }
    }), [applyLocalOps])
    const handleDeleteNode = useCallback((nodeId) => {
        applyLocalOps([
            { type: 'deleteNode', payload: { nodeId } },
            { type: 'setWorkspaceState', payload: { patch: { selectedNodeId: null } } }
        ], { activityMessage: 'Deleted node.', activityLevel: 'warning' })
    }, [applyLocalOps])
    // The node whose inside we are standing in (null at Home).
    const currentScopeNode = currentScopeId ? (nodes.find((node) => node.id === currentScopeId) || null) : null
    // A Geo's own way into Studio: the project's Studio address with ?geo=,
    // where Studio stands inside that Geo and edits what stands in it.
    const handleOpenGeoInStudio = useCallback((nodeId) => {
        if (!projectId) return
        navigateToRawPath(buildStudioGeoPath(projectId, resolvedSpaceId, nodeId))
    }, [projectId, resolvedSpaceId])
    // One op per drag: the new place AND the raise (graphZ one above the
    // highest in the project), so a moved card stays on top after a reload.
    // A machine card di placed that a person moves is theirs from then on: it
    // leaves the flow (installationFlow.js) and stays where it is put.
    // A drag or a nudge gives the DRAWN place plus the move; a person's card
    // stores its stored place plus that move, never a drawn place (review #5
    // of #1430, B1: storedMoveTo).
    const handleMoveNode = useCallback((nodeId, drawnX, drawnY) => {
        const { x: nextX, y: nextY } = storedMoveTo(nodes.find((node) => node.id === nodeId), graphCardNodes.find((node) => node.id === nodeId), drawnX, drawnY)
        return applyLocalOps({
            type: 'updateNode',
            payload: { nodeId, patch: { graphX: nextX, graphY: nextY, graphZ: nextRaiseOf(nodes, nodeId), ...(nodes.find((node) => node.id === nodeId)?.values?.autoPlaced ? { values: { autoPlaced: false } } : {}) } }
            // applyLocalOps marks this card alone as the person's and holds its old slot (pinFlowOps).
        })
    }, [applyLocalOps, nodes, graphCardNodes])

    // The card's own size (values.cardSize, graph units) — one op per resize,
    // and null gives the automatic size back.
    const handleResizeNode = useCallback((nodeId, size) => applyLocalOps({
        type: 'updateNode',
        payload: { nodeId, patch: { values: { cardSize: size } } }
    }), [applyLocalOps])

    // Ctrl/Cmd+D. The audit found NO duplication path of any kind — a composed
    // object could not be stamped twice except by rebuilding it. This clones
    // the node alone (not its subtree — a container's copy arriving empty is
    // visible and fixable; a deep clone with re-identified interior wiring is
    // its own change), stepped aside in both spaces so the copy never lands
    // exactly on the original.
    // Any node, by id — the right-click menu duplicates the card it was opened
    // on; Ctrl+D duplicates the selected one (handleDuplicateSelected below).
    const handleDuplicateNode = useCallback((nodeId) => {
        const source = nodeId ? authoredNodes.find((node) => node.id === nodeId) : null
        if (!source) return
        const values = JSON.parse(JSON.stringify(source.values || {}))
        if (Array.isArray(values.position)) {
            values.position = [values.position[0] + 0.6, values.position[1], values.position[2] + 0.6]
        }
        const copy = createNode(source.typeId, {
            label: source.label,
            parentId: source.parentId || null,
            graphX: (source.graphX || 0) + 48,
            graphY: (source.graphY || 0) + 48,
            values,
            // The copy belongs to whoever made it, not to the original's
            // author — see cloneSubtree in Studio's clipboard.
            createdBy: currentAuthor(displayName)
        })
        if (!copy) return
        applyLocalOps(
            { type: 'createNode', payload: { node: copy } },
            { activityMessage: `Duplicated ${source.label || 'a node'}.` }
        )
        selectNode(copy.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [applyLocalOps, authoredNodes, selectNode])
    const handleDuplicateSelected = useCallback(
        () => handleDuplicateNode(selectedNodeId),
        [handleDuplicateNode, selectedNodeId]
    )
    // Between-pass node state (a Lag's last answer) — this window's own,
    // never React state, dropped whole when the document changes.
    const [frameMemory] = useState(() => createFrameMemory())
    useEffect(() => { frameMemory.clear() }, [frameMemory, projectId])
    const graphContext = useMemo(
        () => createNodeGraphContext(document, { now: clockNow, liveOutputs, frameMemory }),
        [document, clockNow, lampTypes, liveOutputs, frameMemory]
    )
    // A Cue node a person presses fires its cues the way the Perform window does.
    // Not from a preview card (a picture on someone else's page acts on nothing).
    useCueNodeFiring({ document, context: graphContext, applyOps: applySharedOps, enabled: !isPreview })

    // The sheet's own context, built from the SAME three inputs as the one the
    // room draws with — evaluation is pure, so same document + same clock +
    // same liveOutputs is the same answer, and the sheet cannot hold a second
    // opinion about what a port is carrying.
    //
    // With one exception, now that Lag exists: frameMemory is impure by
    // design, so the sheet carries its OWN memory — sharing the room's would
    // write it twice per frame at two different clocks and corrupt the glide.
    // Its rows converge on the room's value within a lag constant.
    //
    // The one input it deliberately quantises is the clock. graphContext is
    // rebuilt 60 times a second while a Time node exists, and a sine read at
    // 60 Hz is an unreadable blur — so the sheet's clock advances in 125 ms
    // steps. That makes the staleness a stated 125 ms rather than an accident,
    // and it is a legibility decision, not a cost one: these rows are text
    // somebody is reading, not a frame being drawn.
    const anatomyNow = Math.floor((clockNow || 0) / 125) * 125
    const [anatomyMemory] = useState(() => createFrameMemory())
    const anatomyNode = (anatomyNodeId && authoredNodes.find((node) => node.id === anatomyNodeId)) || scopeNode
    const anatomyReading = useMemo(() => {
        if (!anatomyOpen || !anatomyNode) return null
        return readNode(anatomyNode, {
            // EVERY node, never the scoped card list: a container's sockets come
            // from doorway nodes living in a different scope, and the scoped
            // list finds none of them, silently, with every test still green.
            allNodes: authoredNodes,
            context: createNodeGraphContext(document, { now: anatomyNow, liveOutputs, frameMemory: anatomyMemory }),
            document,
            childCount: childCounts.get(anatomyNode.id) || 0
        })
    }, [anatomyOpen, anatomyNode, authoredNodes, document, liveOutputs, anatomyMemory, childCounts, anatomyNow, lampTypes])

    // The same reading, live, for the selected node's Ports in the column and
    // for the node you are inside (its rails). Own memory, as above.
    const [columnMemory] = useState(() => createFrameMemory())
    const readingContext = useMemo(
        () => createNodeGraphContext(document, { now: anatomyNow, liveOutputs, frameMemory: columnMemory }),
        [document, anatomyNow, lampTypes, liveOutputs, columnMemory]
    )
    const columnReading = useMemo(() => (scopedSelectedNode
        ? readNode(scopedSelectedNode, { allNodes: authoredNodes, context: readingContext, document, childCount: childCounts.get(scopedSelectedNode.id) || 0 })
        : null), [scopedSelectedNode, authoredNodes, readingContext, document, childCounts])
    const insideKind = currentScopeId ? insideViewKind(scopeNode?.typeId) : 'graph'
    const insideReading = useMemo(() => (scopeNode && insideKind !== 'graph'
        ? readNode(scopeNode, { allNodes: authoredNodes, context: readingContext, document, childCount: childCounts.get(scopeNode.id) || 0 })
        : null), [scopeNode, insideKind, authoredNodes, readingContext, document, childCounts])

    const handleShowFeedingCard = useCallback((nodeId) => {
        // What feeds the node you are standing in is a card in the scope
        // OUTSIDE it, which is where walking out puts you.
        handleNavigateToScope(navStack.length - 2)
        selectNode(nodeId)
    }, [handleNavigateToScope, navStack.length, selectNode])

    const renderViewNodeContent = (node, options = {}) => {
        const resolvedValues = evaluateNodeInputs(node, graphContext)
        if (node.typeId === 'universe.world') {
            return (
                <WorldPanelWindow
                    document={document}
                    selectedEntityId={scopedSelectedEntity?.id || null}
                    selectedNodeId={scopedSelectedNode?.id || null}
                    onSelectEntity={selectEntity}
                    onSelectNode={selectNode}
                    onClearSelection={clearSelection}
                    onWorldDoubleClick={handleWorldSurfaceDoubleClick}
                    onMoveNode={handleMoveWorldNode}
                    onMoveEntity={handleMoveWorldEntity}
                    cursors={presence.cursors}
                    onCursorMove={presence.emitCursor}
                    onCursorLeave={presence.clearCursor}
                    nodeScale={nodeScale}
                    // The room this World belongs to, not the World's own
                    // interior. A World is render:'panel-2d' — a window onto a
                    // room, and its own live-marker is keyed by its PARENT
                    // scope (see isLive just below), so the room it shows is
                    // the room it stands in. Showing node.id instead meant a
                    // cube placed beside the World was never drawn by it.
                    scopeId={currentScopeId}
                    // The scope's ●-resolved world, NOT this panel's own node:
                    // sky/light fall back through worldNode, so two open Scene
                    // windows in one room used to show two different skies.
                    // A non-live window's own Sky field is inert until ● marks
                    // it — that is what the ● toggle means now.
                    worldNode={worldNode}
                    liveOutputs={liveOutputs}
                    isLive={(document.workspaceState?.liveWorldNodeIdByScope || {})[node.parentId || ''] === node.id}
                    // Only the window that shows its OWN Scene (the scope's
                    // resolved one) gives that Scene's Picture: a second
                    // Scene's window draws the live one, not itself.
                    pictureNodeId={worldNode?.id === node.id ? node.id : null}
                    onPictureChange={handleScenePictureChange}
                    onSetLive={() => markWorldLive(node)}
                    onEnterFullscreen={() => {
                        // The fullscreen/overlay renders always show `worldNode`
                        // (the scope's live-marked world), so opening from a
                        // second world's panel used to display a different
                        // world than the one clicked. Mark it live first.
                        markWorldLive(node)
                        setIsWorldFullscreen(true)
                    }}
                />
            )
        }
        if (node.typeId === 'view.browser') {
            return <BrowserPanelWindow node={{ ...node, values: resolvedValues }} />
        }
        if (node.typeId === 'view.image') {
            return (
                <ImagePanelWindow
                    node={node}
                    values={resolvedValues}
                    assetMap={assetMap}
                    sourceWired={(document.edges || []).some((edge) => edge.toNodeId === node.id && edge.toPort === 'src')}
                />
            )
        }
        if (node.typeId === 'stream.monitor') {
            return <MonitorPanelWindow node={node} values={resolvedValues} />
        }
        if (node.typeId === 'view.desk') {
            return (
                <DeskPanelWindow
                    spaceId={resolvedSpaceId}
                    onPlace={(typeId, params) => handlePaletteCreate({
                        definition: getNodeType(typeId),
                        params,
                        placement: { graphX: (node.graphX ?? 0) + 320, graphY: (node.graphY ?? 0) + 40 }
                    })}
                />
            )
        }
        if (node.typeId === 'source.webcam') {
            return <WebcamSourcePanel node={node} onFrameChange={handleFrameOutputChange} />
        }
        if (node.typeId === 'source.mic') {
            return <MicSourcePanel node={node} onLevelsChange={handleMicOutputChange} />
        }
        if (node.typeId === 'device.midi.in') {
            return (
                <MidiInputPanel
                    node={node}
                    values={resolvedValues}
                    onSignalChange={(nodeId, ports) => {
                        // null clears every port at once (unmount). Otherwise
                        // only the ports this message carries are written, so a
                        // CC does not wipe the last note and vice versa.
                        for (const portId of ['note', 'velocity', 'cc', 'value', 'trigger']) {
                            if (ports === null) handleLiveOutputChange(nodeId, portId, null)
                            else if (ports[portId] !== undefined) handleLiveOutputChange(nodeId, portId, ports[portId])
                        }
                    }}
                    onConfigChange={(nodeId, patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'work.status') {
            return <WorkStatusPanel node={node} onValuesChange={handleLiveOutputChange} />
        }
        if (node.typeId === 'work.agent') {
            return (
                <AgentRunPanel
                    node={node}
                    prompt={resolvedValues.prompt}
                    trigger={resolvedValues.trigger}
                    onValuesChange={handleLiveOutputChange}
                />
            )
        }
        if (node.typeId === 'agent.keeper') {
            return (
                <KeeperPanelWindow
                    node={node}
                    values={resolvedValues}
                    onReplyChange={(nodeId, reply, busy) => {
                        handleLiveOutputChange(nodeId, 'reply', reply)
                        handleLiveOutputChange(nodeId, 'busy', busy)
                    }}
                    // Endpoint and model are settable in the window itself, not
                    // only in the inspector: a node the palette can place must be
                    // usable where it lands, without also placing an inspector.
                    onConfigChange={(nodeId, patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'device.dmx.in') {
            return (
                <DmxInPanelWindow
                    node={node}
                    values={resolvedValues}
                    onLevelChange={(nodeId, ports) => {
                        // null clears both at once (unmount): the graph then reads
                        // the runtime's bare 0 and ''.
                        handleLiveOutputChange(nodeId, 'value', ports === null ? null : ports.value)
                        handleLiveOutputChange(nodeId, 'status', ports === null ? null : ports.status)
                    }}
                />
            )
        }
        if (node.typeId === 'device.osc.in') {
            return (
                <OscInPanelWindow
                    node={node}
                    values={resolvedValues}
                    onSignalChange={(nodeId, ports) => {
                        for (const portId of ['address', 'value', 'signal', 'status']) {
                            handleLiveOutputChange(nodeId, portId, ports === null ? null : ports[portId])
                        }
                    }}
                    // Port and Filter are set in the card itself, like DMX Out's host.
                    onConfigChange={(nodeId, patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'device.osc.out') {
            return (
                <OscOutPanelWindow
                    node={node}
                    values={resolvedValues}
                    onStatus={handleMidiOutStatus}
                    onConfigChange={(nodeId, patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'device.dmx.out') {
            return (
                <DmxOutPanelWindow
                    node={node}
                    values={resolvedValues}
                    onStatus={handleMidiOutStatus}
                    // Host is settable in the window itself, not only in the
                    // inspector — a node the palette can place must be usable
                    // where it lands.
                    onConfigChange={(nodeId, patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'device.laser.out') {
            return (
                <LaserOutPanelWindow
                    node={node}
                    values={resolvedValues}
                    onStatus={handleMidiOutStatus}
                    // The cube's IP (and the serial Find cubes saw) and the point budget
                    // are set in the card itself, like DMX Out's host.
                    onConfigChange={(nodeId, patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'stream.recorder' || node.typeId === 'stream.still') {
            // The take is named after what feeds its picture: the source's
            // own label, else its type's.
            const port = node.typeId === 'stream.recorder' ? 'video' : 'picture'
            const wire = (document.edges || []).find((edge) => edge?.toNodeId === node.id && edge.toPort === port)
            const from = wire ? (document.nodes || []).find((candidate) => candidate.id === wire.fromNodeId) : null
            const sourceLabel = from ? (from.label || getNodeType(from.typeId)?.label || '') : ''
            const Panel = node.typeId === 'stream.recorder' ? RecorderPanelWindow : StillPanelWindow
            return (
                <Panel
                    node={node}
                    values={resolvedValues}
                    sourceLabel={sourceLabel}
                    onSave={handleTakeSave}
                    onReport={handleTakeReport}
                />
            )
        }
        if (node.typeId === 'vj.deck') {
            // The deck as a window on the patch. Its inside and perform
            // placements mount the same view; the state is node.values.deck.
            return (
                <VjDeckView
                    node={node}
                    placement={options.placement || 'window'}
                    spaceId={resolvedSpaceId}
                    projectId={projectId || null}
                    assets={document.assets || []}
                    // Which node feeds each input, so a playing input tile can
                    // show that node's picture. A deck feeding a deck shows its master.
                    inputSources={Object.fromEntries((document.edges || [])
                        .filter((edge) => edge?.toNodeId === node.id && DECK_INPUTS.includes(edge.toPort) && edge.fromNodeId)
                        .map((edge) => {
                            const from = (document.nodes || []).find((candidate) => candidate.id === edge.fromNodeId)
                            return [edge.toPort, pictureIdOf(from) || edge.fromNodeId]
                        }))}
                    onPatchValues={(patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId: node.id, patch: { values: { ...node.values, ...patch } } }
                    })}
                    onUploadFile={async (file) => {
                        const asset = projectId ? await uploadProjectAsset(projectId, file) : await saveAssetFromFile(file)
                        if (asset?.id) applyLocalOps({ type: 'upsertAsset', payload: { asset } }, { activityMessage: `Brought in ${file.name}.` })
                        return asset
                    }}
                />
            )
        }
        if (node.typeId === 'view.director') {
            return <DirectorPanelWindow node={node} />
        }
        if (node.typeId === 'view.button') {
            return (
                <ButtonPanelWindow
                    node={node}
                    values={resolvedValues}
                    onHeld={(nodeId, held) => handleLiveOutputChange(nodeId, 'pressed', held)}
                    onPress={(nodeId) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, presses: (Number(node.values?.presses) || 0) + 1 } } }
                    })}
                />
            )
        }
        // The thumb controls keep Button's split: the finger is this
        // window's (live side channel), the level lands as an op on release.
        if (node.typeId === 'view.slider') {
            return (
                <SliderPanelWindow
                    node={node}
                    values={resolvedValues}
                    onLive={(nodeId, value, held) => {
                        handleLiveOutputChange(nodeId, 'value', value)
                        handleLiveOutputChange(nodeId, 'held', held)
                    }}
                    onCommit={(nodeId, value) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, value } } }
                    })}
                />
            )
        }
        if (node.typeId === 'view.pad') {
            return (
                <PadPanelWindow
                    node={node}
                    values={resolvedValues}
                    onLive={(nodeId, point, held) => {
                        handleLiveOutputChange(nodeId, 'x', point?.x)
                        handleLiveOutputChange(nodeId, 'y', point?.y)
                        handleLiveOutputChange(nodeId, 'held', held)
                    }}
                    onCommit={(nodeId, point) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId, patch: { values: { ...node.values, x: point.x, y: point.y } } }
                    })}
                />
            )
        }
        if (node.typeId === 'view.timeline') {
            return (
                <TimelinePanelWindow
                    node={node}
                    values={resolvedValues}
                    clockNow={clockNow}
                    onChange={(clips) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId: node.id, patch: { values: { ...node.values, clips } } }
                    })}
                    onTransport={(patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId: node.id, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        // Studio chrome, as nodes. These render the SAME components as the
        // hardcoded outliner and inspector below — the panel node supplies the
        // window, the editor supplies the body, so neither has to thread the
        // selection and document through the graph as ports.
        if (node.typeId === 'view.outliner') {
            return (
                <OutlinerPanelWindow
                    items={outlinerItems}
                    selectedNodeId={selectedNodeId || null}
                    onSelectNode={(nodeId) => selectNode(nodeId)}
                    selectedEntityId={scopedSelectedEntity?.id || null}
                    onSelectEntity={selectEntity}
                />
            )
        }
        if (node.typeId === 'view.library') {
            return <CreatePanelWindow onCreateEntity={handleCreateEntity} />
        }
        if (node.typeId === 'view.publish') {
            return (
                <PublishPanelWindow
                    projectId={projectId}
                    spaceId={resolvedSpaceId}
                    presentationState={document.presentationState || {}}
                    publishState={document.publishState || {}}
                    onPresentationPatch={handlePresentationPatch}
                    onPublishPatch={handlePublishPatch}
                />
            )
        }
        if (node.typeId === 'view.inspector') {
            return (
                <PropertyInspector
                    title={inspectorTitle}
                    onRename={scopedSelectedNode ? handleRenameSelected : null}
                    renameRequest={renameRequest}
                    subtitle={inspectorSubtitle}
                    sections={inspectorSections}
                    values={inspectorValues}
                    assetOptions={document.assets || []}
                    onSectionChange={handleInspectorChange}
                    onPickAssetFile={handlePickAssetFile}
                    emptyMessage="Select a node to inspect it."
                />
            )
        }
        if (node.typeId === 'agent') {
            return (
                <AgentChatPanelWindow
                    chatId={node.values?.chatId || null}
                    onPersistChatId={(chatId) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId: node.id, patch: { values: { chatId } } }
                    })}
                />
            )
        }
        // Every unhandled panel-2d type falls through to a text box, which is
        // how the streaming preset's stream.monitor/stream.controller ended up
        // looking like working features. Anything added above this line must be
        // real; anything below it is a text box wearing another name.
        if (node.typeId === 'view.list') {
            return (
                <ListPanelWindow
                    node={node}
                    values={resolvedValues}
                    onChange={(patch) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId: node.id, patch: { values: { ...node.values, ...patch } } }
                    })}
                />
            )
        }
        if (node.typeId === 'view.text') {
            // A note is written where it is read. The wire check keeps the box
            // read-only when an edge feeds `content` — see TextPanelWindow.
            const driven = (graphContext?.edges || []).some(
                (edge) => edge.toNodeId === node.id && edge.toPort === 'content'
            )
            return (
                <TextPanelWindow
                    node={node}
                    values={resolvedValues}
                    driven={driven}
                    onChange={(content) => applyLocalOps({
                        type: 'updateNode',
                        payload: { nodeId: node.id, patch: { values: { ...node.values, content } } }
                    })}
                />
            )
        }
        return <TextPanelWindow node={node} values={resolvedValues} />
    }

    const visibleSelection = Boolean(scopedSelectedNode || scopedSelectedEntity)
    // The one occupant of the right region (§3.5). The settings arrive only
    // after a double-click would have finished (settingsColumn.js
    // COLUMN_OPEN_DELAY_MS), so the canvas never moves between its two clicks.
    const [columnArmed, setColumnArmed] = useState(false)
    useEffect(() => {
        if (!visibleSelection) { setColumnArmed(false); return undefined }
        if (columnArmed || columnOpenDelayMs <= 0) return undefined
        const timer = setTimeout(() => setColumnArmed(true), columnOpenDelayMs)
        return () => clearTimeout(timer)
    }, [visibleSelection, columnArmed, columnOpenDelayMs])
    const settingsShown = visibleSelection && (columnArmed || columnOpenDelayMs <= 0)
    const regionOccupant = regionPanel || (settingsShown ? 'settings' : null)
    // Fixed things that live outside the workbench (the account button, the
    // wordmark) read how much of the right edge the column holds, so none of
    // them is drawn over its fields (owner 2026-10-05: the "D" sat on Emissive).
    useEffect(() => {
        const root = typeof document !== 'undefined' ? window.document.documentElement : null
        if (!root) return undefined
        if (regionOccupant && !columnPhone) root.style.setProperty('--di-column-clear', `${columnPx}px`)
        else root.style.removeProperty('--di-column-clear')
        return () => root.style.removeProperty('--di-column-clear')
    }, [regionOccupant, columnPhone, columnPx])

    // Inside a node that is not a container (§3.6): the List's table, the
    // Text's editor, a tool's own body, a picture operator's TopInsidePanel,
    // or the code view (inputs · its settings and the platform's lines ·
    // outputs). The node's settings are edited here, at the top of the code.
    const handleScopeSettingsChange = (component, nextComponentValue) => {
        if (!scopeNode) return
        applyLocalOps({
            type: 'updateNode',
            payload: { nodeId: scopeNode.id, patch: { [component]: nextComponentValue, ...operationLabelPatch(scopeNode, component, nextComponentValue) } }
        })
    }
    const GraphWrap = insideKind === 'spatial' ? 'div' : Fragment
    const renderInsideView = () => {
        if (!scopeNode || insideKind === 'graph') return null
        if (insideKind === 'picture') {
            return (
                <TopInsidePanel
                    node={scopeNode}
                    machines={knownMachines}
                    top={chromeVisible ? workspaceTop : 0}
                    onPatchValues={(values) => applyLocalOps({ type: 'updateNode', payload: { nodeId: scopeNode.id, patch: { values } } })}
                />
            )
        }
        const codeKind = insideKind === 'code' || insideKind === 'spatial'
        const scopeWired = (document.edges || []).filter((edge) => edge.toNodeId === scopeNode.id).map((edge) => edge.toPort)
        return (
            <NodeInsideView
                kind={insideKind}
                node={scopeNode}
                // Below the Back strip (28 px) with a 12 px gap.
                top={getScopeMarkerTop({ chromeVisible, workspaceTop }) + 40}
                reading={insideReading}
                edges={document.edges || []}
                nodes={authoredNodes}
                body={codeKind ? null : renderViewNodeContent(scopeNode)}
                sections={codeKind ? deriveNodeInspectorSections(scopeNode, { wiredPortIds: scopeWired }) : []}
                values={{ values: { ...(scopeNode.values || {}) } }}
                onSectionChange={handleScopeSettingsChange}
                assetOptions={document.assets || []}
            />
        )
    }

    // Focus moves into the column when something is selected, so the keyboard
    // is where the settings are; Escape (handleColumnKeyDown) hands it back.
    // Never while a card is being typed in.
    const selectionKey = scopedSelectedNode?.id || scopedSelectedEntity?.id || null
    useEffect(() => {
        if (!selectionKey || !settingsShown) return
        const active = window.document.activeElement
        if (active && active.tagName === 'TEXTAREA' && active.closest('[data-card-id]')) return
        scaffoldRef.current?.focus?.({ preventScroll: true })
    }, [selectionKey, settingsShown])

    // How much of the canvas the selection panel is covering from the bottom,
    // so the graph can fit itself into the part you can actually see. Only
    // counts when the panel is anchored to the bottom edge (the phone sheet) —
    // a floating panel at the top-right occludes a corner, not a band, and
    // treating it as a band would push the graph up for no reason.
    const [graphBottomInset, setGraphBottomInset] = useState(0)
    useEffect(() => {
        const el = scaffoldRef.current
        if (!el) {
            setGraphBottomInset(0)
            return undefined
        }
        const measure = () => {
            const rect = el.getBoundingClientRect()
            // The side column also touches the bottom edge, but it is a column
            // BESIDE the canvas (already out of its width), not a band over it.
            const anchoredToBottom = Math.abs(rect.bottom - window.innerHeight) < 2 && rect.width >= window.innerWidth - 2
            setGraphBottomInset(anchoredToBottom ? rect.height : 0)
        }
        measure()
        // ResizeObserver is absent in jsdom (and in any non-browser runtime).
        // The window resize listener alone still catches the case that matters
        // — the viewport changing — so degrade rather than throw.
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
        observer?.observe(el)
        window.addEventListener('resize', measure)
        return () => {
            observer?.disconnect()
            window.removeEventListener('resize', measure)
        }
    }, [visibleSelection, regionOccupant])


    // Keyboard delete for OBJECTS only — node deletion is RawGraphSurface's
    // handler, which checks its own scope map; both firing would double-op.
    useEffect(() => {
        if (!scopedSelectedEntity) return undefined
        const handler = (event) => {
            if (event.key !== 'Delete' && event.key !== 'Backspace') return
            const target = event.target
            const tag = target?.tagName?.toLowerCase?.()
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
            event.preventDefault()
            handleDeleteSelected()
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [handleDeleteSelected, scopedSelectedEntity])

    // `?` opens Help, the key behind the bar's `?` cell (audit §3.3).
    useEffect(() => {
        const handler = (event) => {
            if (event.key !== '?' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
            const tag = event.target?.tagName?.toLowerCase?.()
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) return
            event.preventDefault()
            setHelpOpen(true)
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [])

    // Escape closes the front window the person opened (Nodes audit F8) —
    // before it clears a selection or leaves a level. Capture phase with
    // preventDefault, and it yields to anything that already took the key (an
    // open menu, the help sheet, a marked wire), so it slots into the one
    // Escape ladder rather than racing it.
    useEffect(() => {
        const handler = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            const tag = event.target?.tagName?.toLowerCase?.()
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) return
            if (overflowOpen || helpOpen || paletteState.open) return
            const frontId = pickEscapeWindow(
                visibleViewNodes.map((node) => {
                    const frame = frameOf(node)
                    return { id: node.id, zIndex: frame.zIndex || 6, minimized: Boolean(frame.minimized) }
                }),
                touchedWindowIdsRef.current
            )
            if (!frontId) return
            event.preventDefault()
            setLocalFrame(frontId, { visible: false })
        }
        window.addEventListener('keydown', handler, true)
        return () => window.removeEventListener('keydown', handler, true)
    }, [visibleViewNodes, frameOf, setLocalFrame, overflowOpen, helpOpen, paletteState.open])

    useEffect(() => {
        const handler = (event) => {
            const tag = event.target?.tagName?.toLowerCase?.()
            if (tag === 'input' || tag === 'textarea' || event.target?.isContentEditable) return
            // The Escape ladder (docs/raw/2026-10-02-keys-and-mouse.md): a menu,
            // a dialog or a marked wire takes Escape first and marks it handled;
            // then the selection clears; only then does Escape leave a level.
            // Three listeners used to act on one press (inventory §1f.1).
            if (event.key === 'Escape' && event.defaultPrevented) return
            if (event.key === 'Escape' && selectedNodeId) {
                event.preventDefault()
                clearSelection()
                return
            }
            if (event.key === 'Escape' && navStack.length > 1) {
                event.preventDefault()
                handleNavigateToScope(navStack.length - 2)
                return
            }
            // At the top of the stack there is no scope left to pop — Escape
            // closes the fullscreen room instead of dying silently. Deeper
            // down, fullscreen survives the walk by design (the go-inside/
            // come-out journey), so scope-popping keeps priority.
            if (event.key === 'Escape' && navStack.length === 1 && isWorldFullscreen) {
                event.preventDefault()
                setIsWorldFullscreen(false)
                return
            }
            // Walk the pile of windows the way the eye does. Ctrl+` is the
            // one binding no browser and no editor has already taken, and it
            // is what a person coming from any other window manager reaches
            // for. Shift walks back.
            if (event.ctrlKey && event.key === '`') {
                const order = [...visibleViewNodes]
                    .filter((node) => frameOf(node).minimized !== true)
                    .sort((a, b) => (frameOf(b).zIndex || 6) - (frameOf(a).zIndex || 6))
                    .map((node) => node.id)
                const nextId = cycleFocus(order, selectedNodeId, event.shiftKey ? -1 : 1)
                if (!nextId) return
                event.preventDefault()
                selectNode(nextId)
                setLocalFrame(nextId, { zIndex: topZIndex + 1 })
                return
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'd') {
                // Browsers bookmark on Ctrl+D; duplicating the selected node
                // is what a person arranging a scene means by it here.
                event.preventDefault()
                handleDuplicateSelected()
                return
            }
            const isUndo = (event.ctrlKey || event.metaKey) && event.key === 'z' && !event.shiftKey
            const isRedo = (event.ctrlKey || event.metaKey) && (event.key === 'y' || (event.key === 'z' && event.shiftKey))
            if (!isUndo && !isRedo) return
            // A focused Director window handles its own undo and says so.
            if (event.defaultPrevented) return
            event.preventDefault()
            // Undo/redo replays inverse ops through applyLocalOps — the same
            // network-backed path as every other document write, so history
            // stays granular and never reverts collaborators' concurrent
            // edits (see docs/ai/known-fixes.md). The local-only Blank
            // Workspace shares the path: without a projectId the ops only
            // dispatch locally, and a separate effect persists `document`
            // to localStorage on change.
            if (isUndo) undo()
            else redo()
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [handleDuplicateSelected, handleNavigateToScope, navStack.length, undo, redo, isWorldFullscreen, visibleViewNodes, frameOf, setLocalFrame, selectNode, topZIndex, selectedNodeId, clearSelection])

    const handleMoveWorldNode = (nodeId, nextPosition) => {
        applyLocalOps({
            type: 'updateNode',
            payload: { nodeId, patch: { values: { position: nextPosition } } }
        })
    }

    // A thing let go in the room: the SAME edit Studio's gizmo writes
    // (StudioEditor's handleTransformCommit), once per drag — RawViewport
    // holds the drag as a preview and calls this on release only.
    const handleMoveWorldEntity = (entityId, nextPosition) => {
        const entity = entities.find((candidate) => candidate.id === entityId)
        if (!entity) return
        applyLocalOps({
            type: 'updateComponent',
            payload: { entityId, component: 'transform', patch: { position: nextPosition } }
        }, { activityMessage: `Moved ${entity.name || entity.type}.` })
    }

    // Everything the workspace can summon. The Windows menu's job, the help
    // button's job and the chat button's job all arrive here rather than
    // sitting resident on the surface — and any panel node that is currently
    // hidden is listed generically, so a node type added later is summonable
    // without touching this list.
    // Closed ones, and on a phone the open ones waiting behind the front one.
    const mountedPanelIds = new Set(visibleViewNodes.map((node) => node.id))
    const hiddenPanelNodes = authoredNodes.filter(
        (node) => isPanelNode(node) && !WINDOWLESS.has(node.typeId) && (
            frameOf(node).visible === false
            || (narrowWindows && (node.parentId || null) === (currentScopeId || null) && !mountedPanelIds.has(node.id))
        )
    )
    // The Windows button's list: every window of this level, open ones ticked.
    // Choosing one shows it AND centres it where the person is looking (a
    // window panned away, or clamped nowhere, is found the same way).
    const levelWindows = [
        ...visibleViewNodes,
        ...hiddenPanelNodes.filter((node) => (node.parentId || null) === (currentScopeId || null))
    ]
    const windowItems = levelWindows.map((node) => ({
        id: node.id,
        label: frameOf(node).title || node.label || getNodeType(node.typeId)?.label || 'Panel',
        open: frameOf(node).visible !== false && mountedPanelIds.has(node.id)
    }))
    const bringWindowHere = (nodeId, index = 0) => {
        const node = authoredNodes.find((item) => item.id === nodeId)
        if (!node) return
        const frame = frameOf(node)
        const centred = centreWindowFrame({
            frame,
            space: panelWindowSpace(frame, graphViewport),
            viewport: graphViewport,
            viewportWidth: typeof window === 'undefined' ? undefined : window.innerWidth,
            viewportHeight: typeof window === 'undefined' ? undefined : window.innerHeight,
            workspaceTop: chromeVisible ? workspaceTop : RAW_WINDOW_PADDING,
            index
        })
        setLocalFrame(nodeId, {
            visible: true,
            minimized: false,
            zIndex: topZIndex + 1 + index,
            x: centred.x,
            y: centred.y,
            // A window that never had a stored size keeps its own default one:
            // writing the fallback minimum here brought the deck back tiny.
            ...(Number(frame.width) > 0 && Number(frame.height) > 0
                ? { width: centred.width, height: centred.height }
                : {})
        })
    }
    const showAllWindows = () => {
        windowItems.filter((item) => !item.open).forEach((item, index) => bringWindowHere(item.id, index))
    }
    const paletteCommands = [
        {
            id: 'chrome',
            label: zen ? 'Show the toolbar' : 'Hide the toolbar',
            hint: zen ? 'topbar, controls' : 'zen — surface and nodes only',
            run: () => setZenPreference(!zen)
        },
        // The room must stay one keystroke away everywhere — with the
        // backdrop retired (the desk is clear, always) this is the zen
        // route in; the audit called its absence critical back when the
        // backdrop still papered over it.
        { id: 'room', label: 'Full screen', hint: 'the 3D view, fullscreen', run: () => setIsWorldFullscreen(true) },
        { id: 'help', label: 'Help', hint: 'what the keys do', run: () => { setHelpOpen(true) } },
        { id: 'chat', label: 'Chat', hint: 'talk to whoever is here', run: () => setChatOpen(true) },
        { id: 'outliner', label: 'Outliner', hint: 'every node in the project', run: () => setOutlinerOpen(true) },
        ...hiddenPanelNodes.map((node) => ({
            id: `window:${node.id}`,
            label: frameOf(node).title || node.label || getNodeType(node.typeId)?.label || 'Panel',
            // The type's name, never its id (docs/ai/vocabulary.md).
            hint: `open — ${getNodeType(node.typeId)?.label || 'window'}`,
            // Opened in FRONT: on a phone the front window is the one shown.
            run: () => setLocalFrame(node.id, { visible: true, zIndex: topZIndex + 1 })
        }))
    ]

    // "Blank White Workspace" was neither blank nor white nor, in the
    // product's vocabulary, a workspace. It is the canvas that lives in this
    // browser.
    const workspaceTitle = isLocalWorkspace ? 'Local canvas' : (document.projectMeta?.title || 'Untitled project')
    const graphTopInset = chromeVisible ? workspaceTop : 0
    // Windows float over the graph, so the fit has to dodge the docked ones or
    // it centres the card cluster underneath one — see getGraphEdgeInsets.
    // Through the SAME clamp DesktopWindow applies: the stored frame is where a
    // window wants to be, not where it renders. The bottom reserve alone moved
    // the seeded welcome window up by 116px, and insets read off the stored
    // frame put the graph's free band in the wrong place entirely.
    const narrowViewport = isNarrowViewport()
    const windowSpaceFor = (frame) => panelWindowSpace(frame, graphViewport)
    // Windows that would open exactly on top of another are cascaded down and
    // right, in document order, so the one that keeps its spot never changes
    // when a click reorders the pile (Nodes audit F8: four Lists, one spot).
    const windowCascade = cascadeCoincidentWindows(
        visibleViewNodes.map((node, index) => {
            const frame = frameOf(node)
            const state = buildWindowStateFromNode(node, index, graphContext, frame)
            return { id: node.id, x: state.x, y: state.y, inWorld: windowSpaceFor(frame) === 'world' }
        }),
        { zoom: graphViewport?.zoom || 1 }
    )
    // World windows are content: fit-all frames them along with the cards.
    const worldWindowBounds = narrowViewport
        ? []
        : visibleViewNodes
            .filter((node) => !frameOf(node).pinned)
            .map((node) => {
                const state = buildWindowStateFromNode(node, 0, graphContext, frameOf(node))
                return { x: state.x, y: state.y, width: state.width, height: state.minimized ? RAW_WINDOW_MINIMIZED_HEIGHT : state.height }
            })
    const showInstallationIntro = hasInstallation && !narrowViewport
    const graphContentInsets = getGraphEdgeInsets({
        frames: [
            // Only PINNED windows dock against the graph's edges now. An
            // unpinned window lives in the world with the cards — it is
            // content the fit frames, not chrome the fit dodges.
            ...visibleViewNodes
                .map((node) => frameOf(node))
                .filter((frame) => frame.minimized !== true)
                .filter((frame) => windowSpaceFor(frame) === 'screen')
        ]
            .map((frame) => clampWindowFrame(frame, {
                allowOverflowLeft: true,
                allowOverflowTop: true,
                viewportWidth: typeof window === 'undefined' ? undefined : window.innerWidth,
                viewportHeight: typeof window === 'undefined' ? undefined : window.innerHeight
            })),
        surfaceRect: {
            left: 0,
            top: graphTopInset,
            width: typeof window === 'undefined' ? 0 : window.innerWidth,
            height: typeof window === 'undefined' ? 0 : window.innerHeight - graphTopInset
        }
    })

    // ONE show clock for the page (src/perform/useShowClock.js). The deck's own
    // tempo is the fallback; the Light desk on this machine leads when it is
    // up. Asked only where there is something to keep time for.
    const firstDeck = useMemo(() => nodes.find((node) => node.typeId === VJ_DECK_TYPE) || null, [nodes])
    const firstDeckRef = useRef(firstDeck)
    useEffect(() => { firstDeckRef.current = firstDeck }, [firstDeck])
    const deckTempo = useMemo(() => (firstDeck ? normalizeDeck(firstDeck.values?.deck) : null), [firstDeck])
    const handleDeckTempo = useCallback((bpm, epoch) => {
        const deckNode = firstDeckRef.current
        if (!deckNode) return
        applyLocalOps({
            type: 'updateNode',
            payload: { nodeId: deckNode.id, patch: { values: { ...deckNode.values, deck: setBpm(deckNode.values?.deck, bpm, epoch) } } }
        })
    }, [applyLocalOps])
    // A Beat whose Tempo from is the Light desk asks for the desk's clock too —
    // and only then: a Beat on its own tempo never reads the desk.
    const beatWantsDesk = useMemo(() => nodes.some((node) => node.typeId === 'signal.beat' && node.values?.source === 'light'), [nodes])
    const showClock = useShowClock({
        deck: deckTempo,
        onDeckTempo: firstDeck ? handleDeckTempo : null,
        enabled: Boolean(firstDeck) || Boolean(perform) || beatWantsDesk
    })
    // A tap or Reset on a Beat with its own tempo writes bpm/epoch into the
    // node, so the op log carries it and every window keeps one beat.
    const nodesNowRef = useRef(nodes)
    useEffect(() => { nodesNowRef.current = nodes }, [nodes])
    const handleBeatTempo = useCallback((nodeId, patch) => {
        const beatNode = nodesNowRef.current.find((node) => node.id === nodeId)
        if (!beatNode) return
        applyLocalOps({ type: 'updateNode', payload: { nodeId, patch: { values: { ...beatNode.values, ...patch } } } })
    }, [applyLocalOps])
    // Perform's "Add a VJ deck": a deck at the root of the project, the same
    // node the palette makes, so Nodes shows it as a card beside the rest.
    const handleAddDeck = useCallback(() => {
        const node = createNode(VJ_DECK_TYPE, { graphX: 120, graphY: 120, parentId: null, createdBy: currentAuthor(displayName) })
        if (!node) return
        applyLocalOps({ type: 'createNode', payload: { node } }, { activityMessage: 'Added a VJ deck.' })
    }, [applyLocalOps, displayName])

    // What keeps running whatever is on screen: the picture engine, the video
    // and sound feeds, the keyboard and MIDI. Shared by the desk and Perform.
    const runtimeFeeds = (
        <>
                {/* The picture operators run while any exist — see TopNetworkFeed. */}
                {nodes.some((node) => isPictureType(node.typeId)) ? (
                    <TopNetworkFeed document={document} spaceId={resolvedSpaceId} projectId={projectId || null} onLiveOutputChange={handleLiveOutputChange} />
                ) : null}

                {/* One invisible feed per playing Video node, so a Frame wire
                    carries the picture even while the room isn't on screen —
                    see VideoFrameFeed for why this lives here. */}
                {nodes
                    .filter((node) => node.typeId === 'media.video' && node.values?.src && assetMap.has(node.values.src))
                    .map((node) => (
                        <VideoFrameFeed
                            key={node.id}
                            node={node}
                            asset={assetMap.get(node.values.src)}
                            onFrameChange={handleFrameOutputChange}
                        />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'media.audio' && node.values?.src && assetMap.has(node.values.src))
                    .map((node) => (
                        <SoundAnalysisFeed
                            key={node.id}
                            node={node}
                            asset={assetMap.get(node.values.src)}
                            onLevelsChange={handleSoundOutputChange}
                        />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'laser.file' && node.values?.src && assetMap.has(node.values.src))
                    .map((node) => (
                        <LaserFileFeed
                            key={node.id}
                            node={node}
                            asset={assetMap.get(node.values.src)}
                            onBytesChange={handleLaserFileBytes}
                        />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'device.keyboard')
                    .map((node) => (
                        <KeyboardFeed key={node.id} node={node} onKeyState={handleKeyState} />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'device.visitor')
                    .map((node) => (
                        <VisitorFeed
                            key={node.id}
                            node={node}
                            newName={evaluateNodeInputs(node, graphContext).newName}
                            onVisitor={handleVisitor}
                        />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'device.tilt')
                    .map((node) => (
                        <TiltFeed
                            key={node.id}
                            node={node}
                            range={evaluateNodeInputs(node, graphContext).range}
                            onTilt={handleTilt}
                        />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'device.midi.out')
                    .map((node) => (
                        <MidiOutFeed
                            key={node.id}
                            node={node}
                            inputs={evaluateNodeInputs(node, graphContext)}
                            onStatus={handleMidiOutStatus}
                        />
                    ))}
                {nodes
                    .filter((node) => node.typeId === 'signal.beat')
                    .map((node) => (
                        <BeatFeed
                            key={node.id}
                            node={node}
                            inputs={evaluateNodeInputs(node, graphContext)}
                            showClock={showClock}
                            clockEpoch={showClockEpoch}
                            onLiveOutput={handleLiveOutputChange}
                            onTempo={handleBeatTempo}
                        />
                    ))}
                {/* One socket per Mesh In / Mesh Out — see MeshFeeds.jsx. An
                    empty Group meets in this project's own group. */}
                {nodes
                    .filter((node) => node.typeId === 'device.mesh.in' || node.typeId === 'device.mesh.out')
                    .map((node) => {
                        const Feed = node.typeId === 'device.mesh.in' ? MeshInFeed : MeshOutFeed
                        return (
                            <Feed
                                key={node.id}
                                node={node}
                                inputs={evaluateNodeInputs(node, graphContext)}
                                fallbackGroup={`${resolvedSpaceId}/${projectId || 'local'}`}
                                onLiveOutput={handleLiveOutputChange}
                            />
                        )
                    })}
        </>
    )

    const clockTree = (children) => (
        <ShowClockContext.Provider value={showClock}>{children}</ShowClockContext.Provider>
    )

    // The Nodes tools as cells in ONE style (audit §3.3, row 5): 28px, a 1px line,
    // no fill. They live in SurfaceBar's slot when the bar is up — the second
    // 49px bar and the project's name written twice are gone — and in the old
    // header only where there is no bar (a browser-only canvas, zen).
    const sceneCell = (
    <button
        type="button"
        // On a phone the bar cannot hold every cell (measured 390x844: Chat,
        // ?, ⋯ and the account ran off the right edge), so Scene and Chat
        // move into ⋯ there (raw-cell--wide-only, rawChrome.css).
        className={`raw-cell raw-cell--wide-only${isWorldFullscreen ? ' is-active' : ''}`}
        // The room of the CURRENT scope, fullscreen —
        // any scope, not only where a World card
        // stands. The old behaviour toggled the root
        // World window's frame, which is unmounted in
        // every other scope: a button that did
        // nothing, silently, exactly where a person
        // most needed to see what they were building.
        onClick={() => setIsWorldFullscreen((current) => !current)}
        title={isWorldFullscreen
            ? 'Back to the graph'
            : roomCount > 0
                ? `Open the scene — ${roomCount} object${roomCount === 1 ? '' : 's'} standing in it`
                : 'Open the scene — nothing standing in it yet'}
    >
        {isWorldFullscreen
            ? '← Graph'
            : roomCount > 0 ? `Scene · ${roomCount}` : 'Scene'}
    </button>
    )
    const helpCell = (
        <button
            type="button"
            className="raw-cell raw-cell--square raw-topbar-help-action"
            aria-label="Help"
            title="Help (?)"
            onClick={() => { setHelpOpen(true) }}
        >
            ?
        </button>
    )
    const countCell = (
        <>
    {(nodeCount > 0 || thingCount > 0) && (
        <button
            type="button"
            className={`raw-cell raw-cell--wide-only raw-topbar-node-count${outlinerOpen ? ' is-active' : ''}`}
            onClick={() => setOutlinerOpen((v) => !v)}
            title="Toggle outliner"
            aria-label={[
                nodeCount > 0 ? `${nodeCount} ${nodeCount === 1 ? 'node' : 'nodes'}` : '',
                thingCount > 0 ? `${thingCount} ${thingCount === 1 ? 'object' : 'objects'}` : ''
            ].filter(Boolean).join(', ')}
        >
            <span className="raw-topbar-count-full">
                {nodeCount > 0 ? (
                    <>{nodeCount}<span className="raw-topbar-word"> {nodeCount === 1 ? 'node' : 'nodes'}</span></>
                ) : null}
                {nodeCount > 0 && thingCount > 0 ? <span aria-hidden="true"> · </span> : null}
                {thingCount > 0 ? (
                    <>{thingCount}<span className="raw-topbar-word"> {thingCount === 1 ? 'object' : 'objects'}</span></>
                ) : null}
            </span>
            <span className="raw-topbar-count-compact" aria-hidden="true">
                {nodeCount + thingCount}
            </span>
        </button>
    )}
        </>
    )
    const chatCell = (
        <>
    {(!isLocalWorkspace || presence.users.length > 0 || unreadChatCount > 0) && (
        <button
            type="button"
            // Kept on a phone only while it has something unread to say.
            className={`raw-cell raw-topbar-node-count${unreadChatCount > 0 ? '' : ' raw-cell--wide-only'}${chatOpen ? ' is-active' : ''}`}
            onClick={() => setChatOpen((v) => !v)}
            title="Toggle chat"
            aria-label="Toggle chat"
        >
            Chat{unreadChatCount > 0 ? ` (${unreadChatCount})` : ''}
        </button>
    )}
        </>
    )
    const overflowCell = (
    <div className="raw-topbar-overflow">
        <button type="button" className="raw-cell raw-cell--square raw-topbar-overflow-btn" onClick={() => setOverflowOpen((v) => !v)}>⋯</button>
        {overflowOpen && (
            <div className="raw-topbar-overflow-menu">
                <button type="button" onClick={() => { scopeReset(); setOverflowOpen(false) }}>Home</button>
                {/* The phone's copies of the two cells the bar has no room for. */}
                <button type="button" className="raw-overflow-narrow-only" onClick={() => { setOverflowOpen(false); setIsWorldFullscreen((current) => !current) }}>
                    {isWorldFullscreen ? '← Graph' : roomCount > 0 ? `Scene · ${roomCount}` : 'Scene'}
                </button>
                <button type="button" className="raw-overflow-narrow-only" onClick={() => { setOverflowOpen(false); setChatOpen((v) => !v) }}>
                    Chat{unreadChatCount > 0 ? ` (${unreadChatCount})` : ''}
                </button>
                {nodeCount + thingCount > 0 ? (
                    <button type="button" className="raw-overflow-narrow-only" onClick={() => { setOverflowOpen(false); setOutlinerOpen((v) => !v) }}>
                        Outliner · {nodeCount + thingCount}
                    </button>
                ) : null}
                {!isLocalWorkspace && projectId ? (
                    <button
                        type="button"
                        className="raw-overflow-narrow-only"
                        onClick={() => { setOverflowOpen(false); navigateToRawPath(buildPerformPath(resolvedSpaceId, projectId, { from: 'raw' })) }}
                    >
                        Perform
                    </button>
                ) : null}
                {overflowOpen ? (
                    <span className="raw-overflow-narrow-only raw-overflow-account">
                        <Suspense fallback={null}><BarAccount /></Suspense>
                    </span>
                ) : null}
                    {/* The bar has no "← Projects" cell: the way back to the space's
                        working list is here (it was the second bar's first button). */}
                    {!isLocalWorkspace && (
                        <button type="button" onClick={() => { setOverflowOpen(false); navigateToRawPath(buildRawProjectsPath(resolvedSpaceId)) }}>Projects</button>
                    )}
                {/* One project, two editors — this is the
                    way across. The local canvas has no
                    Studio twin, so no link there. */}
                {!isLocalWorkspace && projectId && (
                    <button
                        type="button"
                        onClick={() => {
                            setOverflowOpen(false)
                            navigateToRawPath(buildStudioProjectPath(projectId, resolvedSpaceId))
                        }}
                    >
                        Open in Studio
                    </button>
                )}
                {/* Standing inside a Geo: the same way across, into
                    Studio standing inside it — the phone's path,
                    where the card's small ↗ is hard to hit. */}
                {!isLocalWorkspace && projectId && currentScopeNode?.typeId === 'geom.geo' && (
                    <button
                        type="button"
                        onClick={() => {
                            setOverflowOpen(false)
                            handleOpenGeoInStudio(currentScopeNode.id)
                        }}
                    >
                        Open {currentScopeNode.label} in Studio
                    </button>
                )}
                {/* The projector cable had zero inbound
                    links — /out was reachable only by
                    typing the address (doors audit). */}
                {!isLocalWorkspace && projectId && (
                    <button
                        type="button"
                        onClick={async () => {
                            setOverflowOpen(false)
                            const url = `${window.location.origin}${buildRawOutPath(projectId, resolvedSpaceId)}`
                            try {
                                if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url)
                                else if (typeof window.prompt === 'function') window.prompt('Copy projector link', url)
                            } catch {
                                if (typeof window.prompt === 'function') window.prompt('Copy projector link', url)
                            }
                        }}
                    >
                        Copy projector link
                    </button>
                )}
                {/* The way out of a browser-only canvas
                    and into a real project. First,
                    because it is the only thing here
                    that changes what the work IS. */}
                {isLocalWorkspace && (
                    <button
                        type="button"
                        disabled={isSavingToSpace}
                        onClick={() => { setOverflowOpen(false); handleSaveCanvasToSpace() }}
                    >
                        {isSavingToSpace ? 'Saving…' : `Save to ${resolvedSpaceId}`}
                    </button>
                )}
                {/* The exits back to di.iiii — the canvas was a
                    sealed room before the doors audit. */}
                <button type="button" onClick={() => { setOverflowOpen(false); navigateToRawPath(buildSpacesPath()) }}>Spaces</button>
                <button type="button" onClick={() => { setOverflowOpen(false); navigateToRawPath(buildWikiPath()) }}>Wiki</button>
                {/* Configuration, not work — the ⋯ is
                    where the audit sent it. */}
                <div className="raw-topbar-scale-control">
                    <label htmlFor="node-scale-select">Size:</label>
                    <select
                        id="node-scale-select"
                        value={nodeScale}
                        onChange={(e) => setNodeScale(parseFloat(e.target.value))}
                        title="Adjust node size for mobile, tablet, VR, or desktop viewing"
                    >
                        {getAvailableScales().map((s) => (
                            <option key={s.value} value={s.value}>
                                {s.label}
                            </option>
                        ))}
                    </select>
                </div>
                <button type="button" onClick={() => { handleCreateSceneExample(); setOverflowOpen(false) }}>Build an example</button>
                <button type="button" onClick={() => { handleCreateAllNodesExample(); setOverflowOpen(false) }}>All Nodes Example</button>
                {isLocalWorkspace && (
                    <button type="button" onClick={() => { handleResetLocalWorkspace(); setOverflowOpen(false) }}>Clear the canvas</button>
                )}
                {presence.users.length > 0 && presence.users.map((user) => (
                    <span key={user.socketId || user.userId} className="raw-user-pill">
                        {user.userName}
                    </span>
                ))}
            </div>
        )}
    </div>
    )
    // Standing inside a node the bar says where, and the way back (Esc). The
    // name is the bar's crumb: no second heading.
    const insideCells = navStack.length > 1 ? (
        <>
            <button
                type="button"
                className="raw-cell raw-bar-back"
                title="Back (Esc)"
                onClick={() => handleNavigateToScope(navStack.length - 2)}
            >
                ← Back<kbd aria-hidden="true">Esc</kbd>
            </button>
            <nav className="raw-topbar-breadcrumb" aria-label="Node scope">
                <button type="button" className="raw-topbar-crumb" onClick={() => handleNavigateToScope(0)}>◈</button>
                {navStack.slice(1).map((scopeId, i) => {
                    const crumbNode = authoredNodes.find((n) => n.id === scopeId)
                    const stackIndex = i + 1
                    const isLast = stackIndex === navStack.length - 1
                    return (
                        <span key={scopeId} className="raw-topbar-crumb-group">
                            <span className="raw-topbar-crumb-sep">›</span>
                            <button
                                type="button"
                                className={`raw-topbar-crumb${isLast ? ' is-current' : ''}`}
                                onClick={() => handleNavigateToScope(stackIndex)}
                            >
                                {crumbNode?.label || 'Node'}
                            </button>
                        </span>
                    )
                })}
            </nav>
        </>
    ) : null
    // In the one bar the place continues where the project's name ends
    // (audit §3.3): "Sample Venue · Club Night › To do", then ← Back.
    const insideTrail = navStack.length > 1 ? (
        <span className="raw-bar-trail">
            {navStack.slice(1).map((scopeId, i) => {
                const crumbNode = authoredNodes.find((n) => n.id === scopeId)
                const stackIndex = i + 1
                const isLast = stackIndex === navStack.length - 1
                return (
                    <span key={scopeId} className="raw-topbar-crumb-group">
                        <span className="sbar-sep" aria-hidden="true">›</span>
                        <button
                            type="button"
                            className={`raw-bar-crumb${isLast ? ' is-current' : ''}`}
                            aria-current={isLast ? 'location' : undefined}
                            onClick={() => handleNavigateToScope(stackIndex)}
                        >
                            {crumbNode?.label || 'Node'}
                        </button>
                    </span>
                )
            })}
            <button
                type="button"
                className="raw-cell raw-bar-back"
                title="Back (Esc)"
                onClick={() => handleNavigateToScope(navStack.length - 2)}
            >
                ← Back<kbd aria-hidden="true">Esc</kbd>
            </button>
        </span>
    ) : null
    // The installation's arrangements and its count: in whichever bar is up.
    const arrangementCells = (
        hasInstallation ? (
        <div className={`raw-arrangements${arrangementIds.length === 1 ? ' is-only' : ''}`} role="tablist" aria-label="Arrangements">
            {arrangementIds.map((id, index) => (
                <button
                    key={id || 'first'}
                    type="button"
                    role="tab"
                    aria-selected={arrangement === id}
                    className={`raw-arrangement${arrangement === id ? ' is-on' : ''}`}
                    onClick={() => setArrangement(id)}
                >
                    {arrangementName(id, index)}
                </button>
            ))}
            <button
                type="button"
                className="raw-arrangement is-add"
                aria-label="Add an arrangement"
                title="+ arrangement"
                onClick={() => {
                    const id = nextArrangementId(arrangementIds)
                    setNewArrangements((list) => [...list, id])
                    setArrangement(id)
                }}
            >
                <span aria-hidden="true">+</span><span className="raw-topbar-word"> arrangement</span>
            </button>
        </div>
    ) : null
    )
    const installationCountCell = (
        hasInstallation ? (
        <span
            className="raw-cell raw-cell--wide-only raw-installation-count"
            data-installation-count=""
            data-layout-fit={graphFlow.fit}
            title={installationTotals.self ? `${installationCountText(installationTotals)} on this canvas: this one and ${installationTotals.others} linked to it (the LIVE light says +${installationTotals.others}: the ones linked)` : undefined}
        >
            {installationCountText(installationTotals)}
            <span className="raw-installation-things">{` · ${installationTotals.things} thing${installationTotals.things === 1 ? '' : 's'}`}</span>
        </span>
    ) : null
    )
    const barTools = (
        <span className="raw-bar-tools">
            {sceneCell}
            {arrangementCells}
            {installationCountCell}
            {countCell}
            {chatCell}
            {helpCell}
            {overflowCell}
            {/* On a phone the account is the last row of ⋯ (rawChrome.css). */}
            <span className="raw-bar-account-slot"><Suspense fallback={null}><BarAccount /></Suspense></span>
        </span>
    )
    if (perform && projectId) {
        return clockTree(
            <main className="raw-editor-shell perform-shell">
                <SurfaceBar
                    float
                    space={resolvedSpaceId}
                    spaceLabel={spaceIdentity.spaceLabel}
                    spaceAddress={spaceIdentity.spaceAddress}
                    project={projectId}
                    projectLabel={document.projectMeta?.title}
                    isLocalInstall={localInstall.isLocal}
                    hidden={isEmbed}
                    layers={barLayers}
                >
                    <DeskPerformSwitch current="perform" space={resolvedSpaceId} project={projectId} from={perform.from || 'raw'} />
                </SurfaceBar>
                {state.pendingSyncError && (
                    <div className="raw-sync-alert" role="alert">
                        {state.pendingSyncError}
                    </div>
                )}
                {state.loading ? <div className="raw-overlay-message">Loading project…</div> : null}
                {state.loadError ? <div className="raw-overlay-message is-error">{state.loadError}</div> : null}
                <PerformDesk
                    perform={perform}
                    document={document}
                    hasLoaded={state.hasLoaded}
                    spaceId={resolvedSpaceId}
                    projectId={projectId}
                    applyLocalOps={applyLocalOps}
                    renderNode={renderViewNodeContent}
                    machines={knownMachines}
                    onAddDeck={handleAddDeck}
                    isLocalInstall={localInstall.isLocal}
                    layout={workspaceLayout}
                />
                {runtimeFeeds}
                {deleteConfirm}
            </main>
        )
    }

    return clockTree(
        <main className="raw-editor-shell">
            {/* An expired session stops the sync layer retrying (useProjectDocumentSync's
                401 branch clearTimeout()s and breaks) while the editor keeps accepting
                edits. They sit in a queue in memory and a reload drops them. Nothing in
                this lane rendered that state, on any device — so the work vanished with
                no warning at all. Deliberately OUTSIDE the chromeVisible gate: zen hides
                the toolbar, and losing an hour of work is not furniture. */}
            {/* Before the sync alert, never between it and the topbar: the alert
                moves the topbar down by being its neighbour. */}
            <SurfaceBar
                float
                here="raw"
                space={resolvedSpaceId}
                spaceLabel={spaceIdentity.spaceLabel}
                spaceAddress={spaceIdentity.spaceAddress}
                project={projectId}
                projectLabel={document.projectMeta?.title}
                isLocalInstall={localInstall.isLocal}
                hidden={!showBar}
                layers={barLayers}
                trail={insideTrail}
            >
                {barTools}
                <DeskPerformSwitch current="desk" space={resolvedSpaceId} project={projectId} from="raw" />
                <WindowsMenu items={windowItems} onChoose={(id) => bringWindowHere(id)} onShowAll={showAllWindows} />
            </SurfaceBar>
            {state.pendingSyncError && (
                <div className="raw-sync-alert" role="alert">
                    {state.pendingSyncError}
                </div>
            )}
            {!showBar && (
            <header className={`raw-topbar${chromeVisible ? ' is-seeded' : ''}`} ref={topbarRef}>
                {chromeVisible && (
                    <>
                        <div className="raw-topbar-left">
                            <button type="button" className="raw-topbar-back" aria-label="Back to projects" onClick={() => {
                                navigateToRawPath(buildRawProjectsPath(resolvedSpaceId))
                            }}>
                                ←<span className="raw-topbar-word"> Projects</span>
                            </button>
                            {/* No bar here, so this header is the only place the
                                project is named — once. */}
                            <span
                                className="raw-topbar-name"
                                title={isLocalWorkspace ? workspaceTitle : `${resolvedSpaceId} · ${workspaceTitle}`}
                            >
                                {isLocalWorkspace ? workspaceTitle : (
                                    <>
                                        <span className="raw-topbar-name-space">{resolvedSpaceId}</span>
                                        <span className="raw-topbar-name-project">{` · ${workspaceTitle}`}</span>
                                    </>
                                )}
                            </span>
                        </div>
                        <div className="raw-topbar-center">
                            {navStack.length > 1 ? insideCells : showEmptyHint ? (
                                <span className="raw-topbar-location" aria-live="polite">{topbarLocationText}</span>
                            ) : null}
                            <div className="raw-topbar-windows">{sceneCell}</div>
                            {arrangementCells}
                        </div>
                        <div className="raw-topbar-right">
                            {installationCountCell}
                            {countCell}
                            {chatCell}
                            {helpCell}
                            {overflowCell}
                        </div>
                    </>
                )}
            </header>
            )}

            {state.loading ? <div className="raw-overlay-message">Loading project…</div> : null}
            {state.loadError ? <div className="raw-overlay-message is-error">{state.loadError}</div> : null}
            {/* Delete is in the column's footer now (audit 2026-10-05 B5): the
                floating button sat over content on dev and under the column
                on #769. */}
            <div className={`raw-workbench${regionOccupant && !columnPhone ? ' has-column' : ''}`} data-testid="raw-workbench">
            {/* Named, so it is the canvas region a screen reader can jump to
                rather than a nameless section carrying drop handlers (jsx-a11y
                no-static-element-interactions, 2026-10-21). Dropping files is
                pointer-only; the inspector's file field is the keyboard way to
                give a node a file. */}
            <section
                className={`raw-surface-shell${navStack.length > 1 ? ' is-inside-node' : ''}${dropState.over ? ' is-drop-target' : ''}`}
                aria-label="Canvas"
                onDragEnter={handleSurfaceDragEnter}
                onDragOver={handleSurfaceDragOver}
                onDragLeave={handleSurfaceDragLeave}
                onDrop={handleSurfaceDrop}
            >
                {/* Zen's three residents are surface, nodes, wordmark — this is
                    the wordmark. Ambient, kept when the toolbar is summoned too.
                    It became the way home in the 2026-08-21 doors audit: the
                    canvas was a sealed room (no nav, no path back to
                    di.iiii), and a wordmark that links home is the one exit
                    that adds no furniture. Same resting look, quiet hover. */}
                <a
                    className={`raw-surface-wordmark${showBar ? ' is-under-sbar' : ''}`}
                    href="/"
                    aria-label="di.iiii — home"
                    onClick={(e) => { e.preventDefault(); navigateToRawPath('/') }}
                >di<span className="dot">.</span>iiii</a>
            {/* THE DESK IS CLEAR — always. The backdrop room lived here from
                2026-08-19 to 2026-08-20: first always-on, then only when
                something stood in it, and the owner's verdict stayed the
                same ("i don't want to backdrop display of geo… i mean clear
                desk"). The room is seen through the Scene window (resizable),
                the fullscreen Room (topbar and palette), and /out — never as
                wallpaper behind the cards. */}
                {/* Inside a node that is not a container, its substance fills
                    the canvas (audit 2026-10-05 §3.6); a spatial node keeps
                    its children above and shows its code below. */}
                {insideShowsGraph(insideKind) ? (
                <GraphWrap {...(insideKind === 'spatial' ? { className: 'raw-inside-split' } : {})}>
                <GraphWrap {...(insideKind === 'spatial' ? { className: 'raw-inside-split-graph' } : {})}>
                <RawGraphSurface
                    notAnswering={notAnswering}
                    extraCanvasMenuItems={installationMenuOn ? installationMenuItems : null}
                    kindFound={kindFound}
                    onFoldClick={toggleCardFold}
                    wireStatusOf={wireStatusOf}
                    lookedAt={lookedAt}
                    key={currentScopeId || 'root'}
                    chromeless={!chromeVisible}
                    topInset={graphTopInset}
                    bottomInset={graphBottomInset}
                    // The installation's intro line sits at the canvas's top left;
                    // a fit leaves its band free (not on a phone: no room there).
                    intro={showInstallationIntro ? INSTALLATION_INTRO : null}
                    contentInsets={showInstallationIntro ? { ...graphContentInsets, top: Math.max(graphContentInsets?.top || 0, INTRO_INSET) } : graphContentInsets}
                    nodes={graphCardNodes}
                    // The room's things, on the same canvas. Selecting one
                    // reaches the same selection the room and the inspector
                    // use, so the inspector that opens already edits it.
                    objectCards={objectCards}
                    selectedObjectId={scopedSelectedEntity?.id || null}
                    onSelectObject={(entityId) => { if (entityId) setRegionPanel(null); selectEntity(entityId) }}
                    childCounts={childCounts}
                    // EVERY node, not graphCardNodes. A container's doorways
                    // live INSIDE it — a different scope from its own card — so
                    // the scoped list would find none of them and the container
                    // would simply never grow a socket, silently, with every
                    // unit test still passing.
                    portScopeNodes={authoredNodes}
                    onClearSelection={clearSelection}
                    fitSignal={fitSignal}
                    viewKey={hasInstallation ? viewStoreKey(projectId || localStorageKey, currentScopeId) : null}
                    onEditMainValue={handleEditMainValue}
                    onPromotePort={handlePromotePort}
                    // Only at the ROOT of a truly blank desk. Inside a
                    // container the same button injected the whole six-node
                    // demo INTO the container the person was filling (seen
                    // live 2026-08-20: a stray double-click inside a fresh
                    // Geo buried it under a demo room). The ⋯ menu still
                    // offers the demo deliberately, anywhere.
                    // …and never when the room already holds objects: the demo
                    // injects six nodes, and offering that as the primary action
                    // on somebody's Studio project invites them to bury it.
                    onMakeScene={currentScopeId === null && nodes.length === 0 && entities.length === 0 ? handleCreateSceneExample : null}
                    emptyHint={scopeEmptyHint}
                    edges={graphCardEdges}
                    selectedNodeId={selectedNodeId}
                    onEnterNode={handleEnterNode}
                    onLeaveScope={navStack.length > 1 ? () => handleNavigateToScope(navStack.length - 2) : null}
                    onRenameNode={(nodeId) => {
                        selectNode(nodeId)
                        setRenameRequest((count) => count + 1)
                    }}
                    onShowReading={(nodeId) => openAnatomy(nodeId)}
                    onDuplicateNode={handleDuplicateNode}
                    onShowKeys={() => {
                        setHelpOpen(true)
                    }}
                    // A card picked on the canvas takes the right region
                    // back for its settings: one occupant, the newest.
                    onSelectNode={(nodeId) => { if (nodeId) setRegionPanel(null); selectNode(nodeId) }}
                    onCreateEdge={handleCreateEdge}
                    onDeleteEdge={handleDeleteEdge}
                    onDeleteNode={handleDeleteNode}
                    onMoveNode={handleMoveNode}
                    onResizeNode={handleResizeNode}
                    onOpenInStudio={!isLocalWorkspace && projectId ? handleOpenGeoInStudio : null}
                    onDoubleClick={(placement) => openPalette(placement)}
                    isNodeActive={(node) =>
                        activeMarkerTypeIds.includes(node.typeId)
                        && getActiveNodeId(node.typeId, node.parentId || null) === node.id
                    }
                    onSetActive={(node) => setActiveNodeId(node.typeId, node.parentId || null, node.id)}
                    activeMarkerTypeIds={activeMarkerTypeIds}
                    onViewportChange={handleViewportChange}
                    followViewportLive={visibleViewNodes.some((node) => windowSpaceFor(frameOf(node)) === 'world')}
                    extraBounds={worldWindowBounds}
                />
                </GraphWrap>
                {insideKind === 'spatial' ? renderInsideView() : null}
                </GraphWrap>
                ) : renderInsideView()}
                {dropState.over && (
                    <div className="raw-drop-veil" aria-hidden="true">
                        <span>drop to bring it in</span>
                    </div>
                )}
                {thingNotice ? (
                    // A new thing is selected, and on a phone that raises the
                    // selection sheet straight over this line (seen at 390x844:
                    // the sentence was there, under the sheet). Above a docked
                    // sheet it rides the measured inset, clear of the zoom
                    // cluster and Delete, which sit on the sheet's edge too.
                    <div
                        className="raw-drop-notice"
                        role="status"
                        aria-live="polite"
                        style={graphBottomInset ? { bottom: graphBottomInset + 88 } : undefined}
                    >
                        {thingNotice}
                    </div>
                ) : null}
                {(dropState.busy || dropState.notice) && (
                    <div className={`raw-drop-notice${dropState.notice ? ' is-warning' : ''}`} role="status" aria-live="polite">
                        {dropState.busy ? 'Bringing it in…' : dropState.notice}
                    </div>
                )}
                {/* Panel nodes are windows. Unpinned, a window stands IN the
                    world like its card — pan the canvas and it travels, zoom
                    and it shrinks — so many scenes can be spread across one
                    desk. Pinned, it is fixed to the screen the old way; on a
                    phone every window is, because the clamp is the layout. */}
                {visibleViewNodes.map((node, index) => {
                    const frame = frameOf(node)
                    const space = windowSpaceFor(frame)
                    const cascaded = windowCascade.get(node.id)
                    const windowState = {
                        ...buildWindowStateFromNode(node, index, graphContext, frame),
                        ...(cascaded || {})
                    }
                    // The family, not the type id: the cards say "the room" and
                    // the windows used to say UNIVERSE.WORLD. Same node, two
                    // vocabularies — and the colour is what ties the window to
                    // its card on the canvas behind it.
                    const family = getNodeFamily(node.typeId)
                    return (
                        <DesktopWindow
                            key={node.id}
                            windowState={windowState}
                            title={windowState.title}
                            kicker={family?.label || getNodeType(node.typeId)?.label || 'Node'}
                            accent={family?.color || null}
                            allowOverflowLeft
                            allowOverflowTop
                            space={space}
                            viewport={graphViewport}
                            onFocus={() => {
                                selectNode(node.id)
                                // already topmost → no op. Unconditional bumps
                                // inflated zIndex forever, and back when this
                                // was an op it pushed a real undo entry per
                                // title-bar click, so Ctrl+Z undid a focus
                                // instead of the last edit.
                                if ((frame.zIndex || 6) >= topZIndex) return
                                setLocalFrame(node.id, { zIndex: topZIndex + 1 })
                            }}
                            onPatch={(patch) => setLocalFrame(node.id, patch)}
                            onClose={() => setLocalFrame(node.id, { visible: false })}
                            onToggleMinimize={() => setLocalFrame(node.id, { minimized: !frame.minimized })}
                            // Maximise fills the workspace, never the page —
                            // a window over the topbar hides the way out, and
                            // one at the true bottom edge lands under the
                            // sign-in button. Restore returns the frame the
                            // person left, not the project's seed.
                            onToggleMaximize={() => setLocalFrame(node.id, isMaximised(frame)
                                ? restoreFrame(frame)
                                // Filling the workspace and sitting under
                                // another window is not filling the workspace.
                                : maximiseFrame({ ...frame, zIndex: topZIndex + 1 }, {
                                    left: RAW_WINDOW_PADDING,
                                    top: graphTopInset + RAW_WINDOW_PADDING,
                                    width: (typeof window === 'undefined' ? 1280 : window.innerWidth) - RAW_WINDOW_PADDING * 2,
                                    height: (typeof window === 'undefined' ? 800 : window.innerHeight)
                                        - graphTopInset - RAW_WINDOW_PADDING * 2 - getBottomReserve(typeof window === 'undefined' ? 1280 : window.innerWidth)
                                }))}
                            // Pinning changes the frame's coordinate space, so
                            // the numbers are converted through the viewport at
                            // that moment and the window stays exactly where the
                            // eye left it: pin = world → screen pixels, unpin =
                            // screen pixels → world units.
                            onTogglePin={() => {
                                const pinned = !frame.pinned
                                const vp = graphViewport
                                const converted = (!vp || narrowViewport) ? {} : pinned
                                    ? {
                                        x: (vp.originLeft || 0) + vp.panX + windowState.x * vp.zoom,
                                        y: (vp.originTop || 0) + vp.panY + windowState.y * vp.zoom,
                                        width: windowState.width * vp.zoom,
                                        height: windowState.height * vp.zoom
                                    }
                                    : {
                                        x: (windowState.x - (vp.originLeft || 0) - vp.panX) / vp.zoom,
                                        y: (windowState.y - (vp.originTop || 0) - vp.panY) / vp.zoom,
                                        width: windowState.width / vp.zoom,
                                        height: windowState.height / vp.zoom
                                    }
                                setLocalFrame(node.id, { ...converted, pinned })
                            }}
                        >
                            {renderViewNodeContent(node)}
                        </DesktopWindow>
                    )
                })}
            </section>
            {regionOccupant ? renderColumn() : null}
            </div>

            {/* The socket this made is one level up and off-screen, so the
                gesture would otherwise look like it did nothing. */}
            {promotedNotice && (
                <div className="raw-promoted-notice" role="status" aria-live="polite">
                    <span>
                        <strong>{promotedNotice.containerLabel}</strong> now has a{' '}
                        <strong>{promotedNotice.portLabel}</strong> socket
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            // Navigate by the container's OWN scope, never
                            // navStack.length - 2: at the root that is index -1,
                            // which truncates the stack to empty and takes the
                            // trail, the Escape exit and the marker with it.
                            const parentId = authoredNodes.find((n) => n.id === promotedNotice.containerId)?.parentId || null
                            const index = navStack.indexOf(parentId)
                            handleNavigateToScope(index >= 0 ? index : 0)
                            selectNode(promotedNotice.containerId)
                            setPromotedNotice(null)
                        }}
                    >
                        Go and see
                    </button>
                    <button type="button" className="raw-promoted-notice-close" onClick={() => setPromotedNotice(null)}>×</button>
                </div>
            )}

            {/* Where you are, and the way back out. Deliberately OUTSIDE the
                chromeVisible gate: chromeVisible starts with `if (zen) return
                false`, and a fresh workspace opens in zen, so the breadcrumb
                that already exists is hidden exactly when someone first walks
                into a container. Entering a World additionally goes fullscreen
                and strips the rest. The result was an empty grid with no name
                and no visible exit — indistinguishable from having destroyed
                your work. This is the one thing that must never be hidden. */}
            {navStack.length > 1 && (
                // One rectangular strip under the bar: the way back, where you
                // are, and one meta line (audit 2026-10-05 §3.6). It replaces
                // the round "inside" pill and its "?" button. Outside the
                // chromeVisible gate on purpose: the way out is never hidden.
                <nav
                    className="raw-inside-bar"
                    aria-label="Inside"
                    style={{ top: `${getScopeMarkerTop({ chromeVisible, workspaceTop })}px` }}
                >
                    {/* With the bar up, the bar holds ← Back and the crumb
                        (insideTrail) and this strip only the meta line, so the
                        name is written once (audit §3.6). A phone's bar has no
                        room for them (390px: they ran into More), so there, and
                        with no bar at all (zen), the way out lives here: it is
                        never hidden. */}
                    {showBar || !chromeVisible ? (
                        <span className={showBar ? 'raw-inside-way raw-inside-way--phone' : 'raw-inside-way'}>
                            <button
                                type="button"
                                className="raw-inside-back"
                                onClick={() => handleNavigateToScope(navStack.length - 2)}
                                title="Back (Esc)"
                            >
                                ← Back
                            </button>
                            {navStack.length > 2 && (
                                <button type="button" className="raw-inside-root" onClick={() => handleNavigateToScope(0)} title="All the way out">…</button>
                            )}
                            <span className="raw-inside-crumb">› <strong>{scopeNode?.label || 'a node'}</strong></span>
                        </span>
                    ) : null}
                    <span className="raw-inside-meta" role="status" aria-live="polite">
                        {insideMetaLine({ node: scopeNode, reading: insideReading, childCount: childCounts.get(scopeNode?.id) || 0, kind: insideKind })}
                    </span>
                </nav>
            )}

            {runtimeFeeds}

            {/* Fullscreen room — takes over the full viewport. Any scope,
                not only Worlds: the room you are standing in IS the thing
                being built, whatever kind of node owns it. */}
            {isWorldFullscreen && (
                <div className="raw-world-fullscreen" style={{ top: `${chromeVisible ? workspaceTop : 0}px` }}>
                    {/* The way back, on the surface itself: zen has no topbar,
                        and a fullscreen room whose only exit lives in hidden
                        chrome is a trap (measured: ⤢ in zen stranded you until
                        you knew to summon the chrome by keyboard). */}
                    <button
                        type="button"
                        className="raw-room-exit"
                        onClick={() => setIsWorldFullscreen(false)}
                        title="Back to the graph"
                    >
                        ‹ graph
                    </button>
                    <RawViewport
                        topInset={0}
                        document={document}
                        selectedEntityId={scopedSelectedEntity?.id || null}
                        selectedNodeId={scopedSelectedNode?.id || null}
                        onSelectEntity={selectEntity}
                        onSelectNode={selectNode}
                        onClearSelection={clearSelection}
                        onWorldDoubleClick={handleWorldSurfaceDoubleClick}
                        onMoveNode={handleMoveWorldNode}
                        onMoveEntity={handleMoveWorldEntity}
                        cursors={presence.cursors}
                        onCursorMove={presence.emitCursor}
                        onCursorLeave={presence.clearCursor}
                        nodeScale={nodeScale}
                        showEmptyHint={false}
                        // The room you are STANDING IN, not the inside of the
                        // live World. The graph canvas filters on
                        // currentScopeId and the palette creates with
                        // parentId: currentScopeId — while this said
                        // worldNode.id, the two halves of the screen named
                        // different rooms, so anything placed at root landed
                        // somewhere real and was never drawn. worldNode is
                        // still passed, for sky and lighting.
                        scopeId={currentScopeId}
                        worldNode={worldNode}
                        liveOutputs={liveOutputs}
                    />
                </div>
            )}


            <NodePalette
                open={paletteState.open}
                placement={paletteState.placement}
                onClose={() => setPaletteState({ open: false, placement: null })}
                onCreate={handlePaletteCreate}
                onCreateThing={handlePaletteCreateThing}
                commands={paletteCommands}
            />

            {deleteConfirm}

        </main>
    )
}
