/* global __APP_VERSION__, __DI_WORKS__ */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import { DiThemeProvider } from '../styles/muiTheme.js'
import { useKeyboardPageScroll } from '../hooks/useKeyboardPageScroll.js'
import { buildWikiPath, SIGN_IN_SEGMENT } from '../utils/spaceRouting.js'
import SiteBar from '../components/siteBar/SiteBar.jsx'
import { getServerConfig } from '../services/serverSpaces.js'
import { buildSpacesPath } from '../studio/utils/studioRouting.js'
import { flyInside, REST_POSE } from './enterFlight.js'
import PageDebris from './PageDebris.jsx'
import { enterFromElement } from '../components/entryTransition/entryTransition.js'
import { buildJamPublicPath } from '../project/routing/jamRouting.js'
import { WORK_IDS } from '../works/works.js'
import { classicLandingBackdropOn, landingBackdropOn, landingIsClassic } from '../utils/decorative3d.js'
import { worldIsNew, worldIsSpaces, worldIsStart } from '../world/worldData.js'
import { FRONT_INDEX, frontIndexHref } from './frontIndex.js'

// Lazy, not static. As a plain import this pulled three.js (1.47 MB) and
// LiveProjectScene into the landing chunk for every visitor — including phones,
// which never render it. Gating the mount alone did nothing: a static import
// ships whether or not the component is used. Measured phone load before and
// after to confirm.
const GridFloorBackground = lazy(() => import('../components/GridFloorBackground.jsx'))

// The room's own words, kept quiet while the page is saying them. Frozen so
// the prop identity is stable and the scene is not re-rendered every frame.
const HERO_ECHO_TYPES = Object.freeze(['text'])

// How long the door waits for the 3D chunk on a device that had not mounted it
// — a ceiling, not a delay: the import usually resolves well inside it.
const DOOR_SCENE_WAIT_MS = 1200

// The door used to be `buildRawCanvasPath('open')` — the node canvas that lives
// in the browser's own storage. It cannot save into a space and cannot publish,
// so the front page's one door opened onto the one surface where nothing a
// visitor makes survives or can be handed to anyone. It now opens the visitor's
// OWN space, where Studio and Nodes sit side by side and "View live" exists.
//
// Progressive enhancement, on purpose: the href stays a real destination for
// no-JS, middle-click and crawlers. The click no longer upgrades it to a
// sandbox — it flies into the room that is already on screen — so nothing on
// this page asks for a session any more, which also means a passive visit can
// no longer mint a guest one by accident.
// "Open Studio" goes to the spaces hub (`/studio`) for everyone. Two earlier
// passes landed one level too deep: `/open/studio?browse=1` is StudioHub, which
// despite the name is a *single space's project list* — the open space's — so
// the label promised the top level and delivered one room inside it. SpaceHub
// is guest-viewable (it renders the Open Space, the private sandbox and a
// "Sign in to create" affordance), so there is no session for which the
// narrower destination was the better one.
import './landing.css'

// These labels are hardcoded rather than read from the space rows, so they
// drift from the DB silently. Keep them equal to each space's live label —
// checked 2026-09-01 against prod — and never put a dated claim in one: the
// br_id_ge button advertised "live at Notations #2" for a month after the show
// closed on 2026-08-02, because nothing here expires.
const FEATURED_SPACES = [
    { id: 'wcc', label: 'WCC Exhibition', href: '/wcc', className: 'landing-cta-wcc' },
    // Was "br_id_ge · live at Notations #2". Notations #2 closed 2026-08-02;
    // the front door went on announcing it as live for a month, on prod. The
    // space itself is still open and still worth visiting, which is the whole
    // claim this row is allowed to make — so it says the name, like the other
    // three, and stops dating itself.
    { id: 'br-id-ge', label: 'br_id_ge', href: '/br_id_ge', className: 'landing-cta-br-id-ge' },
    { id: 'beyond-form', label: 'Beyond Form', href: '/beyond-form', className: 'landing-cta-beyond-form' },
    { id: 'algovrithm', label: 'algovrithm', href: '/algovrithm', className: 'landing-cta-algo-vrithm' }
]

// How many people the network names (spaces/network/people.json). A number,
// not an import: the roster is 139 KB and the landing needs one integer of it.
// landingFooterLinks.test.jsx fails the moment the roster and this disagree.
const NETWORK_PEOPLE = 65

// WHICH OF THOSE FOUR IS A DOOR ONTO SOMETHING, HERE.
//
// Two are works — code in this repo, compiled into the artifact (see
// src/works/works.js). Two are spaces — rows on diiii.xyz's database,
// which a fresh install does not have. The row used to be hidden whole on any
// local install, and that was right for both halves at the time: the works
// were stripped out of the local build and the spaces were never there.
//
// The works are in a local build now. The spaces still are not. So the row
// asks the two questions separately: a work shows if it is IN this artifact,
// which the build wrote into __DI_WORKS__; a space shows if this is the hosted
// site. Neither chip is a door onto nothing.
//
// __DI_WORKS__ is a build-time define — undefined under a plain `vitest` or
// any tooling that does not go through vite.config.js, where the full registry
// is the honest answer.
const WORKS_IN_THIS_BUILD = typeof __DI_WORKS__ === 'undefined' ? WORK_IDS : __DI_WORKS__

export const featuredSpacesFor = ({ isLocalInstall = false } = {}) => FEATURED_SPACES.filter(
    (space) => (WORK_IDS.includes(space.id) ? WORKS_IN_THIS_BUILD.includes(space.id) : !isLocalInstall)
)

// A `di up` install on the visitor's own machine has no accounts and no
// quota — the server says so (config.local + requireAuth off) and this page
// must not keep speaking hosted-product copy at someone who owns the whole
// disk. Not a separate "mode": one boolean, and the two hosted sentences
// below get local-truthful variants. Voice matches the wiki's local-install
// article ("Run di.iiii on your own machine").
const LOCAL_STEP_OPEN = { n: '01', title: 'Open a space', body: 'Open the Spaces page or go to any space URL. This is your machine — everything here is yours to edit, no account involved.' }
// The hero's two lines are the hosted pitch. "No download. No install." is
// read, on a local install, by someone who has just done both. (The featured
// row was hidden here too; it is filtered per chip now — see
// featuredSpacesFor above.) Same one boolean, no second mode.
const LOCAL_TAGLINE = 'Running on your own machine. Offline, no account, and the work stays in your home folder.'
// The line under the three buttons says what the first one does: the same
// camera move into the scene behind the page as on a hosted install (openDoor).
const LOCAL_CTA_SUB = 'no account, no quota. Step inside walks into the scene.'
const LOCAL_FEATURE_SPACES = { icon: '✦', title: 'Your machine, your spaces', desc: 'This di.iiii runs locally. Create as many spaces as you like — no sign-in, no quota, and your work stays in your own home folder.' }

// Step 04's promise reaches further than a local install goes: `di up` binds
// 127.0.0.1, so there is no link anyone else can open and no public URL to
// share. Saying so is not a smaller product — the same scene carries to a
// hosted space when you want an audience, and that is the honest version of
// the sentence. (LAN exposure is a deliberate later feature, see
// docs/deploy/DI_CLI.md.)
const LOCAL_STEP_SHARE = { n: '04', title: 'Keep or carry', body: 'Your work sits in your home folder. `di backup` writes the whole thing to one file, and a space can be carried to a hosted di.iiii when it wants an audience.' }

// The five moves, said once as short spec-sheet tags standing in the room
// itself (the hero) rather than as a features list. Verbatim, owner's copy —
// not to be reworded.
const ROOM_TAGS = [
    { n: '01', label: 'open a space, yours, at an address' },
    { n: '02', label: 'put objects in the room' },
    { n: '03', label: 'stand the camera where a visitor arrives' },
    { n: '04', label: 'hand out the address' },
    { n: '05', label: 'it stays as a file' }
]

const STEPS = [
    { n: '01', title: 'Open a space', body: 'Click "Step inside" to walk into the scene behind this page. Build in a private sandbox on the Spaces page — no account needed. Sign in to keep it.' },
    { n: '02', title: 'Add objects', body: 'A space holds projects — open one, then use the Create window for 3D shapes, text, images, or 3D models. Drag to position them.' },
    { n: '03', title: 'Set up the scene', body: 'The Scene window sets the background and the lighting. Select an object and edit it in the Objects window.' },
    { n: '04', title: 'Share or publish', body: 'Copy an invite link for collaborators, or set the project live and make the space public.' }
]

const AUDIENCES = [
    {
        icon: (
            <svg viewBox="0 0 32 32" fill="none" className="lp-audience-icon">
                <rect x="4" y="20" width="8" height="8" stroke="currentColor" strokeWidth="1.5" rx="1"/>
                <rect x="12" y="12" width="8" height="16" stroke="currentColor" strokeWidth="1.5" rx="1"/>
                <rect x="20" y="6" width="8" height="22" stroke="currentColor" strokeWidth="1.5" rx="1"/>
            </svg>
        ),
        label: 'Artists & Creators',
        desc: 'Build 3D exhibitions and installations a visitor opens from a link.'
    },
    {
        icon: (
            <svg viewBox="0 0 32 32" fill="none" className="lp-audience-icon">
                <polyline points="6,10 2,16 6,22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                <polyline points="26,10 30,16 26,22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                <line x1="11" y1="26" x2="21" y2="6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
        ),
        label: 'Developers',
        desc: 'Extend with node-based logic, connect via the serverXR API, or drive di.iiii from an agent over MCP.'
    },
    {
        icon: (
            <svg viewBox="0 0 32 32" fill="none" className="lp-audience-icon">
                <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="1.5"/>
                <circle cx="16" cy="16" r="4" stroke="currentColor" strokeWidth="1.5"/>
                <line x1="16" y1="4" x2="16" y2="12" stroke="currentColor" strokeWidth="1.5"/>
                <line x1="16" y1="20" x2="16" y2="28" stroke="currentColor" strokeWidth="1.5"/>
                <line x1="4" y1="16" x2="12" y2="16" stroke="currentColor" strokeWidth="1.5"/>
                <line x1="20" y1="16" x2="28" y2="16" stroke="currentColor" strokeWidth="1.5"/>
            </svg>
        ),
        label: 'Event Organizers',
        desc: 'Create virtual venues, stage previews, and spatial layouts for live events or art shows.'
    },
    {
        icon: (
            <svg viewBox="0 0 32 32" fill="none" className="lp-audience-icon">
                <rect x="4" y="8" width="24" height="16" rx="2" stroke="currentColor" strokeWidth="1.5"/>
                <path d="M10 14 L10 18 M14 12 L14 18 M18 15 L18 18 M22 13 L22 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                <line x1="16" y1="24" x2="16" y2="28" stroke="currentColor" strokeWidth="1.5"/>
                <line x1="10" y1="28" x2="22" y2="28" stroke="currentColor" strokeWidth="1.5"/>
            </svg>
        ),
        label: 'AI Agents',
        desc: 'Read scene state and space data over the serverXR REST API; signed in, change objects too. The machine-readable list is at /serverXR/api/catalogue.'
    }
]

const FEATURES = [
    { icon: '◈', title: 'The visit is the product', desc: 'What you make is exactly what a stranger opens — a link while it runs, a file when it ends. The editor is backstage.' },
    { icon: '◉', title: 'Real-time collaboration', desc: 'See teammates\' cursors and changes live, in the same project.' },
    { icon: '⬡', title: 'WebXR ready', desc: 'Enter VR or AR from any supported browser — no app install.' },
    { icon: '◫', title: 'Asset pipeline', desc: 'Upload images, 3D models, audio. Photos are stripped of location data; a large .glb can be optimized before it goes up.' },
    { icon: '◳', title: 'Spaces', desc: 'A space is a place that is yours — its own address, its own guest list, and the projects you make in it. Share by link, keep it private or make it public.' },
    { icon: '◐', title: 'Publish by link', desc: 'Set a project live and make the space public — anyone can open its address. Save a space as a .diiii file from your Spaces page, or read a project as JSON over the API.' },
    { icon: '◍', title: 'Guest & sandbox modes', desc: 'Visitors explore without an account — a shared global space, or a private sandbox each.' },
    { icon: '✦', title: '3 free spaces', desc: 'Sign in and create up to three of your own spaces for free. Admins are unlimited.' }
]

const ROUTES = [
    { path: '/', label: 'Landing — this page' },
    { path: '/studio', label: 'Your spaces' },
    // Space-scoped, not the bare /raw this used to list. A bare lane route
    // defaults to the restricted 'main' space, where a guest session has no
    // write scope, so a visitor who clicked this from the route map landed on
    // "sign in to open the editor" instead of an editor.
    { path: '/open/raw', label: 'The node editor, on the open space' },
    { path: '/:spaceId', label: 'Public space viewer' },
    { path: '/serverXR/api/health', label: 'Backend health (JSON)' },
    { path: '/serverXR/api/auth/session', label: 'Auth session state (JSON)' },
    { path: '/serverXR/api/spaces', label: 'All spaces list (JSON)' }
]

const CAPABILITIES = [
    'Read scene object list and properties',
    'Check space health and backend status',
    'List all available spaces',
    'Query auth session state',
    'Read asset manifest per space',
    'Trigger scene operations via ops API',
    'Monitor real-time events via WebSocket',
    'Publish scene state to server'
]

// ── THE CLASSIC FRONT PAGE ────────────────────────────────────
// Nothing is wiped (owner rule, 2026-10-15). The front page as it stood until
// 2026-11-29 is kept whole and still served at /?landing=classic: its nav, the
// words in its hero and the sections under the room, each a component handed
// the same doors (openDoor, goThrough) the new page uses. Its JSX is unchanged.
function LandingClassicNav({ studioHref, openDoor }) {
    return (
                <nav className="lp-nav">
                    <a href="/" className="lp-nav-logo">di<span className="lp-dot">.</span>iiii</a>
                    {/* "Raw" and "Enter Raw" were the same URL twice, and the
                        lane name is vocabulary a first visitor does not have
                        yet. The nav now carries the same one door as the hero,
                        plus the return path for people who already have work. */}
                    <div className="lp-nav-links">
                        {/* `lp-nav-spaces` is a hook, not a style: this link is
                            where the spaces grid will unfold from, and the code
                            that measures it needs to be able to name it. */}
                        <a href={studioHref} className="lp-nav-link lp-nav-spaces">Spaces</a>
                        <a href={buildWikiPath()} className="lp-nav-link">Wiki</a>
                        <a href="https://github.com/dob-0/di.iiii" target="_blank" rel="noopener noreferrer" className="lp-nav-link">GitHub</a>
                        {/* The one place the platform asks. Front door only —
                            never on a published work, whose page is the
                            author's (owner, 2026-09-27: "spaces max minimalistic"). */}
                        <a href="/support" className="lp-nav-link">Support</a>
                    </div>
                    <a href={studioHref} onClick={openDoor} className="lp-nav-cta">Step inside</a>
                </nav>
    )
}

function LandingClassicHero({ entered, studioHref, openDoor, goThrough, isLocalInstall, featuredSpaces }) {
    return (
                <Stack className={`lp-hero-inner${entered ? ' lp-hero-inner--hidden' : ''}`} alignItems="center" spacing={0}>
                    <Typography className="lp-eyebrow">
                        Public spaces &nbsp;·&nbsp; on the open web
                    </Typography>

                    <Typography className="lp-wordmark" component="h1">
                        di<span className="lp-dot">.</span>iiii
                    </Typography>

                    {/* The position, 2026-08-21: the visit is the product, the
                        editor is backstage. The old line ("immersive 3D spatial
                        experiences") sold the backstage, and "immersive" is on
                        the refusal list. */}
                    <Typography className="lp-tagline">
                        Make a space, hand out the address.<br />
                        {isLocalInstall ? LOCAL_TAGLINE : 'A link while it runs, a file when it ends.'}
                    </Typography>

                    {/* One door. Three peer buttons asked a stranger to pick a
                        lane before they knew what a lane was, and two of the
                        three led somewhere worse than the first: "Open Studio"
                        to a hub that wants an account, "Enter Space" to the
                        restricted 'main' space, where a guest is bounced to the
                        read-only viewer. Studio is now depth behind the one
                        door (a room you enter once you are inside), not a rival
                        to it. "Look around" is the decorative walkable void this
                        page renders itself — it only exists where there is no
                        real main space to enter, otherwise it is another door
                        wearing a preview's clothes. */}
                    {/* gap, not `spacing` (a margin-left on later siblings): the
                        margin has no vertical component, so a row that wraps on
                        a phone touches the one above it with zero space and the
                        two read as one broken box. */}
                    {/* Three routes, named the way the owner names them, in
                        order of weight — not four peer buttons plus a chip
                        row that left "the open space" impossible to find.
                        Spaces is the 2nd main part, so it carries the accent
                        wash even at rest instead of matching Open Jam's
                        plain ghost treatment. "Look around" is folded in:
                        it was only ever a stand-in for a real main space, and
                        Spaces is that destination now. */}
                    <Stack className="lp-hero-cta-row" direction="row" sx={{ pt: 1, pb: 1, gap: '16px', flexWrap: 'wrap', justifyContent: 'center' }}>
                        <Button className="landing-cta-primary" variant="contained" size="large" href={studioHref} onClick={openDoor}>
                            Step inside
                        </Button>
                        <Button className="landing-cta-spaces" variant="outlined" size="large" href={studioHref} onClick={goThrough(studioHref)}>
                            The Spaces
                        </Button>
                        <Button className="landing-cta-ghost" variant="outlined" size="large" href={buildJamPublicPath()} onClick={goThrough(buildJamPublicPath())}>
                            Open Space
                        </Button>
                    </Stack>

                    <Typography className="lp-cta-sub">
                        {isLocalInstall ? LOCAL_CTA_SUB : 'no account to start, nothing to install — for you, and for whoever you send a public link or an invite.'}
                    </Typography>

                    {featuredSpaces.length > 0 && (
                        <>
                            <Typography className="lp-hero-featured-label">Featured exhibitions</Typography>
                            <Stack className="lp-hero-space-row" direction="row" sx={{ pb: 2, gap: '10px 12px', flexWrap: 'wrap', justifyContent: 'center' }}>
                                {featuredSpaces.map((space) => (
                                    <Button
                                        key={space.id}
                                        className={`landing-cta-ghost ${space.className}`}
                                        variant="outlined"
                                        size="small"
                                        href={space.href}
                                        onClick={goThrough(space.href)}
                                    >
                                        {space.label}
                                    </Button>
                                ))}
                            </Stack>
                        </>
                    )}

                    <Box component="a" className="lp-scroll-hint" href="#what" aria-label="Scroll to learn more">
                        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                            <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                        </svg>
                    </Box>
                </Stack>
    )
}

function LandingClassicBelow({ studioHref, openDoor, goThrough, isLocalInstall }) {
    return (
                <>
                {/* ── THE FIVE MOVES ───────────────────────────────── */}
                {/* Not laid over the room any more: a mark scattered across the
                    viewport corners sat on a door in one screen and was clipped
                    by the bottom edge in another — a fact with no room behind it.
                    One quiet row instead, directly under the room, same ground
                    (var(--di-black), no seam of its own). */}
                <Box className="lp-room-tags-strip">
                    <Box component="ol" className="lp-room-tags">
                        {ROOM_TAGS.map((tag) => (
                            <Box component="li" key={tag.n} className="lp-room-tag">
                                <span className="lp-room-tag-n">{tag.n}</span>{tag.label}
                            </Box>
                        ))}
                    </Box>
                </Box>

                {/* ── HOW IT WAS BUILT ─────────────────────────────── */}
                <Box className="lp-section" component="section" id="what">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">How it was built</Typography>
                        <Typography className="lp-section-title" component="h2">
                            You just left a room like this one. Here&rsquo;s how it was built.
                        </Typography>
                        <Typography className="lp-section-body" sx={{ mb: 0 }}>
                            Five moves, done in order, by one person, with no crew. Everything on
                            the label above is a step you can take today.
                        </Typography>
                    </Box>
                </Box>

                {/* ── ONE THAT'S LIVE ──────────────────────────────── */}
                <Box className="lp-section" component="section" id="live">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">One that&rsquo;s live</Typography>
                        <Box className="lp-example-frame">
                            <Typography className="lp-example-cap" component="p">Open Jam room</Typography>
                            <Typography className="lp-example-body">
                                Built for one night. Visitors held their phones up and their photos
                                went straight onto the walls. By morning the jam was over — the room
                                stayed, address and all.
                            </Typography>
                        </Box>
                    </Box>
                </Box>

                {/* ── HOW IT WORKS (the detailed version) ───────────── */}
                <Box className="lp-section" component="section" id="how">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">Getting started</Typography>
                        <Typography className="lp-section-title" component="h2">How to use di.iiii</Typography>
                        <Typography className="lp-section-body">
                            Four steps, from a new space to a link you can share.
                        </Typography>

                        <Box className="lp-steps">
                            {(isLocalInstall ? [LOCAL_STEP_OPEN, ...STEPS.slice(1, 3), LOCAL_STEP_SHARE] : STEPS).map((step) => (
                                <Box key={step.n} className="lp-step">
                                    <Typography className="lp-step-num" aria-hidden="true">{step.n}</Typography>
                                    <Box>
                                        <Typography className="lp-step-title" component="h3">{step.title}</Typography>
                                        <Typography className="lp-step-body">{step.body}</Typography>
                                    </Box>
                                </Box>
                            ))}
                        </Box>

                        <Box className="lp-tip">
                            <Typography className="lp-tip-icon" component="span" aria-hidden="true">→</Typography>
                            <Typography className="lp-tip-text" component="span">
                                Keyboard shortcuts: <kbd>H</kbd> toggles the UI, <kbd>F</kbd> frames the selection, <kbd>Ctrl/⌘</kbd>+<kbd>Z</kbd> undoes the last action.
                            </Typography>
                        </Box>
                    </Box>
                </Box>

                {/* ── WHO IS IT FOR ────────────────────────────────── */}
                <Box className="lp-section" component="section" id="who">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">Audience</Typography>
                        <Typography className="lp-section-title" component="h2">Who uses it, and for what</Typography>
                        <Typography className="lp-section-body">
                            di.iiii works for artists, developers, organizers, and automated systems.
                        </Typography>

                        <Box className="lp-audience-grid">
                            {AUDIENCES.map((a) => (
                                <Box key={a.label} className="lp-audience-card">
                                    {a.icon}
                                    <Typography className="lp-audience-label" component="h3">{a.label}</Typography>
                                    <Typography className="lp-audience-desc">{a.desc}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>
                </Box>

                {/* ── FEATURES ─────────────────────────────────────── */}
                <Box className="lp-section" component="section" id="features">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">Capabilities</Typography>
                        <Typography className="lp-section-title" component="h2">What you can do</Typography>

                        <Box className="lp-feature-grid">
                            {(isLocalInstall
                                ? FEATURES.map((f) => (f.title === '3 free spaces' ? LOCAL_FEATURE_SPACES : f))
                                : FEATURES
                            ).map((f) => (
                                <Box key={f.title} className="lp-feature-card">
                                    <Typography className="lp-feature-icon" component="span" aria-hidden="true">{f.icon}</Typography>
                                    <Typography className="lp-feature-title" component="h3">{f.title}</Typography>
                                    <Typography className="lp-feature-desc">{f.desc}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>
                </Box>

                {/* ── HELP & WIKI ──────────────────────────────────── */}
                <Box className="lp-section" component="section" id="wiki">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">Help &amp; Wiki</Typography>
                        <Typography className="lp-section-title" component="h2">Learn how it works</Typography>
                        <Typography className="lp-section-body">
                            New here? The Wiki explains spaces, guest &amp; sandbox modes, free accounts,
                            publishing, and the API.
                        </Typography>

                        {/* One door, not a card grid. This block used to lay out 18
                            wiki highlights, and the walk of 2026-09-22 ended in them:
                            the page's last screen was a flood, against the owner's
                            "no flood". The Wiki has its own index; the landing only
                            has to say it exists and open it. */}
                        <Stack direction="row" spacing={2} sx={{ mt: 3, flexWrap: 'wrap' }}>
                            <Button className="landing-cta-ghost" variant="outlined" size="large" href={buildWikiPath()}>
                                Open the Wiki →
                            </Button>
                        </Stack>
                    </Box>
                </Box>

                {/* ── FOR AI AGENTS ────────────────────────────────── */}
                <Box className="lp-section lp-ai-section" component="section" id="ai" data-machine-readable="true">
                    <Box className="lp-section-inner">
                        <Typography className="lp-section-eyebrow">API &amp; agents</Typography>
                        <Typography className="lp-section-title" component="h2">For AI agents &amp; developers</Typography>
                        <Typography className="lp-section-body">
                            di.iiii exposes a structured REST API via serverXR. Agents and automated systems can
                            read scene state, list spaces, check health, and authenticate — all via JSON endpoints.
                        </Typography>

                        <Box className="lp-ai-cols">
                            <Box className="lp-ai-block">
                                <Typography className="lp-ai-block-title">Identity</Typography>
                                <Box className="lp-code-block">
                                    {[
                                        ['name', 'di.iiii'],
                                        ['type', 'public 3D spaces on the open web'],
                                        // Was the literal '0.2.0', so this card announced 0.2.0
                                        // through v0.3.1 and every release after it. __APP_VERSION__
                                        // is the build's own version (vite.config.js prefers the
                                        // packed/tagged one over package.json, which is also stale).
                                        ['version', __APP_VERSION__],
                                        ['backend', 'serverXR (Node.js)'],
                                        ['storage', 'SQLite + disk assets'],
                                        ['realtime', 'WebSocket (socket.io)']
                                    ].map(([k, v]) => (
                                        <Box key={k} className="lp-code-line">
                                            <Typography component="span" className="lp-code-key">{k}:</Typography>
                                            <Typography component="span" className="lp-code-val"> {v}</Typography>
                                        </Box>
                                    ))}
                                </Box>
                            </Box>

                            <Box className="lp-ai-block">
                                <Typography className="lp-ai-block-title">API routes</Typography>
                                <Box className="lp-route-list">
                                    {ROUTES.map((r) => (
                                        <Box key={r.path} className="lp-route-row">
                                            <Typography component="code" className="lp-route-path">{r.path}</Typography>
                                            <Typography className="lp-route-label">{r.label}</Typography>
                                        </Box>
                                    ))}
                                </Box>
                            </Box>
                        </Box>

                        <Box className="lp-ai-block lp-ai-caps">
                            <Typography className="lp-ai-block-title">Agent capabilities</Typography>
                            <Box className="lp-caps-grid">
                                {CAPABILITIES.map((cap) => (
                                    <Box key={cap} className="lp-cap-item">
                                        <Typography component="span" className="lp-cap-check" aria-hidden="true">✓</Typography>
                                        <Typography component="span" className="lp-cap-text">{cap}</Typography>
                                    </Box>
                                ))}
                            </Box>
                        </Box>
                    </Box>
                </Box>

                {/* ── WHAT YOU GET ─────────────────────────────────── */}
                <Box className="lp-section lp-enter-section" component="section" id="enter">
                    <Box className="lp-section-inner lp-enter-inner">
                        <Typography className="lp-section-eyebrow">What you get</Typography>
                        <Typography className="lp-enter-body">
                            A link while it runs, a file when it ends. Nothing to renew, nothing
                            that vanishes because a server did.
                        </Typography>
                        <Stack direction="row" sx={{ gap: '16px', flexWrap: 'wrap', justifyContent: 'center', mb: 2, mt: 3 }}>
                            <Button className="landing-cta-primary" variant="contained" size="large" href={buildJamPublicPath()} onClick={goThrough(buildJamPublicPath())}>
                                walk into the Open Space →
                            </Button>
                            <Button className="landing-cta-ghost" variant="outlined" size="large" href={studioHref} onClick={openDoor}>
                                Step inside
                            </Button>
                        </Stack>
                        <Typography className="lp-cta-sub" sx={{ mb: 3 }}>
                            <a href={studioHref}>Already have spaces? Open your Spaces →</a>
                        </Typography>
                        <Typography className="lp-enter-note">
                            Armenia &nbsp;·&nbsp; Web XR &nbsp;·&nbsp; <a href="https://thedi.studio" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>thedi.studio</a>
                        </Typography>
                    </Box>
                </Box>

                {/* ── FOOTER ───────────────────────────────────────── */}
                <footer className="lp-footer">
                    <div className="lp-footer-inner">
                        <span className="lp-footer-brand">di<span className="lp-dot">.</span>iiii</span>
                        {/* inline flex-wrap: the nav row outgrew its one-line CSS
                            when Privacy/Terms/Instagram joined; .lp-footer-inner
                            already wraps, this lets the links themselves follow */}
                        <nav className="lp-footer-nav" aria-label="Footer navigation" style={{ flexWrap: 'wrap' }}>
                            {/* One door here too. This row used to read "Raw · Studio"
                                — two peer lanes, which is the choice the hero exists
                                to spare a first visitor. The entrance is the entrance;
                                "Spaces" is a destination like Wiki, matching the nav. */}
                            <a href={studioHref} onClick={openDoor} className="lp-footer-link">Step inside</a>
                            <a href={studioHref} className="lp-footer-link">Spaces</a>
                            <a href={buildWikiPath()} className="lp-footer-link">Wiki</a>
                            {/* /network was linked only from /spaces, /suite and
                                /for-apps from no page a visitor reads (audit
                                2026-10-21, G26–G28). The count is checked against
                                spaces/network/people.json by landingFooterLinks.test.jsx. */}
                            <a href="/network" className="lp-footer-link">The network — {NETWORK_PEOPLE} people</a>
                            <a href="/suite" className="lp-footer-link">Name and mark</a>
                            <a href="/privacy" className="lp-footer-link">Privacy</a>
                            <a href="/terms" className="lp-footer-link">Terms</a>
                            <a href="https://github.com/dob-0/di.iiii" target="_blank" rel="noopener noreferrer" className="lp-footer-link">GitHub</a>
                            {/* The nav row is hidden under 640px; this is the phone's way to it. */}
                            <a href="/support" className="lp-footer-link">Support</a>
                            <a href="https://www.instagram.com/di.iiiiiiiiiiiiiiiiiiiii/" target="_blank" rel="noopener noreferrer" className="lp-footer-link">Instagram</a>
                            <a href="/for-apps" className="lp-footer-link">For apps</a>
                            <a href="/serverXR/api/health" className="lp-footer-link">API</a>
                        </nav>
                        <span className="lp-footer-note">Open source · Web XR · <a href="https://thedi.studio" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>thedi.studio</a></span>
                    </div>
                </footer>
                </>
    )
}

// ── THE FRONT PAGE (2026-11-29) ─────────────────────────────────
// Owner, 2026-11-29: "maximum minimal", "the sterile design", "with our
// signature". One sentence for what di.iiii is, one for what it does, one door
// into the live room behind the words, and an index of spaces under it. The
// approved sketch: agent-reports-2026-11-28/di-iiii-plan/sketch-landing.html.
export const SIGNATURE_TITLE = Object.freeze(['A link while it runs.', 'A file when it ends.'])
export const SIGNATURE_SUB = 'Public spaces on the open web — scenes, light, laser and projection, made and played in a browser. No app, no store, nothing to install.'
// The sketch said "the di.iiii room"; the copy contract bans "room" (say Scene,
// copyVocabulary.test.js), so the caption names it the way the product does.
export const SIGNATURE_CAPTION = 'the di.iiii scene · press Step inside to walk in'
const SIGNATURE_PHONE_MAX = 700
// A still of the same room, for phones (no canvas) and for anyone who asked for
// less motion. Made from a screenshot of the main room, 1200 px wide, 15 KB.
const ROOM_STILL = `${(import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')}landing-room.webp`
const GITHUB_URL = 'https://github.com/dob-0/di.iiii'

function LandingSignatureBelow({ goThrough, isLocalInstall }) {
    return (
        <>
            <nav className="lp-sig-index" aria-label="Spaces">
                {FRONT_INDEX.map((row) => {
                    const href = frontIndexHref(row, { isLocalInstall })
                    const outward = /^https?:/.test(href)
                    return (
                        <a
                            key={row.name}
                            className="lp-sig-row"
                            href={href}
                            onClick={outward ? undefined : goThrough(href)}
                            rel={outward ? 'noopener noreferrer' : undefined}
                        >
                            <span className="lp-sig-name">{row.name}</span>
                            <span className="lp-sig-address">{row.address}</span>
                        </a>
                    )
                })}
            </nav>
            <footer className="lp-sig-foot">
                <nav aria-label="Footer navigation">
                    <a href={buildWikiPath()}>Wiki</a>
                    <a href="/support">Support</a>
                    <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">GitHub</a>
                    <a href="/privacy">Privacy</a>
                    <a href="/terms">Terms</a>
                </nav>
            </footer>
        </>
    )
}

function LandingPageInner() {
    // One destination for every session. It used to branch on the session,
    // which also meant these static hrefs pointed at the guest destination
    // during the tick before getApiSession resolved — click fast enough as a
    // signed-in owner and you got sent somewhere else entirely.
    const studioHref = buildSpacesPath()
    const [entered, setEntered] = useState(false)
    // The room behind the page is held at the space's own composed entry
    // camera, not the decorative orbit — the page's elements are measured
    // against that shot and have to stay in register with it.
    const cameraPoseRef = useRef({ ...REST_POSE })
    const cancelFlightRef = useRef(null)
    // Where the room says the walker will stand. Held in a ref, not state: it
    // arrives when the document resolves and is only read at the moment the
    // door is pressed, so re-rendering the page for it would buy nothing.
    const arrivalPoseRef = useRef(null)
    // While the page is saying the wordmark and the line in HTML, the room
    // must not say them too — they sit one behind the other and neither reads.
    // Given back at the first frame of the flight, so the flat words hand off
    // to the standing ones instead of colliding with them.
    const [roomSpeaks, setRoomSpeaks] = useState(false)
    // A phone never mounts the decorative scene — three.js is 1.47 MB and a
    // passive visit must not pay it. But the door needs a room to fly into, so
    // the tap arms it: the scene mounts, and the flight waits for the chunk
    // rather than starting over nothing.
    const [flightArmed, setFlightArmed] = useState(false)
    // The page once it has stopped being a page: real meshes in the room's
    // scene, falling. Held in state because the scene has to render them.
    const [pieces, setPieces] = useState([])
    // Once the visitor is nearly there, the fallen page is struck from the
    // room (PageDebris fades and sinks it) and then dropped from the scene.
    const [piecesLeaving, setPiecesLeaving] = useState(false)
    const dropPieces = useCallback(() => {
        setPieces((current) => {
            current.forEach((piece) => piece.texture?.dispose?.())
            return []
        })
        setPiecesLeaving(false)
    }, [])
    // Walk/fly and the orbiting view are both rendered by the same
    // GridFloorBackground while "entered" -- previously the only way back to
    // the orbit view once you'd moved was a full Exit + Enter Space round
    // trip. This lets you flip between them without leaving "entered" at all.
    // View mode is a MODE of the interactive room, not the absence of one:
    // it used to switch `interactive` off, which gave the visitor the
    // decorative drift behind a pointer-events:none layer -- one frame that
    // answered nothing, whichever way they dragged.
    const [viewMode, setViewMode] = useState(false)
    // True only when the server declares itself a local install AND auth is
    // off — the pair that makes "sign in to edit" a false sentence. Read from
    // /api/config, which this page already fetches; deliberately NOT from
    // /api/auth/session, which would mint a guest session for every visitor.
    const [isLocalInstall, setIsLocalInstall] = useState(false)
    const featuredSpaces = featuredSpacesFor({ isLocalInstall })
    const [isMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches)
    // Phones do not get the decorative WebGL hero. landing.css has tried to
    // disable it below 520px since the hero was built, but the rule targets
    // `.lp-hero-canvas`, a class that no longer exists — the element is
    // `.lp-hero-bg`. Renaming the rule would not have helped either: this is a
    // *mount* problem, not a paint one. GridFloorBackground was rendered
    // unconditionally and the wrapper only toggled `display`, so every phone
    // visitor downloaded the 1.47 MB three-vendor chunk to look at something
    // CSS then hid. Gating the mount is what actually saves the bytes.
    // The classic page is read once, from the address, and never flips mid-visit.
    const [classic] = useState(() => landingIsClassic())
    // The new page's phone layout starts at 700px (a still of the room above the
    // words); the classic page keeps its own 520px gate.
    const [isSmallScreen] = useState(() => typeof window !== 'undefined'
        && Boolean(window.matchMedia?.(classic ? '(max-width: 520px)' : `(max-width: ${SIGNATURE_PHONE_MAX}px)`)?.matches))
    const heroRef = useRef(null)
    const rootRef = useRef(null)

    // The page root is the only scroller (base.css fixes html/body/#root), and it
    // cannot take focus, so the reading keys need driving by hand.
    useKeyboardPageScroll(rootRef)

    useEffect(() => {
        let cancelled = false
        getServerConfig().then((cfg) => {
            if (cancelled) return
            setIsLocalInstall(Boolean(cfg?.local) && cfg?.requireAuth === false)
        }).catch(() => {})
        return () => { cancelled = true }
    }, [])

    // Stepping inside is not a navigation any more. The room is already on
    // screen behind this page — the same `main` document, rendered by the same
    // scene — so the door is a camera move, and the page's own elements come
    // apart into the space they were always standing in. A modified click
    // (new tab, new window, middle button) still has to behave like a link, so
    // it is left alone and follows the href.
    const handleArrivalPose = useCallback((pose) => { arrivalPoseRef.current = pose }, [])

    // Coming back out has to undo everything going in did. The room was given
    // its words back at the first frame of the flight; if it keeps them while
    // the page is speaking again, the wordmark and the line are drawn twice,
    // one behind the other, and neither reads. Going in and coming out are the
    // same switch, and it has to be thrown both ways.
    const leaveRoom = useCallback(() => {
        cancelFlightRef.current?.()
        cancelFlightRef.current = null
        cameraPoseRef.current = { ...REST_POSE }
        setRoomSpeaks(false)
        setViewMode(false)
        setEntered(false)
        dropPieces()
    }, [dropPieces])

    const openDoor = (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        if (cancelFlightRef.current) return
        setRoomSpeaks(true)
        setFlightArmed(true)
        const start = () => {
            cancelFlightRef.current = flyInside({
                root: rootRef.current,
                cameraPoseRef,
                endPose: arrivalPoseRef.current,
                reducedMotion: typeof window !== 'undefined'
                    && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
                onPieces: setPieces,
                onPageLeaves: () => setPiecesLeaving(true),
                onDone: () => {
                    cancelFlightRef.current = null
                    setEntered(true)
                }
            })
        }
        // Where the scene is already on screen, fly on the next frame — the
        // clones have to be measured against a page that has finished being
        // laid out. Where it is not (a phone), wait for the chunk first, and
        // fly anyway if it never arrives: a door that does nothing is worse
        // than a door that opens onto a room still drawing itself.
        if (showBackground) {
            requestAnimationFrame(start)
            return
        }
        let started = false
        const once = () => { if (!started) { started = true; start() } }
        const timeout = window.setTimeout(once, DOOR_SCENE_WAIT_MS)
        import('../components/GridFloorBackground.jsx')
            .then(() => { window.clearTimeout(timeout); once() })
            .catch(() => { window.clearTimeout(timeout); once() })
    }

    // Every other route off the front page is a real page change, and each
    // goes through the same entering move as a door in the room: the page
    // stays on screen, pushing slowly in toward the button pressed, until the
    // place it opens has drawn its first frame, and that place comes up in
    // its stead. No black in between, and no effect — the crack that used to
    // play on The Spaces read as homemade (owner, 2026-09-14). A modified
    // click still behaves like the link it is.
    const goThrough = (href) => (event) => enterFromElement(event, href, { holdPage: true })

    // The decorative WebGL background is fixed and full-screen; once the hero
    // scrolls out of view it's hidden behind opaque sections anyway. Stop
    // compositing/rendering it then so it doesn't stutter page scroll.
    const [heroInView, setHeroInView] = useState(true)

    useEffect(() => {
        document.body.classList.add('is-landing')
        return () => document.body.classList.remove('is-landing')
    }, [])

    useEffect(() => {
        const node = heroRef.current
        if (!node || typeof IntersectionObserver === 'undefined') return undefined
        const observer = new IntersectionObserver(
            ([entry]) => setHeroInView(entry.isIntersecting),
            { rootMargin: '0px' }
        )
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        if (!entered) return undefined
        const onKey = (e) => { if (e.key.toLowerCase() === 'v') setViewMode((v) => !v) }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [entered])

    // `entered` is exempt from the small-screen gate: "Step inside" *is* the
    // walkable scene, so a phone visitor who taps it has asked for three.js
    // and gets it then — on demand, rather than on every passive page view.
    // Idle decoration is flat (no canvas); ?scene=1 or pressing the door brings the room.
    // The new page stands in the live room by default (?scene=0 or reduced
    // motion turn it off and show the still); the classic page keeps its own rule.
    const backdropOn = classic ? classicLandingBackdropOn() : landingBackdropOn()
    const showBackground = entered || flightArmed || (heroInView && !isSmallScreen && backdropOn)

    return (
        <Box component="main" className={`lp-root${classic ? '' : ' lp-root--signature'}${entered ? ' lp-root--inside' : ''}`} data-page="landing" ref={rootRef}>

            {/* ── NAV ──────────────────────────────────────────── */}
            {!entered && (classic
                ? <LandingClassicNav studioHref={studioHref} openDoor={openDoor} />
                : (
                    // The one shared bar (SiteBar); the front page lays it over the room.
                    <SiteBar
                        className="lp-sig-bar"
                        classic={(
                            <nav className="lp-sig-bar">
                                <a href="/" className="lp-sig-mark">di<span className="lp-dot">.</span>iiii</a>
                                <a href={`/${SIGN_IN_SEGMENT}`} className="lp-sig-signin">Sign in</a>
                            </nav>
                        )}
                    />
                ))}

            {/* ── HERO ─────────────────────────────────────────── */}
            <Box className={`lp-hero${classic ? '' : ' lp-sig-first'}`} component="section" ref={heroRef}>
                {showBackground && (
                    <Box className="lp-hero-bg" aria-hidden="true">
                        <Suspense fallback={null}>
                            <GridFloorBackground
                                interactive={entered}
                                orbit={viewMode}
                                cameraPoseRef={cameraPoseRef}
                                hideEntityTypes={(roomSpeaks || !classic) ? null : HERO_ECHO_TYPES}
                                onArrivalPose={handleArrivalPose}
                                fitArrivalToDoors
                                sceneExtras={pieces.length
                                    ? <PageDebris pieces={pieces} cameraPose={REST_POSE} leaving={piecesLeaving} onGone={dropPieces} />
                                    : null}
                            />
                        </Suspense>
                    </Box>
                )}

                {classic ? <LandingClassicHero entered={entered} studioHref={studioHref} openDoor={openDoor} goThrough={goThrough} isLocalInstall={isLocalInstall} featuredSpaces={featuredSpaces} /> : (
                    <>
                        {!showBackground && !entered && <img className="lp-sig-still" src={ROOM_STILL} alt="" aria-hidden="true" />}
                        <div className={`lp-sig-txt${entered ? ' lp-hero-inner--hidden' : ''}`}>
                            <h1 className="lp-sig-h1">{SIGNATURE_TITLE[0]}<br />{SIGNATURE_TITLE[1]}</h1>
                            <p className="lp-sig-sub">{SIGNATURE_SUB}</p>
                            <a href={studioHref} onClick={openDoor} className="lp-sig-go">Step inside</a>
                            <span className="lp-sig-cap">{SIGNATURE_CAPTION}</span>
                        </div>
                    </>
                )}

                {entered && (
                    <>
                        <button type="button" className="lp-enter-exit" onClick={leaveRoom}>
                            ← Back
                        </button>
                        <button type="button" className="lp-enter-exit lp-enter-viewtoggle" onClick={() => setViewMode((v) => !v)}>
                            {viewMode ? '→ Walk / fly' : '◐ View mode'}
                        </button>
                        <p className="lp-enter-hint">
                            {viewMode
                                ? (isMobile
                                    ? 'Drag to orbit · Pinch to zoom · Tap a door'
                                    : 'Drag to orbit · Scroll to zoom · Click a door')
                                : (isMobile
                                    ? 'Joystick to move · Drag to look · Fly button to switch modes'
                                    : 'Walk (WASD) · Drag to look · F to fly (Space/E up · C/Q down) · V to view')}
                        </p>
                    </>
                )}
            </Box>

            {!entered && (classic
                ? <LandingClassicBelow studioHref={studioHref} openDoor={openDoor} goThrough={goThrough} isLocalInstall={isLocalInstall} />
                : <LandingSignatureBelow goThrough={goThrough} isLocalInstall={isLocalInstall} />)}

        </Box>
    )
}

// The landing page renders MUI Buttons with no ThemeProvider above it, so
// every button was coming back Roboto/Helvetica next to Inter copy. Wrapped
// here rather than in RootApp: MUI is lazy-loaded and must not be imported
// eagerly by the router (2026-07-17 perf audit).
// ?world=new: the new world in place of the page (2026-12-02, owner: "look to react and threejs and take all best things" —
// R3F, drei, three together). Without the switch nothing here changes.
const NewWorld = lazy(() => import('../world/NewWorld.jsx'))
// ?world=start: the start walk (2026-12-03, owner N8358 "yes better" to sketch 3), the works taken apart
// into their photos in a CSS 3D walk. Beside ?world=new; the page without a switch is unchanged.
const StartWalk = lazy(() => import('../world/StartWalk.jsx'))
// ?world=spaces: one world you walk in, every space standing in it (2026-12-04, owner N8376 "one type where u
// enter the main landing page and u can walk with xr world (we can have per space what we have)", yes N8383).
const SpacesWorld = lazy(() => import('../world/SpacesWorld.jsx'))

export default function LandingPage() {
    const [newWorld] = useState(() => worldIsNew())
    const [startWalk] = useState(() => worldIsStart())
    const [spacesWorld] = useState(() => worldIsSpaces())
    if (spacesWorld) {
        return (
            <Suspense fallback={null}>
                <SpacesWorld />
            </Suspense>
        )
    }
    if (startWalk) {
        return (
            <Suspense fallback={null}>
                <StartWalk />
            </Suspense>
        )
    }
    if (newWorld) {
        return (
            <Suspense fallback={null}>
                <NewWorld />
            </Suspense>
        )
    }
    return (
        <DiThemeProvider>
            <LandingPageInner />
        </DiThemeProvider>
    )
}
