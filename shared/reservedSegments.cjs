/**
 * THE WORDS A SPACE OR PROJECT MAY NOT BE CALLED — one list, four claimants.
 *
 * A top-level URL segment can be claimed in four independent places, and until
 * this file existed nothing reconciled them:
 *
 *   1. the SPA router          src/utils/spaceRouting.js RESERVED_APP_SEGMENTS
 *   2. space creation          serverXR/src/spaceStore.js
 *   3. project creation        serverXR/src/projectStore.js
 *   4. the web server          nginx.conf + the real directories in public/
 *
 * They disagreed. `privacy`, `terms`, `tools` and `make` were reserved by the
 * router but creatable as a space, so a space could be made at an address that
 * can never open it. `wiki`, `light`, `spaces` and five more were creatable as
 * project slugs while spaceRouting.js's guard drops them, so /{space}/{slug}
 * would quietly render the bare space instead. And the static directories were
 * in no list at all.
 *
 * This is the same defect as the `wcc` tangle, generalized: one word, several
 * systems, no agreement. reservedSegments.test.js fails if they drift again.
 *
 * CJS because serverXR is CJS; the client keeps its own list (it needs the
 * constants as values) and the test asserts the two match — the same
 * mirror-plus-contract-test shape as shared/projectSchema.cjs.
 */

const { LANGUAGE_CODES } = require('./i18n/languages.cjs')

// Top-level app routes. Mirrors src/utils/spaceRouting.js RESERVED_APP_SEGMENTS.
const APP_SEGMENTS = [
    'admin', 'preferences', 'prefrenaces', 'preferances',
    'wiki', 'privacy', 'terms', 'tools', 'for-apps',
    // `/shoot/{key}` — a crew's shared shoot sheet. Checked on diiii.xyz and
    // dev.diiii.xyz before reserving (2026-10-07): nothing answers to the word.
    'shoot',
    'beta', 'raw', 'seed', 'open_jam', 'studio', 'make', 'light',
    'spaces', 'projects', 'chat', 'login',
    // `/device` — the browser half of `di login` (src/pages/DeviceLoginPage.jsx).
    // Checked before reserving (2026-10-07): /serverXR/api/spaces/device and
    // /serverXR/api/projects/device answer 404 on diiii.xyz and dev.diiii.xyz.
    'device',
    'yes', // the approve tap (src/pages/YesPage.jsx), 2026-12-11
    // `/{space}/scan` — the phone collecting a place. Checked on all three
    // tiers before reserving (2026-09-22): nothing answers to the word.
    'scan',
    // `/{space}/files` — the space's files by kind, with editors. Checked on all
    // three tiers before reserving (2026-12-06): nothing answers to the word.
    'files',
    // `/{space}/create` — making with open models (src/create/).
    'create',
    // `/{space}/perform/{project}` — the Perform line. Checked on all three
    // tiers before reserving (2026-09-24): nothing answers to the word.
    'perform',
    // `/{space}/patch/{project}` — the rig's patch sheet. Checked on all three
    // tiers before reserving (2026-09-28): nothing answers to the word.
    'patch',
    // `/{space}/plot/{project}` — the rig's lighting plot (view B). Checked on all
    // three tiers before reserving (2026-09-28): nothing answers to the word.
    'plot',
    // `/{space}/cards/{project}` — the rig's cards (view C). Checked on all three
    // tiers before reserving (2026-09-28): nothing answers to the word.
    'cards',
    // `/{space}/build/{project}` — the rig built in first person (view A), and
    // `/{space}/crew/{project}` — the same room, read-only, for the crew. Checked
    // on all three tiers before reserving (2026-09-28): nothing answers to either.
    'build',
    'crew',
    // `/{space}/equipment/{project}` — the show's equipment list: the inventory and the
    // order (docs/architecture/RIG_BUILD.md §13). Checked on all three tiers before
    // reserving (2026-09-28): /serverXR/api/spaces/equipment and /projects/equipment
    // answer 404 on diiii.xyz, dev.diiii.xyz and the local install.
    'equipment',
    // `/ai/setup` — how a person connects an assistant (src/pages/AiSetupPage.jsx);
    // the rest of /ai/ is serverXR's. NOT checked against the tiers before
    // reserving (2026-10-27): the session that added it could not reach them.
    'ai',
    // The language codes (shared/i18n/languages.cjs): `/hy/…` and `/ru/…` are the
    // language forms of an address, `/en/…` redirects to the bare one. Taken from
    // the table, so a new language is reserved the day it is added.
    ...LANGUAGE_CODES
]

// Real directories under public/, plus the build's own output prefixes, served
// by nginx before the SPA ever sees the path. A space slug matching one of
// these is shadowed by files.
//
// `wcc` is deliberately NOT here: it is both a directory in public/ AND a real
// space, which is why nginx.conf carries a hand-written `location ~ ^/wcc/?$`
// block (mirrored in public/.htaccess) to send the bare path to the app. That
// exception is the cost of the collision — see src/works/works.js.
const STATIC_SEGMENTS = [
    'assets', 'basis', 'brand', 'draco', 'fonts', 'get', 'kit', 'og',
    'serverXR', 'suite', 'unicode-fonts', 'vendor',
    // The rig builder's inventory pictures (public/rigbuild/items/: our own renders and
    // licensed photos, docs/architecture/RIG_BUILD.md §13). Checked 2026-09-28: no space
    // "rigbuild" on diiii.xyz, dev.diiii.xyz or the local install.
    'rigbuild',
    // The studio chat's manifest and icons. Named `chat-app` and not `chat`
    // ON PURPOSE: a directory that matches the ROUTE shadows it — nginx serves
    // the directory before the SPA fallback and express.static redirects the
    // bare path to a trailing slash. See reservedSegments.test.js.
    'chat-app',
    // Android reads /.well-known/assetlinks.json to decide whether the studio
    // chat's APK may open this origin without a browser bar over it
    // (docs/deploy/STUDIO_CHAT_APK.md). A slug can never contain a dot, so no
    // space could take the word anyway — it is listed because the contract is
    // "every directory in public/ is spoken for", and an unlisted one is
    // indistinguishable from an oversight.
    '.well-known'
]

// `p` is the explicit project shape /{space}/p/{project}; it can never be a
// name on either side.
const SHAPE_SEGMENTS = ['p']

const RESERVED_SPACE_SLUGS = new Set([...APP_SEGMENTS, ...STATIC_SEGMENTS, ...SHAPE_SEGMENTS])

// Static directories do not shadow a project: they only ever match at the top
// level, and a project always lives one segment deeper.
//
// This list covers a project's short name (PATCH /api/projects/:id) AND the id of
// a NEW project (POST /api/spaces/:space/projects, refused with 400 since
// 2026-10-26): with no short name the id IS the address, /{space}/{id}, and the
// router drops these words in that position (src/utils/spaceRouting.js). The
// store does not apply it (ensureProject, used by snapshot restore and the
// open-jam bootstrap, takes any well-formed id); the create route does. The one
// way past the route is `carried: true` in the create body, meant for the same
// project arriving from another install, which keeps the id it has (the follower
// sends it; the copy scripts do not yet). The route cannot check that: it takes
// the caller's own word, and any editor can send it. Nobody should send it for a
// project that is new, because that project would have a reserved word as its id
// and open only at /{space}/p/{id}.
// Two words can never be an id anyway: `p` is under 3 letters and `open_jam` has
// an underscore (the store turns that into a hyphen).
const RESERVED_PROJECT_SLUGS = new Set([...APP_SEGMENTS, ...SHAPE_SEGMENTS])

module.exports = {
    APP_SEGMENTS,
    STATIC_SEGMENTS,
    SHAPE_SEGMENTS,
    RESERVED_SPACE_SLUGS,
    RESERVED_PROJECT_SLUGS
}
