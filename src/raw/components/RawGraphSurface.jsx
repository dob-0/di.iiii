import { paintOrder } from '../utils/cardOrder.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import useDeleteConfirm from '../../hooks/useDeleteConfirm.jsx'
import { createTapTracker } from '../utils/useDoubleTap.js'
import { dragClamp, edgePanVelocity } from '../utils/dragClamp.js'
import { countWrappedLines } from '../utils/textWrap.js'
import {
    CARD_BODY_FONT_PX,
    CARD_CONTENT_LINE_HEIGHT,
    CARD_WIDTH,
    HEADER_HEIGHT,
    LEGIBLE_SCREEN_PX,
    MIN_CARD_WIDTH,
    PORT_ROW_HEIGHT,
    TOP_PICTURE_HEIGHT,
    TOP_PICTURE_WIDTH,
    cardContentHeight,
    cardContentLayout,
    cardHeight,
    cardMinHeight,
    cardPortRows,
    cardSizeOf,
    cardWidth,
    getCardBox,
    hasCardPicture,
    summaryPreviewLayout
} from '../utils/cardGeometry.js'
import { isPictureType, pictureIdOf } from '../../project/tops/vjDeck.js'
import TopThumbnail from './TopThumbnail.jsx'
import CardPort, { WireValue } from './CardPort.jsx'
import { wireLanding, wireUnder } from '../utils/wireOps.js'
import { isNodeText } from '../utils/nodeClipboard.js'
import { createNodeGraphContext, evaluateNodeInput, evaluateNodeOutput } from '../../project/graph/nodeGraphRuntime.js'
import LightFace from '../../project/nodes/light.engine/LightFace.jsx'
import MidiFace from '../../project/nodes/device.midi/MidiFace.jsx'
import { LIVE_FACE_TYPES, MIDI_FACE_TYPES } from '../../project/nodes/liveFaceTypes.js'
import CardPreview from './cardPreview/CardPreview.jsx'
import { deskOnAirLine, isOnAirCard, onAirLookIdOf } from './cardPreview/onAirMark.js'
import { useLightDeskOverview } from '../../project/nodes/light.mirror/lightMirrorStore.js'
import CardFace from './cardPreview/CardFace.jsx'
import BrickOutputBody from './BrickOutputBody.jsx'
import { cardFaceKind, hasCardPreview, nodeFaceKind } from './cardPreview/previewTypes.js'
import { cardEmptyHint } from '../utils/cardEmptyHint.js'
import { isTypingTarget, keyHint, matchesKeyId } from '../input/keymap.js'
import ContextMenu from './ContextMenu.jsx'
import { useLongPress } from '../utils/useLongPress.js'
import { openingView } from '../utils/openingView.js'
import {
    canBypass,
    canWire,
    getNodeCardLines,
    getCardMainField,
    getNodeCardSummary,
    getNodeFamily,
    getNodeInputs,
    getNodeOutputs,
    getNodeType,
    getNodeCardTitle,
    getPortType
} from '../../project/nodeRegistry.js'

const PORT_DOT_RADIUS = 5
const GRAPH_MIN_ZOOM = 0.05
const GRAPH_MAX_ZOOM = 8
const GRAPH_ZOOM_STEP = 0.1
// Wire drops resolve to the nearest compatible input port within this many
// SCREEN pixels of the release point, rather than requiring the pointerup to
// land on the 10px dot itself. Two reasons: a finger cannot hit a 10px target,
// and on touch the browser gives the output dot implicit pointer capture, so
// the pointerup is delivered there and NEVER to the input dot underneath —
// which made graph wiring impossible on a phone rather than merely fiddly.
const PORT_DROP_RADIUS_PX = 36
// Breathing room left around the graph when it is first fitted to the viewport.
const GRAPH_FIT_PADDING_PX = 24
// Starting a wire required landing a finger on the 10px output dot; only the
// DROP was forgiving. A pointerdown anywhere on a card within this many screen
// pixels of a port centre starts a wire instead of a card drag, so grabbing is
// as forgiving as dropping.
const PORT_GRAB_RADIUS_PX = 28
// Framing ONE node is allowed to magnify, unlike fit-all which caps at 1.
// A frame never goes below this (a node alone, unreadable, is no frame).
const FIT_MIN_USEFUL_ZOOM = 0.34
const FRAME_TARGET_ZOOM = 1
const FRAME_MAX_ZOOM = 1.6
// Semantic zoom. Below each threshold the card renders less, so that what is
// left stays legible instead of everything shrinking into an unreadable smear.
//
// LOAD-BEARING INVARIANT: tiers only ever change what is rendered INSIDE the
// card's box. `cardHeight`, CARD_WIDTH, HEADER_HEIGHT, PORT_ROW_HEIGHT and both
// port-centre functions are identical at every tier. Wire endpoints are
// computed from those, so a tier that changed any of them would visibly
// detach every wire on the node — the failure would read as a rendering
// glitch rather than a bug. `graphGeometryIsTierInvariant` in the test file
// asserts this and must not be deleted.
// Keyed to ON-SCREEN size (audit §3.7): a card's text is CARD_BODY_FONT_PX units
// tall, so it is 11 screen px — the floor — at 11 / 13 of a zoom.
const LOD_FULL = LEGIBLE_SCREEN_PX / CARD_BODY_FONT_PX  // below: the summary (title, rows one line each at 11px on screen)
const LOD_SUMMARY = 0.5   // below: no ports; title and rows counter-scaled to stay 11px
// Under LOD_SUMMARY a card keeps its rows only while it is at least this wide
// on screen (about 4 characters and an ellipsis at 11px); narrower, the title alone.
const SUMMARY_MIN_SCREEN_WIDTH = 40
// The counter-scaled title's largest size in graph units: it stays 11px on screen
// down to 11/36 ≈ 0.31 and fills the 44-unit header without clipping (was 28).
const HEADER_TITLE_MAX_PX = 36
// Further out than that (owner N8821: at the farthest zoom the cards were blank
// boxes), the title keeps 11px on screen by growing past the header: it is laid
// over the card's top, one line with an ellipsis, never taller than the card,
// and the rows below it start under it. Nothing about the card's box moves.
const FAR_TITLE_LINE = 1.15
export const farTitleLayout = (zoom, cardH) => {
    const want = LEGIBLE_SCREEN_PX / zoom
    if (want <= HEADER_TITLE_MAX_PX) return { fontSize: want, overflow: 0, far: false }
    const fontSize = Math.min(want, (cardH - 4) / FAR_TITLE_LINE)
    return { fontSize, overflow: Math.max(0, 2 + fontSize * FAR_TITLE_LINE - HEADER_HEIGHT), far: true }
}
// A card whose body would show nothing (owner N10089, 12-17: "when i scroll it goes
// black ... fix that look permanent") never draws an empty box: its name grows to fill
// the card like a sticky note on a whiteboard (his N9901 "how its in miro"), as big as
// fits in whole words (never cut, never broken inside a word), up to this many px on
// screen. A picture card keeps its picture and the name fills the band above it.
// When no whole name fits, the card shows its family's colour (is-swatch).
// Nothing about the card's box moves. Guard: cardBodyNeverEmpty.test.jsx.
const FILL_TITLE_MAX_SCREEN_PX = 36
const FILL_TITLE_MIN_SCREEN_PX = 8
const FILL_TITLE_LINE = 1.05
// The brick port row's height (raw.css .raw-brick-port-row).
const BRICK_PORT_ROW_H = 24
// The Output name band's padding (raw.css .raw-brick-output-title: --raw-s-2
// each side; --raw-s-1 on top of a name-only card). fillTitleLayout takes 14
// off the width it is given, so it is handed the band's inner width + 14.
const OUTPUT_BAND_PAD_X = 16
const NAME_BAND_PAD_TOP = 4
// A big bold last line's glyph box reaches a little past its 1.05 line;
// keep that share of the room spare so it never passes the card's foot.
const NAME_GLYPH_SPARE = 0.06
const bandTitleW = (cardW) => cardW - OUTPUT_BAND_PAD_X + 14
const TITLE_FONT = (px) => `700 ${px}px Inter, "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
// how many lines `title` takes at `px` (graph units) in a box `width` wide; measured
// 4% narrower than drawn, so it wraps early rather than late
const titleLines = (title, px, width) => countWrappedLines(title, { width: Math.max(1, width) * 0.96 * (14 / px), font: TITLE_FONT(14), fontSize: 14 })
const wordBreaks = (title, px, width) => String(title).split(/\s+/).some((word) => word && titleLines(word, px, width) > 1)
export const fillTitleLayout = (zoom, roomH, title = '', cardW = CARD_WIDTH) => {
    if (!String(title).trim()) return null
    const width = cardW - 14
    const room = roomH - 2
    const fits = (px) => titleLines(title, px, width) * px * FILL_TITLE_LINE <= room && !wordBreaks(title, px, width)
    const floor = FILL_TITLE_MIN_SCREEN_PX / zoom
    const top = Math.min(FILL_TITLE_MAX_SCREEN_PX / zoom, room / FILL_TITLE_LINE)
    if (top < floor || !fits(floor)) return null
    let px = top
    if (!fits(top)) {
        let lo = floor
        let hi = top
        for (let i = 0; i < 14; i++) {
            const mid = (lo + hi) / 2
            if (fits(mid)) lo = mid
            else hi = mid
        }
        px = lo
    }
    return { fontSize: px, overflow: 0, far: true, fill: true, lines: titleLines(title, px, width) }
}
const LOD_BLOCK = 0.18    // below: a solid block, no text at all
// Stops the markup flickering when a pinch hovers exactly on a threshold.
const LOD_HYSTERESIS = 0.02

export const LOD_TIERS = ['block', 'header', 'summary', 'full']

// Arrow key → the direction a selected card moves (audit 2026-10-21 NR-05).
const CARD_NUDGE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/**
 * Which detail tier a card renders at. Pure, exported for tests.
 * `previous` applies hysteresis so a gesture sitting on a boundary is stable.
 */
export const lodTierForZoom = (zoom, previous = null) => {
    const bump = (threshold) => (
        previous && LOD_TIERS.indexOf(previous) > LOD_TIERS.indexOf('block')
            ? threshold - LOD_HYSTERESIS
            : threshold
    )
    if (zoom < bump(LOD_BLOCK)) return 'block'
    if (zoom < bump(LOD_SUMMARY)) return 'header'
    if (zoom < bump(LOD_FULL)) return 'summary'
    return 'full'
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

// A List's rows under their group headings, or a Text's first lines, drawn in
// the card under its ports. Each row wraps to the line count cardContentLayout
// measured and is clamped to it, so the height the card reserved is exactly
// what is drawn — a wrong measure shows an ellipsis, never text over a port.
function CardContentLines({ content, top }) {
    return (
        <ul className="raw-graph-node-content" style={{ top }}>
            {content.lines.map((line, i) => (
                <li
                    key={i}
                    className={`raw-graph-node-content-line is-${line.kind}`}
                    style={line.kind === 'group'
                        ? { height: line.height, lineHeight: `${line.height}px` }
                        : {
                            height: line.height,
                            lineHeight: `${CARD_CONTENT_LINE_HEIGHT}px`,
                            WebkitLineClamp: line.wraps
                        }}
                    title={line.text}
                >
                    {line.text}
                </li>
            ))}
            {content.more > 0 ? (
                <li
                    className="raw-graph-node-content-line is-more"
                    style={{ height: content.moreHeight, lineHeight: `${content.moreHeight}px` }}
                >
                    + {content.more} more
                </li>
            ) : null}
        </ul>
    )
}

// The summary tier's body: the card's own rows, one line each, counter-scaled
// so they stay LEGIBLE_SCREEN_PX on screen, as many as the box holds; what did
// not fit is counted at the end of the last line (summaryPreviewLayout). It
// sits in the same box CardContentLines would fill, so nothing moves.
function CardSummaryLines({ content, room, top, zoom }) {
    const preview = summaryPreviewLayout(content, LEGIBLE_SCREEN_PX / (CARD_BODY_FONT_PX * zoom), room)
    if (!preview) return null
    const fontSize = `${CARD_BODY_FONT_PX * preview.scale}px`
    return (
        <ul className="raw-graph-node-content is-summary" style={{ top }}>
            {preview.lines.map((line, i) => (
                <li
                    key={i}
                    className={`raw-graph-node-content-line is-${line.kind}`}
                    style={{ height: line.height, lineHeight: `${line.height}px`, fontSize }}
                    title={line.text}
                >
                    <span className="raw-graph-node-content-text">{line.text}</span>
                    {line.more ? <span className="raw-graph-node-content-count">+{line.more}</span> : null}
                </li>
            ))}
        </ul>
    )
}

// In-card editing: how tall the box is for what is typed, 3 to 12 lines.
const EDIT_LINE_CHARS = 30
const editRowsFor = (text) => clamp(
    String(text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / EDIT_LINE_CHARS)), 0) + 1,
    3,
    12
)

// The card box itself (CARD_WIDTH, cardHeight) lives in cardGeometry.js: the
// editor places a panel node's window against it and must not guess.
const inputPortCenter = (node, portId, scopeNodes = null) => {
    const inputs = getNodeInputs(node, scopeNodes)
    const idx = inputs.findIndex((p) => p.id === portId)
    if (idx < 0) return { x: node.graphX, y: node.graphY + HEADER_HEIGHT }
    return {
        x: node.graphX,
        y: node.graphY + HEADER_HEIGHT + idx * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2
    }
}

const outputPortCenter = (node, portId, scopeNodes = null) => {
    const outputs = getNodeOutputs(node, scopeNodes)
    const idx = outputs.findIndex((p) => p.id === portId)
    if (idx < 0) return { x: node.graphX + cardWidth(node), y: node.graphY + HEADER_HEIGHT }
    return {
        x: node.graphX + cardWidth(node),
        y: node.graphY + HEADER_HEIGHT + idx * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2
    }
}

const buildWirePath = (from, to) => {
    const dx = Math.max(30, Math.abs(to.x - from.x) * 0.4)
    return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`
}

const EMPTY_PREVIEW_EDGES = []
const EMPTY_PREVIEW_NODES = []
const LiveFace = (props) => (MIDI_FACE_TYPES.has(props.node.typeId) ? <MidiFace {...props} /> : <LightFace {...props} />)

export default function RawGraphSurface({
    // Zen: the zoom controls stop being resident. They are NOT removed — on a
    // touch screen there is no wheel, so they are the only way to zoom, and the
    // double-tap-vs-zoom-button guard exists because of a real bug. They fade
    // out of the way instead, and come back on touch or focus. Optional and
    // defaulted, because Studio wraps this component and passes no extra props.
    chromeless = false,
    topInset = 0,
    // Chrome that overlays the BOTTOM of the canvas (the selection sheet on a
    // phone). The fit used to centre content in the container's full height,
    // so on a narrow screen the graph landed jammed against the sheet with an
    // empty band above it — it was fitting a rectangle the user could not see.
    bottomInset = 0,
    // Where the mounted panel windows are docked, so the fit can land the graph
    // in the free band instead of centring it underneath one. See
    // getGraphEdgeInsets — a corridor that is wide enough but off-centre still
    // buries the cards, which is how a node ends up looking like it has no
    // connectors. Studio passes nothing and keeps the old full-box behaviour.
    contentInsets = null,
    // Skips the auto-fit and starts at a fixed zoom. Only for tests and for
    // callers that restore a saved viewport; normal use fits on mount.
    initialZoom = null,
    nodes: nodesProp = [],
    edges = [],
    // THE THINGS IN THE ROOM, as cards (src/raw/utils/objectCards.js). A
    // project holds things (Studio's objects) beside its nodes, and this
    // surface drew only nodes — so a room of Studio things opened here as an
    // empty grid. They arrive as their OWN pass rather than mixed into
    // `nodes`: a thing has no ports, no wires and no inside, so a node's body
    // would promise connections it cannot make. Positions are worked out by
    // the caller and never saved. Optional and defaulted: Studio wraps this
    // surface read-only and passes none.
    objectCards = [],
    selectedObjectId = null,
    onSelectObject = null,
    // LEVEL BRICKS (src/raw/utils/brickCards.js): drawn, not stored space,
    // project, or loop bricks rendered on the exact same canvas and card
    // skeleton as nodes, with real dragging, native port rows, fractal insides,
    // and multi-loop wiring.
    brickCards = [],
    brickWires = [],
    selectedBrickId = null,
    selectedBrickWireId = null,
    onSelectBrick = null,
    onSelectBrickWire = null,
    onEnterBrick = null,
    onMoveBrick = null,
    onConnectBrick = null,
    onDeleteBrickWire = null,
    // 'names' (the brick's name fills the card) or 'output' (the card shows
    // what the brick puts out, BrickOutputBody). Defaulted: Studio passes none.
    brickLens = 'names',
    // Extra cells at the end of the zoom strip (the bricks' Names / Output
    // switch: it says what the canvas shows, so it sits by the zoom).
    zoomStripExtra = null,
    // How many nodes each node contains, by node id. Optional and defaulted:
    // Studio wraps this component read-only and passes nothing, and must keep
    // rendering exactly as before.
    childCounts = null,
    // EVERY node in the document, not the scoped card list. A container's ports
    // come from the doorway nodes INSIDE it, and those live in a different
    // scope from the container's own card — so the scoped list would find none
    // of them and the feature would fail in total silence, with every unit test
    // still green. Optional and defaulted: Studio wraps this read-only.
    portScopeNodes = null,
    // EVERY edge in the document, matching portScopeNodes, so CardPreview can
    // evaluate wires that cross a container boundary (port.in -> inner nodes).
    portScopeEdges = null,
    // real wires between two groups here, one per pair of cards (groupLinks.js)
    groupLinks = null,
    // Live runtime output map (e.g. slider drag, MIDI) so CardPreview reflects
    // live drags immediately without waiting for pointerup.
    liveOutputs = null,
    // document.assets by id, so an Image card can show its picture (CardFace).
    assetMap = null,
    selectedNodeId = null,
    emptyHint = 'Cursor is material. Double-click to place nodes.',
    onExplainScope = null,
    onSelectNode,
    // A plain tap/click on empty canvas clears the selection — the phone has
    // no Escape key, and the inspector sheet otherwise has no way to close
    // (audit 08-21). Optional: Studio wraps this read-only and passes none.
    onClearSelection = null,
    // Bumped by the editor after it inserts a whole graph at once (the
    // all-nodes example): the single-fit-per-scope guard is right for editing,
    // wrong for an insertion that lands mostly off-screen.
    fitSignal = null,
    onEnterNode,
    // The canvas keys' callbacks (input/keymap.js): U, N/F2, ?.
    onLeaveScope = null,
    onRenameNode = null,
    onShowKeys = null,
    // Middle-click a card: what it reads and gives (the reading sheet).
    onShowReading = null,
    // Right-click a card: Duplicate (RawEditor's handleDuplicateNode).
    onDuplicateNode = null,
    // A Geo card's way into Studio, standing inside that Geo (owner's decision
    // 2026-10-02). Optional: Studio's read-only wrapper and a local canvas,
    // which has no Studio twin, pass none and no button is drawn.
    onOpenInStudio = null,
    // Optional, like every other handler here: Studio wraps this read-only and
    // passes none, so no menu is offered there at all.
    onPromotePort = null,
    // Hand work, all optional (Studio's read-only wrapper passes none): readPort(node, port, dir) says what is
    // on a joint now; onSetPort(id, port, value) changes it on the card; a wire dropped on empty canvas opens
    // the list of nodes that fit it; a card dropped on a wire goes into it; several cards at once.
    readPort = null,
    onSetPort = null,
    onWireToEmpty = null,
    onInsertNode = null,
    onMoveNodes = null,
    onDeleteNodes = null,
    onCopyNodes = null,
    onPasteNodes = null,
    onDuplicateNodes = null,
    onBypassNodes = null,
    // Builds a worked example on a blank canvas. Optional: Studio wraps this
    // read-only and offers nothing.
    onMakeScene = null,
    onCreateEdge,
    onDeleteEdge,
    onDeleteNode,
    onMoveNode,
    onResizeNode,
    followViewportLive = true,
    onDoubleClick,
    // Edits a card's one main field in place (a Text's content). Optional: the
    // read-only wrappers pass none and the card behaves exactly as before.
    onEditMainValue = null,
    // Kantan Mapper-style active marker: for scope-repeatable types where
    // exactly one "active" result is wanted (world.light/background/grid),
    // isNodeActive(node) says whether this card is the active one and
    // onSetActive(node) marks it so. activeMarkerTypeIds gates which cards
    // even show the toggle — most node types have no such concept.
    isNodeActive = () => false,
    onSetActive = () => {},
    activeMarkerTypeIds = [],
    // The canvas viewport, published upward so the editor can place things
    // that live in graph space but are not cards — the panel windows. Called
    // with { panX, panY, zoom, originLeft, originTop } on every change and on
    // resize; origin is this surface's box in the page. Optional: Studio's
    // read-only wrapper passes nothing.
    onViewportChange = null,
    // Graph-space rectangles that count as content for fit-all, so a world
    // window parked away from the cards is framed too. [{ x, y, width, height }]
    extraBounds = [],
    // Optional handle for saved views (the brick canvas): filled with
    // { getView, setView }. getView() -> { cx, cy, zoom }, the graph point in
    // the middle of the visible band and the zoom; setView() puts that point
    // back in the middle at that zoom, whatever the window's size now.
    viewApiRef = null
}) {
    // ON AIR (his N10723): the desk overview the Light Desk card already polls (read only, shared
    // poll, no new desk read) marks the look card on air and prints its name on the Light Desk card.
    const onAirNodes = portScopeNodes || nodesProp
    const wantsOnAir = useMemo(() => (onAirNodes || []).some((n) => n?.typeId === 'light.desk' || n?.values?.lookId), [onAirNodes])
    const onAirDesk = useLightDeskOverview(wantsOnAir)
    const onAirLookId = wantsOnAir ? onAirLookIdOf(onAirDesk) : ''
    const onAirLine = wantsOnAir ? deskOnAirLine(onAirDesk, onAirNodes) : ''
    const { requestDelete, deleteConfirm } = useDeleteConfirm()
    const containerRef = useRef(null)
    const [pendingWire, setPendingWire] = useState(null)
    const [draggingNodeId, setDraggingNodeId] = useState(null)
    // The card whose main field is open for typing. The text itself is never
    // copied here: the box reads and writes node.values, the same value the
    // side column shows.
    const [editingId, setEditingId] = useState(null)
    const pressedSelectedRef = useRef(null)
    // Whether the press landed on the card's text. Two things made the
    // target useless: the text list is `pointer-events: none` (the press hits
    // the card body under it), and the card takes pointer capture on press, so
    // the click is dispatched at the card anyway. Seen with real pointer input
    // 2026-10-05: no click ever opened the box. jsdom's fireEvent.click targets
    // the list directly, which hid it. So it is the press POINT against the
    // list's rectangle.
    const pressedContentRef = useRef(false)
    const pressIsOnContent = (event) => {
        const list = event.currentTarget.querySelector('.raw-graph-node-content')
        if (!list) return false
        const r = list.getBoundingClientRect()
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom
    }
    const startEditing = (nodeId) => {
        const node = nodes.find((n) => n.id === nodeId)
        if (!onEditMainValue || !node || !getCardMainField(node.typeId)) return false
        onSelectNode?.(nodeId)
        setEditingId(nodeId)
        return true
    }
    const stopEditing = (nodeId) => {
        setEditingId(null)
        requestAnimationFrame(() => {
            containerRef.current?.querySelector(`[data-card-id="${nodeId}"]`)?.focus?.({ preventScroll: true })
        })
    }
    useEffect(() => {
        if (editingId && editingId !== selectedNodeId) setEditingId(null)
    }, [editingId, selectedNodeId])
    // Where the held card is NOW, kept here and nowhere else until the pointer
    // is released: one `updateNode` op per drag, never one per move (measured
    // 2026-10-05: ~70 mouse moves wrote 255 ops, and each echo of an older op
    // pulled the card back under the pointer). `nodes` is the document's
    // nodes with this one position laid over the top.
    const [dragPos, setDragPos] = useState(null)
    const dragPosRef = useRef(null)
    // MANY AT ONCE: the picked cards of this window. One card is the project's own selection; two or more live here.
    const [picked, setPicked] = useState(() => new Set())
    const groupDragRef = useRef(null)
    const groupMovedRef = useRef(false)
    const [box, setBox] = useState(null)
    // The wires as drawn, for the drop of a card on one.
    const wiresRef = useRef([])
    // A card being resized: its size NOW, local until release, exactly like a
    // held card's position — one `updateNode` on release.
    const [resizing, setResizing] = useState(null)
    const [resizePos, setResizePos] = useState(null)
    const resizeStartRef = useRef(null)
    // The insets as the drag effect must read them: current at every frame.
    const contentInsetsRef = useRef(contentInsets)
    contentInsetsRef.current = contentInsets
    const bottomInsetRef = useRef(bottomInset)
    bottomInsetRef.current = bottomInset
    const [isPanning, setIsPanning] = useState(false)
    const [isPanMoving, setIsPanMoving] = useState(false)
    const [hoveredWireId, setHoveredWireId] = useState(null)
    // A wire is removed in two steps: a click (a tap) MARKS it and shows a
    // Remove button where it was touched; the button or Delete removes it. One
    // click used to remove it outright — fine with a mouse, whose hover had
    // already turned it red, but a finger has no hover, so on a phone a tap
    // anywhere on a 24px band deleted a wire with no warning (audit
    // 2026-10-02). Select, then delete: how Blender and Unreal treat a link.
    const [armedWire, setArmedWire] = useState(null)
    const middlePressRef = useRef(null)
    // THE right-click menus (docs/raw/2026-10-02-keys-and-mouse.md): one per
    // thing under the pointer — empty canvas, a card, a wire — built here from
    // the same actions the keys use, each item showing its key (keymap.js).
    // Ports keep their own menu; windows' keys are their own. A long press is
    // the right-click on touch.
    const [contextMenu, setContextMenu] = useState(null)
    const dragOffsetRef = useRef({ x: 0, y: 0 })
    // Last pointer position of a card drag (client px), whether a move has
    // arrived yet (`live`), and the auto-pan clock (`last`).
    const dragPanRef = useRef({ x: 0, y: 0, live: false, last: 0 })
    // pendingWire mirrored into a ref: the window-level pointerup handler is
    // registered once per drag and would otherwise close over a stale value.
    const pendingWireRef = useRef(null)
    const pointersRef = useRef(new Map())
    const pinchRef = useRef(null)
    // A touch on a card selects on release, not on the press: the press may be
    // the first finger of a pinch, and a selection raises the settings sheet
    // over half a phone (audit 2026-10-21 NR-08). Cleared when a pinch begins.
    const touchSelectRef = useRef(null)
    const onSelectNodeRef = useRef(onSelectNode)
    useEffect(() => { onSelectNodeRef.current = onSelectNode })
    const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
    const hasFitRef = useRef(false)
    const lastFitViewportRef = useRef(null)
    const lastFitInsetsRef = useRef(null)
    // The visible box at the last fit or resize, so a resize knows what it was
    // before and which graph point sat in the middle of it.
    const lastBoxRef = useRef(null)
    const [panX, setPanX] = useState(60)
    const [panY, setPanY] = useState(60)
    const [zoom, setZoom] = useState(initialZoom ?? 1)
    // viewportRef mirrors pan+zoom synchronously so event handlers always read current values
    const stageRef = useRef(null)
    const viewportRef = useRef({ panX: 60, panY: 60, zoom: initialZoom ?? 1 })
    // How much of the graph the last fit could show, and why — drives the
    // transient "showing 5 of 33" line rather than silently lying about it.
    // Detail tier, carried in state rather than derived inline so the previous
    // tier is available for hysteresis and the markup does not flicker while a
    // pinch sits on a threshold.
    const [tier, setTier] = useState(() => lodTierForZoom(initialZoom ?? 1))
    useEffect(() => { setTier((previous) => lodTierForZoom(zoom, previous)) }, [zoom])

    // Everything the view has to hold, both kinds. Only the FIT and the
    // is-this-canvas-empty question use it — wires and ports stay on `nodes`
    // alone, because only nodes have any.
    const nodes = useMemo(() => {
        if (!dragPos && !resizePos) return nodesProp
        return nodesProp.map((node) => {
            if (dragPos && node.id === dragPos.id) return { ...node, graphX: dragPos.x, graphY: dragPos.y }
            const mate = dragPos?.mates?.get(node.id)
            if (mate) return { ...node, graphX: dragPos.x + mate.dx, graphY: dragPos.y + mate.dy }
            if (resizePos && node.id === resizePos.id) return { ...node, values: { ...node.values, cardSize: { w: resizePos.w, h: resizePos.h } } }
            return node
        })
    }, [nodesProp, dragPos, resizePos])
    // While a card is held, only that card changes. The other cards' elements
    // are built once when the drag starts and handed back as the SAME element
    // objects every frame, so React skips their whole subtrees instead of
    // re-rendering all of them per pointer move (P6: at 150 cards the card drag
    // p95 was 100+ ms in Firefox). Rebuilt if the selection changes mid-drag, and
    // dropped the moment the card is let go.
    const frozenCardsRef = useRef(null)
    if (!draggingNodeId) frozenCardsRef.current = null
    const frozenCardOr = (node, build) => {
        if (!draggingNodeId || node.id === draggingNodeId || dragPos?.mates?.has(node.id)) return build()
        let frozen = frozenCardsRef.current
        if (!frozen || frozen.sig !== selectedNodeId || frozen.picked !== picked || frozen.tier !== tier) {
            frozen = { sig: selectedNodeId, picked, tier, map: new Map() }
            frozenCardsRef.current = frozen
        }
        const hit = frozen.map.get(node.id)
        if (hit && hit.node === node) return hit.element
        const element = build()
        frozen.map.set(node.id, { node, element })
        return element
    }
    // The document's own nodes: what a drag starts from and what its effect
    // follows, so a held card moving does not restart the effect every frame.
    // What a joint carries now. The editor hands its own reader (same clock as the picture); without one the
    // graph is read here.
    const readRef = useRef(null)
    const ownContext = useMemo(() => (readPort ? null : createNodeGraphContext({ nodes: portScopeNodes || nodesProp, edges: portScopeEdges || edges }, { liveOutputs })), [readPort, portScopeNodes, nodesProp, portScopeEdges, edges, liveOutputs])
    readRef.current = readPort || ((node, port, dir) => {
        const now = ownContext.nodesById.get(node.id) || node
        return dir === 'in' ? evaluateNodeInput(now, port.id, ownContext) : evaluateNodeOutput(now, port.id, ownContext)
    })
    const readJoint = useMemo(() => (node, port, dir) => readRef.current(node, port, dir), [])
    const wiredInputs = useMemo(() => new Set((portScopeEdges || edges).map((edge) => `${edge.toNodeId}:${edge.toPort}`)), [portScopeEdges, edges])
    const nodePropById = useMemo(() => new Map(nodesProp.map((node) => [node.id, node])), [nodesProp])

    const [draggingBrickId, setDraggingBrickId] = useState(null)
    const [brickDragPos, setBrickDragPos] = useState(null)
    const brickDragStartRef = useRef(null)
    const brickDragMovedRef = useRef(false)
    const [pendingBrickWire, setPendingBrickWire] = useState(null)
    const [hoveredBrickWireId, setHoveredBrickWireId] = useState(null)

    const renderedBrickCards = useMemo(() => {
        if (!brickDragPos) return brickCards
        return brickCards.map((card) => (
            card.id === brickDragPos.id
                ? { ...card, graphX: brickDragPos.x, graphY: brickDragPos.y }
                : card
        ))
    }, [brickCards, brickDragPos])

    const brickById = useMemo(() => {
        const map = new Map()
        for (const card of renderedBrickCards) map.set(card.id, card)
        return map
    }, [renderedBrickCards])

    const cardsInView = useMemo(
        () => (objectCards.length || renderedBrickCards.length ? [...nodes, ...objectCards, ...renderedBrickCards] : nodes),
        [nodes, objectCards, renderedBrickCards]
    )
    const onLeaveScopeRef = useRef(onLeaveScope)
    useEffect(() => { onLeaveScopeRef.current = onLeaveScope }, [onLeaveScope])
    const zoomOutOverscrollRef = useRef({ sum: 0, lastAt: 0, cooldownUntil: 0 })
    const minZoomFnRef = useRef(() => GRAPH_MIN_ZOOM)

    const nodeById = useMemo(() => {
        const map = new Map()
        for (const node of nodes) map.set(node.id, node)
        return map
    }, [nodes])

    const clientPointToGraphPoint = (clientX, clientY) => {
        const rect = containerRef.current?.getBoundingClientRect?.() || { left: 0, top: 0 }
        const vp = viewportRef.current
        return {
            x: (clientX - rect.left - vp.panX) / vp.zoom,
            y: (clientY - rect.top - vp.panY) / vp.zoom
        }
    }

    const applyViewport = (nextPanX, nextPanY, nextZoom) => {
        const minZ = minZoomFnRef.current()
        const clamped = clamp(nextZoom, minZ, GRAPH_MAX_ZOOM)
        viewportRef.current = { panX: nextPanX, panY: nextPanY, zoom: clamped }
        setPanX(nextPanX)
        setPanY(nextPanY)
        setZoom(clamped)
    }

    // Publish the viewport whenever it moves — through applyViewport OR the
    // pan drag, which writes the ref directly; both end in these three state
    // values, so keying on them catches every path. The ORIGIN is the surface's
    // own top-left on screen and can change with no pan at all: the empty-canvas
    // hint leaves and the top bar settles when the first node lands. A stale
    // origin put every world window ~57 px off its card — a new Laser Out's
    // window opened over its own node (2026-10-20) — so a resize, the surface
    // itself changing size, and one frame after a pan re-measure it; an
    // unchanged measurement is not republished.
    useEffect(() => {
        if (!onViewportChange) return undefined
        let last = null
        const publish = () => {
            const rect = containerRef.current?.getBoundingClientRect?.() || { left: 0, top: 0 }
            const vp = viewportRef.current
            const next = { panX: vp.panX, panY: vp.panY, zoom: vp.zoom, originLeft: rect.left, originTop: rect.top }
            if (last && Object.keys(next).every((key) => last[key] === next[key])) return
            last = next
            onViewportChange(next)
        }
        publish()
        window.addEventListener('resize', publish)
        const element = containerRef.current
        const observer = element && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publish) : null
        if (observer) observer.observe(element)
        const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(publish) : null
        return () => {
            window.removeEventListener('resize', publish)
            if (observer) observer.disconnect()
            if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
        }
    }, [onViewportChange, panX, panY, zoom])

    if (viewApiRef) {
        viewApiRef.current = {
            // The middle of the surface itself, not of the free band: the dock
            // of a selected card takes a band off the bottom, and a view saved
            // with a card selected must land the same with none selected.
            getView: () => {
                const rect = containerRef.current?.getBoundingClientRect?.()
                if (!rect?.width || !rect?.height) return null
                const vp = viewportRef.current
                return { cx: (rect.width / 2 - vp.panX) / vp.zoom, cy: (rect.height / 2 - vp.panY) / vp.zoom, zoom: vp.zoom }
            },
            setView: ({ cx, cy, zoom: nextZoom }) => {
                const rect = containerRef.current?.getBoundingClientRect?.()
                if (!rect?.width || !rect?.height) return
                const clamped = clamp(nextZoom, minZoomFnRef.current(), GRAPH_MAX_ZOOM)
                applyViewport(rect.width / 2 - cx * clamped, rect.height / 2 - cy * clamped, clamped)
            }
        }
    }

    const updateZoom = (nextZoom) => {
        const vp = viewportRef.current
        const minZ = minZoomFnRef.current()
        if (nextZoom < minZ - 0.001 && vp.zoom <= minZ + 0.001 && onLeaveScopeRef.current) {
            onLeaveScopeRef.current()
            return
        }
        const container = containerRef.current
        const rect = container?.getBoundingClientRect() || { width: 800, height: 600 }
        const cx = rect.width / 2
        const cy = rect.height / 2
        const clamped = clamp(nextZoom, minZ, GRAPH_MAX_ZOOM)
        const scale = clamped / vp.zoom
        applyViewport(cx - (cx - vp.panX) * scale, cy - (cy - vp.panY) * scale, clamped)
    }

    // Bounding box of a set of nodes, in graph coordinates.
    const boundsOf = (subset) => {
        if (!subset.length) return null
        const minX = Math.min(...subset.map((n) => (n.graphX ?? 0)))
        const minY = Math.min(...subset.map((n) => n.graphY ?? 0))
        const maxX = Math.max(...subset.map((n) => (n.graphX ?? 0) + cardWidth(n)))
        const maxY = Math.max(...subset.map((n) => (n.graphY ?? 0) + cardHeight(n, portScopeNodes)))
        return { minX, minY, maxX, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
    }

    // Widen a bounds box to include the world windows, so fit-all frames the
    // whole desk and not just the cards.
    const withExtraBounds = (bounds) => {
        const rects = (extraBounds || []).filter((r) => r && Number.isFinite(r.x) && Number.isFinite(r.y))
        if (!bounds || !rects.length) return bounds
        const minX = Math.min(bounds.minX, ...rects.map((r) => r.x))
        const minY = Math.min(bounds.minY, ...rects.map((r) => r.y))
        const maxX = Math.max(bounds.maxX, ...rects.map((r) => r.x + (r.width || 0)))
        const maxY = Math.max(bounds.maxY, ...rects.map((r) => r.y + (r.height || 0)))
        return { minX, minY, maxX, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
    }

    // Dynamic zoom-out floor: stop once all cards fit cleanly (~60%+ of one axis)
    // so zooming out never shrinks a small board into 5% dark specks inside a
    // pitch-black void (arch-audit Fix #5). In zero-size test DOMs falls back to
    // GRAPH_MIN_ZOOM so unit tests keep working unchanged.
    minZoomFnRef.current = () => {
        const container = containerRef.current
        const rect = container?.getBoundingClientRect?.()
        if (!rect || rect.width < 100 || rect.height < 100 || !cardsInView.length) return GRAPH_MIN_ZOOM
        const bounds = withExtraBounds(boundsOf(cardsInView))
        if (!bounds) return GRAPH_MIN_ZOOM
        const fit = Math.min(rect.width / (bounds.width + 64), rect.height / (bounds.height + 64))
        return clamp(Math.min(fit * 0.62, 0.56), GRAPH_MIN_ZOOM, 0.56)
    }

    // The rectangle of the container a person can actually SEE — the container
    // minus the chrome painted over it. Fitting to the raw container is why the
    // graph used to land shoved against the bottom sheet with dead space above.
    const visibleBox = () => {
        const rect = containerRef.current?.getBoundingClientRect?.()
        if (!rect?.width || !rect?.height) return null
        // topInset is NOT subtracted here. The surface is positioned with an
        // inline `top: topInset`, so its own rect already begins below the
        // topbar — counting it again pushed every fit down by the topbar's
        // height and left a dead band above the graph.
        //
        // bottomInset IS subtracted: the selection sheet is position:fixed
        // against the viewport, so it genuinely overlaps this element's box.
        // Docked windows are subtracted the same way: the band the graph can
        // actually occupy is the element minus the chrome AND minus whatever
        // is parked against its edges.
        const dockLeft = Math.max(0, contentInsets?.left || 0)
        const dockRight = Math.max(0, contentInsets?.right || 0)
        const dockTop = Math.max(0, contentInsets?.top || 0)
        const bottom = Math.max(0, bottomInset) + Math.max(0, contentInsets?.bottom || 0)
        return {
            width: rect.width,
            height: rect.height,
            // The free band's edges — what is not under a docked window.
            freeLeft: dockLeft,
            freeRight: rect.width - dockRight,
            freeTop: dockTop,
            freeBottom: rect.height - bottom,
            usableWidth: Math.max(1, rect.width - dockLeft - dockRight - GRAPH_FIT_PADDING_PX * 2),
            usableHeight: Math.max(1, rect.height - dockTop - bottom - GRAPH_FIT_PADDING_PX * 2),
            centerX: dockLeft + (rect.width - dockLeft - dockRight) / 2,
            // Centre of the VISIBLE band, not of the element.
            centerY: dockTop + (rect.height - dockTop - bottom) / 2
        }
    }

    // Place a bounding box in the visible band at a given zoom.
    const applyFitTo = (bounds, nextZoom) => {
        const box = visibleBox()
        if (!box || !bounds) return
        const cx = (bounds.minX + bounds.maxX) / 2
        const cy = (bounds.minY + bounds.maxY) / 2
        applyViewport(box.centerX - cx * nextZoom, box.centerY - cy * nextZoom, nextZoom)
        // Remembered so a later change in docked windows can tell whether the
        // person has moved the view since — see the re-fit effect below.
        lastFitViewportRef.current = { ...viewportRef.current }
        lastBoxRef.current = box
    }

    // Has the view stayed exactly where the last fit left it? Then nobody has
    // panned or zoomed since, and re-fitting moves nothing a person chose.
    const isViewAtLastFit = () => {
        const settled = lastFitViewportRef.current
        const now = viewportRef.current
        return Boolean(settled)
            && Math.abs(settled.panX - now.panX) < 0.5
            && Math.abs(settled.panY - now.panY) < 0.5
            && Math.abs(settled.zoom - now.zoom) < 0.001
    }

    // How many cards touch the visible part of the canvas right now.
    const countCardsOnScreen = () => {
        const box = visibleBox()
        if (!box) return 0
        const vp = viewportRef.current
        return cardsInView.filter((node) => {
            const x = (node.graphX ?? 0) * vp.zoom + vp.panX
            const y = (node.graphY ?? 0) * vp.zoom + vp.panY
            const w = cardWidth(node) * vp.zoom
            const h = cardHeight(node, portScopeNodes) * vp.zoom
            // Only the free band counts: a card under a docked window is not
            // "shown" (it said 8 of 8 with two behind the List).
            return x + w > box.freeLeft && x < box.freeRight && y + h > box.freeTop && y < box.freeBottom
        }).length
    }

    const zoomToFitBounds = (bounds, { maxZoom = 1 } = {}) => {
        const box = visibleBox()
        if (!box || !bounds) return null
        return clamp(
            Math.min(box.usableWidth / bounds.width, box.usableHeight / bounds.height, maxZoom),
            GRAPH_MIN_ZOOM,
            GRAPH_MAX_ZOOM
        )
    }

    /**
     * Fit the graph, top-left aligned, 24px in, never magnified past 100%
     * (openingView.js). The opening fits the width but never below the legible
     * zoom (11/13, since 2026-12-07); `everything` is the overview, where what is
     * too small to read answers with fewer words (lodTierForZoom), never
     * "showing N of M".
     */
    const fitGraph = ({ everything = false } = {}) => {
        if (!cardsInView.length) return
        const box = visibleBox()
        if (!box) return
        const all = withExtraBounds(boundsOf(cardsInView))
        const view = openingView({ bounds: all, box, everything, minZoom: GRAPH_MIN_ZOOM, maxZoom: GRAPH_MAX_ZOOM })
        applyViewport(view.panX, view.panY, view.zoom)
        lastFitViewportRef.current = { ...viewportRef.current }
        lastBoxRef.current = box
    }

    // Zoom to the selected node. Unlike fit-all this is ALLOWED to magnify —
    // framing one card should bring it to a working size, not leave it tiny
    // because the rest of the graph is large.
    const frameSelection = () => {
        const target = nodes.find((node) => node.id === selectedNodeId)
        if (!target) { fitGraph(); return }
        const bounds = boundsOf([target])
        const nextZoom = clamp(
            Math.min(zoomToFitBounds(bounds, { maxZoom: FRAME_MAX_ZOOM }) ?? FRAME_TARGET_ZOOM, FRAME_MAX_ZOOM),
            FIT_MIN_USEFUL_ZOOM,
            FRAME_MAX_ZOOM
        )
        applyFitTo(bounds, nextZoom)
    }

    // Fit once per scope. Keyed on the scope's node identity rather than a
    // count: entering a container node is the event worth re-fitting for, and
    // adding a node is emphatically not (no editor re-fits on every create —
    // it would yank the canvas out from under you mid-edit).
    // The key must be the SCOPE, nothing else — a node count or first-node id
    // in here made every create/delete miss the guard and re-fit, which is
    // exactly the yank the comment above forbids.
    const scopeKey = cardsInView.length ? `scope:${nodes[0]?.parentId || 'root'}` : ''
    // The bottom sheet (phone) is part of the key: opening it takes a band off the
    // canvas, and an untouched view re-fits into what is left, the same rule as
    // the desktop column giving its width up.
    const insetKey = `${contentInsets?.left || 0}:${contentInsets?.right || 0}:${contentInsets?.top || 0}:${contentInsets?.bottom || 0}:${Math.round(bottomInset || 0)}`
    useEffect(() => {
        if (initialZoom !== null) return
        if (hasFitRef.current === scopeKey || !containerRef.current || cardsInView.length === 0) return
        if (!visibleBox()) return
        // The card heights come from the card font's own metrics. A fit taken
        // while the font is still arriving measures a fallback and opens at a
        // different zoom than the next load (audit B7: 141 / 115 / 105 / 105 %).
        // The fonts effect below runs this fit once they are in.
        if (document.fonts?.status === 'loading') return
        fitGraph()
        hasFitRef.current = scopeKey
        lastFitInsetsRef.current = insetKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey])

    // Fit after `document.fonts.ready`, and again if a font lands later while
    // the view is still where the last fit left it (nobody has moved it).
    useEffect(() => {
        const fonts = typeof document !== 'undefined' ? document.fonts : null
        if (!fonts || initialZoom !== null) return undefined
        let alive = true
        const settle = () => {
            if (!alive || !cardsInView.length || !containerRef.current) return
            if (hasFitRef.current !== scopeKey) {
                if (!scopeKey || !visibleBox()) return
                fitGraphRef.current()
                hasFitRef.current = scopeKey
                lastFitInsetsRef.current = insetKey
            } else if (isViewAtLastFit()) {
                fitGraphRef.current()
            }
        }
        fonts.ready?.then?.(settle)
        fonts.addEventListener?.('loadingdone', settle)
        return () => { alive = false; fonts.removeEventListener?.('loadingdone', settle) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey, insetKey])

    // Windows mount a beat after the graph does, so the first fit runs against
    // the windows that happen to exist YET — on a seeded workspace that was one
    // of two, and the graph got centred into the space the second window was
    // about to occupy. Re-fit when the docked edges change, but ONLY while the
    // view is still exactly where that fit left it: once a person has panned or
    // zoomed, moving the graph under them is the yank the single-fit guard
    // above exists to prevent.
    useEffect(() => {
        if (initialZoom !== null) return
        if (hasFitRef.current !== scopeKey) return
        if (lastFitInsetsRef.current === insetKey) return
        const untouched = isViewAtLastFit()
        lastFitInsetsRef.current = insetKey
        // With the phone sheet open the whole graph is fitted into the band above
        // it (an overview), not a legible window onto part of it: a card the
        // sheet took the room of is never "somewhere else on the canvas".
        if (untouched) fitGraph(bottomInset > 0 ? { everything: true } : {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [insetKey])

    // The selected card is never left under the bottom sheet: once the sheet
    // has taken its band, a selected card outside the free band is panned in,
    // the least that shows it whole (a hand-moved view keeps its zoom).
    useEffect(() => {
        if (!selectedNodeId || !(bottomInset > 0)) return undefined
        const frame = requestAnimationFrame(() => {
            const box = visibleBox()
            const root = containerRef.current
            const el = root?.querySelector?.('.raw-graph-node-card.is-selected')
            if (!box || !el) return
            const surface = root.getBoundingClientRect()
            const r = el.getBoundingClientRect()
            const top = r.top - surface.top
            const bottom = r.bottom - surface.top
            const pad = GRAPH_FIT_PADDING_PX
            let dy = 0
            if (bottom > box.freeBottom - pad) dy = box.freeBottom - pad - bottom
            if (top + dy < box.freeTop + pad) dy = box.freeTop + pad - top
            if (dy) {
                const vp = viewportRef.current
                applyViewport(vp.panX, vp.panY + dy, vp.zoom)
            }
        })
        return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedNodeId, bottomInset])

    // The browser window changes size under an untouched view — a new window
    // opened small and then tiled to half the screen kept the 49 % fit it got
    // at 800 × 600 (owner's screen, 2026-10-03; 82 % when opened at full size).
    // Same rule as the docked edges: re-fit only while the view is exactly
    // where the last fit left it. Also covers a first fit skipped because the
    // surface had no size yet.
    const fitGraphRef = useRef(fitGraph)
    useEffect(() => { fitGraphRef.current = fitGraph })
    useEffect(() => {
        const element = containerRef.current
        if (!element || typeof ResizeObserver === 'undefined' || initialZoom !== null) return undefined
        let frame = 0
        let lastSize = null
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                const rect = element.getBoundingClientRect()
                const size = `${Math.round(rect.width)}x${Math.round(rect.height)}`
                if (!rect.width || !rect.height || size === lastSize) return
                const first = lastSize === null
                lastSize = size
                if (hasFitRef.current !== scopeKey) {
                    if (!scopeKey) return
                    fitGraphRef.current()
                    hasFitRef.current = scopeKey
                    lastFitInsetsRef.current = insetKey
                    return
                }
                if (first) return
                const settled = lastFitViewportRef.current
                const now = viewportRef.current
                const untouched = settled
                    && Math.abs(settled.panX - now.panX) < 0.5
                    && Math.abs(settled.panY - now.panY) < 0.5
                    && Math.abs(settled.zoom - now.zoom) < 0.001
                if (untouched) fitGraphRef.current()
            })
        })
        observer.observe(element)
        return () => { cancelAnimationFrame(frame); observer.disconnect() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey, insetKey])

    // An editor-side insertion of a whole graph (the all-nodes example)
    // lands mostly off-screen if the view stays where it was — the ONE case
    // where re-fitting under the user is the kindness, not the yank: they
    // asked for a graph they have not seen yet.
    const lastFitSignalRef = useRef(fitSignal)
    useEffect(() => {
        if (fitSignal === null || fitSignal === lastFitSignalRef.current) return
        lastFitSignalRef.current = fitSignal
        fitGraph()
        hasFitRef.current = scopeKey
        lastFitInsetsRef.current = insetKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fitSignal])

    // A window that changes size keeps its cards (Nodes audit F1, 2026-10-02:
    // 2560 -> 1200 left 2 of 8 cards on screen). Untouched since the last fit,
    // the view fits again — it was a fit, and the fit is what the person saw.
    // Moved by hand, it keeps the zoom and keeps the same graph point in the
    // middle of the canvas (the way a map app keeps its centre on a window
    // resize), and only if that leaves no card at all on screen does it fit.
    // It also catches the first fit that never ran because the canvas had no
    // size when the cards arrived (F2).
    const handleResize = () => {
        if (initialZoom !== null) return
        const box = visibleBox()
        if (!box) return
        const prev = lastBoxRef.current
        lastBoxRef.current = box
        if (!cardsInView.length) return
        if (hasFitRef.current !== scopeKey) {
            fitGraph()
            hasFitRef.current = scopeKey
            lastFitInsetsRef.current = insetKey
            return
        }
        if (!prev || (Math.abs(prev.width - box.width) < 0.5 && Math.abs(prev.height - box.height) < 0.5)) return
        if (isViewAtLastFit()) {
            fitGraph()
            return
        }
        const vp = viewportRef.current
        const graphCentreX = (prev.centerX - vp.panX) / vp.zoom
        const graphCentreY = (prev.centerY - vp.panY) / vp.zoom
        applyViewport(box.centerX - graphCentreX * vp.zoom, box.centerY - graphCentreY * vp.zoom, vp.zoom)
        if (countCardsOnScreen() === 0) fitGraph()
    }
    const resizeHandlerRef = useRef(handleResize)
    useEffect(() => { resizeHandlerRef.current = handleResize })
    useEffect(() => {
        const run = () => resizeHandlerRef.current()
        window.addEventListener('resize', run)
        // The canvas also changes size without the window doing so (the bar
        // above it folds, a sync alert pushes it down).
        let observer = null
        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
            observer = new ResizeObserver(run)
            observer.observe(containerRef.current)
        }
        return () => {
            window.removeEventListener('resize', run)
            observer?.disconnect?.()
        }
    }, [])

    // Cards that land after the first fit (a document arriving in parts) can
    // all sit outside a view nobody has touched yet; then show them (F2). Only
    // when NONE is on screen and the view is still the fit's own — adding a
    // card is never a reason to move the canvas under a person.
    useEffect(() => {
        if (initialZoom !== null) return
        if (hasFitRef.current !== scopeKey || !cardsInView.length) return
        if (!isViewAtLastFit()) return
        if (countCardsOnScreen() > 0) return
        fitGraph()
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cardsInView])

    // The fit notice is transient — it reports on one fit, not a state.

    // Non-passive wheel listener — cursor-anchored zoom, no scroll
    useEffect(() => {
        const container = containerRef.current
        if (!container) return undefined
        const handleWheel = (event) => {
            // Inside a window's BODY the wheel belongs to the panel — a text
            // note scrolls, a list scrolls, the Scene orbits. The frame of a
            // window (title bar, edges) and the canvas zoom the graph. Ctrl
            // (a trackpad pinch arrives as ctrl+wheel) zooms the graph from
            // anywhere, so a pinch over a window still zooms the desk.
            if (!event.ctrlKey && !event.metaKey && event.target?.closest?.('.raw-window-body')) return
            event.preventDefault()
            // Proportional to the delta, not a flat ±10% per event: a trackpad
            // fires dozens of small events per swipe and a flat step made it
            // fly; a mouse notch (deltaY 100) lands near the old step.
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1
            const vp = viewportRef.current
            // A touchpad's two-finger swipe carries deltaX: it pans, so a
            // sideways swipe moves the desk sideways (audit 2026-10-21 NR-01).
            // A pinch's deltaX is not a pan, it zooms only. One axis per
            // event, the larger one: a vertical swipe that drifts a little
            // sideways zooms and nothing else, so the desk never creeps
            // sideways while it zooms (review of NR-01).
            const pinch = event.ctrlKey || event.metaKey
            if (!pinch && Math.abs(event.deltaX || 0) > Math.abs(event.deltaY || 0)) {
                applyViewport(vp.panX - event.deltaX * unit, vp.panY, vp.zoom)
                return
            }
            if (!event.deltaY) return
            const magnitude = clamp(Math.abs(event.deltaY) * unit, 1, 120)
            // Zooming out past the floor steps one level up (node -> parent ->
            // space -> /spaces). Requires deliberate outward scroll past
            // the fit-all zoom floor with a cooldown so one gesture never double-fires.
            const minZ = minZoomFnRef.current()
            if (event.deltaY > 0 && vp.zoom <= minZ + 0.001 && onLeaveScopeRef.current) {
                const now = Date.now()
                const tracker = zoomOutOverscrollRef.current
                if (now >= tracker.cooldownUntil) {
                    const nextSum = (now - tracker.lastAt < 600 ? tracker.sum : 0) + magnitude
                    tracker.lastAt = now
                    if (nextSum >= 160) {
                        tracker.sum = 0
                        tracker.cooldownUntil = now + 650
                        onLeaveScopeRef.current()
                    } else {
                        tracker.sum = nextSum
                    }
                }
                return
            }
            if (event.deltaY < 0) zoomOutOverscrollRef.current.sum = 0
            const factor = Math.exp((event.deltaY < 0 ? 1 : -1) * magnitude * 0.0016)
            const rect = container.getBoundingClientRect()
            const mx = event.clientX - rect.left
            const my = event.clientY - rect.top
            const nextZoom = clamp(vp.zoom * factor, minZ, GRAPH_MAX_ZOOM)
            const scale = nextZoom / vp.zoom
            applyViewport(mx - (mx - vp.panX) * scale, my - (my - vp.panY) * scale, nextZoom)
        }
        container.addEventListener('wheel', handleWheel, { passive: false })
        return () => container.removeEventListener('wheel', handleWheel)
    }, [])

    // Two-finger pinch zoom + pan. Wheel is the desktop equivalent and does not
    // exist on a phone, so without this the only way to zoom was two 28px
    // buttons in the corner.
    useEffect(() => {
        const container = containerRef.current
        if (!container) return undefined
        const pointers = pointersRef.current

        const midpointOf = (points) => {
            const rect = container.getBoundingClientRect()
            return {
                x: (points[0].x + points[1].x) / 2 - rect.left,
                y: (points[0].y + points[1].y) / 2 - rect.top
            }
        }
        const distanceOf = (points) => Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)

        const beginPinch = () => {
            const points = [...pointers.values()]
            if (points.length !== 2) return
            const vp = viewportRef.current
            const mid = midpointOf(points)
            pinchRef.current = {
                startDistance: Math.max(distanceOf(points), 1),
                startZoom: vp.zoom,
                // The graph-space point sitting under the initial midpoint. Keep
                // it pinned there for the whole gesture and both zoom anchoring
                // and two-finger panning fall out of the same equation.
                anchorX: (mid.x - vp.panX) / vp.zoom,
                anchorY: (mid.y - vp.panY) / vp.zoom
            }
            // A second finger means navigate, not edit. Cancel whatever the
            // first finger started — now that a press anywhere near a port
            // begins a wire, the opening touch of a pinch would otherwise
            // start dragging one and the pinch would do nothing.
            setIsPanning(false)
            setIsPanMoving(false)
            setDraggingNodeId(null)
            touchSelectRef.current = null
            pendingWireRef.current = null
            setPendingWire(null)
        }

        const endPinch = () => { pinchRef.current = null }

        const down = (event) => {
            // Listening on window, not the container, and admitting any second
            // finger once the first is on the canvas.
            //
            // Why: pressing a card selects it, which raises the selection panel
            // — directly under where the second finger is about to land. That
            // finger then hit the panel instead of the canvas, its pointerdown
            // never reached the container, and the pinch silently never began.
            // Pinch-to-zoom therefore worked on empty canvas and failed over an
            // actual graph, which is the only place anyone would use it.
            const insideCanvas = container.contains(event.target)
            if (!insideCanvas && pointers.size === 0) return
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
            if (pointers.size === 2) beginPinch()
            else if (pointers.size > 2) endPinch()
        }

        const move = (event) => {
            if (!pointers.has(event.pointerId)) return
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
            const pinch = pinchRef.current
            if (!pinch) return
            const points = [...pointers.values()]
            if (points.length !== 2) return
            event.preventDefault?.()
            const nextZoom = clamp(
                pinch.startZoom * (distanceOf(points) / pinch.startDistance),
                minZoomFnRef.current(),
                GRAPH_MAX_ZOOM
            )
            const mid = midpointOf(points)
            applyViewport(mid.x - pinch.anchorX * nextZoom, mid.y - pinch.anchorY * nextZoom, nextZoom)
        }

        const up = (event) => {
            pointers.delete(event.pointerId)
            if (pointers.size < 2) endPinch()
        }

        window.addEventListener('pointerdown', down)
        window.addEventListener('pointermove', move, { passive: false })
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            window.removeEventListener('pointerdown', down)
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
            pointers.clear()
            endPinch()
        }
    }, [])

    useEffect(() => {
        if (!armedWire && !picked.size && (!selectedNodeId || !onDeleteNode)) return undefined
        const handler = (event) => {
            if (event.key === 'Escape' && armedWire && !event.defaultPrevented) { event.preventDefault(); setArmedWire(null); return }
            if (event.key === 'Escape' && picked.size && !event.defaultPrevented && !isTypingTarget(event.target)) { event.preventDefault(); setPicked(new Set()); return }
            if (event.key !== 'Delete' && event.key !== 'Backspace') return
            const target = event.target
            const tag = target?.tagName?.toLowerCase?.()
            if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return
            // A marked wire goes first: it is what the person just pointed at.
            if (armedWire) {
                onDeleteEdge?.(armedWire.id)
                setArmedWire(null)
                return
            }
            const many = [...picked].filter((id) => nodeById.has(id))
            if (many.length > 1 && onDeleteNodes) {
                event.preventDefault()
                requestDelete({ id: many.join(' '), name: `${many.length} nodes` }, () => { onDeleteNodes(many); setPicked(new Set()) })
                return
            }
            // Only nodes rendered on THIS surface. Selection survives entering
            // a card (pointerdown selects, then dblclick enters), so without
            // this guard Backspace deleted the scope you were standing inside
            // — cascading over its whole subtree and dumping you back to the
            // parent with everything gone.
            if (!onDeleteNode || !nodeById.has(selectedNodeId)) return
            const node = nodeById.get(selectedNodeId)
            requestDelete(
                { id: selectedNodeId, name: node?.label, author: node?.createdBy },
                () => onDeleteNode(selectedNodeId)
            )
        }
        // Capture phase: a marked wire takes Escape (and Delete) before the
        // editor's Escape ladder, which then sees it handled.
        window.addEventListener('keydown', handler, true)
        return () => window.removeEventListener('keydown', handler, true)
    }, [selectedNodeId, onDeleteNode, onDeleteNodes, picked, nodeById, requestDelete, armedWire, onDeleteEdge])

    // The output port nearest a screen point, within the grab radius. Distance
    // is in SCREEN pixels so the tolerance is a fingertip at every zoom.
    const nearestOutputPort = (node, clientX, clientY) => {
        const point = clientPointToGraphPoint(clientX, clientY)
        const radius = PORT_GRAB_RADIUS_PX / viewportRef.current.zoom
        let best = null
        let bestDistance = radius
        for (const port of getNodeOutputs(node, portScopeNodes)) {
            const centre = outputPortCenter(node, port.id, portScopeNodes)
            const distance = Math.hypot(centre.x - point.x, centre.y - point.y)
            if (distance > bestDistance) continue
            bestDistance = distance
            best = port
        }
        return best
    }

    const handleOutputPointerDown = (event, node, port, { fromCard = false } = {}) => {
        if (event.button !== 0) return
        event.stopPropagation()
        event.preventDefault()
        // When the press landed on the card rather than the dot itself, the
        // card is the capture target, so release there too.
        if (fromCard && event.pointerType !== 'mouse') {
            try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* not captured */ }
        }
        // Touch pointers get implicit capture on this dot, which would keep
        // every later pointer event retargeted here. Release it so the drag
        // reads as a normal move across the surface.
        if (event.pointerType !== 'mouse') {
            try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* not captured */ }
        }
        const point = clientPointToGraphPoint(event.clientX, event.clientY)
        const wire = {
            fromNodeId: node.id,
            fromPort: port.id,
            fromPortType: port.type,
            startX: event.clientX,
            startY: event.clientY,
            cursorX: point.x,
            cursorY: point.y
        }
        pendingWireRef.current = wire
        setPendingWire(wire)
    }

    // A press on an input: with a wire in it, the wire's end comes off and follows the pointer (drop it on another
    // joint, or on empty canvas to take it off); with none, a new wire is pulled backwards, towards an output.
    const handleInputPointerDown = (event, node, port) => {
        if (event.button !== 0 || !onCreateEdge) return
        const edge = [...edges].reverse().find((e) => e.toNodeId === node.id && e.toPort === port.id)
        const from = edge && nodeById.get(edge.fromNodeId)
        if (edge && !from) return
        event.stopPropagation()
        event.preventDefault()
        if (event.pointerType !== 'mouse') {
            try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* not captured */ }
        }
        const point = clientPointToGraphPoint(event.clientX, event.clientY)
        const start = { cursorX: point.x, cursorY: point.y, startX: event.clientX, startY: event.clientY }
        const wire = edge
            ? { ...start, fromNodeId: edge.fromNodeId, fromPort: edge.fromPort, fromPortType: getNodeOutputs(from, portScopeNodes).find((p) => p.id === edge.fromPort)?.type || 'any', moving: edge.id }
            : { ...start, back: true, fromNodeId: node.id, toPort: port.id, toPortType: port.type }
        pendingWireRef.current = wire
        setPendingWire(wire)
    }

    // Nearest compatible input port to a release point, or null. Distance is
    // measured in screen pixels so the tolerance stays constant as you zoom.
    const resolveWireDrop = (clientX, clientY, { touch = false } = {}) => {
        const wire = pendingWireRef.current
        if (!wire) return null
        const point = clientPointToGraphPoint(clientX, clientY)
        // A fingertip is not a cursor: double the snap for touch releases
        // (the phone audit's "flick fails silently" was largely endpoint
        // accuracy against a 36px radius and ~19-physical-px dots).
        const radius = (PORT_DROP_RADIUS_PX * (touch ? 2 : 1)) / viewportRef.current.zoom
        let best = null
        let bestDistance = radius
        for (const node of nodes) {
            if (node.id === wire.fromNodeId) continue
            for (const port of wire.back ? getNodeOutputs(node, portScopeNodes) : getNodeInputs(node, portScopeNodes)) {
                if (wire.back ? !canWire(port.type, wire.toPortType) : !canWire(wire.fromPortType, port.type)) continue
                const center = wire.back ? outputPortCenter(node, port.id, portScopeNodes) : inputPortCenter(node, port.id, portScopeNodes)
                const distance = Math.hypot(center.x - point.x, center.y - point.y)
                if (distance > bestDistance) continue
                bestDistance = distance
                best = { toNodeId: node.id, toPort: port.id }
            }
        }
        if (best || wire.back) return best
        // Let go on the card itself: the joint it fits best.
        const under = nodes.filter((n) => n.id !== wire.fromNodeId && point.x >= n.graphX && point.x <= n.graphX + cardWidth(n) && point.y >= n.graphY && point.y <= n.graphY + cardHeight(n, portScopeNodes)).at(-1)
        const port = under && !wire.moving && wireLanding(under, wire.fromPortType)
        return port ? { toNodeId: under.id, toPort: port.id } : null
    }

    // A transient, positioned one-liner for a wire that died on release —
    // names the incompatible pair when one was under the finger, otherwise
    // says the plain thing. Self-clears; a new notice replaces the old.
    const [wireNotice, setWireNotice] = useState(null)
    const wireNoticeTimer = useRef(null)
    useEffect(() => () => clearTimeout(wireNoticeTimer.current), [])
    const announceDeadDrop = (wire, clientX, clientY, touch) => {
        const point = clientPointToGraphPoint(clientX, clientY)
        const radius = (PORT_DROP_RADIUS_PX * (touch ? 2 : 1)) / viewportRef.current.zoom
        let near = null
        for (const node of nodes) {
            if (node.id === wire.fromNodeId) continue
            for (const port of getNodeInputs(node, portScopeNodes)) {
                const center = inputPortCenter(node, port.id, portScopeNodes)
                if (Math.hypot(center.x - point.x, center.y - point.y) <= radius) { near = { node, port }; break }
            }
            if (near) break
        }
        // Let go on empty canvas: the list of nodes this wire fits.
        const inside = containerRef.current?.getBoundingClientRect?.()
        const travelled = Math.hypot(clientX - (wire.startX ?? clientX), clientY - (wire.startY ?? clientY)) > 12
        const onCard = nodes.some((n) => point.x >= n.graphX && point.x <= n.graphX + cardWidth(n) && point.y >= n.graphY && point.y <= n.graphY + cardHeight(n, portScopeNodes))
        if (!wire.moving && !near && !onCard && travelled && onWireToEmpty && inside && clientX >= inside.left && clientX <= inside.right && clientY >= inside.top && clientY <= inside.bottom) {
            onWireToEmpty({ clientX, clientY, graphX: point.x, graphY: point.y, wire })
            return
        }
        const fromType = getPortType(wire.back ? wire.toPortType : wire.fromPortType)
        const text = near && !wire.back
            ? `${fromType.label} can’t feed ${near.port.label} (${getPortType(near.port.type).label})`
            : wire.moving ? 'The wire stays: that card has no joint for it' : 'Wire dropped — release it on a lit port'
        setWireNotice({ x: clientX, y: clientY, text })
        clearTimeout(wireNoticeTimer.current)
        wireNoticeTimer.current = setTimeout(() => setWireNotice(null), 2600)
    }

    const isDraggingWire = Boolean(pendingWire)
    const isDraggingNode = Boolean(draggingNodeId)

    // --- expose a port on the container ------------------------------------
    // Press and hold a port dot (or right-click it) and offer to put it on the
    // container's face, which places the doorway node and its wire for you.
    // Honest about itself: a long press advertises to nobody. It is a shortcut
    // for the gesture people who know it will reach for, not a discovery
    // mechanism — placing an In/Out node by hand from the palette remains the
    // way you FIND this.
    const [portMenu, setPortMenu] = useState(null)
    const longPressRef = useRef(null)

    const cancelLongPress = () => {
        if (!longPressRef.current) return
        clearTimeout(longPressRef.current.timer)
        window.removeEventListener('pointerup', longPressRef.current.cancel)
        window.removeEventListener('pointercancel', longPressRef.current.cancel)
        window.removeEventListener('pointermove', longPressRef.current.move)
        longPressRef.current = null
    }

    const openPortMenu = (next) => {
        // A press on an output dot has already armed a wire, and a press on an
        // input dot falls through to the card drag. Left armed, either creates a
        // plausible-looking wrong edge on the next release anywhere on the
        // canvas, because resolveWireDrop snaps within 36 screen pixels.
        pendingWireRef.current = null
        setPendingWire(null)
        setDraggingNodeId(null)
        cancelLongPress()
        setPortMenu(next)
    }

    const armLongPress = (event, node, port, dir) => {
        if (!onPromotePort) return
        const startX = event.clientX
        const startY = event.clientY
        // Window-level, not on the dot: handleOutputPointerDown releases pointer
        // capture for every non-mouse pointer, so on touch the pointerup is
        // delivered to whatever is under the finger. An element-level cancel
        // would leave the timer armed and pop the menu half a second later over
        // whatever was tapped next.
        const cancel = () => cancelLongPress()
        const move = (moveEvent) => {
            if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 10) cancelLongPress()
        }
        const timer = setTimeout(() => {
            openPortMenu({ node, port, dir, clientX: startX, clientY: startY })
        }, 550)
        longPressRef.current = { timer, cancel, move }
        window.addEventListener('pointerup', cancel)
        window.addEventListener('pointercancel', cancel)
        window.addEventListener('pointermove', move)
    }

    useEffect(() => cancelLongPress, [])

    const shouldStartPan = (event) => {
        const target = event.target
        if (target?.closest?.('.raw-graph-zoom-controls')) return false
        // The menu is a sibling of .raw-graph-stage, which carries the pan/zoom
        // transform — without this, tapping an item pans the canvas.
        if (target?.closest?.('.raw-graph-port-menu')) return false
        if (event.button === 1) return true
        if (event.button !== 0) return false
        return !target?.closest?.('.raw-graph-node-card')
    }

    // Shift-drag on empty canvas: every card the box touches is picked.
    const startBox = (event) => {
        const from = { x: event.clientX, y: event.clientY }
        const rect = containerRef.current.getBoundingClientRect()
        const at = (e) => ({ x: Math.min(from.x, e.clientX) - rect.left, y: Math.min(from.y, e.clientY) - rect.top, w: Math.abs(e.clientX - from.x), h: Math.abs(e.clientY - from.y) })
        const move = (e) => setBox(at(e))
        const end = (e) => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', end)
            window.removeEventListener('pointercancel', end)
            setBox(null)
            if (e.type === 'pointercancel') return
            const a = clientPointToGraphPoint(Math.min(from.x, e.clientX), Math.min(from.y, e.clientY))
            const b = clientPointToGraphPoint(Math.max(from.x, e.clientX), Math.max(from.y, e.clientY))
            pickMany(nodes.filter((n) => n.graphX < b.x && n.graphX + cardWidth(n) > a.x && n.graphY < b.y && n.graphY + cardHeight(n, portScopeNodes) > a.y).map((n) => n.id))
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', end)
        window.addEventListener('pointercancel', end)
    }
    const pickMany = (ids) => {
        setPicked(new Set(ids.length > 1 ? ids : []))
        if (ids.length === 1) onSelectNode?.(ids[0])
        else onClearSelection?.()
    }
    const pickToggle = (id) => {
        const next = new Set(picked.size ? picked : selectedNodeId && nodeById.has(selectedNodeId) ? [selectedNodeId] : [])
        if (!next.delete(id)) next.add(id)
        pickMany([...next])
    }

    const handleSurfacePointerDown = (event) => {
        if (!shouldStartPan(event) || isDraggingWire) return
        if (event.detail >= 2) return
        // A second finger landing turns the gesture into a pinch, not a pan.
        if (pointersRef.current.size > 1 || pinchRef.current) return
        // Not for the middle button: it would swallow the click that asks for a card's reading.
        if (event.button !== 1) event.preventDefault()
        if (event.button === 0 && event.shiftKey && onMoveNodes) { startBox(event); return }
        const vp = viewportRef.current
        panStartRef.current = { x: event.clientX, y: event.clientY, panX: vp.panX, panY: vp.panY }
        setIsPanning(true)
        setIsPanMoving(false)
        // A press on the background that never travels is a tap, and a tap on
        // the background means "nothing selected" — the one deselect a phone
        // can reach (Escape needs a keyboard; audit 08-21). Registered HERE,
        // synchronously: a quick tap's pointerup beats the React effect that
        // attaches the pan listeners, so the pan path cannot see it.
        const downX = event.clientX
        const downY = event.clientY
        const onceUp = (upEvent) => {
            window.removeEventListener('pointerup', onceUp)
            window.removeEventListener('pointercancel', cancelTap)
            if (Math.hypot(upEvent.clientX - downX, upEvent.clientY - downY) < 8) { setPicked(new Set()); onClearSelection?.() }
        }
        const cancelTap = () => {
            window.removeEventListener('pointerup', onceUp)
            window.removeEventListener('pointercancel', cancelTap)
        }
        window.addEventListener('pointerup', onceUp)
        window.addEventListener('pointercancel', cancelTap)
    }
    
    useEffect(() => {
        if (!isDraggingWire) return undefined
        const move = (event) => {
            const point = clientPointToGraphPoint(event.clientX, event.clientY)
            setPendingWire((current) => current ? {
                ...current,
                cursorX: point.x,
                cursorY: point.y
            } : current)
        }
        const up = (event) => {
            const wire = pendingWireRef.current
            const touch = event.pointerType !== 'mouse'
            const target = resolveWireDrop(event.clientX, event.clientY, { touch })
            pendingWireRef.current = null
            setPendingWire(null)
            if (!wire) return
            if (!target) {
                // The wire died — say why, where it died. Two silent failure
                // modes (missed vs incompatible) looked identical on touch.
                if (wire.moving) {
                    // let go on empty canvas takes the wire off; on a card it did not fit, the wire goes back and says why
                    if (Math.hypot(event.clientX - wire.startX, event.clientY - wire.startY) <= 12) return
                    const at = clientPointToGraphPoint(event.clientX, event.clientY)
                    if (nodes.some((n) => at.x >= n.graphX - 14 && at.x <= n.graphX + cardWidth(n) + 14 && at.y >= n.graphY && at.y <= n.graphY + cardHeight(n, portScopeNodes))) announceDeadDrop(wire, event.clientX, event.clientY, touch)
                    else onDeleteEdge?.(wire.moving)
                    return
                }
                announceDeadDrop(wire, event.clientX, event.clientY, touch)
                return
            }
            if (wire.back) {
                onCreateEdge?.({ fromNodeId: target.toNodeId, fromPort: target.toPort, toNodeId: wire.fromNodeId, toPort: wire.toPort })
                return
            }
            onCreateEdge?.({
                fromNodeId: wire.fromNodeId,
                fromPort: wire.fromPort,
                toNodeId: target.toNodeId,
                toPort: target.toPort,
                ...(wire.moving ? { moving: wire.moving } : {})
            })
            // The drop may have LANDED somewhere other than where it was
            // aimed: the nearest port under the finger can be incompatible,
            // and the snap quietly walks to the nearest compatible one (a
            // wire aimed at Size landed on Roughness in the 08-21 audit,
            // without a word). The wire is still made — often it is what was
            // wanted — but the redirect is said out loud.
            const point = clientPointToGraphPoint(event.clientX, event.clientY)
            const radius = (PORT_DROP_RADIUS_PX * (touch ? 2 : 1)) / viewportRef.current.zoom
            let aimed = null
            let aimedDistance = radius
            for (const node of nodes) {
                if (node.id === wire.fromNodeId) continue
                for (const port of getNodeInputs(node, portScopeNodes)) {
                    const center = inputPortCenter(node, port.id, portScopeNodes)
                    const distance = Math.hypot(center.x - point.x, center.y - point.y)
                    if (distance > aimedDistance) continue
                    aimedDistance = distance
                    aimed = { node, port }
                }
            }
            if (aimed && (aimed.node.id !== target.toNodeId || aimed.port.id !== target.toPort)
                && !canWire(wire.fromPortType, aimed.port.type)) {
                const landedNode = nodeById.get(target.toNodeId)
                const landedPort = landedNode
                    ? getNodeInputs(landedNode, portScopeNodes).find((p) => p.id === target.toPort)
                    : null
                setWireNotice({
                    x: event.clientX,
                    y: event.clientY,
                    text: `${aimed.port.label} can’t take ${getPortType(wire.fromPortType).label} — wired to ${landedPort?.label || target.toPort} instead`
                })
                clearTimeout(wireNoticeTimer.current)
                wireNoticeTimer.current = setTimeout(() => setWireNotice(null), 3200)
            }
        }
        const cancel = () => {
            pendingWireRef.current = null
            setPendingWire(null)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', cancel)
        return () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', cancel)
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDraggingWire, nodes, onCreateEdge, onDeleteEdge, onWireToEmpty])

    useEffect(() => {
        if (!isDraggingNode) return undefined
        // rAF-gated: raw pointermove can fire far more often than the display
        // refresh rate, so the held card is redrawn at most once per frame.
        // The card moves in LOCAL state only (`dragPos`); the document hears
        // about it once, on release (see `up`).
        let rafId = null
        let pendingPos = null
        const flush = () => {
            rafId = null
            if (!pendingPos) return
            dragPosRef.current = { id: draggingNodeId, x: pendingPos.nextX, y: pendingPos.nextY, mates: groupDragRef.current }
            pendingPos = null
            setDragPos(dragPosRef.current)
        }
        // The pointer and the pan clock live in refs: a pointer held still
        // at the edge must keep panning without any new pointer event.
        const drag = dragPanRef
        let panRaf = null
        // The part of the canvas a person can see: the element minus any docked
        // window or panel (contentInsets) and the selection sheet. The card is
        // kept inside it and the edge pan starts at ITS edge, never at the
        // window's, so a drag stops before it goes under a panel.
        const visibleInsets = () => ({
            left: Math.max(0, contentInsetsRef.current?.left || 0),
            right: Math.max(0, contentInsetsRef.current?.right || 0),
            top: Math.max(0, contentInsetsRef.current?.top || 0),
            bottom: Math.max(0, contentInsetsRef.current?.bottom || 0) + Math.max(0, bottomInsetRef.current || 0)
        })
        const visibleRect = () => {
            const rect = containerRef.current?.getBoundingClientRect?.()
            if (!rect) return rect
            const inset = visibleInsets()
            return { left: rect.left + inset.left, right: rect.right - inset.right, top: rect.top + inset.top, bottom: rect.bottom - inset.bottom }
        }
        // Where the card wants to be for the pointer as it is NOW and the
        // viewport as it is NOW, kept GRAB_PX inside the visible band.
        const commitWanted = () => {
            const point = clientPointToGraphPoint(drag.current.x, drag.current.y)
            const rect = containerRef.current?.getBoundingClientRect?.()
            const vp = viewportRef.current
            const wanted = dragClamp(
                { x: point.x - dragOffsetRef.current.x, y: point.y - dragOffsetRef.current.y },
                { rect, panX: vp.panX, panY: vp.panY, zoom: vp.zoom, inset: visibleInsets() }
            )
            pendingPos = { nextX: wanted.x, nextY: wanted.y }
        }
        // Edge auto-pan: while the pointer rests in the band at an edge of the
        // visible canvas (or past it) the canvas pans and the card follows.
        const panTick = (now) => {
            panRaf = null
            if (!drag.current.live) return
            const velocity = edgePanVelocity(drag.current, visibleRect())
            if (!velocity) { drag.current.last = 0; return }
            const dt = drag.current.last ? Math.min(now - drag.current.last, 50) : 16
            drag.current.last = now
            const vp = viewportRef.current
            applyViewport(vp.panX + velocity.vx * dt / 1000, vp.panY + velocity.vy * dt / 1000, vp.zoom)
            commitWanted()
            flush()
            panRaf = requestAnimationFrame(panTick)
        }
        const armPan = () => {
            if (panRaf === null && edgePanVelocity(drag.current, visibleRect())) {
                panRaf = requestAnimationFrame(panTick)
            }
        }
        const move = (event) => {
            if (pinchRef.current) return
            if (!nodePropById.has(draggingNodeId)) return
            drag.current.x = event.clientX
            drag.current.y = event.clientY
            drag.current.live = true
            commitWanted()
            if (rafId === null) rafId = requestAnimationFrame(flush)
            armPan()
        }
        if (drag.current.live) armPan()
        const up = () => {
            if (panRaf !== null) { cancelAnimationFrame(panRaf); panRaf = null }
            if (rafId !== null) { cancelAnimationFrame(rafId); flush() }
            drag.current.live = false
            drag.current.last = 0
            // The one op of the drag: only when the card really moved, and
            // never one identical to where it already is.
            const final = dragPosRef.current
            const start = nodePropById.get(draggingNodeId)
            dragPosRef.current = null
            if (final && start && (final.x !== start.graphX || final.y !== start.graphY)) {
                const mates = groupDragRef.current
                const wire = mates || !onInsertNode ? null : wireUnder({ ...getCardBox(start, portScopeNodes), x: final.x, y: final.y }, wiresRef.current)
                groupMovedRef.current = Boolean(mates)
                if (mates && onMoveNodes) onMoveNodes([{ id: draggingNodeId, x: final.x, y: final.y }, ...[...mates].map(([id, m]) => ({ id, x: final.x + m.dx, y: final.y + m.dy }))])
                else if (!(wire && onInsertNode(wire.id, draggingNodeId, final.x, final.y))) onMoveNode?.(draggingNodeId, final.x, final.y)
            }
            groupDragRef.current = null
            if (touchSelectRef.current === draggingNodeId) onSelectNodeRef.current?.(draggingNodeId)
            touchSelectRef.current = null
            setDragPos(null)
            setDraggingNodeId(null)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId)
            if (panRaf !== null) cancelAnimationFrame(panRaf)
            window.removeEventListener('pointercancel', up)
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
        }
    }, [isDraggingNode, draggingNodeId, nodePropById, onMoveNode, onMoveNodes, onInsertNode, portScopeNodes])

    // Resizing from the square handle in a card's bottom-right corner. The
    // pointer's travel is measured on screen and divided by the zoom, so the
    // corner stays under the pointer at every zoom. The card changes in local
    // state while held; the document hears once, on release.
    useEffect(() => {
        if (!resizing) return undefined
        let rafId = null
        let pending = null
        const flush = () => {
            rafId = null
            if (pending) { setResizePos(pending); pending = null }
        }
        const move = (event) => {
            const start = resizeStartRef.current
            if (!start) return
            const node = nodePropById.get(resizing)
            if (!node) return
            const zoomNow = viewportRef.current.zoom
            pending = {
                id: resizing,
                w: Math.round(Math.max(MIN_CARD_WIDTH, start.w + (event.clientX - start.x) / zoomNow)),
                h: Math.round(Math.max(cardMinHeight(node, portScopeNodes), start.h + (event.clientY - start.y) / zoomNow))
            }
            resizeStartRef.current.last = pending
            if (rafId === null) rafId = requestAnimationFrame(flush)
        }
        const up = () => {
            if (rafId !== null) cancelAnimationFrame(rafId)
            const start = resizeStartRef.current
            const final = start?.last
            resizeStartRef.current = null
            if (final && (final.w !== start.w || final.h !== start.h)) onResizeNode?.(resizing, { w: final.w, h: final.h })
            setResizePos(null)
            setResizing(null)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId)
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resizing, nodePropById, onResizeNode])

    useEffect(() => {
        if (!isPanning) return undefined
        const move = (event) => {
            if (pinchRef.current) return
            setIsPanMoving(true)
            const dx = event.clientX - panStartRef.current.x
            const dy = event.clientY - panStartRef.current.y
            panStartRef.current.moved = Math.max(panStartRef.current.moved || 0, Math.hypot(dx, dy))
            const nx = panStartRef.current.panX + dx
            const ny = panStartRef.current.panY + dy
            viewportRef.current.panX = nx
            viewportRef.current.panY = ny
            if (followViewportLive) {
                setPanX(nx)
                setPanY(ny)
            } else {
                // Nothing outside the canvas follows the pan, so the move goes
                // straight to the stage's transform: no React render of every
                // card (and of the whole editor, through onViewportChange) per
                // pointer move. The state catches up once, on release.
                const stage = stageRef.current
                if (stage) stage.style.transform = `translate(${nx}px,${ny}px) scale(${viewportRef.current.zoom})`
            }
        }
        const up = () => {
            setPanX(viewportRef.current.panX)
            setPanY(viewportRef.current.panY)
            setIsPanning(false)
            setIsPanMoving(false)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        return () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
        }
    }, [isPanning])

    useEffect(() => {
        if (!draggingBrickId) return undefined
        const move = (event) => {
            const start = brickDragStartRef.current
            if (!start) return
            const dist = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY)
            if (dist > 4) brickDragMovedRef.current = true
            const point = clientPointToGraphPoint(event.clientX, event.clientY)
            const x = Math.round(point.x - start.offsetX)
            const y = Math.round(point.y - start.offsetY)
            start.last = { x, y }
            setBrickDragPos({ id: draggingBrickId, x, y })
        }
        const up = () => {
            const start = brickDragStartRef.current
            const finalPos = start?.last
            const moved = brickDragMovedRef.current
            brickDragStartRef.current = null
            setDraggingBrickId(null)
            setBrickDragPos(null)
            if (moved && finalPos) onMoveBrick?.(draggingBrickId, finalPos.x, finalPos.y)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draggingBrickId, onMoveBrick])

    useEffect(() => {
        if (!pendingBrickWire) return undefined
        const move = (event) => {
            const pt = clientPointToGraphPoint(event.clientX, event.clientY)
            setPendingBrickWire((prev) => (prev ? { ...prev, cursorX: pt.x, cursorY: pt.y } : null))
        }
        const up = (event) => {
            const fromId = pendingBrickWire.fromBrickId
            const hit = typeof document !== 'undefined'
                ? document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-brick-card-id]')
                : null
            const toId = hit?.getAttribute?.('data-brick-card-id')
            setPendingBrickWire(null)
            if (toId && toId !== fromId) onConnectBrick?.(fromId, toId)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        return () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingBrickWire?.fromBrickId, onConnectBrick])

    const brickPortY = (card) => {
        const titleLines = (card?.label || '').length > 26 ? 2 : 1
        const headerH = titleLines > 1 ? 46 : 34
        return headerH + 12
    }

    const computedBrickWires = useMemo(() => {
        if (!brickWires.length || !brickById.size) return []
        const out = []
        for (const wire of brickWires) {
            const fromCard = brickById.get(wire.fromId)
            const toCard = brickById.get(wire.toId)
            if (!fromCard || !toCard) continue
            const fromW = fromCard.width || CARD_WIDTH
            const from = { x: fromCard.graphX + fromW, y: fromCard.graphY + brickPortY(fromCard) }
            const to = { x: toCard.graphX, y: toCard.graphY + brickPortY(toCard) }
            out.push({
                id: wire.id,
                from,
                to,
                label: wire.label || '',
                live: Boolean(wire.live),
                color: fromCard.familyColor || '#5ce1e6'
            })
        }
        return out
    }, [brickWires, brickById])

    const pendingBrickFromPos = useMemo(() => {
        if (!pendingBrickWire) return null
        const card = brickById.get(pendingBrickWire.fromBrickId)
        if (!card) return null
        return {
            x: card.graphX + (card.width || CARD_WIDTH),
            y: card.graphY + brickPortY(card)
        }
    }, [pendingBrickWire, brickById])

    const wires = useMemo(() => {
        const out = []
        for (const edge of edges) {
            const fromNode = nodeById.get(edge.fromNodeId)
            const toNode = nodeById.get(edge.toNodeId)
            if (!fromNode || !toNode) continue
            const from = outputPortCenter(fromNode, edge.fromPort, portScopeNodes)
            const to = inputPortCenter(toNode, edge.toPort, portScopeNodes)
            const fromPort = getNodeOutputs(fromNode, portScopeNodes).find((p) => p.id === edge.fromPort)
            const color = fromPort ? getPortType(fromPort.type).color : '#999'
            out.push({ id: edge.id, from, to, color, fromNode, fromPort })
        }
        return out
    }, [edges, nodeById, portScopeNodes])
    wiresRef.current = wires
    // the wire a held card would go into, lit while it is over it
    const heldNode = draggingNodeId && dragPos && !dragPos.mates && onInsertNode ? nodeById.get(draggingNodeId) : null
    const wireInto = heldNode && !edges.some((e) => e.fromNodeId === heldNode.id || e.toNodeId === heldNode.id) ? wireUnder(getCardBox(heldNode, portScopeNodes), wires) : null

    const pendingFromPos = pendingWire
        ? (pendingWire.back ? inputPortCenter(nodeById.get(pendingWire.fromNodeId) || {}, pendingWire.toPort, portScopeNodes) : outputPortCenter(nodeById.get(pendingWire.fromNodeId) || {}, pendingWire.fromPort, portScopeNodes))
        : null

    const handleSectionDoubleClick = (event) => {
        if (!onDoubleClick) return
        // Chrome that sits ON the surface still bubbles its clicks to it, so
        // two quick taps on the zoom buttons — an entirely reasonable way to
        // zoom out on a phone, where there is no wheel — counted as a
        // double-click on the canvas and opened the create palette over the
        // graph. shouldStartPan already excludes these controls from panning;
        // node creation needs the same exclusion.
        if (event.target?.closest?.('.raw-graph-zoom-controls')) return
        // …and the port menu, or a double-tap on an item opens the create
        // palette over the graph behind it.
        if (event.target?.closest?.('.raw-graph-port-menu')) return
        // …and a thing's card or level brick: a double-tap on it is not a
        // request to place a node on top of it.
        if (event.target?.closest?.('.raw-graph-object-card')) return
        if (event.target?.closest?.('.raw-graph-brick-card')) return
        const graphPoint = clientPointToGraphPoint(event.clientX, event.clientY)
        // Keep the whole card inside the part of the canvas you can SEE.
        // Double-tapping near an edge used to put the new card half off-screen,
        // so the thing you just made was partly unreachable.
        const rect = containerRef.current?.getBoundingClientRect?.()
        const clamped = { x: graphPoint.x, y: graphPoint.y }
        if (rect?.width && rect?.height) {
            // The card is placed CENTRED on this point by the caller, so the
            // usable band is inset by half a card on each side.
            const halfCard = CARD_WIDTH / 2
            const topLeft = clientPointToGraphPoint(rect.left + GRAPH_FIT_PADDING_PX, rect.top + GRAPH_FIT_PADDING_PX)
            // On a coarse pointer the docked inspector is ABOUT to appear
            // (creating selects the new card), covering the lower band of the
            // canvas — reserve that band now or the card lands occluded (3 of
            // 3 creations on the phone audit: cube invisible, ports behind the
            // zoom bar, door behind the zoom bar).
            const coarsePointer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches
            const reservedBottom = Math.max(Math.max(0, bottomInset), coarsePointer ? rect.height * 0.45 : 0)
            const bottomRight = clientPointToGraphPoint(
                rect.right - GRAPH_FIT_PADDING_PX,
                rect.bottom - GRAPH_FIT_PADDING_PX - reservedBottom
            )
            const minX = topLeft.x + halfCard
            const maxX = bottomRight.x - halfCard
            const minY = topLeft.y + HEADER_HEIGHT
            const maxY = bottomRight.y - HEADER_HEIGHT
            if (maxX > minX) clamped.x = clamp(graphPoint.x, minX, maxX)
            if (maxY > minY) clamped.y = clamp(graphPoint.y, minY, maxY)
            // On a phone the usable band is narrower than a card, so every
            // placement clamps to nearly the same point and new cards land ON
            // TOP of the last one (3 of 3 on the 08-21 audit). Placement is a
            // suggestion, occupancy is a fact: walk down (then wrap right)
            // until the spot is not already the centre of someone's card.
            // The point is where the new card's MIDDLE will be (the editor
            // centres it — cardPlacement.js), so it is compared with each
            // card's middle, not its top-left corner.
            const occupied = (x, y) => nodes.some((other) =>
                Math.abs((other.graphX ?? 0) + CARD_WIDTH / 2 - x) < CARD_WIDTH * 0.6
                && Math.abs((other.graphY ?? 0) + cardHeight(other, portScopeNodes) / 2 - y) < HEADER_HEIGHT + PORT_ROW_HEIGHT * 2)
            let guard = 0
            while (occupied(clamped.x, clamped.y) && guard < 24) {
                guard += 1
                const stepped = clamped.y + HEADER_HEIGHT + PORT_ROW_HEIGHT * 3
                if (maxY > minY && stepped > maxY) {
                    clamped.y = minY
                    const shifted = clamped.x + CARD_WIDTH * 0.6
                    clamped.x = (maxX > minX && shifted > maxX) ? minX : shifted
                } else {
                    clamped.y = stepped
                }
            }
        }
        onDoubleClick({ clientX: event.clientX, clientY: event.clientY, graphX: clamped.x, graphY: clamped.y })
    }

    // Two taps on a phone must equal a double-click — the browser cannot be
    // trusted to synthesize dblclick from touch (dead on the 08-20 real-phone
    // test). The tracker also guards against Chromium firing BOTH paths.
    const doubleTap = useMemo(() => createTapTracker(), [])

    const canvasMenuItems = (clientX, clientY) => [
        onDoubleClick ? { id: 'add', label: 'Add a node here', kb: keyHint('add'), run: () => onDoubleClick({ clientX, clientY }) } : null,
        { sep: true },
        onPasteNodes ? { id: 'paste', label: 'Paste', kb: keyHint('paste'), run: () => { const p = clientPointToGraphPoint(clientX, clientY); onPasteNodes(null, p) } } : null,
        onMoveNodes ? { id: 'selectAll', label: 'Select all', kb: keyHint('selectAll'), run: () => pickMany(nodes.map((n) => n.id)) } : null,
        { id: 'fitAll', label: 'Fit everything', kb: keyHint('fitAll'), run: () => fitGraph({ everything: true }) },
        { id: 'frameSelected', label: 'Frame the selected node', kb: keyHint('frameSelected'), disabled: !selectedNodeId, run: () => frameSelection() },
        { id: 'zoom100', label: 'Zoom 100%', kb: keyHint('zoom100'), run: () => updateZoom(1) },
        onLeaveScope ? { id: 'leave', label: 'Leave this level', kb: keyHint('leave'), run: () => onLeaveScope() } : null,
        { sep: true },
        onShowKeys ? { id: 'keys', label: 'Keys and mouse', kb: keyHint('keys'), run: () => onShowKeys() } : null,
    ].filter(Boolean)

    const cardMenuItems = (node) => {
        return [
            // One word, one meaning for every kind (audit 2026-10-05 B2).
            onEnterNode ? { id: 'enter', label: 'Open', kb: keyHint('enter'), run: () => onEnterNode(node.id) } : null,
            onShowReading ? { id: 'reading', label: 'What it reads and gives', hint: 'middle-click', run: () => onShowReading(node.id) } : null,
            activeMarkerTypeIds.includes(node.typeId) && onSetActive ? { id: 'live', label: isNodeActive(node) ? 'Active here' : 'Make this the active one', disabled: isNodeActive(node), run: () => onSetActive(node) } : null,
            { sep: true },
            onRenameNode ? { id: 'rename', label: 'Rename', kb: keyHint('rename'), run: () => onRenameNode(node.id) } : null,
            onCopyNodes ? { id: 'copy', label: 'Copy', kb: keyHint('copy'), run: () => onCopyNodes([node.id]) } : null,
            onBypassNodes && canBypass(node) ? { id: 'bypass', label: node.values?.bypassed ? 'Bypass off' : 'Bypass', kb: keyHint('bypass'), run: () => onBypassNodes([node.id]) } : null,
            onDuplicateNode ? { id: 'duplicate', label: 'Duplicate', kb: keyHint('duplicate'), run: () => onDuplicateNode(node.id) } : null,
            { sep: true },
            onDeleteNode ? {
                id: 'delete', label: 'Delete', kb: 'Del', danger: true,
                run: () => requestDelete({ id: node.id, name: node.label, author: node.createdBy }, () => onDeleteNode(node.id))
            } : null,
        ].filter(Boolean)
    }

    const wireMenuItems = (edge, at) => {
        const from = nodeById.get(edge.fromNodeId)
        const to = nodeById.get(edge.toNodeId)
        return [
            from && onSelectNode ? { id: 'from', label: `Select where it comes from: ${from.label || 'node'}`, run: () => onSelectNode(from.id) } : null,
            to && onSelectNode ? { id: 'to', label: `Select where it goes: ${to.label || 'node'}`, run: () => onSelectNode(to.id) } : null,
            { sep: true },
            onWireToEmpty ? { id: 'insert', label: 'Add a node here', run: () => { const p = clientPointToGraphPoint(at.x, at.y); onWireToEmpty({ clientX: at.x, clientY: at.y, graphX: p.x, graphY: p.y, edgeId: edge.id }) } } : null,
            onDeleteEdge ? { id: 'remove', label: 'Remove wire', kb: 'Del', danger: true, run: () => onDeleteEdge(edge.id) } : null,
        ].filter(Boolean)
    }

    // What is under the pointer decides the menu. Typing, windows and ports
    // keep their own right-click (a port's menu stops the event itself).
    const openContextMenuAt = (target, clientX, clientY) => {
        if (isTypingTarget(target) || target?.closest?.('.raw-window') || target?.closest?.('.raw-graph-port-dot')) return false
        const cardEl = target?.closest?.('[data-card-id]')
        const wireEl = target?.closest?.('[data-wire-id]')
        if (cardEl) {
            const node = nodeById.get(cardEl.getAttribute('data-card-id'))
            if (!node) return false
            onSelectNode?.(node.id)
            setContextMenu({ x: clientX, y: clientY, title: node.label || getNodeType(node.typeId)?.label, items: cardMenuItems(node) })
            return true
        }
        if (wireEl) {
            const edge = edges.find((candidate) => candidate.id === wireEl.getAttribute('data-wire-id'))
            if (!edge) return false
            setArmedWire(null)
            setContextMenu({ x: clientX, y: clientY, title: 'Wire', items: wireMenuItems(edge, { x: clientX, y: clientY }) })
            return true
        }
        setContextMenu({ x: clientX, y: clientY, items: canvasMenuItems(clientX, clientY) })
        return true
    }
    const longPress = useLongPress(({ clientX, clientY, target }) => openContextMenuAt(target, clientX, clientY))

    const handleSectionKeyDown = (event) => {
        if ((event.key === '+' || event.key === '=') && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            updateZoom(zoom + GRAPH_ZOOM_STEP)
            return
        }
        if (event.key === '-' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            updateZoom(zoom - GRAPH_ZOOM_STEP)
            return
        }
        canvasKeys(event)
        if (event.defaultPrevented) return
        if (event.key !== 'Enter' || event.target !== event.currentTarget || !onDoubleClick) return
        const rect = event.currentTarget.getBoundingClientRect()
        onDoubleClick({
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2
        })
    }

    const canvasKeys = (event) => {
        // The canvas keys (input/keymap.js). Only here, on the canvas's own
        // handler, so they act while the canvas has focus (WCAG 2.1.4) — never
        // while typing, never inside a window, whose keys are its own.
        if (!isTypingTarget(event.target) && !event.target?.closest?.('.raw-window')) {
            const selected = selectedNodeId && nodeById.has(selectedNodeId) ? selectedNodeId : null
            const act = (fn) => { event.preventDefault(); fn() }
            const group = picked.size > 1 ? [...picked].filter((id) => nodeById.has(id)) : selected ? [selected] : []
            if (matchesKeyId(event, 'selectAll') && onMoveNodes) return act(() => pickMany(nodes.map((n) => n.id)))
            if (matchesKeyId(event, 'bypass') && group.length && onBypassNodes) return act(() => onBypassNodes(group))
            if (matchesKeyId(event, 'duplicate') && group.length > 1 && onDuplicateNodes) return act(() => setPicked(new Set(onDuplicateNodes(group))))
            if (matchesKeyId(event, 'fitAll')) return act(() => fitGraph({ everything: true }))
            if (matchesKeyId(event, 'frameSelected')) return act(() => (selected ? frameSelection() : fitGraph({ everything: true })))
            if (matchesKeyId(event, 'zoom100')) return act(() => updateZoom(1))
            if (matchesKeyId(event, 'enter') && selected && onEnterNode) return act(() => onEnterNode(selected))
            if (matchesKeyId(event, 'leave') && onLeaveScope) return act(() => onLeaveScope())
            if (matchesKeyId(event, 'rename') && selected && onRenameNode) return act(() => onRenameNode(selected))
            if (matchesKeyId(event, 'keys') && onShowKeys) return act(() => onShowKeys())
            // The way to place a card without a drag (WCAG 2.1.1, 2.5.7;
            // audit 2026-10-21 NR-05): 10 graph px a press, Shift ×5. The
            // card that has focus moves, else the selected one — selecting
            // sends focus to the settings column, and Escape hands it back
            // to the card with the selection cleared.
            const arrow = CARD_NUDGE[event.key]
            const focusedId = event.target?.closest?.('[data-card-id]')?.getAttribute('data-card-id')
            const moving = focusedId && nodeById.has(focusedId) ? focusedId : selected
            // An open context menu owns the arrows; ← and → reached the card behind it.
            if (arrow && group.length > 1 && onMoveNodes && !contextMenu && !event.metaKey && !event.ctrlKey && !event.altKey) {
                const by = event.shiftKey ? 50 : 10
                return act(() => onMoveNodes(group.map((id) => ({ id, x: (Number(nodeById.get(id).graphX) || 0) + arrow[0] * by, y: (Number(nodeById.get(id).graphY) || 0) + arrow[1] * by }))))
            }
            if (arrow && moving && onMoveNode && !contextMenu && !event.metaKey && !event.ctrlKey && !event.altKey) {
                const node = nodeById.get(moving)
                const by = event.shiftKey ? 50 : 10
                return act(() => onMoveNode(moving, (Number(node.graphX) || 0) + arrow[0] * by, (Number(node.graphY) || 0) + arrow[1] * by))
            }
        }
        return undefined
    }
    // Selecting a card moves the focus to the settings column, and a click on bare page leaves it nowhere: the
    // canvas keys still mean this canvas then. A field or button that has the focus keeps its own keys.
    const canvasKeysRef = useRef(null)
    canvasKeysRef.current = canvasKeys
    const groupRef = useRef(null)
    groupRef.current = () => {
        if (picked.size > 1) return [...picked].filter((id) => nodeById.has(id))
        return selectedNodeId && nodeById.has(selectedNodeId) ? [selectedNodeId] : []
    }
    const handsOn = Boolean(onMoveNode)
    useEffect(() => {
        if (!handsOn) return undefined
        const ours = (target) => target === window.document.body || Boolean(target?.matches?.('.raw-selection-scaffold')) || (Boolean(containerRef.current?.contains?.(target)) && !target.closest?.('.raw-window') && !isTypingTarget(target))
        const key = (event) => {
            if (event.defaultPrevented || containerRef.current?.contains?.(event.target) || !ours(event.target)) return
            canvasKeysRef.current(event)
        }
        const clip = (event) => {
            if (event.defaultPrevented || !ours(event.target) || String(window.getSelection?.() || '')) return
            if (event.type === 'paste') {
                const text = event.clipboardData?.getData('text/plain') || ''
                if (!onPasteNodes || !isNodeText(text)) return
                event.preventDefault()
                setPicked(new Set())
                const ids = onPasteNodes(text)
                if (ids?.length > 1) setPicked(new Set(ids))
                return
            }
            const ids = groupRef.current()
            if (!ids.length || !onCopyNodes) return
            event.preventDefault()
            event.clipboardData?.setData('text/plain', onCopyNodes(ids))
            if (event.type === 'cut') { (onDeleteNodes || ((all) => all.forEach((id) => onDeleteNode?.(id))))(ids); setPicked(new Set()) }
        }
        window.addEventListener('keydown', key)
        for (const type of ['copy', 'cut', 'paste']) window.addEventListener(type, clip)
        return () => {
            window.removeEventListener('keydown', key)
            for (const type of ['copy', 'cut', 'paste']) window.removeEventListener(type, clip)
        }
    }, [handsOn, onCopyNodes, onPasteNodes, onDeleteNodes, onDeleteNode])

    const handleNodeKeyDown = (event, nodeId) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        // Enter opens, the same as a double-click (audit 2026-10-05 B2);
        // Space selects. A card's main field is typed into by a click on
        // its text once the card is selected — never by Enter, which has
        // one meaning.
        if (event.key === 'Enter' && onEnterNode) {
            onEnterNode(nodeId)
            return
        }
        onSelectNode?.(nodeId)
    }

    return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the canvas: a named group that holds the cards and takes the canvas keys
        <div
            className="raw-graph-surface"
            ref={containerRef}
            // A group, not a button: a button's children are presentational,
            // so every card inside it vanished for a screen reader (audit
            // 2026-10-21 NR-02). Focusable for the canvas keys; Enter on it
            // still creates a node.
            role="group"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the canvas keys (H, F, 1, arrows) act only while it has focus (WCAG 2.1.4)
            tabIndex={0}
            aria-label="Node canvas"
            // Only where Enter does something: Studio's read-only preview
            // passes no onDoubleClick, and a key that does nothing is not announced.
            aria-keyshortcuts={onDoubleClick ? 'Enter' : undefined}
            style={{
                top: `${topInset}px`,
                // Published so on-canvas controls can sit clear of whatever is
                // covering the bottom of the canvas. Selecting a node used to
                // raise a sheet directly over the zoom controls — i.e. the act
                // of selecting something took the zoom away from you.
                '--raw-bottom-chrome': `${bottomInset}px`,
                cursor: (draggingNodeId || isPanMoving) ? 'grabbing' : undefined
            }}
            onDoubleClick={(event) => {
                if (doubleTap.justFired()) return
                handleSectionDoubleClick(event)
            }}
            onKeyDown={handleSectionKeyDown}
            onMouseDown={(event) => {
                // Remember where a middle press began: a click (no travel) on a
                // card asks for its reading; a drag is the pan, as before.
                if (event.button === 1) { middlePressRef.current = { x: event.clientX, y: event.clientY }; event.preventDefault() }
                // Back/Forward (buttons 3/4) must not navigate the browser away.
                if (event.button === 3 || event.button === 4) event.preventDefault()
            }}
            onMouseUp={(event) => {
                if (event.button === 3) {
                    // Mouse Back = leave one level (input/keymap.js 'leave').
                    event.preventDefault()
                    onLeaveScope?.()
                    return
                }
                if (event.button === 4) event.preventDefault()
                if (event.button !== 1 || !middlePressRef.current) return
                const start = middlePressRef.current
                middlePressRef.current = null
                if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return
                const card = event.target?.closest?.('[data-card-id]')
                if (card && onShowReading) {
                    event.preventDefault()
                    onShowReading(card.getAttribute('data-card-id'))
                }
            }}
            onContextMenu={(event) => {
                if (openContextMenuAt(event.target, event.clientX, event.clientY)) event.preventDefault()
            }}
            onPointerMove={(event) => longPress.onPointerMove?.(event)}
            onClickCapture={(event) => longPress.onClickCapture?.(event)}
            onPointerDown={(event) => {
                if (!event.target?.closest?.('.raw-graph-port-dot')) longPress.onPointerDown?.(event)
                // Anywhere but the Remove button lets go of a marked wire.
                if (armedWire && !event.target?.closest?.('.raw-wire-remove')) setArmedWire(null)
                // a field left open elsewhere is done when the canvas is pressed, and the canvas keys work after it
                if (isTypingTarget(window.document.activeElement) && !containerRef.current?.contains?.(window.document.activeElement)) window.document.activeElement.blur()
                doubleTap.down(event)
                handleSurfacePointerDown(event)
            }}
            onPointerUp={(event) => {
                longPress.onPointerUp?.(event)
                if (doubleTap.up(event)) handleSectionDoubleClick(event)
            }}
            onPointerCancel={(event) => {
                longPress.onPointerCancel?.(event)
                doubleTap.cancel(event)
            }}
        >
            <ContextMenu
                open={Boolean(contextMenu)}
                x={contextMenu?.x || 0}
                y={contextMenu?.y || 0}
                title={contextMenu?.title}
                items={contextMenu?.items || []}
                onClose={() => setContextMenu(null)}
            />
            {box ? <div className="raw-graph-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} /> : null}
            {armedWire && onWireToEmpty && edges.some((edge) => edge.id === armedWire.id) ? (
                <button
                    type="button"
                    className="raw-wire-remove raw-wire-insert"
                    style={{ left: `${armedWire.x}px`, top: `${armedWire.y}px` }}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                        event.stopPropagation()
                        const p = clientPointToGraphPoint(armedWire.x, armedWire.y)
                        onWireToEmpty({ clientX: armedWire.x, clientY: armedWire.y, graphX: p.x, graphY: p.y, edgeId: armedWire.id })
                        setArmedWire(null)
                    }}
                >
                    Add a node here
                </button>
            ) : null}
            {armedWire && edges.some((edge) => edge.id === armedWire.id) ? (
                <button
                    type="button"
                    className="raw-wire-remove"
                    style={{ left: `${armedWire.x}px`, top: `${armedWire.y}px` }}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                        event.stopPropagation()
                        onDeleteEdge?.(armedWire.id)
                        setArmedWire(null)
                    }}
                >
                    Remove wire
                </button>
            ) : null}
            {wireNotice ? (
                <div className="raw-wire-notice" style={{ left: `${wireNotice.x}px`, top: `${wireNotice.y}px` }} role="status">
                    {wireNotice.text}
                </div>
            ) : null}
            <div className={`raw-graph-zoom-controls${chromeless ? ' is-chromeless' : ''}`}>
                <button type="button" className="raw-zoom-cell raw-zoom-step" aria-label="Zoom out" onClick={() => updateZoom(zoom - GRAPH_ZOOM_STEP)}>−</button>
                <button type="button" className="raw-zoom-cell raw-graph-zoom-value" aria-label="Reset zoom to 100%" title="Reset to 100%" onClick={() => updateZoom(1)}>{Math.round(zoom * 100)}%</button>
                <button type="button" className="raw-zoom-cell raw-zoom-step" aria-label="Zoom in" onClick={() => updateZoom(zoom + GRAPH_ZOOM_STEP)}>+</button>
                {/* The button is a request to see EVERYTHING, so it fits all
                    the cards at whatever zoom that takes (Figma's Shift+1 and
                    TouchDesigner's Home do the same). The legible floor stays
                    for the fits nobody asked for — opening, resizing. The
                    selection is framed by the F key (the ◎ button went: one
                    strip, [−] [100%] [+] [Fit], audit §3.8). */}
                <button type="button" className="raw-zoom-cell raw-zoom-fit" aria-label="Fit graph" title="Fit the whole graph (H)" onClick={() => fitGraph({ everything: true })}>Fit</button>
                {zoomStripExtra}
            </div>
            {cardsInView.length === 0 ? (
                // A blank workspace opens in ZEN, where there is NO topbar — so
                // the ⋯ menu, and everything in it, does not exist for the
                // person most likely to need it. The one offer that matters has
                // to live here, on the canvas they are actually looking at.
                <div className="raw-empty-state">
                    <p>{emptyHint}</p>
                    <div className="raw-empty-state-actions">
                        {/* First, because inside a node that has no inside it is
                            the answer to the question the person is standing in
                            front of; the offer to build something is the answer
                            to a different one. Both optional: Studio wraps this
                            component read-only and passes no handlers. */}
                        {onExplainScope ? (
                            <button type="button" onClick={onExplainScope}>What it&apos;s made of</button>
                        ) : null}
                        {onMakeScene ? (
                            <button type="button" onClick={onMakeScene}>Build an example</button>
                        ) : null}
                    </div>
                </div>
            ) : null}
            <div
                className="raw-graph-stage"
                ref={stageRef}
                style={{ '--raw-zoom': zoom, transform: `translate(${viewportRef.current.panX}px,${viewportRef.current.panY}px) scale(${zoom})`, transformOrigin: '0 0' }}
            >
                    <svg
                        // 1×1, not 100%: the stage collapses to zero height (all
                        // children are absolute) and Chromium paints NOTHING inside
                        // a zero-area svg — overflow:visible only works with area.
                        style={{ position: 'absolute', top: 0, left: 0, width: '1px', height: '1px', pointerEvents: 'none', overflow: 'visible' }}
                    >
                        {wires.map((wire) => {
                            const isHovered = hoveredWireId === wire.id || armedWire?.id === wire.id
                            const path = buildWirePath(wire.from, wire.to)
                            return (
                                <g key={wire.id}>
                                    {/* Invisible fat stroke carries the hit test. The visible
                                        wire is 2px, which a finger cannot land on and which
                                        made deletion — the only way to remove an edge —
                                        desktop-only. */}
                                    <path
                                        data-wire-id={wire.id}
                                        d={path}
                                        stroke="transparent"
                                        strokeWidth={24}
                                        fill="none"
                                        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                                        onPointerEnter={() => setHoveredWireId(wire.id)}
                                        onPointerLeave={() => setHoveredWireId(null)}
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            if (!onDeleteEdge) return
                                            setArmedWire({ id: wire.id, x: e.clientX, y: e.clientY })
                                        }}
                                    />
                                    <path
                                        d={path}
                                        stroke={isHovered ? '#ff5555' : wire.color}
                                        strokeWidth={isHovered || wireInto?.id === wire.id ? 4 : 2}
                                        fill="none"
                                        opacity={0.85}
                                        style={{ pointerEvents: 'none' }}
                                    />
                                    {isHovered && wire.fromPort && !pendingWire ? <WireValue x={(wire.from.x + wire.to.x) / 2} y={(wire.from.y + wire.to.y) / 2 - 10} node={wire.fromNode} port={wire.fromPort} read={readJoint} /> : null}
                                </g>
                            )
                        })}
                        {(groupLinks || []).map((link) => {
                            const a = nodeById.get(link.fromId)
                            const b = nodeById.get(link.toId)
                            if (!a || !b) return null
                            const from = { x: a.graphX + cardWidth(a), y: a.graphY + HEADER_HEIGHT / 2 }
                            const to = { x: b.graphX, y: b.graphY + HEADER_HEIGHT / 2 }
                            const path = buildWirePath(from, to)
                            const midX = (from.x + to.x) / 2
                            const midY = (from.y + to.y) / 2
                            return (
                                <g key={link.id} data-group-link={link.id} data-wire-count={link.count}>
                                    <path d={path} stroke="#9fb4c8" strokeWidth={2} strokeDasharray="7 5" fill="none" opacity={0.8} />
                                    <text x={midX} y={midY - 6} fill="#c9d6e2" fontSize={Math.min(36, 13 / Math.max(zoom, 0.3))} textAnchor="middle" fontFamily="var(--di-mono, monospace)">
                                        {`${link.count} ${link.count === 1 ? 'wire' : 'wires'} inside`}
                                    </text>
                                </g>
                            )
                        })}
                        {computedBrickWires.map((wire) => {
                            const isSelectedWire = selectedBrickWireId === wire.id
                            const isHovered = hoveredBrickWireId === wire.id
                            const path = buildWirePath(wire.from, wire.to)
                            const midX = (wire.from.x + wire.to.x) / 2
                            const midY = (wire.from.y + wire.to.y) / 2
                            const strokeColor = isSelectedWire ? '#5ce1e6' : (isHovered ? '#e6f6ff' : wire.color)
                            return (
                                <g key={wire.id}>
                                    <path
                                        data-brick-wire-id={wire.id}
                                        d={path}
                                        stroke="transparent"
                                        strokeWidth={24}
                                        fill="none"
                                        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                                        onPointerEnter={() => setHoveredBrickWireId(wire.id)}
                                        onPointerLeave={() => setHoveredBrickWireId(null)}
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            if (onSelectBrickWire) onSelectBrickWire(wire.id)
                                            else onDeleteBrickWire?.(wire.id)
                                        }}
                                    >
                                        <title>{`${wire.label ? `${wire.label} — ` : ''}Click to select wire`}</title>
                                    </path>
                                    <path
                                        d={path}
                                        stroke={strokeColor}
                                        strokeWidth={isSelectedWire || isHovered ? 2.5 : 1.75}
                                        fill="none"
                                        opacity={isSelectedWire || isHovered ? 0.96 : 0.68}
                                        style={{ pointerEvents: 'none' }}
                                    />
                                    {wire.live ? (
                                        <path
                                            d={path}
                                            className="raw-brick-wire-live"
                                            stroke={strokeColor}
                                            strokeWidth={2.2}
                                            fill="none"
                                            style={{ pointerEvents: 'none' }}
                                        />
                                    ) : null}
                                    {wire.label && tier === 'full' ? (
                                        <g transform={`translate(${midX}, ${midY})`} style={{ pointerEvents: 'none' }}>
                                            <rect
                                                x={-(wire.label.length * 3.3 + 7)}
                                                y={-9}
                                                width={wire.label.length * 6.6 + 14}
                                                height={18}
                                                rx={0}
                                                fill="#080a0d"
                                                fillOpacity={0.94}
                                                stroke={strokeColor}
                                                strokeOpacity={isSelectedWire ? 0.85 : 0.35}
                                                strokeWidth={1}
                                            />
                                            <text
                                                x={0}
                                                y={3.5}
                                                textAnchor="middle"
                                                fill={isSelectedWire ? '#5ce1e6' : '#a9b6c2'}
                                                fontSize={10}
                                                fontFamily="var(--di-mono, monospace)"
                                            >{wire.label}</text>
                                        </g>
                                    ) : null}
                                </g>
                            )
                        })}
                        {pendingBrickWire && pendingBrickFromPos ? (
                            <path
                                d={buildWirePath(pendingBrickFromPos, { x: pendingBrickWire.cursorX, y: pendingBrickWire.cursorY })}
                                stroke={pendingBrickWire.color || '#5ce1e6'}
                                strokeWidth={2.2}
                                strokeDasharray="5 4"
                                fill="none"
                            />
                        ) : null}
                        {pendingWire && pendingFromPos ? (
                            <path
                                d={buildWirePath(pendingFromPos, { x: pendingWire.cursorX, y: pendingWire.cursorY })}
                                stroke={getPortType(pendingWire.back ? pendingWire.toPortType : pendingWire.fromPortType).color}
                                strokeWidth={2}
                                strokeDasharray="4 4"
                                fill="none"
                            />
                        ) : null}
                    </svg>
                    {paintOrder(nodes).map((node) => frozenCardOr(node, () => {
                        const inputs = getNodeInputs(node, portScopeNodes)
                        const outputs = getNodeOutputs(node, portScopeNodes)
                        const childCount = childCounts?.get(node.id) || 0
                        // `h` and the card's left/top/width come from the same
                        // geometry the wires use, at EVERY tier. The tier below
                        // only decides what is drawn inside this box.
                        const isEditing = editingId === node.id && Boolean(getCardMainField(node.typeId))
                        const mainField = isEditing ? getCardMainField(node.typeId) : null
                        const mainText = mainField ? String(node.values?.[mainField.key] ?? '') : ''
                        const baseH = cardHeight(node, portScopeNodes)
                        // The card grows to fit what is typed, but only into free
                        // space: never past the next card below it in its column.
                        let editBoxHeight = 0
                        let editGrow = 0
                        if (isEditing) {
                            editBoxHeight = editRowsFor(mainText) * CARD_CONTENT_LINE_HEIGHT + 12
                            const have = cardContentHeight(node)
                            const bottom = (node.graphY ?? 0) + baseH
                            const below = nodes
                                .filter((other) => other.id !== node.id
                                    && Math.abs((other.graphX ?? 0) - (node.graphX ?? 0)) < cardWidth(node)
                                    && (other.graphY ?? 0) >= bottom - 1)
                                .reduce((min, other) => Math.min(min, other.graphY ?? Infinity), Infinity)
                            const room = Number.isFinite(below) ? Math.max(0, below - bottom - 8) : Infinity
                            editGrow = Math.min(Math.max(0, editBoxHeight - have), room)
                            editBoxHeight = have + editGrow
                        }
                        const h = baseH + editGrow
                        const nearTitle = farTitleLayout(zoom, h)
                        const isSelected = node.id === selectedNodeId || picked.has(node.id)
                        const typeDef = getNodeType(node.typeId)
                        const showPorts = tier === 'full' || tier === 'summary'
                        const showPortLabels = tier === 'full'
                        // What the body shows at this tier (owner N10089: never an empty box).
                        const cardLines = getNodeCardLines(node)
                        const rowsWanted = !isEditing && Boolean(cardLines) && (tier === 'full' || tier === 'summary'
                            || cardWidth(node) * zoom >= SUMMARY_MIN_SCREEN_WIDTH)
                        // Under LOD_SUMMARY the ports and the picture are not drawn: the rows
                        // start right under the title (a far title reaches below the header).
                        const summaryBelow = cardPortRows(node, portScopeNodes) * PORT_ROW_HEIGHT
                            + (hasCardPicture(node) ? TOP_PICTURE_HEIGHT + 4 : 0)
                        const summaryTop = tier === 'summary' ? summaryBelow : nearTitle.overflow
                        const summaryRoom = cardHeight(node, portScopeNodes) - cardMinHeight(node, portScopeNodes) + summaryBelow - summaryTop
                        const summaryContent = rowsWanted && tier !== 'full' ? getNodeCardLines(node, { unlimited: true }) : null
                        // too little room for even one row, and the body would be empty
                        const rowsShown = tier === 'full'
                            ? rowsWanted
                            : Boolean(summaryContent && summaryPreviewLayout(summaryContent, LEGIBLE_SCREEN_PX / (CARD_BODY_FONT_PX * zoom), summaryRoom)?.lines?.length)
                        const portlessSummary = showPorts && !inputs.length && !outputs.length && Boolean(getNodeCardSummary(node)) && !cardLines
                        // a picture or a live preview stays on the card down to the block tier
                        const pictureKind = hasCardPicture(node)
                        const pictureTop = Math.max(inputs.length, outputs.length, 1) * PORT_ROW_HEIGHT + 4
                        // a Colour card's band (CardFace) is its body: no name drawn over it
                        const swatchFace = cardFaceKind(node.typeId) === 'swatch' && tier !== 'block'
                        const bodyEmpty = !isEditing && !rowsShown && !portlessSummary && !swatchFace
                        // the name fills the band above the picture when zoomed out; at full
                        // zoom the header title and port labels stay legible above the live picture
                        const bandTitle = bodyEmpty && pictureKind && tier !== 'block' && tier !== 'full'
                            ? fillTitleLayout(zoom, HEADER_HEIGHT + pictureTop - 4, getNodeCardTitle(node), cardWidth(node))
                            : null
                        const hasPicture = pictureKind && tier !== 'block' && (tier === 'full' || !bodyEmpty || Boolean(bandTitle) || !fillTitleLayout(zoom, h, getNodeCardTitle(node), cardWidth(node)))
                        // At full zoom, cards with visible ports keep their clean header title
                        // and subtle family wash (is-swatch) instead of crashing a 36px fill
                        // title across port rows; zoomed-out tiers still use fillTitle / swatch.
                        const fullZoomPortCard = tier === 'full' && bodyEmpty && !hasPicture && (inputs.length > 0 || outputs.length > 0)
                        const fillTitle = bodyEmpty && !fullZoomPortCard
                            ? (hasPicture ? bandTitle : fillTitleLayout(zoom, h, getNodeCardTitle(node), cardWidth(node)))
                            : null
                        const farTitle = fillTitle && fillTitle.fontSize >= nearTitle.fontSize ? fillTitle : nearTitle
                        const titleStyled = tier !== 'full' || Boolean(farTitle.fill)
                        // nothing in the body and the name cannot fill it: the card shows
                        // its family's colour, like a far-off sticky note, never a black box
                        const swatch = fullZoomPortCard || (bodyEmpty && !hasPicture && !farTitle.fill)
                        return (
                            <div
                                key={node.id}
                                className={`raw-graph-node-card is-lod-${tier}${isSelected ? ' is-selected' : ''}${draggingNodeId === node.id ? ' is-held' : ''}${swatch ? ' is-swatch' : ''}${node.values?.bypassed ? ' is-bypassed' : ''}${isOnAirCard(node, onAirLookId) ? ' is-on-air' : ''}`}
                                data-card-id={node.id}
                                style={{
                                    position: 'absolute',
                                    left: node.graphX,
                                    top: node.graphY,
                                    width: cardWidth(node),
                                    height: h,
                                    cursor: draggingNodeId === node.id ? 'grabbing' : 'grab',
                                    // One hue per card, handed to the stylesheet, which
                                    // decides where it lands (edge, icon) and at what
                                    // strength. Omitted when the type has no family, so
                                    // every fallback in raw.css still applies.
                                    ...(getNodeFamily(node.typeId)?.color
                                        ? { '--card-family': getNodeFamily(node.typeId).color }
                                        : {})
                                }}
                                role="button"
                                tabIndex={0}
                                onClick={(event) => {
                                    // A click on the text of a card that was already
                                    // selected types into it, in the card (#769).
                                    const wasSelected = pressedSelectedRef.current === node.id
                                    const onContent = pressedContentRef.current || Boolean(event.target?.closest?.('.raw-graph-node-content'))
                                    pressedSelectedRef.current = null
                                    pressedContentRef.current = false
                                    // the click that ends a group drag, or picked this card, is not a new selection
                                    if (event.shiftKey || event.ctrlKey || event.metaKey || groupMovedRef.current) { groupMovedRef.current = false; return }
                                    if (picked.size) setPicked(new Set())
                                    if (wasSelected && onContent && startEditing(node.id)) return
                                    onSelectNode?.(node.id)
                                }}
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return
                                    pressedSelectedRef.current = isSelected ? node.id : null
                                    pressedContentRef.current = pressIsOnContent(event)
                                    // Grabbing a wire is now as forgiving as dropping one.
                                    // A press anywhere on the card that is near an output
                                    // port starts a wire; only the 10px dot did before, so
                                    // a fingertip that missed dragged the whole node
                                    // instead — silent and infuriating.
                                    if (showPorts) {
                                        const near = nearestOutputPort(node, event.clientX, event.clientY)
                                        if (near) {
                                            handleOutputPointerDown(event, node, near, { fromCard: true })
                                            return
                                        }
                                    }
                                    groupMovedRef.current = false
                                    if (onMoveNodes && (event.shiftKey || event.ctrlKey || event.metaKey)) { pickToggle(node.id); return }
                                    groupDragRef.current = picked.size > 1 && picked.has(node.id)
                                        ? new Map([...picked].filter((id) => id !== node.id && nodeById.has(id)).map((id) => [id, { dx: nodeById.get(id).graphX - node.graphX, dy: nodeById.get(id).graphY - node.graphY }]))
                                        : null
                                    const point = clientPointToGraphPoint(event.clientX, event.clientY)
                                    dragOffsetRef.current = {
                                        x: point.x - node.graphX,
                                        y: point.y - node.graphY
                                    }
                                    dragPanRef.current = { x: event.clientX, y: event.clientY, live: false, last: 0 }
                                    if (event.pointerType === 'touch') touchSelectRef.current = node.id
                                    else if (!groupDragRef.current) { if (picked.size) setPicked(new Set()); onSelectNode?.(node.id) }
                                    setIsPanning(false)
                                    setDraggingNodeId(node.id)
                                    event.currentTarget.setPointerCapture(event.pointerId)
                                }}
                                onKeyDown={(event) => handleNodeKeyDown(event, node.id)}
                                onDoubleClick={(event) => {
                                    event.stopPropagation()
                                    onEnterNode?.(node.id)
                                }}
                            >
                                {onResizeNode ? (
                                    <span
                                        className="raw-graph-node-resize"
                                        aria-hidden="true"
                                        title="Drag to resize. Double-click for the automatic size."
                                        onPointerDown={(event) => {
                                            if (event.button !== 0) return
                                            // The corner lies over the output joint of a short card: a wire first.
                                            const near = showPorts ? nearestOutputPort(node, event.clientX, event.clientY) : null
                                            if (near) { handleOutputPointerDown(event, node, near, { fromCard: true }); return }
                                            event.stopPropagation()
                                            event.preventDefault()
                                            resizeStartRef.current = { x: event.clientX, y: event.clientY, w: cardWidth(node), h: h, last: null }
                                            onSelectNode?.(node.id)
                                            setResizing(node.id)
                                        }}
                                        onDoubleClick={(event) => {
                                            event.stopPropagation()
                                            if (cardSizeOf(node)) onResizeNode(node.id, null)
                                        }}
                                    />
                                ) : null}
                                <header className="raw-graph-node-header">
                                    {activeMarkerTypeIds.includes(node.typeId) && (
                                        <button
                                            type="button"
                                            className={`raw-graph-node-active-toggle${isNodeActive(node) ? ' is-active' : ''}`}
                                            title={isNodeActive(node) ? 'Active here' : 'Make this the active one'}
                                            onPointerDown={(event) => event.stopPropagation()}
                                            onClick={(event) => { event.stopPropagation(); onSetActive(node) }}
                                        >
                                            ●
                                        </button>
                                    )}
                                    <span className="raw-graph-node-icon" />
                                    {/* Zoomed out (every tier but full) the title is counter-scaled
                                        to stay 11px on screen; far out it lies over the card's top
                                        (farTitleLayout), so no card is ever a blank box (N8821). */}
                                    <span
                                        className={`raw-graph-node-label${titleStyled && farTitle.far ? ' is-far' : ''}${farTitle.fill ? ' is-fill' : ''}`}
                                        style={!titleStyled ? undefined : farTitle.fill
                                            ? { fontSize: `${farTitle.fontSize}px`, lineHeight: FILL_TITLE_LINE, WebkitLineClamp: farTitle.lines }
                                            : farTitle.far
                                                ? { fontSize: `${farTitle.fontSize}px`, lineHeight: FAR_TITLE_LINE, ...(swatch && tier !== 'full' ? { visibility: 'hidden' } : {}) }
                                                : { fontSize: `${farTitle.fontSize}px`, ...(swatch && tier !== 'full' ? { visibility: 'hidden' } : {}) }}
                                    >{getNodeCardTitle(node)}</span>
                                    {onOpenInStudio && (node.typeId === 'geom.geo' || node.typeId === 'world.room') && tier !== 'block' ? (
                                        // The header's own small glyph button (the ● toggle's
                                        // class), so the card keeps its exact geometry.
                                        <button
                                            type="button"
                                            className="raw-graph-node-active-toggle"
                                            title={`Open ${node.label} in Studio`}
                                            aria-label={`Open ${node.label} in Studio`}
                                            onPointerDown={(event) => event.stopPropagation()}
                                            onDoubleClick={(event) => event.stopPropagation()}
                                            onClick={(event) => { event.stopPropagation(); onOpenInStudio(node.id) }}
                                        >
                                            ↗
                                        </button>
                                    ) : null}
                                    {tier === 'full' ? (
                                        // The family, not the category: a studio card used to
                                        // say "universe" here — the raw code taxonomy leaking
                                        // onto the canvas. One vocabulary with the palette.
                                        <span
                                            className="raw-graph-node-category"
                                            style={{ color: getNodeFamily(node.typeId)?.color || undefined }}
                                        >
                                            {getNodeFamily(node.typeId)?.label || typeDef?.category || ''}
                                        </span>
                                    ) : null}
                                    {/* One way in: double-click, Enter, or Open in the
                                        settings. There is no control on the card for it, so
                                        a container's card only says how much is inside, as
                                        plain meta text (audit 2026-10-05 section 3.4). */}
                                    {childCount > 0 && tier !== 'block' ? (
                                        <span
                                            className="raw-graph-node-child-count"
                                            title={`Holds ${childCount} node${childCount === 1 ? '' : 's'}`}
                                        >
                                            {`▸ ${childCount}`}
                                        </span>
                                    ) : null}
                                </header>
                                {/* This box keeps its exact height at every tier — it is
                                    part of the geometry the wires are drawn from. Only its
                                    contents change. See graphGeometry.test.js. */}
                                <div style={{ position: 'relative', height: h - HEADER_HEIGHT }}>
                                    {/* A card whose type declares no ports has a body of
                                        pure empty box — see getNodeCardSummary. One line, and
                                        only where there is genuinely nothing else to draw, so
                                        it can never collide with a port row. */}
                                    {showPorts && !inputs.length && !outputs.length && getNodeCardSummary(node) && !getNodeCardLines(node) ? (
                                        <span className="raw-graph-node-summary">{getNodeCardSummary(node)}</span>
                                    ) : null}
                                    {/* What the card holds — a List's rows under their
                                        groups, a Text's first lines. Below the ports and any
                                        picture, inside the height cardHeight already gave it. */}
                                    {/* Zoomed out (summary and header tiers) the rows stay, one
                                        line each at 11px on screen, while the card is wide enough
                                        on screen for a readable line (owner N8813). */}
                                    {tier !== 'full' && rowsShown ? (
                                        <CardSummaryLines
                                            content={summaryContent}
                                            room={summaryRoom}
                                            zoom={zoom}
                                            top={summaryTop}
                                        />
                                    ) : null}
                                    {showPorts && isEditing ? (
                                        <textarea
                                            className="raw-graph-node-edit"
                                            aria-label={`${mainField.label} of ${node.label}`}
                                            data-main-field={mainField.key}
                                            style={{
                                                top: cardPortRows(node, portScopeNodes) * PORT_ROW_HEIGHT
                                                    + (hasCardPicture(node) ? TOP_PICTURE_HEIGHT + 4 : 0),
                                                height: editBoxHeight || undefined
                                            }}
                                            value={mainText}
                                            ref={(el) => { if (el && window.document.activeElement !== el) el.focus({ preventScroll: true }) }}
                                            onFocus={(event) => {
                                                const end = event.target.value.length
                                                event.target.setSelectionRange(end, end)
                                            }}
                                            onChange={(event) => onEditMainValue(node.id, mainField.key, event.target.value)}
                                            onPointerDown={(event) => event.stopPropagation()}
                                            onDoubleClick={(event) => event.stopPropagation()}
                                            onClick={(event) => event.stopPropagation()}
                                            onBlur={() => setEditingId((current) => (current === node.id ? null : current))}
                                            onKeyDown={(event) => {
                                                event.stopPropagation()
                                                if (event.key === 'Escape') {
                                                    event.preventDefault()
                                                    stopEditing(node.id)
                                                }
                                            }}
                                        />
                                    ) : null}
                                    {isOnAirCard(node, onAirLookId) ? <span className="raw-card-on-air">ON AIR</span> : null}
                                    {node.typeId === 'light.desk' && onAirLine ? <span className="raw-card-on-air is-desk">{onAirLine}</span> : null}
                                    {tier === 'full' && !isEditing && getNodeCardLines(node) ? (
                                        <CardContentLines
                                            content={cardContentLayout(node)}
                                            top={cardPortRows(node, portScopeNodes) * PORT_ROW_HEIGHT
                                                + (hasCardPicture(node) ? TOP_PICTURE_HEIGHT + 4 : 0)}
                                        />
                                    ) : null}
                                    {hasPicture && isPictureType(node.typeId) ? (
                                        <TopThumbnail
                                            nodeId={pictureIdOf(node)}
                                            top={Math.max(inputs.length, outputs.length, 1) * PORT_ROW_HEIGHT + 4}
                                        />
                                    ) : null}
                                    {hasPicture && isPictureType(node.typeId) && cardEmptyHint(node, { edges, scopeNodes: portScopeNodes }) ? (
                                        <span
                                            className="raw-card-empty-hint"
                                            style={{ top: Math.max(inputs.length, outputs.length, 1) * PORT_ROW_HEIGHT + 4, width: TOP_PICTURE_WIDTH, height: TOP_PICTURE_HEIGHT }}
                                        >
                                            {cardEmptyHint(node, { edges, scopeNodes: portScopeNodes })}
                                        </span>
                                    ) : null}
                                    {/* The cube itself, on the Cube's card — the same slot and
                                        size as a picture operator's picture, below the ports, so
                                        no port or wire moves. Unmounted at the block tier,
                                        which is what keeps a zoomed-out desk free. */}
                                    {hasPicture && nodeFaceKind(node) === 'image' ? (
                                        <CardFace
                                            node={node}
                                            top={Math.max(inputs.length, outputs.length, 1) * PORT_ROW_HEIGHT + 4}
                                            width={cardWidth(node) - 16}
                                            // a Text card's picture keeps the picture slot: its text runs below
                                            height={node.typeId === 'view.text' ? TOP_PICTURE_HEIGHT : Math.max(TOP_PICTURE_HEIGHT, baseH - HEADER_HEIGHT - Math.max(inputs.length, outputs.length, 1) * PORT_ROW_HEIGHT - 12)}
                                            assetMap={assetMap}
                                            liveOutputs={liveOutputs}
                                        />
                                    ) : null}
                                    {swatchFace ? (
                                        <CardFace
                                            node={node}
                                            top={3}
                                            width={Math.max(24, cardWidth(node) - 16 - 72)}
                                            height={PORT_ROW_HEIGHT - 6}
                                            liveOutputs={liveOutputs}
                                        />
                                    ) : null}
                                    {hasPicture && LIVE_FACE_TYPES.has(node.typeId) ? (
                                        <LiveFace
                                            node={node}
                                            zoom={zoom}
                                            top={pictureTop}
                                            width={cardWidth(node) - 16}
                                            height={Math.max(TOP_PICTURE_HEIGHT, baseH - HEADER_HEIGHT - pictureTop - 8)}
                                        />
                                    ) : null}
                                    {hasPicture && hasCardPreview(node.typeId) && !nodeFaceKind(node) && !LIVE_FACE_TYPES.has(node.typeId) ? (
                                        <CardPreview
                                            node={node}
                                            nodes={portScopeNodes || nodes}
                                            edges={portScopeEdges || edges}
                                            top={Math.max(inputs.length, outputs.length, 1) * PORT_ROW_HEIGHT + 4}
                                            zoom={zoom}
                                            liveOutputs={liveOutputs}
                                            assetMap={assetMap}
                                        />
                                    ) : null}
                                    {tier === 'header' ? (
                                        // Too small for ports, but the wires still land here,
                                        // so mark where. Ticks sit at the exact port centres.
                                        [...inputs.map((port, idx) => ({ port, idx, side: 'in' })),
                                            ...outputs.map((port, idx) => ({ port, idx, side: 'out' }))]
                                            .map(({ port, idx, side }) => (
                                                <span
                                                    key={`tick-${side}-${port.id}`}
                                                    className={`raw-graph-port-tick raw-graph-port-tick--${side}`}
                                                    style={{
                                                        top: idx * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2 - 1,
                                                        background: getPortType(port.type).color
                                                    }}
                                                />
                                            ))
                                    ) : null}
                                    {showPorts ? inputs.map((port, idx) => (
                                        <div
                                            key={`in-${port.id}`}
                                            className="raw-graph-port-row raw-graph-port-row--in"
                                            style={{ top: idx * PORT_ROW_HEIGHT }}
                                        >
                                            <span
                                                // While a wire is being dragged, every input dot
                                                // says whether it can take it — before this, an
                                                // incompatible drop was pure silence and the only
                                                // feedback was nothing happening.
                                                className={`raw-graph-port-dot raw-graph-port-dot--in${pendingWire ? (!pendingWire.back && canWire(pendingWire.fromPortType, port.type) ? ' is-compatible' : ' is-incompatible') : ''}`}
                                                data-node-id={node.id}
                                                data-port-id={port.id}
                                                // A pointer handle inside the card, which is itself
                                                // the button: a focusable child of a button is a
                                                // nested control, and the row's label already names
                                                // the port. Hidden from the reader; wiring by
                                                // keyboard does not exist yet (audit 2026-10-21).
                                                aria-hidden="true"
                                                onPointerDown={(event) => { armLongPress(event, node, port, 'in'); handleInputPointerDown(event, node, port) }}
                                                onContextMenu={(event) => {
                                                    if (!onPromotePort) return
                                                    event.preventDefault()
                                                    event.stopPropagation()
                                                    openPortMenu({ node, port, dir: 'in', clientX: event.clientX, clientY: event.clientY })
                                                }}
                                                style={{ background: getPortType(port.type).color, left: -PORT_DOT_RADIUS }}
                                                title={`${port.label || port.id} (${port.type})${onPromotePort ? ' — hold to expose on the container' : ''}`}
                                            />
                                            {showPortLabels ? (
                                                <span className="raw-graph-port-label">{port.label || port.id}</span>
                                            ) : null}
                                            {showPortLabels ? <CardPort node={node} port={port} dir="in" wired={wiredInputs.has(`${node.id}:${port.id}`)} beside={Boolean(outputs[idx])} read={readJoint} onSet={onSetPort} /> : null}
                                        </div>
                                    )) : null}
                                    {showPorts ? outputs.map((port, idx) => (
                                        <div
                                            key={`out-${port.id}`}
                                            className="raw-graph-port-row raw-graph-port-row--out"
                                            style={{ top: idx * PORT_ROW_HEIGHT }}
                                        >
                                            {/* One value, one name: when the input on this row has the
                                                same name (a Text's Content in and out, a Scene's Title and
                                                Sky), the card says it once — "Content … Content" read as two
                                                parameters (owner, 2026-10-02). The dot stays; the hover
                                                title still names it. */}
                                            {showPortLabels ? <CardPort node={node} port={port} dir="out" beside={Boolean(inputs[idx])} read={readJoint} onSet={onSetPort} /> : null}
                                            {showPortLabels && (port.label || port.id) !== (inputs[idx]?.label || inputs[idx]?.id) ? (
                                                <span className="raw-graph-port-label">{port.label || port.id}</span>
                                            ) : null}
                                            <span
                                                className="raw-graph-port-dot raw-graph-port-dot--out"
                                                data-node-id={node.id}
                                                data-port-id={port.id}
                                                aria-hidden="true"
                                                onPointerDown={(event) => {
                                                    armLongPress(event, node, port, 'out')
                                                    handleOutputPointerDown(event, node, port)
                                                }}
                                                onContextMenu={(event) => {
                                                    if (!onPromotePort) return
                                                    event.preventDefault()
                                                    event.stopPropagation()
                                                    openPortMenu({ node, port, dir: 'out', clientX: event.clientX, clientY: event.clientY })
                                                }}
                                                style={{ background: getPortType(port.type).color, right: -PORT_DOT_RADIUS }}
                                                title={`${port.label || port.id} (${port.type})${onPromotePort ? ' — hold to expose on the container' : ''}`}
                                            />
                                        </div>
                                    )) : null}
                                </div>
                            </div>
                        )
                    }))}
                    {/* The things. Same stage, so they pan and zoom with the
                        nodes and read as being in the same place — they ARE
                        in the same project. The node card's own classes, so a
                        thing reads as living on this canvas rather than pasted
                        onto it; what tells the two apart is the hue and the
                        absence of ports, not a second visual language. */}
                    {objectCards.map((card) => {
                        const cardH = card.height || cardHeight(card, null)
                        const bodyShown = tier === 'full' || tier === 'summary'
                        const fill = !bodyShown ? fillTitleLayout(zoom, cardH - 4, card.label, CARD_WIDTH) : null
                        const t = fill || farTitleLayout(zoom, cardH)
                        const swatch = !bodyShown && !fill
                        return (
                        <div
                            key={card.id}
                            className={`raw-graph-node-card raw-graph-object-card is-lod-${tier}${card.entityId === selectedObjectId ? ' is-selected' : ''}${swatch ? ' is-swatch' : ''}`}
                            style={{
                                position: 'absolute',
                                left: card.graphX,
                                top: card.graphY,
                                width: CARD_WIDTH,
                                height: cardH,
                                cursor: onSelectObject ? 'pointer' : 'default',
                                ...(card.familyColor ? { '--card-family': card.familyColor } : {})
                            }}
                            role="button"
                            tabIndex={0}
                            aria-label={`${card.label}, a ${card.typeLabel} in the scene${card.holds ? `, holds ${card.holds}` : ''}`}
                            title={`${card.label} — an object in the scene`}
                            onClick={() => onSelectObject?.(card.entityId)}
                            onDoubleClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                                if (event.key !== 'Enter' && event.key !== ' ') return
                                event.preventDefault()
                                onSelectObject?.(card.entityId)
                            }}
                        >
                            <header className="raw-graph-node-header">
                                <span className="raw-graph-node-icon" />
                                <span
                                    className={`raw-graph-node-label${tier !== 'full' && t.far ? ' is-far' : ''}${t.fill ? ' is-fill' : ''}`}
                                    style={tier === 'full' ? undefined : t.fill
                                        ? { fontSize: `${t.fontSize}px`, lineHeight: FILL_TITLE_LINE, WebkitLineClamp: t.lines }
                                        : { fontSize: `${t.fontSize}px`, ...(t.far ? { lineHeight: FAR_TITLE_LINE } : {}), ...(swatch ? { visibility: 'hidden' } : {}) }}
                                >{card.label}</span>
                                {tier === 'full' ? (
                                    <span className="raw-graph-node-category" style={{ color: card.familyColor }}>object</span>
                                ) : null}
                            </header>
                            {bodyShown ? (
                                <div style={{ position: 'relative', height: cardH - HEADER_HEIGHT }}>
                                    <span className="raw-graph-node-summary">
                                        {card.holds ? `${card.typeLabel} · holds ${card.holds}` : card.typeLabel}
                                    </span>
                                    {/* What the thing looks like, in the node card's own
                                        picture slot, below its one line of words. */}
                                    {card.previewNode ? (
                                        <CardPreview node={card.previewNode} nodes={EMPTY_PREVIEW_NODES} edges={EMPTY_PREVIEW_EDGES} top={26} />
                                    ) : null}
                                </div>
                            ) : null}
                        </div>
                        )
                    })}
                    {renderedBrickCards.map((card) => {
                        const cardW = card.width || CARD_WIDTH
                        const cardH = card.height || cardHeight(card, null)
                        const isSelected = card.projectId === selectedBrickId || card.id === selectedBrickId
                        const isHeld = draggingBrickId === card.id
                        const isWireTarget = Boolean(pendingBrickWire && pendingBrickWire.fromBrickId !== card.id)
                        // Output lens, a card with no picture (nothing in it, a text page,
                        // an empty room, or one he hid): its name fills the card, as zoomed
                        // out, never the Names lens's inner body (owner N10409).
                        const outputNameOnly = brickLens === 'output' && (card.previewHidden || card.outputNone)
                        const showBrickBody = tier === 'full' && !outputNameOnly
                        const showBrickPorts = tier === 'full' || tier === 'summary'
                        const brickFill = !showBrickBody ? fillTitleLayout(zoom, cardH - 4, card.label, cardW) : null
                        const t = brickFill || farTitleLayout(zoom, cardH)
                        const swatch = !showBrickBody && !brickFill
                        // A card whose preview he hid draws as in the Names lens.
                        const isOutput = brickLens === 'output' && !card.previewHidden && !card.outputNone
                        // Output lens: a 16:9 picture on top, the name below in what is left.
                        const outputTitleRoom = cardH - Math.round(cardW * 9 / 16)
                        // Zoomed far out the name no longer fits below the picture:
                        // it then lies over the picture's foot instead of going away.
                        const outBelow = isOutput ? fillTitleLayout(zoom, outputTitleRoom, card.label, bandTitleW(cardW)) : null
                        const outT = outBelow || (isOutput ? fillTitleLayout(zoom, Math.round(cardH * 0.45), card.label, bandTitleW(cardW)) : null)
                        const outOver = isOutput && !outBelow && Boolean(outT)
                        // A no-picture card in Output: the port row on top, the name filling
                        // the rest below it (never over the port labels).
                        const nameCard = outputNameOnly
                        const nameRoom = cardH - (onConnectBrick ? BRICK_PORT_ROW_H : 0)
                        const nameT = nameCard ? (fillTitleLayout(zoom, nameRoom - NAME_BAND_PAD_TOP - Math.round(nameRoom * NAME_GLYPH_SPARE), card.label, bandTitleW(cardW)) || farTitleLayout(zoom, nameRoom)) : null
                        return (
                            <div
                                key={card.id}
                                data-brick-id={card.projectId}
                                data-brick-card-id={card.id}
                                className={`raw-graph-node-card raw-graph-brick-card is-lod-${tier}${isSelected ? ' is-selected' : ''}${isHeld ? ' is-held' : ''}${isWireTarget ? ' is-wire-target' : ''}${swatch && !isOutput && !nameCard ? ' is-swatch' : ''}${isOutput || nameCard ? ' is-output' : ''}${nameCard ? ' is-name-only' : ''}`}
                                style={{
                                    position: 'absolute',
                                    left: card.graphX,
                                    top: card.graphY,
                                    width: cardW,
                                    height: cardH,
                                    cursor: isHeld ? 'grabbing' : (onMoveBrick ? 'grab' : 'pointer'),
                                    ...(card.familyColor ? { '--card-family': card.familyColor } : {})
                                }}
                                role="button"
                                tabIndex={0}
                                aria-label={`${card.label} — ${card.summary}${card.updatedLabel ? `, updated ${card.updatedLabel}` : ''}`}
                                title={`${card.label} — drag to arrange, drag right port to wire, double-click to dive in`}
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return
                                    if (event.target?.closest?.('[data-brick-port]')) return
                                    if (!onMoveBrick) return
                                    event.stopPropagation()
                                    const point = clientPointToGraphPoint(event.clientX, event.clientY)
                                    brickDragMovedRef.current = false
                                    brickDragStartRef.current = {
                                        clientX: event.clientX,
                                        clientY: event.clientY,
                                        offsetX: point.x - card.graphX,
                                        offsetY: point.y - card.graphY,
                                        last: null
                                    }
                                    setIsPanning(false)
                                    setDraggingBrickId(card.id)
                                }}
                                onClick={(event) => {
                                    event.stopPropagation()
                                    if (brickDragMovedRef.current) {
                                        brickDragMovedRef.current = false
                                        return
                                    }
                                    onSelectBrick?.(card.projectId)
                                }}
                                onDoubleClick={(event) => {
                                    event.stopPropagation()
                                    onEnterBrick?.(card)
                                }}
                                onKeyDown={(event) => {
                                    if (event.target !== event.currentTarget) return
                                    if (event.key === 'Enter') {
                                        event.preventDefault()
                                        onEnterBrick?.(card)
                                    } else if (event.key === ' ') {
                                        event.preventDefault()
                                        onSelectBrick?.(card.projectId)
                                    }
                                }}
                            >
                                {isOutput || nameCard ? null : (<header className="raw-graph-node-header raw-brick-header">
                                    {card.isLive && showBrickBody ? (
                                        <span className="raw-brick-live-dot" title="Active" aria-hidden="true">●</span>
                                    ) : null}
                                    <span className="raw-graph-node-icon" />
                                    <span
                                        className={`raw-graph-node-label raw-brick-label${!showBrickBody && t.far ? ' is-far' : ''}${t.fill ? ' is-fill' : ''}`}
                                        style={showBrickBody ? undefined : t.fill
                                            ? { fontSize: `${t.fontSize}px`, lineHeight: FILL_TITLE_LINE, WebkitLineClamp: t.lines }
                                            : { fontSize: `${t.fontSize}px`, ...(t.far ? { lineHeight: FAR_TITLE_LINE } : {}), ...(swatch ? { visibility: 'hidden' } : {}) }}
                                    >{card.label}</span>
                                    {showBrickBody ? (
                                        <span className="raw-graph-node-category" style={{ color: card.familyColor }}>
                                            {card.isDoor ? '3D door' : card.category}
                                        </span>
                                    ) : null}
                                </header>)}
                                {isOutput ? <BrickOutputBody card={card} /> : null}
                                {(showBrickPorts || isOutput || nameCard) && onConnectBrick ? (
                                    <div className="raw-brick-port-row">
                                        <span
                                            className="raw-brick-port raw-brick-port--in"
                                            data-brick-port="in"
                                            title="Input port — drop a wire here"
                                            aria-hidden="true"
                                        />
                                        <span className="raw-brick-port-label">{card.inPortLabel || 'in'}</span>
                                        <span className="raw-brick-port-label raw-brick-port-label--out">{card.outPortLabel || 'out'}</span>
                                        <span
                                            className="raw-brick-port raw-brick-port--out"
                                            data-brick-port="out"
                                            title="Output port — drag to another brick to wire"
                                            aria-label={`Wire from ${card.label}`}
                                            onPointerDown={(event) => {
                                                if (event.button !== 0) return
                                                event.stopPropagation()
                                                event.preventDefault()
                                                const pt = clientPointToGraphPoint(event.clientX, event.clientY)
                                                setPendingBrickWire({
                                                    fromBrickId: card.id,
                                                    cursorX: pt.x,
                                                    cursorY: pt.y,
                                                    color: card.familyColor || '#5ce1e6'
                                                })
                                            }}
                                        />
                                    </div>
                                ) : null}
                                {isOutput ? (
                                    <div
                                        className={`raw-brick-output-title${outOver ? ' is-over' : ''}`}
                                        style={outOver ? undefined : { height: outputTitleRoom }}
                                    >
                                        {outT ? (
                                            <span
                                                className="raw-brick-output-name"
                                                style={{ fontSize: `${outT.fontSize}px`, lineHeight: FILL_TITLE_LINE }}
                                            >{card.label}</span>
                                        ) : null}
                                    </div>
                                ) : null}
                                {nameCard ? (
                                    <div className="raw-brick-output-title" style={{ height: nameRoom }}>
                                        <span
                                            className="raw-brick-output-name"
                                            style={{ fontSize: `${nameT.fontSize}px`, lineHeight: FILL_TITLE_LINE }}
                                        >{card.label}</span>
                                    </div>
                                ) : null}
                                {showBrickBody && !isOutput ? (
                                    <div className="raw-brick-body">
                                        {card.swatches?.length ? (
                                            <div className="raw-brick-swatches" aria-label={`Palette inside ${card.label}`}>
                                                {card.swatches.map((sw, idx) => (
                                                    <div key={`${card.id}-sw-${idx}`} className="raw-brick-swatch-col">
                                                        <span className="raw-brick-swatch-bar" style={{ background: sw.color }} />
                                                        <span className="raw-brick-swatch-label">{sw.label}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}
                                        {card.miniGraph?.nodes?.length ? (
                                            <div className="raw-brick-minimap" aria-label={`Inner graph of ${card.label}`}>
                                                <svg viewBox="0 0 244 54" width="100%" height="46" preserveAspectRatio="xMidYMid meet">
                                                    {(card.miniGraph.edges || []).map(([x1, y1, x2, y2], idx) => (
                                                        <path
                                                            key={idx}
                                                            d={`M ${x1} ${y1} C ${x1 + 10} ${y1}, ${x2 - 10} ${y2}, ${x2} ${y2}`}
                                                            stroke={card.familyColor || '#5ce1e6'}
                                                            strokeOpacity={0.5}
                                                            strokeWidth={1.2}
                                                            fill="none"
                                                        />
                                                    ))}
                                                    {card.miniGraph.nodes.map((n, idx) => (
                                                        <rect
                                                            key={idx}
                                                            x={n.x}
                                                            y={n.y}
                                                            width={n.w}
                                                            height={n.h}
                                                            fill="#0a0d11"
                                                            stroke={n.c || card.familyColor || '#5ce1e6'}
                                                            strokeOpacity={0.78}
                                                            strokeWidth={1.1}
                                                        />
                                                    ))}
                                                </svg>
                                            </div>
                                        ) : null}
                                        {card.sections?.length ? (
                                            <div className="raw-brick-sections">
                                                {card.sections.map((sec, idx) => (
                                                    <div key={`${card.id}-sec-${idx}`} className="raw-brick-section">
                                                        <div className="raw-brick-section-head">{sec.heading}</div>
                                                        <div className="raw-brick-section-text">{sec.text}</div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}
                                        <div className="raw-brick-meta">
                                            <span className="raw-brick-summary">{card.summary}</span>
                                            {card.updatedLabel ? (
                                                <span className="raw-brick-updated">{card.updatedLabel}</span>
                                            ) : null}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        )
                    })}
                </div>
                {/* Outside .raw-graph-stage on purpose: the stage carries the
                    pan/zoom transform, and position:fixed inside a transformed
                    ancestor resolves against that ancestor rather than the
                    viewport — the menu would shrink with the graph and land in
                    the wrong place. */}
                {portMenu ? (
                    <div
                        className="raw-graph-port-menu"
                        style={{ left: portMenu.clientX, top: portMenu.clientY }}
                        role="menu"
                    >
                        <p className="raw-graph-port-menu-title">
                            {portMenu.port.label || portMenu.port.id}
                        </p>
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                onPromotePort?.({ node: portMenu.node, port: portMenu.port, dir: portMenu.dir })
                                setPortMenu(null)
                            }}
                        >
                            Expose on the container
                        </button>
                        <button type="button" role="menuitem" onClick={() => setPortMenu(null)}>
                            Cancel
                        </button>
                    </div>
                ) : null}
            {deleteConfirm}
        </div>
    )
}
