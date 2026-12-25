'use strict';

const $ = (s, r = document) => r.querySelector(s);
// The Show tab: at a root alias (/light/, /laser/) ../show/ would land on a space named "show"; the Show desk is at
// /serverXR/show/ on every install (serverXR/src/index.js). Owner N6923, 2026-11-26.
document.querySelectorAll('a[data-show-tab]').forEach((a) => { if (/^\/(light|laser)(\/|$)/.test(location.pathname)) a.setAttribute('href', '/serverXR/show/'); });
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Names are typed by a person and land in innerHTML. Without this, a fixture called
// "Back <left>" simply loses its label everywhere, silently.
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Framed — the visualiser's desk half (RIG_BUILD.md §18): the ways out (di.iiii, ← project,
// Studio / Nodes / Projection) are the visualiser's own, not this pane's. Marked before the
// first render so style.css never paints them: on a phone the pane is ~240 px and those
// rows took all of it (MOXIR UI audit, 2026-10-01). A cross-origin parent throws: framed.
(() => {
  let framed = false;
  try { framed = window.self !== window.top; } catch (e) { framed = true; }
  if (framed) document.documentElement.classList.add('is-framed');
})();
// The top bar wraps to a different height on every width (a phone's is ~260px), and the Touch
// cue bar pins just under it: the bar's real height, kept in --topbar-h for style.css.
addEventListener('DOMContentLoaded', () => {
  const tb = document.querySelector('.topbar');
  if (!tb) return;
  const set = () => document.documentElement.style.setProperty('--topbar-h', Math.round(tb.getBoundingClientRect().height) + 'px');
  set();
  if (window.ResizeObserver) new ResizeObserver(set).observe(tb);
  else addEventListener('resize', set);
});
// Its one door out: the same desk in a window of its own, on Setup.
if (document.documentElement.classList.contains('is-framed')) {
  addEventListener('DOMContentLoaded', () => {
    const a = document.getElementById('fullDesk');
    if (a) { a.href = location.pathname + location.search + '#setup'; a.hidden = false; }
  });
}

let S = null;                  // last full state from the server
let DMX = {};                  // live buffers, polled fast
// The fan styles, in the order ../fan.js defines them (tests/test-wiring.js keeps the two equal).
const FAN_STYLES = ['line', 'reverse', 'centre', 'mirror', 'repeat', 'cluster', 'random'];
let sel = new Set();           // selected fixture ids, shared by every view
let page = 'setup';
let libProfile = 'rgb';
let gridUni = 0;
let activeGroup = 'all';
let activeScene = null;        // scene shown in the CONTROL detail pane
let sceneFilter = '';          // live filter over the scene bank — the library runs to hundreds
// Scene containers (banks, from the studio desk). Declared up here, with the rest of the page
// state, because showPage() can draw before the container code further down has run.
const UNFILED = 'unfiled';
let bankView = null;           // the open container on Control: a container id, 'unfiled', or null
try { bankView = localStorage.getItem('bankView') || null; } catch (e) {}
let touchBank = null;          // the open container on Touch — its own, so the phone cannot move the desk
try { touchBank = localStorage.getItem('touchBank') || null; } catch (e) {}
let pendingRename = null;      // a scene id whose tile opens in name-edit on its next render
let banksPostedAt = 0;         // pullState ignores replies requested before this — see there
let sceneSel = new Set();      // scenes multi-selected in the open container (shift/ctrl-click)
let sceneAnchor = null;        // where a shift-click range starts
let tool = 'select';
// Snap to grid: ON unless she switched it off on this browser (the studio desk's default —
// her lights, labels and objects then land on the lines the stage draws).
let snap = true;
try { snap = localStorage.getItem('lightdeskSnap') !== '0'; } catch (e) { /* private mode: on */ }
// The stage viewport: pan in screen pixels, zoom 0.01-4 — wide enough to fit a rig
// spread across the whole WORLD bound, not just the old fixed room. One per page: Setup,
// Control, the Stage page and Touch each keep their own pan, zoom, light size and tool, so
// zooming or picking the hand on one never moves another (Emily, 2026-11-27: "I want those
// 3 visualisations independent" — Setup and Control used to share one view, and the tool
// was one switch for every page). The rig itself (positions, selection) stays one rig.
const views = { setup: { x: 0, y: 0, zoom: 1 }, control: { x: 0, y: 0, zoom: 1 }, touch: { x: 0, y: 0, zoom: 1 }, stage: { x: 0, y: 0, zoom: 1 } };
// Select or Hand, per view. `tool` is the open page's, which is what every stage handler
// (app.js, objects.js, markers.js) reads — only the open page's stage takes a pointer.
const tools = { setup: 'select', control: 'select', stage: 'select' };
// Matches desk.js's WORLD — how far a fixture can be dragged from the room. Wide enough
// that arranging a real rig never hits an edge; the server clamps to the same bound
// regardless of what this page sends, so this is a UX courtesy, not the actual limit.
const WORLD = 1000;
let spaceHeld = false;   // Space + drag pans, like every canvas tool she uses
// The stage modules from the studio desk (objects.js, markers.js, video.js) ask for the view
// of the stage they draw on: viewOf(el) → {x, y, zoom}. Every stage helper resolves the view
// for the stage element it was handed.
// The view a stage element belongs to, by name: the page it sits on.
const viewName = (el) => {
  const pg = el && el.closest && el.closest('.page');
  const name = pg && pg.dataset.page;
  return views[name] ? name : 'control';
};
const viewOf = (el) => views[viewName(el)];
const slidersOf = (el) => $$('.zoom').filter((z) => viewOf(z) === viewOf(el));
// ONE grid step, in world units, shared by the lines the stage draws, the drag snap, the
// arrange tools and the objects and labels. It used to be three: lines every 40 screen px,
// fixtures snapping to 1/40 across and 1/24 down, objects to 1/40 — so a snapped light
// landed between the drawn lines. (The studio desk's GRID, 2026-09-03.)
const GRID = 0.05;
// eslint-disable-next-line no-unused-vars -- read by objects.js and markers.js
const snapv = (v) => Math.round(Math.round(v / GRID) * GRID * 1e6) / 1e6;
// Light size: how big the lights are drawn, per view, kept in THIS browser (never in the show —
// the Touch box on a phone wants small lights, the Stage page on a monitor wants big ones).
// 1 = the size the lights have always had (the studio desk's 34 x 30 px).
const NODE_SIZES = [0.5, 0.65, 0.8, 1, 1.25, 1.6, 2, 2.5];
const nodeSize = { setup: 1, control: 1, stage: 1, touch: 1 };
for (const k of Object.keys(nodeSize)) {
  try {
    // Setup and Control were one view ('desk') until 2026-11-27: each starts from that size.
    const saved = localStorage.getItem('lightdeskNodeSize.' + k) ?? ((k === 'setup' || k === 'control') ? localStorage.getItem('lightdeskNodeSize.desk') : null);
    const n = parseFloat(saved);
    if (NODE_SIZES.includes(n)) nodeSize[k] = n;
  } catch (e) { /* private mode */ }
}
// When this page last posted the stage objects / the stage labels (set by objects.js and
// markers.js): a poll asked for before that cannot know about it and must not put the old
// list back — a drag posts the whole list many times a second.
let objectsPostedAt = 0;
// When this page last changed a group fader (its APC40 / K2 faders): a poll asked before then, or one landing while such a
// change still waits in the MIDI queue, keeps the page's own group faders (review r2: else the poll brings the old level back).
let submastersTouchedAt = 0;
let markersPostedAt = 0;
let autoWhite = false;
let attrTab = 'Color';
let touchedAt = 0;
let structSig = '';
let attrSig = '';
let dragProfile = null;        // profile being dragged out of the library
let dragMove = null;           // patched fixture(s) being dragged to a new address
// A finger is down on the stage. pullState must not replace S.fixtures while a drag is
// in flight: the drag writes x/y optimistically, and a poll landing mid-gesture — or in
// the gap before pointerup — hands back the pre-drag positions, so the drop then SAVES
// the fixture back where it started. That is the "I have to place it several times" bug.
let stageDragging = false;
// Marquee selection repaints on every pointermove, and paintSelection() rebuilds the whole
// attribute editor — innerHTML plus a dozen listeners — each time. During the drag only the
// highlight needs to move; the editor is rebuilt once, on release.
let deferAttr = false;

// id -> fixture. The place and paint loops walked the DOM and matched each node with
// S.fixtures.find(), a linear scan per node, on every pointermove of every drag. Rebuilt
// only when the fixtures array is actually replaced (or grows/shrinks in place), so a drag
// mutating f.x on the existing objects never invalidates it.
let fxIdxArr = null;
let fxIdx = new Map();
function fxById(id) {
  if (fxIdxArr !== S.fixtures || fxIdx.size !== S.fixtures.length) {
    fxIdxArr = S.fixtures;
    fxIdx = new Map(S.fixtures.map((f) => [f.id, f]));
  }
  return fxIdx.get(id);
}

const ROLE_LABEL = {
  dimmer: 'Dimmer', dimmerFine: 'Dim fine',
  r: 'Red', g: 'Green', b: 'Blue', w: 'White', a: 'Amber', y: 'Yellow',
  uv: 'UV', lime: 'Lime', warm: 'Warm', cool: 'Cool',
  pan: 'Pan', tilt: 'Tilt', panFine: 'Pan fine', tiltFine: 'Tilt fine',
  strobe: 'Strobe', zoom: 'Zoom', focus: 'Focus', iris: 'Iris', frost: 'Frost', prism: 'Prism',
  gobo: 'Gobo', gobo2: 'Gobo 2', rotation: 'Rotate',
  macro: 'Macro', speed: 'P/T speed', auto: 'Auto', sound: 'Sound', control: 'Control',
  color: 'Color wheel',
};
// A custom profile may name its own channels. A laser's chart is Pattern, Size X, Scan
// speed — not aux1..aux7 — and a fader called "Aux 5" tells an operator nothing at all.
// The profile's own name wins; the generic table is the fallback, so nothing that has no
// custom name changes.
function roleLabel(role, profileName) {
  const p = profileName && S && S.profiles && S.profiles[profileName];
  return (p && p.labels && p.labels[role]) || ROLE_LABEL[role] || role;
}
const ROLE_COLOR = {
  dimmer: '#d8dadb', dimmerFine: '#6f7478',
  r: '#e2564a', g: '#4ec95f', b: '#4a7ce2', w: '#ffffff', a: '#f0a94f', y: '#e3d34a',
  uv: '#8a4ae2', lime: '#b6e34a', warm: '#ffd0a0', cool: '#cfe4ff',
  pan: '#9aa0a4', tilt: '#9aa0a4', panFine: '#6f7478', tiltFine: '#6f7478',
  strobe: '#a98ae0', zoom: '#7fb3c8', focus: '#7fb3c8', iris: '#7fb3c8', frost: '#7fb3c8', prism: '#7fb3c8',
  gobo: '#c8a87f', gobo2: '#c8a87f', rotation: '#c8a87f',
};
// The library's internal category keys are not display text. They were being rendered
// verbatim — block capitals with a leading underscore — in the first pane you look at.
const CAT_LABEL = { _GENERIC: 'Generic', _MOVING: 'Moving heads', _CUSTOM: 'Your fixtures' };

// Built-in colour palettes (from the studio desk). These are the interface's, not the show's —
// like the built-in fixture profiles, they are the same on every desk and are not written to
// show.json. Only palettes she makes herself persist (state.colors.palettes).
const PALETTES = [
  ['Black and white', ['#000000', '#808080', '#ffffff']],
  ['Basic', ['#ffffff', '#ff0000', '#ff8800', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff']],
  ['Pastel', ['#ff6f61', '#ffb27f', '#ffe9a8', '#bfe3b4', '#a8c8e8', '#c3b7e8', '#f4bcd8']],
  ['Temperature', ['#ff7a00', '#ff9d3d', '#ffbe7a', '#ffd6a8', '#ffe9cf', '#fff6ea']],
  ['Autumn', ['#f0e2b6', '#f5a623', '#d99a5b', '#e2622a', '#d63a1e']],
  ['Blue gradient', ['#7a1fd6', '#1b1b6e', '#1f5fd6', '#1f9fd6', '#22c9e8']],
  ['Condition of possibility', ['#ff5fa2', '#d94fd0', '#6a2fd0', '#5fbf2f', '#f0c419']],
  ['Fire', ['#f7e04a', '#f5a623', '#f07020', '#d93a1e', '#8e1508']],
  ['From blue to white', ['#1b4f66', '#2f7f99', '#6fb3c4', '#b7dbe0']],
  ['Grayscale', ['#111111', '#333333', '#555555', '#777777', '#999999', '#bbbbbb', '#dddddd', '#f2f2f2']],
  ['Liquid shape', ['#3a2fd0', '#6a2fd0', '#a52fd0', '#e02fa5', '#ef7a2f']],
  ['Magma', ['#1a0a12', '#4a1030', '#7a1a45', '#a83a6a', '#c95a9a', '#a06ad0', '#7a6ae0']],
  ['Pink gradient', ['#e8407a', '#f06a9a', '#f79ac0', '#fbc4da', '#fde3ee']],
  ['Retrowave', ['#f0245f', '#2a1030', '#7a1fd6', '#4a1a7a', '#f5c518']],
  ['Tropical', ['#2fd93a', '#a52fd0', '#e02020', '#2fd6b0', '#f0902f']],
  ['Vaporwave', ['#2a3ad6', '#f04ab0', '#a05fd6', '#2f9fe0', '#2fd6d0']],
];

let paletteName = 'Basic';   // which palette the swatch row is showing
let lastColor = '#ffffff';   // the colour last sent to the rig, for "+ add to favourites"
let favRemoveMode = false;   // ••• turns the favourites row into a remove row

// Built-ins first, then hers. Custom ones carry an id so they can be deleted.
function allPalettes() {
  const custom = ((S && S.colors && S.colors.palettes) || []).map((p) => [p.name, p.colors, p.id]);
  return [...PALETTES.map(([n, c]) => [n, c, null]), ...custom];
}
function activePalette() {
  const all = allPalettes();
  return all.find(([n]) => n === paletteName) || all[0];
}
function favorites() { return (S && S.colors && S.colors.favorites) || []; }

// Both halves are replace-whole, and the server merges by key — so saving a palette
// cannot drop the favourites and vice versa.
function postColors(patch) {
  if (!S.colors) S.colors = { favorites: [], palettes: [] };
  Object.assign(S.colors, patch);
  post('api/colors', patch);
}

// Which attribute tab each role belongs to. Anything not claimed here — including roles
// added later, or a profile with a channel name nobody has seen — is placed by its kind,
// so a new channel can never silently vanish from the editor.
const TABS = [
  ['Dimmer', ['dimmer', 'dimmerFine']],
  ['Color', ['r', 'g', 'b', 'w', 'a', 'y', 'uv', 'lime', 'warm', 'cool']],
  ['Position', ['pan', 'tilt', 'panFine', 'tiltFine']],
  // `color` here is the colour WHEEL (slots), not RGB - on wheel fixtures like the
  // beams it was landing in "Other" where nobody looks for it. Same for speed.
  ['Beam', ['strobe', 'color', 'speed', 'zoom', 'focus', 'iris', 'frost', 'prism']],
  ['Gobo', ['gobo', 'gobo2', 'rotation']],
];
// Which roles emit light, which carry the level, which are position — comes from the
// server (`roleKinds`), generated by the same code that decides the actual DMX, so this
// UI cannot fall behind the engine. Never hardcode a second copy here.
const kindOf = (role) => {
  const kinds = (S && S.roleKinds) || {};
  for (const [kind, roles] of Object.entries(kinds)) if (roles.includes(role)) return kind;
  return 'control';                      // matches engine.roleKind() for unknown roles
};
// r/g/b/warm/cool set the base colour; every other emitter adds on top of it.
const BASE_ROLES = new Set(['r', 'g', 'b', 'warm', 'cool']);
// What each secondary emitter adds to the colour the eye sees. Purely a rendering
// choice, so it lives here — but an emitter with no entry still lights the icon.
const EMITTER_MIX = {
  w: [0.92, 0.92, 0.92], a: [0.95, 0.62, 0.10], y: [0.85, 0.85, 0.00],
  uv: [0.42, 0.00, 0.86], lime: [0.72, 1.00, 0.24],
};
function emitterMix(role) {
  if (EMITTER_MIX[role]) return EMITTER_MIX[role];
  const hex = ROLE_COLOR[role];
  if (hex) { const c = parseHex(hex); return [c.r / 255, c.g / 255, c.b / 255]; }
  return [0.8, 0.8, 0.8];                // unknown emitter: dim white, so it still shows
}

/* =============== transport =============== */

async function post(url, body) {
  touchedAt = Date.now();
  const step = undoMark(url, body);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const reply = await r.json();
    // A saved scene's id is only known from the desk's answer: the undo step holds that id,
    // so its Ctrl+Z takes out exactly the scene she saved and nothing another client added.
    if (step && reply && reply.scene && reply.scene.id && /scenes\/save$/.test(url)) undoTouch(step, 'scenes', [reply.scene.id]);
    return reply;
  } catch (e) { return { error: String(e) }; }
}

// ---- Undo / redo: Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y --------------------------------------
// Ported from the studio desk (OneDrive\Desktop\studio, public/app.js) on 2026-11-27, when
// Emily found Ctrl+Z did nothing here: this desk had no undo at all. All of it lives in
// the page, so it needs no server change: every edit it puts back has a route already.
//
// A step is one gesture: the edits that arrive within 700 ms of each other (a fader drag,
// a colour pick, a group move) undo together. The "before" picture is a copy taken while
// the desk was quiet, because every edit path here changes S first and THEN posts, so a
// copy taken at post time would already hold the change. It is refreshed on every quiet
// poll and whenever a step closes, so an edit made on another device (the phone, a script)
// becomes part of the picture rather than being undone by her Ctrl+Z.
//
// Covered: fixture values and on/off, limits, stage positions, master, held channels, the
// rig and per-light FX, LFOs, audio settings, chase hold/fade/steps, scenes (save, update,
// rename, follow, delete), containers, stage objects and labels, colour FX, favourites
// and palettes, sets, the video box. Not covered: patching (add/remove/readdress a
// fixture, which asks first), tempo and Tap, blackout (a panic key, not an edit), layers.
const UNDO_MAX = 40;
const undoStack = [];
const redoStack = [];
let undoOpen = null;      // the step still collecting edits, until 700 ms of quiet
let undoTimer = null;
let undoQuiet = null;     // how the desk looked when it was last quiet
let undoApplying = false;
let undoShowKey = null;   // the show the history belongs to; another show starts a fresh one
const undoCopy = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const undoSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The rig effect without the tempo: Tap and the BPM field are transport, never undone.
const undoRigFx = (fx) => { if (!fx) return null; const { bpm, epoch, ...rest } = fx; return rest; };
// Scenes as the desk stores them. `live` and `missing` are worked out per poll from the patch,
// not part of the scene, and would make every scene look changed.
let undoScenesJson = '';
let undoScenesCopy = [];
function undoScenes() {
  const list = (S.scenes || []).map((s) => { const { live, missing, ...rest } = s; return rest; });
  const j = JSON.stringify(list);
  if (j !== undoScenesJson) { undoScenesJson = j; undoScenesCopy = JSON.parse(j); }
  return undoScenesCopy;   // shared between snapshots while nothing changes; never mutated
}
const UNDO_VIDEO_KEYS = ['x', 'y', 'w', 'h', 'mix', 'sample', 'anim', 'lfo', 'bright', 'contrast', 'speed', 'loopIn', 'loopOut'];
function undoVideo(v) {
  if (!v) return null;
  const out = {};
  for (const k of UNDO_VIDEO_KEYS) if (v[k] !== undefined) out[k] = undoCopy(v[k]);
  return out;
}
function editSnapshot() {
  return {
    fixtures: S.fixtures.map((f) => ({ id: f.id, on: f.on, values: { ...f.values }, limits: { ...(f.limits || {}) }, x: f.x, y: f.y, fx: f.fx ? f.fx.mode : null })),
    master: S.master,
    raw: { ...(S.raw || {}) },
    fx: undoRigFx(S.fx),
    lfos: undoCopy(S.lfos || []),
    audioCfg: undoCopy(S.audioCfg || null),
    chase: { holdMs: S.chase.holdMs, fadeMs: S.chase.fadeMs, sceneIds: [...(S.chase.sceneIds || [])] },
    scenes: undoScenes(),
    banks: undoCopy(S.banks || []),
    objects: undoCopy(S.objects || []),
    markers: undoCopy(S.markers || []),
    colorFx: undoCopy(S.colorFx || null),
    colors: undoCopy(S.colors || null),
    sets: undoCopy(S.sets || null),
    video: undoVideo(S.video),
  };
}
function undoRefreshQuiet() { if (S && !undoOpen && !undoApplying) undoQuiet = editSnapshot(); }
function undoClear() {
  undoStack.length = 0; redoStack.length = 0;
  clearTimeout(undoTimer); undoOpen = null;
  undoQuiet = null;
}
// A step puts back ONLY her own edit. Another tab, the phone or a script can write the show
// between her edit and her Ctrl+Z (on 2026-11-27 a session wiped the scenes and readdressed a
// light through the API), and a step that restored its whole "before" picture would have
// brought all of that back. So each step keeps WHERE it touched (a part of the show, and for
// the lights which ones), compares its own before and after there only, and writes those
// differences into the desk as it is NOW, merging lists by id. Everything else stays.
const UNDO_ALL = true;
function undoTouch(step, dom, ids) {
  const cur = step.touch.get(dom);
  if (cur === UNDO_ALL) return;
  if (ids == null || ids === UNDO_ALL) { step.touch.set(dom, UNDO_ALL); return; }
  const set = cur || new Set();
  for (const id of ids) set.add(id);
  step.touch.set(dom, set);
}
// Which posts are an edit, and what each one touches. A blackout is a panic key; Start/Stop
// of the chase is transport; tempo (Tap, BPM) is transport too.
const UNDO_ROUTES = {
  'api/fixture': (b, t) => { if (b.values != null) t('values', [b.id]); if (b.on != null) t('on', [b.id]); },
  'api/fixtures/all': (b, t) => { if (b.values != null) t('values'); if (b.on != null) t('on'); },
  'api/fixtures/limits': (b, t) => t('limits', b.ids || []),
  'api/fixtures/move': (b, t) => t('pos', (b.moves || []).map((m) => m.id)),
  'api/master': (b, t) => { if (b.master != null) t('master'); },
  'api/raw': (b, t) => t('raw'),
  'api/fx': (b, t) => {
    if (Array.isArray(b.ids)) { t('ffx', b.ids); return; }
    if (['mode', 'depth', 'spatial', 'exclude', 'enabled'].some((k) => b[k] != null)) t('fx');
    if (b.all) t('ffx');
  },
  'api/lfos': (b, t) => t('lfos'),
  'api/audiocfg': (b, t) => t('audioCfg'),
  'api/chase': (b, t) => { if (b.holdMs != null || b.fadeMs != null || Array.isArray(b.sceneIds)) t('chase'); },
  // A recall changes the look as a whole: the lights, the effects, the held channels.
  'api/scenes/recall': (b, t) => { for (const d of ['values', 'on', 'fx', 'ffx', 'lfos', 'audioCfg', 'colorFx', 'objects', 'raw']) t(d); },
  // Scenes by id: a step only ever adds, edits or brings back the scenes she touched. A save's
  // id arrives with the desk's answer (see post()); until then the step holds no scene.
  'api/scenes/save': (b, t) => t('scenes', []),
  'api/scenes/update': (b, t) => t('scenes', [b.id]),
  'api/scenes/follow': (b, t) => t('scenes', [b.id]),
  'api/scenes/remove': (b, t) => { t('scenes', Array.isArray(b.ids) ? b.ids : [b.id]); t('chase'); },   // the desk drops it from the chase too
  'api/scenes/replace': (b, t) => { t('scenes'); t('chase'); },
  'api/banks': (b, t) => t('banks'),
  'api/objects': (b, t) => t('objects'),
  'api/markers': (b, t) => t('markers'),
  'api/colorfx': (b, t) => t('colorFx'),
  'api/colors': (b, t) => t('colors'),
  'api/sets': (b, t) => t('sets'),
  'api/video': (b, t) => { if (UNDO_VIDEO_KEYS.some((k) => b[k] != null)) t('video'); },
};
// A step closes 700 ms after its last post. Its "after" is the page's picture then, and it is
// read again from the desk on the next quiet poll (`settle`): a scene recall, for one, changes
// the lights on the desk without changing the page first, so only the desk knows the after.
function undoClose() {
  if (undoOpen) { undoOpen.after = editSnapshot(); undoOpen.settle = true; undoOpen = null; }
  undoRefreshQuiet();
}
function undoSettle() {
  if (undoOpen || undoApplying) return;
  const top = undoStack[undoStack.length - 1];
  if (top && top.settle) { top.after = editSnapshot(); top.settle = false; }
}
function undoMark(url, body) {
  if (undoApplying || !S) return;
  const route = UNDO_ROUTES[String(url).replace(/^\//, '')];
  if (!route) return;
  const hits = [];
  route(body || {}, (dom, ids) => hits.push([dom, ids]));
  if (!hits.length) return;
  if (!undoOpen) {
    undoOpen = { before: undoQuiet || editSnapshot(), after: null, touch: new Map() };
    undoStack.push(undoOpen);
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0;   // a new edit after an undo forks the history; the old branch goes
  }
  for (const [dom, ids] of hits) undoTouch(undoOpen, dom, ids);
  clearTimeout(undoTimer);
  undoTimer = setTimeout(undoClose, 700);
  return undoOpen;
}
// Undo a step's change to a list, by id, on the list as it is now: what the step added goes,
// what it edited goes back to how it was, what it removed comes back after the neighbour it
// followed, and a step that reordered puts the order back. Items it never touched stay.
// `only` (a Set of ids) limits it to those items: the scenes a step knows it touched.
function undoMergeList(cur, target, changed, idOf = (x) => x && x.id, only = null) {
  const tMap = new Map(target.map((x) => [idOf(x), x]));
  const cMap = new Map(changed.map((x) => [idOf(x), x]));
  const mine = (id) => !only || only.has(id);
  const out = cur
    .filter((x) => !(mine(idOf(x)) && cMap.has(idOf(x)) && !tMap.has(idOf(x))))
    .map((x) => {
      const id = idOf(x);
      return mine(id) && tMap.has(id) && cMap.has(id) && !undoSame(tMap.get(id), cMap.get(id)) ? tMap.get(id) : x;
    });
  target.forEach((x, i) => {
    const id = idOf(x);
    if (!mine(id) || cMap.has(id) || out.some((y) => idOf(y) === id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.findIndex((y) => idOf(y) === idOf(target[j]));
      if (k !== -1) { at = k + 1; break; }
    }
    out.splice(at, 0, x);
  });
  const tOrder = target.map(idOf).filter((id) => cMap.has(id));
  const cOrder = changed.map(idOf).filter((id) => tMap.has(id));
  if (!only && !undoSame(tOrder, cOrder)) {
    const shared = new Set(tOrder);
    const slots = [];
    out.forEach((x, i) => { if (shared.has(idOf(x))) slots.push(i); });
    const present = new Set(out.map(idOf));
    const order = tOrder.filter((id) => present.has(id));
    const byId = new Map(out.map((x) => [idOf(x), x]));
    slots.forEach((slot, k) => { out[slot] = byId.get(order[k]); });
  }
  return out;
}
// The keys of an object that differ between the step's two pictures, with the target's value.
function undoPatch(target, changed) {
  const patch = {};
  const t = target || {}, c = changed || {};
  for (const k of new Set([...Object.keys(t), ...Object.keys(c)])) if (!undoSame(t[k], c[k])) patch[k] = undoCopy(t[k]);
  return patch;
}
// Take the desk from `changed` back to `target`, only where `touch` says the step reached.
// Scenes go first: the chase and the containers name scenes, and the desk drops names it does
// not know. Returns the desk's refusals, said on the status line by undoStep.
async function undoApply(target, changed, touch) {
  const errors = [];
  const note = (r) => { if (r && r.error) errors.push(r.error); return r; };
  const has = (d) => touch.has(d);
  const reaches = (d, id) => { const s = touch.get(d); return s === UNDO_ALL || !!(s && s.has(id)); };
  if (has('scenes')) {
    const cur = (S.scenes || []).map((s) => { const { live, missing, ...rest } = s; return rest; });
    const only = touch.get('scenes');
    const merged = undoMergeList(cur, target.scenes, changed.scenes, undefined, only === UNDO_ALL ? null : only);
    if (!undoSame(merged, cur)) note(await post('api/scenes/replace', { scenes: merged }));
  }
  const posts = [];
  const moves = [];
  const fxBack = new Map();   // per-light effect to put back → its lights
  const tFix = new Map(target.fixtures.map((f) => [f.id, f]));
  const cFix = new Map(changed.fixtures.map((f) => [f.id, f]));
  for (const f of S.fixtures) {
    const t = tFix.get(f.id), c = cFix.get(f.id);
    if (!t || !c) continue;   // patched or unpatched since: not this step's to touch
    const values = {};
    if (reaches('values', f.id)) {
      for (const k of new Set([...Object.keys(t.values), ...Object.keys(c.values)])) {
        if (t.values[k] !== c.values[k]) values[k] = t.values[k] ?? 0;
      }
    }
    const on = reaches('on', f.id) && t.on !== c.on ? t.on : null;
    if (Object.keys(values).length || on != null) {
      Object.assign(f.values, values);
      const body = { id: f.id, values };
      if (on != null) { f.on = on; body.on = on; }
      posts.push(post('api/fixture', body).then(note));
    }
    if (reaches('limits', f.id)) {
      const lim = undoPatch(t.limits, c.limits);
      if (Object.keys(lim).length) { f.limits = { ...(f.limits || {}), ...lim }; posts.push(post('api/fixtures/limits', { ids: [f.id], limits: lim }).then(note)); }
    }
    if (reaches('pos', f.id) && (t.x !== c.x || t.y !== c.y)) { f.x = t.x; f.y = t.y; moves.push({ id: f.id, x: t.x, y: t.y }); }
    if (reaches('ffx', f.id) && t.fx !== c.fx) {
      const mode = t.fx || 'rig';
      if (!fxBack.has(mode)) fxBack.set(mode, []);
      fxBack.get(mode).push(f.id);
      if (t.fx) f.fx = { mode: t.fx }; else delete f.fx;
    }
  }
  if (moves.length) { placeStages(); posts.push(post('api/fixtures/move', { moves }).then(note)); }
  // The rig effect before the per-light ones, and never with {all}, which would clear those.
  if (has('fx')) {
    const patch = undoPatch(target.fx, changed.fx);
    if (Object.keys(patch).length) { S.fx = { ...S.fx, ...patch }; note(await post('api/fx', patch)); }
  }
  for (const [mode, ids] of fxBack) posts.push(post('api/fx', { mode, ids }).then(note));
  if (has('master') && target.master !== changed.master) { S.master = target.master; posts.push(post('api/master', { master: target.master }).then(note)); }
  if (has('raw')) {
    const channels = [];
    for (const k of new Set([...Object.keys(target.raw), ...Object.keys(changed.raw)])) {
      if (target.raw[k] === changed.raw[k]) continue;
      const [u, c] = k.split(':').map(Number);
      channels.push({ universe: u, channel: c, value: target.raw[k] ?? null });   // null lets go of the hold
      if (target.raw[k] == null) delete S.raw[k]; else S.raw[k] = target.raw[k];
    }
    if (channels.length) posts.push(post('api/raw', { channels }).then(note));
  }
  // LFOs carry no id, so a step that changed them puts the list back whole.
  if (has('lfos') && !undoSame(target.lfos, changed.lfos)) { S.lfos = undoCopy(target.lfos); posts.push(post('api/lfos', { lfos: target.lfos }).then(note)); }
  if (has('audioCfg')) {
    const patch = undoPatch(target.audioCfg, changed.audioCfg);
    if (Object.keys(patch).length) { S.audioCfg = { ...(S.audioCfg || {}), ...patch }; posts.push(post('api/audiocfg', patch).then(note)); }
  }
  if (has('chase')) {
    const body = {};
    if (target.chase.holdMs !== changed.chase.holdMs) body.holdMs = target.chase.holdMs;
    if (target.chase.fadeMs !== changed.chase.fadeMs) body.fadeMs = target.chase.fadeMs;
    const cur = S.chase.sceneIds || [];
    const ids = undoMergeList(cur, target.chase.sceneIds, changed.chase.sceneIds, (x) => x);
    if (!undoSame(ids, cur)) body.sceneIds = ids;
    if (Object.keys(body).length) { Object.assign(S.chase, body); posts.push(post('api/chase', body).then(note)); }
  }
  for (const [dom, route, key] of [['banks', 'api/banks', 'banks'], ['objects', 'api/objects', 'objects'], ['markers', 'api/markers', 'markers'], ['sets', 'api/sets', 'sets']]) {
    if (!has(dom)) continue;
    const cur = S[key] || [];
    const merged = undoMergeList(cur, target[dom] || [], changed[dom] || []);
    if (!undoSame(merged, cur)) { S[key] = merged; posts.push(post(route, { [key]: merged }).then(note)); }
  }
  if (has('colorFx')) {
    const patch = undoPatch(target.colorFx, changed.colorFx);
    if (Object.keys(patch).length) { S.colorFx = { ...(S.colorFx || {}), ...patch }; posts.push(post('api/colorfx', patch).then(note)); }
  }
  if (has('colors')) {
    const patch = undoPatch(target.colors, changed.colors);
    if (Object.keys(patch).length) { S.colors = { ...(S.colors || {}), ...patch }; posts.push(post('api/colors', patch).then(note)); }
  }
  // The video box's place and mix only: undo never switches the video on or off behind her back.
  if (has('video') && S.video) {
    const patch = undoPatch(target.video, changed.video);
    if (Object.keys(patch).length) { Object.assign(S.video, patch); posts.push(post('api/video', patch).then(note)); }
  }
  await Promise.all(posts);
  return errors;
}
// What a step changed, in words, for the status line: "Undone" alone left her guessing what a
// Ctrl+Z had taken back (2026-11-27: three new scenes went, and it looked like undo did nothing).
function undoWhat(target, changed, touch) {
  const parts = [];
  const lights = (n) => `${n} light${n === 1 ? '' : 's'}`;
  const tFix = new Map(target.fixtures.map((f) => [f.id, f]));
  const cFix = new Map(changed.fixtures.map((f) => [f.id, f]));
  const count = (dom, differs) => {
    const s = touch.get(dom);
    if (!s) return 0;
    const ids = s === UNDO_ALL ? [...cFix.keys()] : [...s];
    return ids.filter((id) => tFix.has(id) && cFix.has(id) && differs(tFix.get(id), cFix.get(id))).length;
  };
  let n;
  if ((n = count('values', (a, b) => !undoSame(a.values, b.values)) || count('on', (a, b) => a.on !== b.on))) parts.push(`the values on ${lights(n)}`);
  if ((n = count('limits', (a, b) => !undoSame(a.limits, b.limits)))) parts.push(`the limits on ${lights(n)}`);
  if ((n = count('pos', (a, b) => a.x !== b.x || a.y !== b.y))) parts.push(`where ${lights(n)} sit`);
  if ((n = count('ffx', (a, b) => a.fx !== b.fx))) parts.push(`the FX on ${lights(n)}`);
  if (touch.has('scenes')) {
    const s = touch.get('scenes');
    const mine = (id) => s === UNDO_ALL || s.has(id);
    const tS = new Map(target.scenes.map((x) => [x.id, x]));
    const cS = new Map(changed.scenes.map((x) => [x.id, x]));
    const q = (x) => `"${x.name}"`;
    const out = changed.scenes.filter((x) => mine(x.id) && !tS.has(x.id)).map(q);
    const back = target.scenes.filter((x) => mine(x.id) && !cS.has(x.id)).map(q);
    const edit = target.scenes.filter((x) => mine(x.id) && cS.has(x.id) && !undoSame(x, cS.get(x.id))).map(q);
    if (out.length) parts.push(`scene${out.length === 1 ? '' : 's'} ${out.join(', ')} taken out`);
    if (back.length) parts.push(`scene${back.length === 1 ? '' : 's'} ${back.join(', ')} back`);
    if (edit.length) parts.push(`scene${edit.length === 1 ? '' : 's'} ${edit.join(', ')} as before`);
  }
  const named = [['master', 'master'], ['raw', 'held channels'], ['fx', 'the rig FX'], ['lfos', 'LFOs'], ['audioCfg', 'audio'],
    ['chase', 'the chase'], ['banks', 'containers'], ['objects', 'stage objects'], ['markers', 'labels'], ['colorFx', 'colour FX'],
    ['colors', 'favourites'], ['sets', 'sets'], ['video', 'the video box']];
  for (const [dom, word] of named) if (touch.has(dom) && !undoSame(target[dom], changed[dom])) parts.push(word);
  return parts.join(', ');
}
async function undoStep(from, to, label) {
  if (undoApplying) return;
  if (undoOpen) { clearTimeout(undoTimer); undoClose(); }   // a gesture still open closes now
  // Not settled yet: ask the desk first, so the step knows what its edit really did there.
  const top = from[from.length - 1];
  if (top && top.settle) {
    const wait = 750 - (Date.now() - touchedAt);   // a poll inside the busy window keeps the page's own lights
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    undoApplying = true;
    try { await pullState(); } finally { undoApplying = false; }
    top.after = editSnapshot(); top.settle = false;
  }
  const entry = from.pop();
  if (!entry) { say(label === 'Undo' ? 'Nothing to undo' : 'Nothing to redo'); return; }
  if (!entry.after) entry.after = editSnapshot();
  to.push({ before: entry.after, after: entry.before, touch: entry.touch });
  const what = undoWhat(entry.before, entry.after, entry.touch);
  undoApplying = true;
  undoApply(entry.before, entry.after, entry.touch).then((failed) => {
    undoApplying = false;
    undoQuiet = editSnapshot();
    structSig = '';
    pullState();
    if (failed.length) say(`${label} was only partly done — ${failed.join('; ')}`, true);
  }, (err) => { undoApplying = false; say(`${label} failed — ${(err && err.message) || err}`, true); });
  say(what ? `${label === 'Undo' ? 'Undone' : 'Redone'}: ${what}${label === 'Undo' ? ' — Ctrl+Y puts it back' : ''}`
    : `${label === 'Undo' ? 'Undone' : 'Redone'} — nothing in it had changed`);
}
const undo = () => undoStep(undoStack, redoStack, 'Undo');
const redo = () => undoStep(redoStack, undoStack, 'Redo');

const pending = new Map();
let flushTimer = null;
let lastFlush = 0;
function flushFixtures() {
  flushTimer = null;
  lastFlush = Date.now();
  const jobs = [...pending.values()]; pending.clear();
  jobs.forEach((j) => post('api/fixture', j));
}
function queueFixture(id, patch) {
  const cur = pending.get(id) || { id, values: {} };
  if (patch.values) Object.assign(cur.values, patch.values);
  if (patch.on != null) cur.on = patch.on;
  pending.set(id, cur);
  touchedAt = Date.now();
  // Leading edge first: the FIRST movement of a burst goes out immediately, so the rig
  // answers the moment the fader starts moving. The trailing timer only coalesces the
  // rest of the drag — the debounce used to sit in front of every gesture, which is
  // 40ms of lag paid before anything else even starts.
  if (!flushTimer) {
    if (Date.now() - lastFlush > 60) flushFixtures();
    else flushTimer = setTimeout(flushFixtures, 25);
  }
}

// One place to say something to the person, whichever page they are on. Refusals used to
// be written into #patchHint, which lives in the Setup library pane — so pressing a button
// on Control and being refused printed the reason on a page she was not looking at.
let sayTimer = null;
let menuOpen = false;
function say(text, bad) {
  menuOpen = false;   // a message outranks the status readout
  const s = $('#statusStrip');
  s.hidden = false;
  s.textContent = text;
  s.classList.toggle('bad', !!bad);
  clearTimeout(sayTimer);
  // Long enough to read, short enough not to become wallpaper. A message that never
  // expires is one you stop seeing, which is how the offline banner went wrong.
  sayTimer = setTimeout(() => { s.hidden = true; s.classList.remove('bad'); }, bad ? 9000 : 4000);
}

// The status line FLOATS. It used to sit between the header and the page, so every message
// pushed the whole desk down ~14 px for four seconds and a second quick click landed where the
// button had been (found 2026-11-27: Reverse then Mirror on the WLED tab, Mirror missed).
// Now it never takes space: on a wide screen it sits in the empty middle of the header's tool
// row, right of Save scene; where that row has no room (a phone) it lies over the top edge of
// the page. Clicks go through it either way.
function placeStatusStrip() {
  const s = $('#statusStrip');
  if (s.hidden) return;
  const hb = document.querySelector('header').getBoundingClientRect();
  const save = $('#saveNow');
  const sb = save && save.offsetParent ? save.getBoundingClientRect() : null;
  let right = hb.right - 8;
  if (sb) {
    for (const p of $$('header .pills > *')) {
      if (p.hidden || !p.offsetParent) continue;
      const r = p.getBoundingClientRect();
      if (Math.abs(r.top - sb.top) < sb.height && r.left > sb.right) right = Math.min(right, r.left - 12);
    }
  }
  const left = sb ? sb.right + 16 : 0;
  s.classList.add('floating');
  if (sb && right - left >= 260) {
    s.classList.add('inbar');
    Object.assign(s.style, { left: left + 'px', top: sb.top + 'px', width: (right - left) + 'px', height: sb.height + 'px', lineHeight: sb.height + 'px' });
  } else {
    s.classList.remove('inbar');
    Object.assign(s.style, { left: '0px', top: hb.bottom + 'px', width: '100%', height: '', lineHeight: '' });
  }
}
new MutationObserver(placeStatusStrip).observe($('#statusStrip'), { attributes: true, attributeFilter: ['hidden'], childList: true, characterData: true });
window.addEventListener('resize', placeStatusStrip);

// A single dropped fetch — a lid closing, a wifi blip — is not an offline server, and a
// banner that latches on forever trains you to ignore the banner.
let pollFails = 0;

// What this desk can do. `S.caps` may be absent: that is the full desk.
const cap = (name) => window.deskCaps.cap(S && S.caps, name, window.isSecureContext);
function applyCaps() {
  $$('[data-cap]').forEach((el) => el.classList.toggle('capoff', !cap(el.dataset.cap)));
  // A hidden page must not stay the open one: a bookmark to #midi on a desk without MIDI.
  const open = document.querySelector('.page.is-active');
  if (open && open.classList.contains('capoff')) { location.hash = 'setup'; showPage('setup'); }
}
// A state the page cannot draw is said on its own line and never counts as the desk being
// offline; the last good state stays on screen until a drawable one arrives.
function renderNote(text) {
  const n = $('#renderNote');
  n.hidden = !text;
  n.textContent = text || '';
}
// THE LOOK ON AIR, as the desk says it (state.onAir, GET api/onair: the top layer that is on, above 0, holding
// a look, from any source). `at` is when the request that told us was SENT: a reply asked earlier than the one
// we hold is dropped, so a slow old answer can never put an old look back. The pads light by this.
const onAirNow = { lookId: '', at: 0, known: false, blackout: false };
let layersAskedAt = 0;   // fallback for a desk that does not send onAir: when the layers we hold were asked for
function applyOnAir(a, askedAt) {
  if (!a || typeof a !== 'object' || !(askedAt > onAirNow.at)) return false;
  const id = typeof a.lookId === 'string' ? a.lookId : '';
  const changed = !onAirNow.known || id !== onAirNow.lookId || !!a.blackout !== onAirNow.blackout;
  onAirNow.lookId = id; onAirNow.at = askedAt; onAirNow.known = true; onAirNow.blackout = !!a.blackout;
  return changed;
}
async function pullState() {
  try {
    const askedAt = Date.now();
    // Say which looks we hold: while they are unchanged the desk leaves them out (42 MB on a big show).
    // The rev and the list are taken when the request is SENT: polls overlap, and a reply that lands after a newer one
    // must be matched against what this request asked about, not against whatever S holds by then.
    const heldRev = S && Array.isArray(S.looks) ? S.looksRev : null;
    const heldLooks = heldRev != null ? S.looks : null;
    const reply = await fetch(heldRev != null ? 'api/state?looksRev=' + encodeURIComponent(heldRev) : 'api/state');
    const next = await reply.json();
    // looks left out and the rev still the one we sent: keep the list we sent it for (an older desk sends no looksRev and always sends looks).
    if (next && !('looks' in next) && heldLooks && next.looksRev === heldRev) next.looks = (S && S.looksRev === heldRev && Array.isArray(S.looks)) ? S.looks : heldLooks;
    // A reply is not yet proof the desk is fine: the counter resets only once it has drawn.
    const wasOffline = pollFails >= 2;
    // Opened for one space while the desk runs another show: say which, and keep what is
    // drawn rather than drawing the other show under this space's name.
    if (reply.status === 409 && next && next.show) { paintShow(next.show); return; }
    // stageDragging has no timeout on purpose: a careful placement takes longer than
    // the 700ms window, and the guard must last exactly as long as the finger is down.
    // A reply that was REQUESTED before our last container save cannot know about it —
    // the 700ms busy window below is shorter than the poll interval, so such a reply
    // landed, put the old list back, and the next replace-whole save shipped the old
    // list (a rename lost; once, a container vanished). Compare request times, not ages.
    if (S && askedAt < banksPostedAt) next.banks = S.banks;
    if (S && askedAt < objectsPostedAt) next.objects = S.objects;
    if (S && askedAt < markersPostedAt) next.markers = S.markers;
    if (S && S.submasters && (askedAt < submastersTouchedAt || midiFlushing || [...midiPending.keys()].some((k) => k.startsWith('api/submaster:')))) next.submasters = S.submasters;
    const busy = !!S && (stageDragging || Date.now() - touchedAt < 700);
    const first = !S;
    if (busy) {
      next.fixtures = S.fixtures; next.master = S.master; next.raw = S.raw; next.rawOwners = S.rawOwners;
      // The LFO and audio panels edit these optimistically the same way the faders do —
      // without this a poll landing mid-drag snaps a slider back to its pre-edit value.
      if (S.lfos) next.lfos = S.lfos;
      if (S.audioCfg) next.audioCfg = S.audioCfg;
      if (S.sets) next.sets = S.sets;   // the set builder edits optimistically too
      // Layer faders are dragged, and the drag writes S.layers optimistically before the
      // throttled POST lands. Without this a poll arriving mid-gesture hands back the
      // desk's pre-drag level and the fader jumps out from under the finger.
      if (S.layers) next.layers = S.layers;
      // Containers are replace-whole too: two drops a second apart, and a poll that left before
      // the first save came back after it — the second save was then built on the stale copy.
      if (S.banks) next.banks = S.banks;
      if (S.colors) next.colors = S.colors;   // favourites and palettes are replace-whole edits too
      if (S.objects) next.objects = S.objects;   // stage objects and labels are edited the same way
      if (S.markers) next.markers = S.markers;
    }
    const lastGood = S;
    S = next;
    midiLiveArrived();
    // Not held back by the busy guard: it is the desk's own fact, not a fader this page is dragging.
    if (next.onAir) applyOnAir(next.onAir, askedAt);
    else if (!busy) layersAskedAt = askedAt;
    // A scene was picked by hand somewhere (this page, a key, another surface): the K2 look went back to the scene's.
    // Not while the controller is mid-gesture: this reply may predate a move still on its way, so wait a poll.
    const k2Seq = next.live ? next.live.seq : null;
    if (k2Seq != null && k2SeenSeq != null && k2Seq !== k2SeenSeq && !busy) k2SceneReset(next.live);
    if (k2Seq != null && (k2SeenSeq == null || !busy)) k2SeenSeq = k2Seq;
    // Undo history belongs to one show: opening another (or a space's) starts it fresh.
    const showKey = next.show ? `${next.show.space || ''}|${next.show.file || ''}` : '';
    if (undoShowKey !== null && showKey !== undoShowKey) undoClear();
    undoShowKey = showKey;
    if (!busy) { undoSettle(); undoRefreshQuiet(); }   // the last step's "after", and the "before" for the next
    // The desk's clock, so stage objects and the video box are drawn where the engine has them
    // (objects.js objClockSample; the server stamps serverNow on every state).
    if (Number.isFinite(next.serverNow) && typeof window.objClockSample === 'function') window.objClockSample(next.serverNow, askedAt, Date.now());
    try {
      // Selection is pruned against what actually exists. With the desk open on two clients
      // (laptop + phone), an unpatch on one left ghost ids selected on the other — actions
      // stayed correct because selectedFixtures() filters, but the header counted fixtures
      // that were not there, which is a status line lying.
      if (!busy && sel.size) {
        const alive = new Set(S.fixtures.map((f) => f.id));
        for (const id of [...sel]) if (!alive.has(id)) sel.delete(id);
      }
      // start with everything selected, so the faders do something the moment you open it
      if (first && !sel.size) S.fixtures.forEach((f) => sel.add(f.id));
      renderAll(busy);
    } catch (e) {
      // The desk answered; this page cannot draw what it said. Not a network failure: the
      // counter stays as it was, the last good state stays on screen, and the page says why.
      S = lastGood;
      pollFails = window.deskCaps.nextFails(pollFails, 'render');
      renderNote(window.deskCaps.unreadable(e, next));
      console.error('renderAll threw on the desk\'s state:', e);
      return;
    }
    DMX = next.dmx || DMX;
    pollFails = window.deskCaps.nextFails(pollFails, 'drawn');
    renderNote('');
    if (wasOffline) say('back in touch with the desk');
    applyCaps();
    dmxFeed.setAllowed(streamWanted());
  } catch (e) {
    // Latch only after it has really gone, and then keep saying it until it comes back:
    // this one does NOT expire, because a desk that is not answering is not a passing note.
    pollFails = window.deskCaps.nextFails(pollFails, 'network');
    if (pollFails >= 2) {
      clearTimeout(sayTimer);
      const s = $('#statusStrip');
      s.hidden = false;
      s.classList.add('bad');
      s.textContent = 'server offline — is node server.js still running? The rig is holding its last frame.';
    }
  }
}

// The live DMX comes from the desk's pushed stream when it offers one (`caps.stream`, absent =
// the full desk, which has it), and from this 10 Hz poll when it does not or the stream goes
// quiet; dmxfeed.js holds that rule. Either way the same painters run on the same DMX object.
async function fetchDmx() {
  if (document.hidden || !S) return null;
  try { return (await (await fetch('api/dmx')).json()).dmx || null; } catch (e) { return null; }   // the slow poll reports it
}
function paintDmx(dmx) {
  DMX = dmx;
  paintStage();
  paintTouchColours();
  paintSelList();
  syncAttr();
  if (page === 'fader') syncFaders();
}
const dmxFeed = window.dmxFeed.createFeed({
  open: (url) => new EventSource(url),
  poll: fetchDmx,
  onUpdate: paintDmx,
});
// Is the stream on? Needs the page to have EventSource and the desk not to have said no.
const streamWanted = () => typeof EventSource === 'function' && !!S && cap('stream');

/* =============== colour =============== */

const hx = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
const parseHex = (h) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const cssRgb = (c) => `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;

// What a fixture is ACTUALLY emitting, read back out of the live DMX buffers.
// This is the light imitation: whatever is on the wire is what you see.
function liveColor(f) {
  const chans = (S.profiles[f.profile] || {}).channels || [];
  return colourOfLamp(chans, window.deskColour.frameValues(f, chans, DMX));
}
// One colour rule for the Control stage and the Touch page (colour.js): the emitters the desk names,
// each mixed by emitterMix.
function colourOfLamp(chans, v) {
  const emitters = (S.roleKinds && S.roleKinds.emitter) || Object.keys(EMITTER_MIX);
  return window.deskColour.colourOfValues(chans, v, emitters, emitterMix);
}

function profileOf(f) { return S.profiles[f.profile] || { channels: [] }; }
function selectedFixtures() { return S.fixtures.filter((f) => sel.has(f.id)); }

// Roles present across the selection, in profile order.
function selectedRoles() {
  const out = [];
  for (const f of selectedFixtures()) {
    const ch = profileOf(f).channels;
    for (const r of (ch.includes('dimmer') ? ch : ['dimmer', ...ch])) if (!out.includes(r)) out.push(r);
  }
  return out;
}

function setRole(role, value) {
  for (const f of selectedFixtures()) {
    const ch = profileOf(f).channels;
    if (role !== 'dimmer' && !ch.includes(role)) continue;
    f.values[role] = value;
    queueFixture(f.id, { values: { [role]: value }, on: true });
  }
}

// Set colour on the selection. With auto-white on, fixtures that have a white channel
// get the common part of the colour moved onto it — the usual RGBW conversion.
function applyColor(hexColor) {
  lastColor = hexColor;   // what "+ add to favourites" will store
  const c = parseHex(hexColor);
  for (const f of selectedFixtures()) {
    const ch = profileOf(f).channels;
    if (!ch.includes('r')) continue;
    const v = { ...c };
    if (autoWhite && ch.includes('w')) {
      const w = Math.min(c.r, c.g, c.b);
      Object.assign(v, { r: c.r - w, g: c.g - w, b: c.b - w, w });
    }
    Object.assign(f.values, v);
    queueFixture(f.id, { values: v, on: true });
  }
  syncAttr(true);
}

/* =============== library =============== */

// "rgbl" tells you nothing unless you already know the convention, and the library is the
// first thing you touch. Decode it from the profile's own channel list — same ROLE_LABEL
// the attribute editor uses, so there is no second name mapping to drift out of step.
function decodeProfile(name) {
  const ch = (S.profiles[name] || {}).channels || [];
  return ch.map((r) => roleLabel(r, name)).join(' · ');
}

/* =============== fixture builder =============== */

// Channels offered as one-click chips. Anything not here can still be typed — an unknown
// role becomes a plain pass-through fader, so "haze" works without us knowing what it is.
const BUILDER_ROLES = [
  'dimmer', 'r', 'g', 'b', 'w', 'a', 'y', 'uv', 'lime', 'warm', 'cool',
  'pan', 'tilt', 'panFine', 'tiltFine', 'dimmerFine',
  'strobe', 'zoom', 'focus', 'iris', 'frost', 'prism',
  'gobo', 'gobo2', 'rotation', 'macro', 'speed', 'sound', 'control',
];

let bChans = [];            // channels being composed, in order
let bEditing = null;        // name of the custom profile being edited, or null
let libMulti = new Set();   // ctrl-clicked profiles waiting to be combined

function openBuilder(channels, editing) {
  bChans = [...channels];
  bEditing = editing || null;
  $('#builderTitle').textContent = bEditing ? `Edit ${bEditing}` : 'New fixture';
  $('#builderName').value = bEditing || '';
  $('#builderDelete').hidden = !bEditing;
  $('#builderErr').textContent = '';
  $('#builder').hidden = false;
  renderBuilder();
  $('#builderName').focus();
}

function closeBuilder() {
  $('#builder').hidden = true;
  bChans = []; bEditing = null;
}

function renderBuilder() {
  const list = $('#builderChans');
  list.innerHTML = bChans.length
    ? bChans.map((role, i) => `<div class="bchan">
        <span class="bnum">${i + 1}</span>
        <i class="bdot" style="background:${ROLE_COLOR[role] || '#6f7478'}"></i>
        <span class="bname">${esc(ROLE_LABEL[role] || role)}</span>
        <span class="brole">${esc(role)}</span>
        <button class="bmv" data-up="${i}" title="Move earlier"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="bmv" data-dn="${i}" title="Move later"${i === bChans.length - 1 ? ' disabled' : ''}>↓</button>
        <button class="bmv" data-rm="${i}" title="Remove">✕</button>
      </div>`).join('')
    : '<p class="muted" style="padding:6px 2px">No channels yet — add some below.</p>';

  $$('.bmv', list).forEach((b) => b.addEventListener('click', () => {
    const { up, dn, rm } = b.dataset;
    if (up != null) { const i = +up; [bChans[i - 1], bChans[i]] = [bChans[i], bChans[i - 1]]; }
    else if (dn != null) { const i = +dn; [bChans[i + 1], bChans[i]] = [bChans[i], bChans[i + 1]]; }
    else bChans.splice(+rm, 1);
    renderBuilder();
  }));

  if (!$('#builderChips').children.length) {
    $('#builderChips').innerHTML = BUILDER_ROLES.map((r) =>
      `<button class="chip" data-r="${r}" title="${r}"><i style="background:${ROLE_COLOR[r] || '#6f7478'}"></i>${ROLE_LABEL[r] || r}</button>`).join('');
    $$('#builderChips .chip').forEach((b) => b.addEventListener('click', () => {
      bChans.push(b.dataset.r); renderBuilder();
    }));
  }
  $('#builderTitle').dataset.count = bChans.length;
  $('#builderSave').textContent = bChans.length
    ? `Save fixture (${bChans.length} channel${bChans.length === 1 ? '' : 's'})` : 'Save fixture';
}

async function saveBuilder() {
  const name = $('#builderName').value.trim();
  const err = $('#builderErr');
  if (!name) { err.textContent = 'Give the fixture a name.'; $('#builderName').focus(); return; }
  if (!bChans.length) { err.textContent = 'Add at least one channel.'; return; }
  const r = await post('api/profiles/add', { name, channels: bChans, replace: !!bEditing });
  if (r.error) { err.textContent = r.error; return; }
  libProfile = r.name;
  libMulti.clear();
  closeBuilder();
  await pullState();
  buildTree(); syncLibForm();
}

async function deleteBuilder() {
  const r = await post('api/profiles/remove', { name: bEditing });
  if (r.error) {
    // name the fixtures still using it rather than just refusing
    const who = (r.inUse || []).map((f) => `${f.index}.${f.name} @${f.address}`).join(', ');
    $('#builderErr').textContent = r.error + (who ? ` — ${who}` : '');
    return;
  }
  if (libProfile === bEditing) libProfile = 'rgb';
  closeBuilder();
  await pullState();
  buildTree(); syncLibForm();
}

function paintComboBar() {
  const bar = $('#comboBar');
  bar.hidden = libMulti.size === 0;
  if (!libMulti.size) return;
  const chans = [...libMulti].reduce((n, p) => n + ((S.profiles[p] || { channels: [] }).channels.length), 0);
  bar.innerHTML = `<span>${[...libMulti].join(' + ')} — ${chans} channels</span>
    <button class="sq accent" id="comboGo">Combine</button>
    <button class="sq" id="comboClear">Clear</button>`;
  $('#comboGo').addEventListener('click', () => {
    const channels = [...libMulti].flatMap((p) => (S.profiles[p] || { channels: [] }).channels);
    openBuilder(channels, null);
  });
  $('#comboClear').addEventListener('click', () => { libMulti.clear(); buildTree(); });
}

function buildTree() {
  const q = $('#libSearch').value.trim().toLowerCase();
  const tree = $('#libTree');
  const row = (n, note) => `<div class="item${n === libProfile ? ' sel' : ''}${libMulti.has(n) ? ' multi' : ''}" data-p="${esc(n)}" title="${esc(decodeProfile(n))}">${esc(n)}${
    (S.profiles[n] || {}).custom ? '<b class="edit" data-edit="' + n + '" title="Edit this fixture">✎</b>' : ''}${
    note ? `<i>${note}</i>` : ''}</div>`;

  if (!q) {
    const cats = {};
    for (const [name, p] of Object.entries(S.profiles)) (cats[p.cat] = cats[p.cat] || []).push(name);
    tree.innerHTML = Object.entries(cats).map(([cat, names]) =>
      `<div class="cat">▾ ${CAT_LABEL[cat] || cat}</div>` + names.map((n) => row(n)).join('')).join('');
  } else {
    // Ranked, flat: what you typed should be at the top, not buried in declaration order.
    // Channel names count too — the decode line shows "Lime", so typing "lime" has to find
    // it, or we have shown a vocabulary that does not work.
    const hits = [];
    for (const name of Object.keys(S.profiles)) {
      const decode = decodeProfile(name).toLowerCase();
      const rank = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : decode.includes(q) ? 3 : -1;
      if (rank < 0) continue;
      hits.push({ name, rank });
    }
    hits.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name));
    tree.innerHTML = hits.map((h) =>
      // say why a channel-only match is in the list, so it does not look like a stray result
      row(h.name, h.rank === 3 ? decodeProfile(h.name) : '')).join('')
      || `<div class="cat">nothing matches "${q}"</div>`;
  }
  paintComboBar();
  $$('.item', tree).forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.dataset.edit) {                     // ✎ on a custom profile
        const n = e.target.dataset.edit;
        openBuilder(S.profiles[n].channels, n);
        return;
      }
      // ctrl/cmd-click gathers profiles to be combined into one fixture
      if (e.ctrlKey || e.metaKey) {
        libMulti.has(el.dataset.p) ? libMulti.delete(el.dataset.p) : libMulti.add(el.dataset.p);
      } else {
        libMulti.clear();
        libProfile = el.dataset.p;
      }
      buildTree(); syncLibForm();
    });
    // drag a profile straight onto a patch cell or onto the stage
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      dragProfile = el.dataset.p;
      libProfile = el.dataset.p;
      // Deliberately NOT buildTree() here. It reassigns tree.innerHTML, which destroys
      // this very element in the middle of its own dragstart — and a drag whose source
      // node leaves the DOM is cancelled before it starts, so the profile never lifts and
      // no drop ever fires. Move the highlight by hand instead of rebuilding the list.
      $$('.item', tree).forEach((i) => i.classList.toggle('sel', i === el));
      syncLibForm();
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain', el.dataset.p);
      markFreeRun();
    });
    el.addEventListener('dragend', () => { dragProfile = null; clearDropHints(); });
  });
}

/* =============== the Open Fixture Library browser =============== */
// The desk's own profiles are deliberately generic — dimmer, drgb, a moving head with
// the channels most of them have. A real rig is not generic: it is a Chauvet this and a
// Martin that, each with its own chart, its own resting values and three modes to pick
// between. The server has been able to fetch and convert those since the library lane
// landed; this is the interface that was missing, so it was an API nobody could reach.

let oflMakers = null;      // [{key, name, fixtures}] — fetched once, cached here
let oflMaker = null;       // the manufacturer whose fixtures are listed
let oflFixture = null;     // the fixture whose modes are showing

const oflSay = (text, bad) => {
  const el = $('#oflMsg');
  el.textContent = text || '';
  el.hidden = !text;
  el.className = 'oflmsg ' + (bad ? 'bad' : 'muted');
};

async function oflLoad() {
  if (oflMakers) return oflMakers;
  oflSay('Loading the library…');
  try {
    const r = await fetch('api/library').then((x) => x.json());
    oflMakers = Array.isArray(r.manufacturers) ? r.manufacturers : [];
    // `from` says whether this came off the network or off the disk cache. Worth saying:
    // at the venue, on no wifi, a cached library still works and an empty one is not a bug.
    if (r.warning) oflSay(r.warning, true); else oflSay('');
    return oflMakers;
  } catch (e) {
    oflMakers = null;
    oflSay('The fixture library needs the internet the first time. Once fetched it is cached on this machine.', true);
    return [];
  }
}

// Manufacturers, or — once one is chosen — its fixtures. Typing filters whichever list
// is showing, and a query long enough to mean something searches every manufacturer's
// name too, so "mac 250" finds Martin without knowing it is Martin's.
function oflRender() {
  const list = $('#oflList');
  const q = $('#oflSearch').value.trim().toLowerCase();
  if (oflMaker) {
    const fixtures = (oflMaker.fixtures || []).filter((f) => !q || f.name.toLowerCase().includes(q));
    list.innerHTML = `<div class="cat oflback" data-back="1">◂ ${esc(oflMaker.name)} · ${oflMaker.fixtures.length} fixtures</div>`
      + (fixtures.map((f) => `<div class="item" data-fx="${esc(f.key)}">${esc(f.name)}<i>${esc((f.categories || []).join(' · '))}</i></div>`).join('')
        || `<div class="cat">nothing here matches "${esc(q)}"</div>`);
    return;
  }
  // Not loaded yet is not the same answer as nothing matched. The first fetch pulls the
  // whole index over the network, and telling someone their make does not exist while it
  // is still arriving is the kind of lie that sends them off to look for another desk.
  if (!oflMakers) { list.innerHTML = '<div class="cat">the library is still arriving…</div>'; return; }
  const makers = oflMakers.filter((m) => !q || m.name.toLowerCase().includes(q));
  list.innerHTML = makers.map((m) =>
    `<div class="item" data-mk="${esc(m.key)}">${esc(m.name)}<i>${m.fixtures}</i></div>`).join('')
    || `<div class="cat">no manufacturer matches "${esc(q)}"</div>`;
}

// What a fixture would become BEFORE anyone commits to it: every mode, its width, and
// the roles it maps onto. A patch is tedious to undo; looking first costs one request.
async function oflShowFixture(key) {
  oflSay('Reading the chart…');
  try {
    const r = await fetch(`api/library/fixture?manufacturer=${encodeURIComponent(oflMaker.key)}&key=${encodeURIComponent(key)}`)
      .then((x) => x.json());
    oflFixture = { key, name: r.name, modes: r.modes || [] };
    oflSay('');
    const box = $('#oflModes');
    box.hidden = false;
    // How many of them are hanging, right here on the mode row. You look a fixture up
    // BECAUSE there are some in the room — asking "how many" at the moment you pick the
    // mode is one gesture; importing a profile and then hunting for it in the tree to
    // patch it is three, in a dark room, before doors.
    box.innerHTML = `<div class="cat">${esc(r.name)} — pick a mode, say how many are hanging</div>`
      + oflFixture.modes.map((m) => `<div class="oflmode">
          <div class="txt"><b>${esc(m.name)}</b><span class="muted">${m.channels} channels · ${esc((m.roles || []).join(' '))}</span></div>
          <label class="oflcount" title="How many of these are hanging. They are patched in a row from the first free address; 0 imports the profile without hanging any.">×
            <input type="number" class="ofl-n" min="0" max="128" value="1"></label>
          <button class="sq small" data-mode="${m.index}">Patch</button>
        </div>`).join('');
    $$('[data-mode]', box).forEach((b) => b.addEventListener('click', () => {
      const n = Math.max(0, Math.min(128, Math.round(+b.closest('.oflmode').querySelector('.ofl-n').value || 0)));
      oflImport(+b.dataset.mode, n);
    }));
  } catch (e) {
    oflSay('Could not read that fixture — try another, or check the connection.', true);
  }
}

// Import the chart AND hang `count` of them, in one press. They land in a row from the
// first free address in the universe the patch form is pointed at — which is what the
// rig itself looks like, because whoever addressed it counted up in steps of the mode's
// width. count 0 imports the profile alone, for the fixture you are only looking up.
async function oflImport(mode, count = 1) {
  oflSay(count ? 'Importing and patching…' : 'Importing…');
  const r = await post('api/library/import', { manufacturer: oflMaker.key, key: oflFixture.key, mode });
  if (!r || r.error) return oflSay((r && r.error) || 'the import was refused', true);
  await pullState();
  libProfile = r.name;
  if (!count) {
    buildTree(); syncLibForm(); oflSay('');
    say(`${r.name} is in your library — drag it onto the patch or the stage to hang one`);
    $('#oflPane').hidden = true;
    return;
  }
  const universe = +$('#pUniverse').value || 0;
  const added = await post('api/fixtures/add', { profile: r.name, name: r.name, universe, count });
  buildTree(); syncLibForm();
  const n = (added && added.added || []).length;
  oflSay('');
  $('#oflPane').hidden = true;
  if (!n) return say(`${r.name} is in your library, but universe ${universe + 1} has no room for it`, true);
  // Say WHERE they landed. Half of patching at a venue is checking the desk agrees with
  // the numbers on the back of the fixtures, and a range is what you check against.
  const first = added.added[0].address;
  const last = added.added[n - 1].address + (S.profiles[r.name] || { channels: [] }).channels.length - 1;
  say(`${n} × ${r.name} hung at ${first}–${last} on universe ${universe + 1} — check that against the fixtures' own displays`);
}

$('#oflOpen').addEventListener('click', async () => {
  const pane = $('#oflPane');
  pane.hidden = !pane.hidden;
  if (pane.hidden) return;
  oflMaker = null; oflFixture = null;
  $('#oflModes').hidden = true;
  await oflLoad();
  oflRender();
  $('#oflSearch').focus();
});
$('#oflClose').addEventListener('click', () => { $('#oflPane').hidden = true; });
$('#oflSearch').addEventListener('input', oflRender);
$('#oflList').addEventListener('click', async (e) => {
  const back = e.target.closest('.oflback');
  if (back) { oflMaker = null; oflFixture = null; $('#oflModes').hidden = true; $('#oflSearch').value = ''; oflRender(); return; }
  const item = e.target.closest('.item');
  if (!item) return;
  if (item.dataset.mk) {
    oflSay('Reading that manufacturer…');
    try {
      const r = await fetch('api/library/manufacturer?key=' + encodeURIComponent(item.dataset.mk)).then((x) => x.json());
      oflMaker = { key: r.key, name: r.name, fixtures: r.fixtures || [] };
      $('#oflSearch').value = '';
      $('#oflModes').hidden = true;
      oflSay('');
      oflRender();
    } catch (err) { oflSay('Could not read that manufacturer.', true); }
    return;
  }
  if (item.dataset.fx) oflShowFixture(item.dataset.fx);
});

// Fields the user set on purpose. The state poll runs every 1.5s and used to "helpfully"
// overwrite these, guarded only by focus — so clicking a grid cell to aim at channel 12
// held for about a second and then silently snapped back to the auto-advanced value.
// Anything in this form that a poll writes needs to check here first.
const pinnedFields = new Set();
const pin = (id) => { pinnedFields.add(id); $('#' + id).classList.add('pinned'); };
const unpin = (...ids) => ids.forEach((id) => {
  pinnedFields.delete(id);
  const el = $('#' + id);
  if (el) el.classList.remove('pinned');
});
const isPinned = (id) => pinnedFields.has(id) || document.activeElement === $('#' + id);

function syncLibForm() {
  const p = S.profiles[libProfile];
  if (!p) return;
  $('#libSel').innerHTML = `${p.label}<i></i>`;
  $('#libSel').querySelector('i').textContent = decodeProfile(libProfile);
  fillUniverse($('#pUniverse'), [...new Set([...S.status.universes, gridUni, 0])].sort((a, b) => a - b), true);
  if (!isPinned('pIndex')) $('#pIndex').value = nextIndex();
  suggestAddress();
}

function fillUniverse(el, unis, withNew) {
  const want = unis.join(',') + (withNew ? '+n' : '');
  if (el.dataset.list === want) return;
  el.dataset.list = want;
  const keep = el.value;
  el.innerHTML = unis.map((u) => `<option value="${u}">Universe ${u + 1}</option>`).join('')
    // Only where it works. The patch form can start a new universe; the grid and fader
    // selects are views of what exists, and a menu item that snaps back reads as broken.
    + (withNew ? '<option value="new">+ new universe…</option>' : '');
  if (keep) el.value = keep;
}

function nextIndex() { return S.fixtures.reduce((m, f) => Math.max(m, f.index || 0), 0) + 1; }

function occupancy(universe) {
  const used = new Array(513).fill(null);
  for (const f of S.fixtures) {
    if (f.universe !== universe) continue;
    const w = profileOf(f).channels.length;
    for (let c = f.address; c < f.address + w && c <= 512; c++) used[c] = f;
  }
  return used;
}

function profileWidth(p) { return ((S.profiles[p] || {}).channels || []).length; }

// Can `width` channels be patched starting at `start`? If not, say what is in the way.
function freeRunAt(universe, start, width) {
  const used = occupancy(universe);
  if (!start || start + width - 1 > 512) return { ok: false, free: Math.max(0, 513 - start) };
  let free = 0;
  for (let c = start; c < start + width; c++) {
    if (used[c]) return { ok: false, blocker: used[c], at: c, free };
    free++;
  }
  return { ok: true };
}

function firstFreeRun(universe, width) {
  const used = occupancy(universe);
  for (let a = 1; a + width - 1 <= 512; a++) {
    let ok = true;
    for (let c = a; c < a + width; c++) if (used[c]) { ok = false; break; }
    if (ok) return a;
  }
  return null;
}

// ---- dragging an already-patched fixture to a new address ----------------------
function startFixtureDrag(e, f, segmentCh) {
  // Moves the fixture you grabbed. Shift brings the rest of the selection with it —
  // deliberately explicit, because everything is selected by default, and "grab one, move
  // the whole rig" is not what anyone means by dragging a fixture.
  const multi = e.shiftKey && sel.has(f.id) && sel.size > 1;
  const ids = multi
    ? [...sel].filter((id) => { const g = S.fixtures.find((x) => x.id === id); return g && g.universe === gridUni; })
    : [f.id];
  if (!multi) { sel.clear(); sel.add(f.id); paintSelection(); }
  const deltas = new Map(ids.map((id) => [id, S.fixtures.find((x) => x.id === id).address - f.address]));
  dragMove = { ids, grabOffset: segmentCh - f.address, deltas };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'fixture:' + f.id);
  gridMsg(ids.length > 1
    ? `moving ${ids.length} fixtures — drop on the new start address`
    : `moving ${f.index}.${f.profile} — drop on the new start address`, 'good');
}

// Where would the dragged fixtures land if dropped on `cellCh`, and is that legal?
// Mirrors the server's rule that a fixture never blocks itself, so nudging by one works.
function moveTargets(cellCh) {
  if (!dragMove) return null;
  const anchor = cellCh - dragMove.grabOffset;
  const targets = [];
  for (const id of dragMove.ids) {
    const f = S.fixtures.find((x) => x.id === id);
    if (!f) continue;
    const address = anchor + dragMove.deltas.get(id);
    const width = profileWidth(f.profile);
    if (address < 1) return { ok: false, msg: `${f.index}.${f.profile} would start before channel 1` };
    if (address + width - 1 > 512) {
      return { ok: false, msg: `${f.index}.${f.profile} needs ${width} channels and runs off the end at ${address}` };
    }
    targets.push({ id, address, width, f });
  }
  const moving = new Set(dragMove.ids);
  const used = new Array(513).fill(null);
  for (const g of S.fixtures) {
    if (g.universe !== gridUni || moving.has(g.id)) continue;
    const w = profileWidth(g.profile);
    for (let c = g.address; c < g.address + w && c <= 512; c++) used[c] = g;
  }
  for (const t of targets) {
    for (let c = t.address; c < t.address + t.width; c++) {
      if (used[c]) return { ok: false, msg: `channel ${c} is taken by ${used[c].index}.${used[c].profile}` };
    }
  }
  return { ok: true, targets };
}

// Drag feedback goes beside the grid. It used to land only in the library pane's hint
// line on the far side of the window, so a refused drop read as nothing happening.
function gridMsg(text, kind) {
  const el = $('#gridMsg');
  if (el) { el.textContent = text ? '· ' + text : ''; el.className = kind || ''; }
  $('#patchHint').textContent = text || '';
}

function clearDropHints() {
  gridMsg('');
  $$('#patchGrid .gc').forEach((c) => c.classList.remove('drop', 'blocked', 'freehint'));
}

// Called as a drag leaves the library: show where this profile *can* go, before the user
// goes hunting. On a busy universe the only legal targets are usually off the top.
function markFreeRun() {
  const grid = $('#patchGrid');
  if (!grid || !dragProfile) return;
  clearDropHints();
  const width = profileWidth(dragProfile);
  const start = firstFreeRun(gridUni, width);
  if (start == null) {
    gridMsg(`universe ${gridUni + 1} has no room for ${dragProfile} (${width} channels)`, 'bad');
    return;
  }
  for (let c = start; c < start + width; c++) {
    const el = grid.querySelector(`.gc[data-ch="${c}"]`);
    if (el) el.classList.add('freehint');
  }
  gridMsg(`${dragProfile} needs ${width} channel${width === 1 ? '' : 's'} — first free run is at ${start}`, 'good');
}

function suggestAddress() {
  if (isPinned('pAddress')) return;
  const u = +$('#pUniverse').value || 0;
  const w = S.profiles[libProfile].channels.length;
  const used = occupancy(u);
  for (let a = 1; a + w - 1 <= 512; a++) {
    let free = true;
    for (let c = a; c < a + w; c++) if (used[c]) { free = false; break; }
    if (free) { $('#pAddress').value = a; return; }
  }
}

/* =============== patch grid =============== */

function buildGrid() {
  fillUniverse($('#gridUniverse'), [...new Set([...S.status.universes, gridUni, 0])].sort((a, b) => a - b));
  $('#gridUniverse').value = gridUni;

  const used = occupancy(gridUni);
  const frag = document.createDocumentFragment();
  for (let row = 0; row < 16; row++) {
    let c = 1;
    while (c <= 32) {
      const ch = row * 32 + c;
      const f = used[ch];
      const cell = document.createElement('div');
      if (!f) {
        cell.className = 'gc'; cell.textContent = ch; cell.dataset.ch = ch;
        frag.appendChild(cell); c++; continue;
      }
      let span = 0;
      while (c + span <= 32 && used[row * 32 + c + span] === f) span++;
      cell.className = 'gc used' + (sel.has(f.id) ? ' sel' : '') + (f.address === ch ? '' : ' cont');
      cell.style.gridColumn = `span ${span}`;
      cell.dataset.id = f.id;
      cell.dataset.ch = ch;
      cell.innerHTML = `<span>${ch}</span><b>${f.index}.${f.profile}</b>`;
      cell.draggable = true;
      cell.addEventListener('dragstart', (ev) => startFixtureDrag(ev, f, ch));
      cell.addEventListener('dragend', () => { dragMove = null; clearDropHints(); });
      frag.appendChild(cell); c += span;
    }
  }
  const grid = $('#patchGrid');
  grid.innerHTML = ''; grid.appendChild(frag);

  const count = S.fixtures.filter((f) => f.universe === gridUni).length;
  $('#patchInfo').textContent = `${count} fixture${count === 1 ? '' : 's'} · ${used.filter(Boolean).length}/512 channels`;

  grid.ondragover = (e) => {
    const cell = e.target.closest('.gc');
    if (!cell) return;
    $$('.gc.drop, .gc.blocked', grid).forEach((c) => c.classList.remove('drop', 'blocked'));

    // moving a patched fixture rather than patching a new one
    if (dragMove) {
      const r = moveTargets(+cell.dataset.ch);
      if (!r.ok) {
        e.dataTransfer.dropEffect = 'none';
        cell.classList.add('blocked');
        gridMsg(r.msg, 'bad');
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      for (const t of r.targets) {
        for (let c = t.address; c < t.address + t.width; c++) {
          const el = grid.querySelector(`.gc[data-ch="${c}"]`);
          if (el) el.classList.add('drop');
        }
      }
      const first = r.targets[0];
      gridMsg(r.targets.length > 1
        ? `move ${r.targets.length} fixtures, first to ${first.address}`
        : `move ${first.f.index}.${first.f.profile} to ${first.address}${first.width > 1 ? '–' + (first.address + first.width - 1) : ''}`, 'good');
      return;
    }

    if (!dragProfile) return;
    const width = profileWidth(dragProfile);
    const start = +cell.dataset.ch;
    const run = freeRunAt(gridUni, start, width);

    if (!run.ok) {
      // Refuse, but say why — a cell that silently does nothing looks like a broken app.
      e.dataTransfer.dropEffect = 'none';
      cell.classList.add('blocked');
      gridMsg(run.blocker
        ? `channel ${run.at} is taken by ${run.blocker.index}.${run.blocker.profile}`
        : `${dragProfile} needs ${width} free channels — only ${run.free} free from ${start}`, 'bad');
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    for (let c = start; c < start + width; c++) {
      const el = grid.querySelector(`.gc[data-ch="${c}"]`);
      if (el) el.classList.add('drop');
    }
    gridMsg(`drop to patch ${dragProfile} at ${start}${width > 1 ? '–' + (start + width - 1) : ''}`, 'good');
  };

  grid.ondragleave = (e) => {
    if (e.target.closest('.gc')) return;                 // still inside the grid
    $$('.gc.drop, .gc.blocked', grid).forEach((c) => c.classList.remove('drop', 'blocked'));
  };

  grid.ondrop = async (e) => {
    const cell = e.target.closest('.gc');

    if (dragMove) {
      const r = moveTargets(cell ? +cell.dataset.ch : 0);
      clearDropHints();
      // Say why nothing happened. The hint that was on screen a moment ago is gone now,
      // and a drop that silently does nothing is indistinguishable from a dead drag.
      if (!cell) { gridMsg('dropped outside the grid — nothing moved', 'bad'); return; }
      if (!r.ok) { gridMsg(r.msg || 'there is not room at that address', 'bad'); return; }
      e.preventDefault();
      const moves = r.targets.map((t) => ({ id: t.id, universe: gridUni, address: t.address }));
      dragMove = null;
      // readdress is the guarded path — /api/fixture would let a drag create an overlap
      const res = await post('api/fixtures/readdress', { moves });
      if (res.error) gridMsg(res.error, 'bad');
      else gridMsg(`moved ${res.moved.length} fixture${res.moved.length === 1 ? '' : 's'}`, 'good');
      structSig = '';
      pullState();
      return;
    }

    const profile = dragProfile || e.dataTransfer.getData('text/plain');
    clearDropHints();
    if (!cell || !profile || profile.startsWith('fixture:')) {
      if (profile && !cell) gridMsg('dropped outside the grid — nothing patched', 'bad');
      return;
    }
    const start = +cell.dataset.ch;
    const room = freeRunAt(gridUni, start, profileWidth(profile));
    if (!room.ok) {
      // freeRunAt reports blocker/free, not a prose `why` — say the same thing the
      // dragover hint said a moment ago, instead of always falling back to the generic line.
      gridMsg(room.blocker
        ? `channel ${room.at} is taken by ${room.blocker.index}.${room.blocker.profile}`
        : `no room for ${profile} at channel ${start}`, 'bad');
      return;
    }
    e.preventDefault();
    patchProfile(profile, { universe: gridUni, address: start });
  };

  grid.onclick = (e) => {
    const cell = e.target.closest('.gc');
    if (!cell) return;
    if (cell.dataset.id) {
      if (!e.shiftKey) sel.clear();
      sel.has(cell.dataset.id) ? sel.delete(cell.dataset.id) : sel.add(cell.dataset.id);
      paintSelection();
    } else if (cell.dataset.ch) {
      $('#pAddress').value = cell.dataset.ch;
      pin('pAddress');                     // she aimed at this address; stop auto-advancing over it
      $('#pUniverse').value = gridUni;
    }
  };
}

/* =============== groups =============== */

function buildGroups() {
  for (const tabs of $$('.grouptabs')) {
    tabs.innerHTML = `<button class="gtab${activeGroup === 'all' ? ' is-active' : ''}" data-g="all">All</button>`
      + S.groups.map((g) => `<button class="gtab${activeGroup === g.id ? ' is-active' : ''}" data-g="${g.id}">${esc(g.name)}<span class="x" data-del="${g.id}">✕</span></button>`).join('');
    $$('.gtab', tabs).forEach((b) => b.addEventListener('click', (e) => {
      if (e.target.dataset.del) { post('api/groups/remove', { id: e.target.dataset.del }).then(pullState); return; }
      activeGroup = b.dataset.g;
      sel.clear();
      if (activeGroup === 'all') S.fixtures.forEach((f) => sel.add(f.id));
      else (S.groups.find((g) => g.id === activeGroup) || { ids: [] }).ids.forEach((id) => sel.add(id));
      buildGroups(); paintSelection();
    }));
  }
}

/* =============== stage (shared by SETUP and CONTROL) =============== */

// A short name for the plan: "Left truss 7 (out 6 @259)" -> "LT7", "P9" stays "P9". The map has
// little room per light; the full name is the box's tooltip and sits in Selections.
function shortLabel(name) {
  const base = String(name || '').replace(/\(.*?\)/g, '').trim();
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length < 2 && base.length <= 5) return base;
  const initials = words.filter((w) => !/^\d+$/.test(w)).map((w) => w[0].toUpperCase()).join('');
  const num = (base.match(/(\d+)\s*$/) || [])[1] || '';
  const out = (initials + num).slice(0, 6);
  return out || base.slice(0, 5);
}

function buildStages() {
  for (const inner of $$('.stage-inner')) {
    inner.innerHTML = '';
    for (const f of S.fixtures) {
      const node = document.createElement('div');
      node.className = 'fx-node';
      node.dataset.id = f.id;
      node.innerHTML = `<div class="fx-body">${f.index}</div><div class="fx-label">${esc(shortLabel(f.name))}</div>`;
      node.title = f.name;                    // the full name stays one hover away
      inner.appendChild(node);
    }
    for (const st of S.strips || []) inner.appendChild(stripNode(st, 'px-strip'));
  }
  $$('.stage-empty').forEach((p) => { p.hidden = S.fixtures.length > 0 || (S.strips || []).length > 0; });
  buildTouchStrips();
  placeStages();
  paintStage();
}

/* =============== pixel strips: a line of pixels on the stage, a tile on Touch =============== */
// The page draws a strip from the DMX it already holds: the plan the desk sent (which universe, which
// channels) says where each pixel lives, the colour order says which channel is which. At most
// STRIP_DOTS dots are drawn along the line, each standing for the pixels it covers (the first of them).
const STRIP_DOTS = 64;
function stripNode(st, cls) {
  const node = document.createElement('div');
  node.className = cls;
  node.dataset.strip = st.id;
  const n = Math.max(1, Math.min(STRIP_DOTS, st.pixels));
  node.innerHTML = `<span class="px-dots">${'<i></i>'.repeat(n)}</span><span class="px-label">${esc(st.name)} · ${st.pixels} px${st.plan ? ` · U${st.startUniverse + 1}.${st.startAddress}` : ''}</span>`;
  return node;
}

function buildTouchStrips() {
  const sec = $('#touchStrips');
  if (!sec) return;
  const list = S.strips || [];
  sec.hidden = list.length === 0;
  const grid = $('#touchStripGrid');
  grid.innerHTML = '';
  for (const st of list) grid.appendChild(stripNode(st, 'pxtile'));
}

function stripPixelRgb(st, i) {
  const plan = st.plan;
  if (!plan) return null;
  const sp = plan.spans.find((x) => i >= x.first && i < x.first + x.count);
  if (!sp) return null;
  const buf = DMX[sp.universe] || [];
  const base = sp.address - 1 + (i - sp.first) * plan.channelsPerPixel;
  const at = (c) => { const k = plan.order.indexOf(c); return k < 0 ? 0 : (buf[base + k] || 0); };
  const w = at('W');
  return [Math.min(255, at('R') + w), Math.min(255, at('G') + w), Math.min(255, at('B') + w)];
}

function paintStrips() {
  if (!S || !S.strips || !S.strips.length) return;
  for (const node of $$('[data-strip]')) {
    const st = S.strips.find((x) => x.id === node.dataset.strip);
    if (!st) continue;
    const dots = node.querySelectorAll('.px-dots i');
    dots.forEach((dot, k) => {
      const c = stripPixelRgb(st, Math.floor((k * st.pixels) / dots.length));
      dot.style.background = !c || (c[0] + c[1] + c[2]) < 8 ? '#1d1d20' : `rgb(${c[0]},${c[1]},${c[2]})`;
    });
  }
}

// One UNIFORM scale for both axes, letterboxed to the pane and inset so a tile at the
// world edge (x or y = 0/1) sits fully inside at the default view. The old mapping was
// x×width, y×height — two different scales — so a circle of washes rendered as a
// squashed ellipse piling up at 3 and 9 o'clock, and corner beams clipped half off.
function stageMap(W, H) {
  const sc = Math.max(1, Math.min(W, H) - 48);
  return { sc, ox: (W - sc) / 2, oy: (H - sc) / 2 };
}

let setupNeedFit = true;     // the Setup map frames the whole plan when it opens and when its box changes size
// Nearest-neighbour spacing of the lights in plan units (the smaller of the x / y gap, the way two
// squares touch). Cached by positions: placeStages runs on every pointermove of a drag.
let gapSig = '', gapWorld = 0.1;
function lightGap() {
  const fx = S.fixtures;
  const sig = fx.length + ':' + fx.map((f) => f.x + ',' + f.y).join(';');
  if (sig === gapSig) return gapWorld;
  let best = Infinity;
  for (let i = 0; i < fx.length; i++) {
    let near = Infinity;
    for (let j = 0; j < fx.length; j++) {
      if (i === j) continue;
      const d = Math.max(Math.abs(fx[i].x - fx[j].x), Math.abs(fx[i].y - fx[j].y));
      if (d > 1e-4 && d < near) near = d;     // lights stacked on one spot cannot set the size
    }
    if (near < best) best = near;
  }
  gapSig = sig; gapWorld = Number.isFinite(best) ? best : 0.1;
  return gapWorld;
}

function placeStages() {
  if (!S) return;   // the resize observer can fire before the first state arrives
  if (setupNeedFit) {
    const st = document.querySelector('.page[data-page="setup"] .stage');
    if (S.fixtures.length && st && st.clientWidth > 40 && st.clientHeight > 40) { setupNeedFit = false; fitStage(st); return; }
  }
  const panes = $$('.stage-inner');
  // READ PHASE. clientWidth/clientHeight were being read after the style writes below had
  // already dirtied layout, which forces a synchronous whole-document reflow — once per
  // pane, on every pointermove of a pan or a fixture drag. Measure everything first, then
  // write, and the reflow happens once at the end of the frame like any other style change.
  const sizes = panes.map((inner) => ({ W: inner.clientWidth || 0, H: inner.clientHeight || 0 }));
  panes.forEach((inner, paneIdx) => {
    const v = viewOf(inner);
    inner.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
    inner.style.setProperty('--zoom', v.zoom);   // the Touch stage keeps its lights one size whatever the zoom
    inner.style.setProperty('--ns', nodeSize[viewName(inner)]);   // light size, this view only
    // Box size from the plan's real spacing: the wanted size (34 px x this view's size), cut to 85 %
    // of the gap to the nearest neighbour so two boxes never overlap, never below 14 px on screen.
    // The pane is scaled by the zoom, so the variable is in pane pixels (screen size / zoom).
    if (S.fixtures.length > 1) {
      const g = stageMap(sizes[paneIdx].W, sizes[paneIdx].H);
      const gapPx = lightGap() * g.sc * v.zoom;
      const want = 34 * nodeSize[viewName(inner)];
      const px = Math.max(14, Math.min(want, gapPx * 0.85));
      inner.style.setProperty('--fxw', (px / v.zoom) + 'px');
      inner.style.setProperty('--fxh', (px * 0.88 / v.zoom) + 'px');
      inner.style.setProperty('--fxf', Math.max(8, px * 0.36) / v.zoom + 'px');
      // The Touch glance box: its squares are screen pixels (16 x size), cut to 90 % of the gap to the
      // nearest light so a packed truss reads as a row of lights, not one pile (owner N6944).
      if (viewName(inner) === 'touch') inner.style.setProperty('--tpx', Math.max(6, Math.min(16 * nodeSize.touch, gapPx * 0.9)) + 'px');
    }
    // The backdrop grid lives on the outer, untransformed pane (see style.css) so it can
    // tile forever. One line on every multiple of GRID in world units — the very grid the
    // drag snap and the arrange tools use — so a snapped light sits ON a drawn line. A
    // line is at inner x = ox + k*GRID*sc, so the tiling starts at ox*zoom + pan. Zoomed
    // out far enough that the lines would crowd, every 5th (or 25th) is drawn instead:
    // still on the same grid, just sparser.
    const outer = inner.closest('.stage');
    if (outer) {
      const g = stageMap(sizes[paneIdx].W, sizes[paneIdx].H);
      let cell = GRID * g.sc * v.zoom;
      while (cell < 7) cell *= 5;
      outer.style.backgroundPosition = `${v.x + g.ox * v.zoom}px ${v.y + g.oy * v.zoom}px`;
      outer.style.backgroundSize = `${cell}px ${cell}px`;
    }
    // Label crowding: labels scale with the zoom, and positions scale with (scale ×
    // zoom), so whether two labels collide depends only on the container size — a narrow
    // window overlaps them at every zoom. Hide the ones that would land on a neighbour's
    // label, and all of them when the view is too small or zoomed-out to read the text.
    const { W, H } = sizes[paneIdx];
    const { sc, ox, oy } = stageMap(W, H);
    // A strip is a line from (x1,y1) to (x2,y2) in the same stage coordinates as a lamp.
    for (const node of $$('.px-strip', inner)) {
      const st = (S.strips || []).find((x) => x.id === node.dataset.strip);
      if (!st) continue;
      const { x1, y1, x2, y2 } = st.layout;
      const dx = (x2 - x1) * sc, dy = (y2 - y1) * sc;
      node.style.left = (ox + x1 * sc) + 'px';
      node.style.top = (oy + y1 * sc) + 'px';
      node.style.width = Math.max(8, Math.hypot(dx, dy)) + 'px';
      node.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    }
    const tiny = v.zoom < 0.5 || W < 360;
    const ns = nodeSize[viewName(inner)];
    const shown = [];                    // fixtures whose labels stay visible
    for (const node of $$('.fx-node', inner)) {
      const f = fxById(node.dataset.id);
      if (!f) continue;
      node.style.left = (ox + f.x * sc) + 'px';
      node.style.top = (oy + f.y * sc) + 'px';
      const label = node.querySelector('.fx-label');
      if (!label) continue;
      let hide = tiny || !W;
      if (!hide) {
        for (const g of shown) {
          if (Math.abs(f.x - g.x) * sc < 46 * ns && Math.abs(f.y - g.y) * sc < 26 * ns) { hide = true; break; }
        }
        if (!hide) shown.push(f);
      }
      label.style.display = hide ? 'none' : '';
    }
  });
  if (window.VideoMap) window.VideoMap.place();   // the video picture under the lights (video.js)
}

function paintStage() {
  if (!S) return;
  paintStrips();
  for (const node of $$('.fx-node')) {
    const f = fxById(node.dataset.id);
    if (!f) continue;
    const c = liveColor(f);
    const R = Math.round(c.r), G = Math.round(c.g), B = Math.round(c.b);
    const body = node.querySelector('.fx-body');
    body.style.background = c.level < 0.03 ? '#1d1d20' : `rgb(${R},${G},${B})`;
    body.style.color = (R * 0.299 + G * 0.587 + B * 0.114) > 140 ? '#0c0c0d' : '#d8dadb';
    // Flat colour only — Emily's rule for the light imitation (studio desk, 2026-08-24): no
    // glow. A colourless fixture still reads lit: liveColor paints it grey-to-white by level.
    body.style.boxShadow = 'none';
  }
}

function wireStage(stage) {
  const v = viewOf(stage);
  let drag = null;
  // A .viewonly stage (the Touch page) is a window onto the rig, not a plan editor: any
  // press pans, two fingers pinch-zoom, and a light under the finger is left where it
  // is — no move, no marquee, no selection. Nothing on a phone in a dark room should be
  // able to re-plot the stage by accident.
  const viewOnly = stage.classList.contains('viewonly');
  const pts = new Map();   // viewOnly: the fingers that are down, for the pinch
  // Without this, a finger-drag on a touch screen scrolls the page instead of moving the
  // fixture — pointer events fire, but the browser's own pan gesture wins. Inline because
  // the stylesheet is owned elsewhere right now.
  stage.style.touchAction = 'none';
  const xy = (e) => {
    // Inverse of placeStages' mapping — same stageMap, so a drop lands under the cursor.
    const r = stage.getBoundingClientRect();
    const { sc, ox, oy } = stageMap(r.width, r.height);
    return {
      x: clamp(((e.clientX - r.left - v.x) / v.zoom - ox) / sc, -WORLD, WORLD),
      y: clamp(((e.clientY - r.top - v.y) / v.zoom - oy) / sc, -WORLD, WORLD),
    };
  };

  stage.addEventListener('pointerdown', (e) => {
    if (viewOnly) {
      e.preventDefault();
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('panning');
      if (pts.size >= 2) {
        const [a, b] = [...pts.values()];
        drag = { mode: 'pinch', pointerId: e.pointerId, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: v.zoom };
        return;
      }
      drag = { mode: 'pan', pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y };
      touchHandView = true;
      return;
    }
    // One drag at a time: a second finger landing mid-drag used to replace the drag state
    // and re-capture, so the first finger's gesture ended somewhere it never was.
    if (drag) return;
    // preventDefault stops the browser starting a text selection from the drag — the
    // fixture labels are text, and a marquee across them was leaving half the stage's
    // captions highlighted blue.
    e.preventDefault();
    // Middle button or Space + drag pans the view from any tool; the hand tool pans with the
    // left button on empty stage and still moves a light you drag, so it is the one tool for
    // "get around the plan and put things where they go" — the marquee stays with Select.
    const onNode = !!e.target.closest('.fx-node');
    if (e.button === 1 || spaceHeld || (tool === 'hand' && e.button === 0 && !onNode)) {
      drag = { mode: 'pan', pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y };
      stageDragging = true;
      stage.classList.add('panning');
      stage.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const node = e.target.closest('.fx-node');
    if (node) {
      const id = node.dataset.id;
      const adding = e.shiftKey || e.ctrlKey || e.metaKey;
      // Pressing a light that is already selected keeps the selection, so the group can be
      // dragged together — but a plain CLICK on it (no drag) narrows to that one light, and
      // Shift/Ctrl-click takes it out. With the whole rig selected there was no way to pick
      // one light from the stage: every click kept all of them.
      const clickSel = sel.has(id) ? (adding ? 'toggle' : 'narrow') : null;
      if (!sel.has(id)) { if (!adding) sel.clear(); sel.add(id); paintSelection(); }
      drag = { mode: 'move', pointerId: e.pointerId, anchor: id, clickSel, moved: false, cx: e.clientX, cy: e.clientY, start: xy(e), origin: new Map([...sel].map((i) => { const f = S.fixtures.find((x) => x.id === i); return [i, { x: f.x, y: f.y }]; })) };
      stageDragging = true;
      stage.setPointerCapture(e.pointerId);
      return;
    }
    drag = { mode: 'marquee', pointerId: e.pointerId, sx: e.clientX, sy: e.clientY };
    stageDragging = true;
    deferAttr = true;
    if (!e.shiftKey) { sel.clear(); paintSelection(); }
    stage.setPointerCapture(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (viewOnly && pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag && drag.mode === 'pinch') {
      if (pts.size < 2) return;
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomAt(stage, (a.x + b.x) / 2, (a.y + b.y) / 2, drag.z * d / drag.dist);
      return;
    }
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.mode === 'pan') {
      v.x = drag.ox + (e.clientX - drag.sx);
      v.y = drag.oy + (e.clientY - drag.sy);
      placeStages();
      return;
    }
    if (drag.mode === 'move') {
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 4) return;   // still a click
      drag.moved = true;
      const p = xy(e);
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      // Snap the MOVEMENT, not each light: the one you grabbed lands on a grid crossing and
      // the rest keep their offsets, so a row dragged as a group stays a row (rounding each
      // light to its own nearest line made a tidy row arrive crooked).
      if (snap) {
        const a = drag.origin.get(drag.anchor) || drag.origin.values().next().value;
        dx = snapv(a.x + dx) - a.x;
        dy = snapv(a.y + dy) - a.y;
      }
      // Clamp the whole body once, so reaching the world edge slides the group instead of
      // flattening it onto the boundary.
      for (const [, o] of drag.origin) {
        dx = clamp(dx, -WORLD - o.x, WORLD - o.x);
        dy = clamp(dy, -WORLD - o.y, WORLD - o.y);
      }
      for (const [id, o] of drag.origin) {
        const f = fxById(id);
        if (!f) continue;
        f.x = o.x + dx; f.y = o.y + dy;
      }
      placeStages();
    } else {
      const r = stage.getBoundingClientRect();
      const m = stage.querySelector('.marquee');
      m.hidden = false;
      const x1 = Math.min(drag.sx, e.clientX) - r.left, x2 = Math.max(drag.sx, e.clientX) - r.left;
      const y1 = Math.min(drag.sy, e.clientY) - r.top, y2 = Math.max(drag.sy, e.clientY) - r.top;
      Object.assign(m.style, { left: x1 + 'px', top: y1 + 'px', width: (x2 - x1) + 'px', height: (y2 - y1) + 'px' });
      sel.clear();
      for (const node of $$('.fx-node', stage)) {
        const b = node.getBoundingClientRect();
        const cx = b.left + b.width / 2 - r.left, cy = b.top + b.height / 2 - r.top;
        if (cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2) sel.add(node.dataset.id);
      }
      paintSelection();
    }
  });

  const end = (e) => {
    if (viewOnly) {
      if (e && e.pointerId != null) pts.delete(e.pointerId);
      // A pinch ends when either finger lifts; the one still down carries on as a pan
      // from where it is, so the view never jumps.
      if (drag && drag.mode === 'pinch') {
        drag = null;
        if (pts.size === 1) {
          const [id, p] = [...pts][0];
          drag = { mode: 'pan', pointerId: id, sx: p.x, sy: p.y, ox: v.x, oy: v.y };
          return;
        }
      }
      if (!pts.size) stage.classList.remove('panning');
    }
    // A stray second finger lifting must not end the real drag mid-gesture.
    if (!drag || (e && e.pointerId != null && e.pointerId !== drag.pointerId)) return;
    if (drag && drag.mode === 'move' && !drag.moved) {
      // A click, not a drag: narrow to the light (or take it out of the selection).
      if (drag.clickSel === 'narrow') { sel = new Set([drag.anchor]); paintSelection(); }
      else if (drag.clickSel === 'toggle') { sel.delete(drag.anchor); paintSelection(); }
    } else if (drag && drag.mode === 'move') {
      // Read back the ids the gesture actually started on. `sel` can be repainted by
      // anything between pointerdown and pointerup; drag.origin is the gesture's own
      // record of what it picked up, so the save can never write a fixture nobody moved.
      const moves = [];
      for (const id of drag.origin.keys()) {
        const f = fxById(id);
        if (f) moves.push({ id, x: f.x, y: f.y });
      }
      if (moves.length) post('api/fixtures/move', { moves });
    }
    stage.querySelector('.marquee').hidden = true;
    stage.classList.remove('panning');
    drag = null;
    // Lowered LAST: post() above stamps touchedAt, so the 700ms window takes over from
    // here and covers the poll that is already in flight with the pre-drag positions.
    stageDragging = false;
    if (deferAttr) { deferAttr = false; buildAttr(); }
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  // A stuck stageDragging would freeze fixture updates for the rest of the session. If the
  // capture is lost without a cancel — a browser quirk, a device unplugged mid-drag — this
  // is the event that still fires, so the flag can never latch on.
  stage.addEventListener('lostpointercapture', end);

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomAt(stage, e.clientX, e.clientY, v.zoom * factor);
  }, { passive: false });

  // drop a library profile onto the stage: patches it and drops it where you let go
  stage.addEventListener('dragover', (e) => {
    if (!dragProfile || viewOnly) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    stage.classList.add('dropping');
  });
  stage.addEventListener('dragleave', () => stage.classList.remove('dropping'));
  stage.addEventListener('drop', (e) => {
    stage.classList.remove('dropping');
    const profile = dragProfile || e.dataTransfer.getData('text/plain');
    if (!profile || viewOnly) return;
    e.preventDefault();
    const p = xy(e);
    patchProfile(profile, { universe: gridUni, x: snap ? snapv(p.x) : p.x, y: snap ? snapv(p.y) : p.y });
  });
}

// Patch a profile and, when it was dropped somewhere, place it there.
async function patchProfile(profile, { universe, address, x, y, count = 1 }) {
  const r = await post('api/fixtures/add', { profile, name: profile, universe, address, count });
  const added = r.added || [];
  $('#patchHint').textContent = added.length
    ? `patched ${added.length} × ${profile} at ${added[0].address}`
    : `no room for ${profile} there`;
  if (added.length && x != null) {
    await post('api/fixtures/move', { moves: added.map((f, i) => ({ id: f.id, x: clamp(x + i * 0.07, -WORLD, WORLD), y })) });
  }
  if (added.length) {
    unpin('pAddress', 'pIndex');
    sel = new Set(added.map((f) => f.id));
    gridUni = universe;
  }
  structSig = '';
  pullState();
}

// Unpatch whatever is selected. One or many asks first: the desk server has no undo, so a stray Delete
// (everything is selected by default) would be lost for good.
async function unpatchSelection() {
  const ids = [...sel];
  if (!ids.length) { $('#patchHint').textContent = 'nothing selected'; return; }
  if (!(await window.deskAsk.ask(`Unpatch ${ids.length === 1 ? 'this fixture' : ids.length + ' fixtures'}? This cannot be undone.`, 'Unpatch'))) return;
  // one request, not one per fixture — a burst of them races the server's debounced save
  const r = await post('api/fixtures/remove', { ids });
  const removed = r.removed != null ? r.removed : ids.length;
  let msg = `unpatched ${removed} fixture${removed === 1 ? '' : 's'}`;

  // A group whose last member just went is deleted server-side. Drop its tab now rather
  // than leaving a dead tab on screen until the next poll catches up.
  const gone = r.groupsRemoved || [];
  if (gone.length) {
    S.groups = S.groups.filter((g) => !gone.includes(g.id));
    if (gone.includes(activeGroup)) activeGroup = 'all';
    buildGroups();
    msg += `, ${gone.length} empty group${gone.length === 1 ? '' : 's'} removed`;
  }
  $('#patchHint').textContent = msg;
  sel.clear(); structSig = ''; pullState();
}

// Where should n fixtures go, arranged as `kind`, inside the box {x0,y0,x1,y1}?
// Pure and self-contained, so the maths can be lifted out and tested without a browser.
// The box is the selection's own bounding box: arranging organises the fixtures where
// they already sit, instead of teleporting them back to the home screen.
function arrangePositions(kind, n, box) {
  let { x0, y0, x1, y1 } = box;
  // An axis with no extent cannot hold an arrangement — row-arranging a perfect column
  // would pile every fixture onto one point. Give a flat axis some room, centred where
  // the fixtures already are, nudged to stay inside the -1..2 world.
  if (x1 - x0 < 0.05) { const cx = Math.min(1.75, Math.max(-0.75, (x0 + x1) / 2)); x0 = cx - 0.25; x1 = cx + 0.25; }
  if (y1 - y0 < 0.05) { const cy = Math.min(1.825, Math.max(-0.825, (y0 + y1) / 2)); y0 = cy - 0.175; y1 = cy + 0.175; }
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const pts = [];
  if (kind === 'row') {
    for (let i = 0; i < n; i++) pts.push({ x: x0 + (i / (n - 1)) * w, y: cy });
  } else if (kind === 'column') {
    for (let i = 0; i < n; i++) pts.push({ x: cx, y: y0 + (i / (n - 1)) * h });
  } else if (kind === 'grid') {
    // As many columns as keeps the cells roughly square in the box's aspect: a wide
    // selection becomes a wide grid, a tall one a tall grid.
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * w / h))));
    const rows = Math.ceil(n / cols);
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      const inRow = r === rows - 1 ? n - (rows - 1) * cols : cols;
      const cc = c + (cols - inRow) / 2;   // a partial last row sits centred, same spacing
      pts.push({
        x: cols === 1 ? cx : x0 + (cc / (cols - 1)) * w,
        y: rows === 1 ? cy : y0 + (r / (rows - 1)) * h,
      });
    }
  } else {                                 // circle: the ellipse inscribed in the box
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      pts.push({ x: cx + Math.cos(a) * (w / 2), y: cy + Math.sin(a) * (h / 2) });
    }
  }
  return pts;
}

function arrange(kind) {
  // Index order, not click order, so 1..n reads along the arrangement.
  const fs = S.fixtures.filter((f) => sel.has(f.id)).sort((a, b) => a.index - b.index);
  if (!fs.length) { say('select some fixtures first, then arrange them'); return; }
  if (fs.length === 1) { say('one fixture selected — nothing to arrange'); return; }
  const xs = fs.map((f) => f.x), ys = fs.map((f) => f.y);
  const pts = arrangePositions(kind, fs.length, {
    x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys),
  });
  fs.forEach((f, i) => {
    f.x = clamp(pts[i].x, -WORLD, WORLD); f.y = clamp(pts[i].y, -WORLD, WORLD);
    if (snap) { f.x = snapv(f.x); f.y = snapv(f.y); }   // same grid as dragging and as the lines drawn
  });
  placeStages();
  post('api/fixtures/move', { moves: fs.map((f) => ({ id: f.id, x: f.x, y: f.y })) });
  say(`arranged ${fs.length} fixtures in a ${kind}`);
}

/* =============== selection =============== */

function paintSelection() {
  $$('.fx-node').forEach((n) => n.classList.toggle('sel', sel.has(n.dataset.id)));
  $$('#patchGrid .gc.used').forEach((c) => c.classList.toggle('sel', sel.has(c.dataset.id)));
  paintSelList();
  syncLimitPanel();
  if (window.deskAimPanel) window.deskAimPanel.refresh();
  // Skipped only while a marquee is being dragged — see deferAttr. The editor is rebuilt
  // once on release, so the selection it describes is always the finished one.
  if (!deferAttr) buildAttr();
  // the FX pads say who they act on, which is the selection — repaint it now, not on the next poll
  if (S && !deferAttr) safeBuild('buildFx', buildFx);
}

function paintSelList() {
  if (!S) return;
  const ids = [...sel];
  for (const list of $$('.sellist')) {
    if (list.dataset.ids !== ids.join(',')) {
      list.dataset.ids = ids.join(',');
      list.innerHTML = ids.map((id) => {
        const f = S.fixtures.find((x) => x.id === id);
        // the name is editable here — it is the only place in the UI that can set it,
        // and a rig of eight identical pars is unusable if they are all called "rgb"
        return f ? `<div class="selrow" data-id="${f.id}"><i></i><span class="n">${f.index}</span>
          <input class="selname" maxlength="40" title="Rename this fixture">
          <button class="findbtn" title="Flash this one white for ten seconds so you can see which lamp it is in the room. Nothing is changed — whatever is running comes straight back.">Find</button></div>` : '';
      }).join('') || '<div class="selrow muted" style="cursor:default"><span>nothing selected</span></div>';
      for (const row of $$('.selrow', list)) {
        const input = row.querySelector('.selname');
        if (!input) continue;
        const id = row.dataset.id;
        const commit = () => {
          const name = input.value.trim().slice(0, 40);
          const f = S.fixtures.find((x) => x.id === id);
          if (!f || !name || name === f.name) { if (f) input.value = f.name; return; }
          f.name = name;                       // optimistic: the stage label updates at once
          post('api/fixture', { id, name });
          placeStages(); buildStages();
        };
        input.addEventListener('change', commit);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
        // The row is a click target — the README says so and the cursor says so. Click
        // selects just this fixture (ctrl adds to the selection); the rename field keeps
        // working because a click inside it stays a rename, not a reselect.
        // Find: the answer to "which of these eight identical pars is number 5?" — the
        // one question every patch at a venue turns on, and the one the desk could not
        // answer at all. It does not select, it does not change a value, and it does not
        // care what is running: the lamp flashes white for ten seconds and stops.
        row.querySelector('.findbtn').addEventListener('click', async (e) => {
          e.stopPropagation();
          const r = await post('api/fixtures/identify', { ids: [id], seconds: 10 });
          if (r && r.error) return say(r.error, true);
          const f = S.fixtures.find((x) => x.id === id);
          say(`${f ? f.name : 'it'} is flashing for ten seconds — go and look at the rig`);
        });
        row.addEventListener('click', (e) => {
          if (e.target === input || e.target.closest('.findbtn')) return;
          if (!e.ctrlKey && !e.metaKey) sel.clear();
          sel.add(id);
          paintSelection();
        });
      }
    }
    paintTestMove();
    const finding = new Set((S.status && S.status.identifying) || []);
    for (const row of $$('.selrow', list)) {
      const f = fxById(row.dataset.id);
      if (!f) continue;
      row.classList.toggle('finding', finding.has(f.id));
      row.querySelector('i').style.background = cssRgb(liveColor(f));
      const input = row.querySelector('.selname');
      if (input && document.activeElement !== input && input.value !== f.name) input.value = f.name;
    }
  }
}

/* =============== value gestures =============== */

// Daslight's mechanic, ported from the studio desk: you do not aim at a fader, you grab
// the value and push it sideways. Right raises, left lowers (up and down work too), and the
// travel is relative — where you grabbed does not matter, only how far you moved.
//   · drag a fader tile (its name, chip or percentage), the master block, or the label
//     beside a slider — anywhere that is not itself an input or a button
//   · the wheel nudges ONLY the control you last clicked (outlined while armed): ±4 DMX a
//     tick, ±1 on a number
//   · Shift is fine (a percent takes real travel), Ctrl is coarse (top to bottom in a
//     flick); double-click a readout to type it (see dblEdit below)
//
// No pointer lock on purpose: Chrome answers it with a "press Esc" bubble over the page.
// ~320px of travel covers the full range instead.
const TRAVEL = 320;
// Level readouts are percent, and a typed percent is turned back into the DMX value.
const pctToDmx = (p) => clamp(Math.round(p / 100 * 255), 0, 255);
const dmxToPct = (v) => Math.round(v / 255 * 100);
const asPct = (v) => Math.round(v / 255 * 100) + '%';   // a 0-255 value as the percent the desk shows (the Stage page)
const overControl = (e) => !!(e.target.closest && e.target.closest('input, button, select, a, textarea'));

// The wheel edits ONLY the control you have clicked, so a wheel over an un-armed control
// does nothing and the pane scrolls, which is what a wheel means everywhere else.
// Armed on pointerdown, in the capture phase so it is set before any control's own
// handler runs; pressing anything that is not a value disarms. It is deliberately NOT
// focus: a scrub host captures the pointer on its tile, so the input underneath never
// takes focus.
let wheelArmed = null;
function armWheel(el) {
  if (wheelArmed === el) return;
  if (wheelArmed) wheelArmed.classList.remove('wheelarmed');
  wheelArmed = el;
  if (el) el.classList.add('wheelarmed');
}
// Does a wheel over `el` belong to the armed control? Either direction of containment
// counts: the document handler sees the input, scrub() sees the tile around it.
const wheelAllowed = (el) => !!(wheelArmed && el && (wheelArmed === el || wheelArmed.contains(el) || el.contains(wheelArmed)));
document.addEventListener('pointerdown', (e) => {
  const t = e.target;
  armWheel((t.closest && t.closest('.scrubhost, input[type=range], input[type=number]')) || null);
}, true);

function scrub(el, { get, set, done, min = 0, max = 255, step = 1, wheel = true } = {}) {
  const span = max - min;
  const rate = (e) => (e.shiftKey ? span / (TRAVEL * 4.4) : (e.ctrlKey || e.metaKey) ? span / (TRAVEL / 3.5) : span / TRAVEL);
  const quant = (v) => clamp(Math.round(v / step) * step, min, max);
  // The drag is accumulated as a float and only rounded on the way out: at fine rate a
  // pixel is worth less than one DMX step, and rounding per event would swallow every
  // one of them and read as a control that has stuck.
  //
  // Deltas come from clientX/Y, not movementX (Chrome on Windows reports movementX in
  // physical pixels). A drag only starts after a few pixels of travel (a click or a
  // double-click never nudges the value), and the moves are applied once per animation
  // frame.
  const DEAD = 3;
  let from = null, acc = 0, last = null, live = false, raf = 0, pendingV = null;
  el.classList.add('scrubhost');
  const flush = () => { raf = 0; if (pendingV != null) { const v = pendingV; pendingV = null; set(v); } };
  el.addEventListener('pointerdown', (e) => {
    // Mouse and pen only. On a phone the same gesture is a scroll, and a control that eats
    // the scroll would make the Touch page unusable — the touch way to this value is the
    // fader it sits on, which still works.
    if (e.pointerType === 'touch') return;
    if (e.button !== 0 || overControl(e)) return;
    from = get(); acc = 0; live = false; pendingV = null;
    last = { x: e.clientX, y: e.clientY };
    // A pointer that is already gone (or a synthetic event from a harness) makes this
    // throw, and an exception here would take the whole pointerdown handler down with it.
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* no capture: the drag still tracks */ }
    e.preventDefault();          // a drag across a label must not start a text selection
  });
  el.addEventListener('pointermove', (e) => {
    if (from == null) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    if (!live) {
      if (Math.abs(dx) < DEAD && Math.abs(dy) < DEAD) return;   // still a click
      live = true;
      el.classList.add('scrubbing');
      document.body.classList.add('scrubbing');
    }
    last = { x: e.clientX, y: e.clientY };
    acc += (dx - dy) * rate(e);
    pendingV = quant(from + acc);
    if (!raf) raf = requestAnimationFrame(flush);
  });
  const end = () => {
    if (from == null) return;
    from = null;
    if (raf) { cancelAnimationFrame(raf); flush(); }
    el.classList.remove('scrubbing');
    document.body.classList.remove('scrubbing');
    if (live && done) done();
    live = false;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);

  if (wheel) el.addEventListener('wheel', (e) => {
    // over a button or a number field the wheel is theirs; over the slider it is ours
    if (overControl(e) && !e.target.matches('input[type=range]')) return;
    // A sideways gesture is a SCROLL, never a value: the attribute faders are one row you
    // scroll right through, and a two-finger swipe across a tile has to move the row, not
    // the channel. deltaY 0 used to read as "down" and nudge it.
    if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (!wheelAllowed(el)) return;   // not the control you clicked: let the pane scroll
    e.preventDefault();
    const n = e.shiftKey ? 1 : (e.ctrlKey || e.metaKey) ? 16 : 4;
    set(quant(get() + (e.deltaY < 0 ? n : -n) * step));
    if (done) done();
  }, { passive: false });
}

// Double-click a readout to type the number. The readout becomes a small number field
// with the value selected; Enter or clicking away commits, Esc puts it back. What is
// typed is what is shown: a percent on every level readout, milliseconds on a time.
function dblEdit(el, get, set, { min = 0, max = 255, step = 1, fmt = String } = {}) {
  if (!el) return;
  el.title = (el.title ? el.title + ' — ' : '') + 'double-click to type a value';
  el.classList.add('editable');
  // Listen on the tile the readout sits in, not the readout: a scrub tile captures the
  // pointer on press, and a captured pointer's click and double-click are retargeted to
  // the capturing element, so a listener on the readout itself never hears them. On the
  // tile, any double-click that is not on a button or the slider opens the field.
  const host = el.closest('.scrubhost') || el;
  host.addEventListener('dblclick', (e) => {
    if (host !== el && overControl(e)) return;
    if (el.hidden) return;
    e.preventDefault(); e.stopPropagation();
    const cur = get();
    const input = document.createElement('input');
    input.type = 'number'; input.className = 'inedit';
    input.min = min; input.max = max; input.step = step; input.value = cur;
    // The field sits BESIDE the readout, which is hidden meanwhile — not inside it. The
    // readouts are repainted from the poll by writing textContent, and a field inside one
    // would be wiped by the next repaint before a digit could be typed.
    el.hidden = true;
    el.insertAdjacentElement('afterend', input);
    input.focus({ preventScroll: true }); input.select();
    let done = false;
    const finish = (commit) => {
      if (done) return; done = true;
      const typed = input.value;
      const v = clamp(Math.round((+typed || 0) / step) * step, min, max);
      input.remove();
      el.hidden = false;
      if (commit && typed !== '' && !Number.isNaN(+typed)) set(v);
      el.textContent = fmt(get());
    };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      ev.stopPropagation();   // the desk's hotkeys must not fire while a number is typed
    });
    input.addEventListener('blur', () => finish(true));
  });
}
// The readout beside a slider: typing goes through the slider's own events, like scrub.
// A 0–255 slider and a 0–1 fraction (LFO spread) both show and take percent; anything
// else — a time in ms — shows and takes its own unit.
function dblEditRange(out, input) {
  if (!out || !input) return;
  const b = fieldBounds(input);
  const frac = b.max === 1 && b.step < 1;
  const dmx = b.min === 0 && b.max === 255;
  const pct100 = b.min === 0 && b.max === 100;   // layer levels are 0–100 already
  if (frac || dmx || pct100) {
    dblEdit(out,
      () => (frac ? Math.round(+input.value * 100) : dmx ? dmxToPct(+input.value) : +input.value),
      (p) => applyField(input, frac ? p / 100 : dmx ? pctToDmx(p) : p, b, true),
      { min: 0, max: 100, step: 1, fmt: (p) => p + '%' });
  } else {
    dblEdit(out, () => +input.value, (v) => applyField(input, v, b, true),
      { min: b.min, max: b.max, step: b.step, fmt: (v) => (input.id === 'audRelease' ? v + 'ms' : String(v)) });
  }
}

// What a field can hold, read off its own attributes.
function fieldBounds(input) {
  const range = input.type === 'range';
  const step = parseFloat(input.step) || 1;
  const min = input.min !== '' ? +input.min : (range ? 0 : -Infinity);
  const max = input.max !== '' ? +input.max : (range ? 100 : Infinity);
  return { step, min, max, span: isFinite(min) && isFinite(max) ? max - min : null, decimals: (String(step).split('.')[1] || '').length };
}
// Set a field the way a hand would: clamped to its bounds, snapped to its step, and
// announced through 'input' (and 'change' when the gesture ends) so the existing wiring
// — debounced posts, readouts, the fader page's holds — runs exactly as if it was typed.
function applyField(input, v, b, final) {
  v = clamp(Math.round(v / b.step) * b.step, b.min, b.max);
  const s = b.decimals ? v.toFixed(b.decimals) : String(Math.round(v));
  if (input.value !== s) { input.value = s; input.dispatchEvent(new Event('input', { bubbles: true })); }
  if (final) input.dispatchEvent(new Event('change', { bubbles: true }));
}
// A slider with a label and a readout beside it: the whole row is the grab surface, and
// the value goes through the input's own events so whatever it was wired to still fires.
function scrubRange(host, input) {
  if (!host || !input) return;
  const b = fieldBounds(input);
  scrub(host, {
    get: () => +input.value || 0,
    set: (v) => applyField(input, v, b, false),
    done: () => applyField(input, +input.value, b, true),
    min: b.min, max: b.max, step: b.step,
  });
}

// The wheel on EVERY slider and number field on the desk — BPM, fade times, the limits —
// without each builder having to ask for it: a tick nudges the field under the cursor and
// goes through its own events, so whatever it is wired to fires as if it was typed.
document.addEventListener('wheel', (e) => {
  const t = e.target;
  if (e.defaultPrevented || !(t && t.matches && t.matches('input[type=range], input[type=number]')) || t.disabled || t.readOnly) return;
  // Not on the 512-channel bank: that page is scrolled with the pointer over a fader
  // more often than not, and a tick that also moved a live channel would be a hazard.
  if (t.closest('.mf')) return;
  // Sideways is a scroll, not a value — see the same guard in scrub().
  if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  if (!wheelAllowed(t)) return;   // only the field you clicked; otherwise the pane scrolls
  e.preventDefault();
  const b = fieldBounds(t);
  const n = e.shiftKey ? 1 : (e.ctrlKey || e.metaKey) ? 16 : (t.type === 'range' && b.span >= 100 ? 4 : 1);
  applyField(t, (+t.value || 0) + (e.deltaY < 0 ? n : -n) * b.step, b, true);
}, { passive: false });

/* =============== attribute editor (CONTROL) =============== */

function fader(role, value, profileName) {
  return `<div class="fader" data-role="${esc(role)}">
    <div class="fh"><i style="background:${ROLE_COLOR[role] || '#6f7478'}"></i>${esc(roleLabel(role, profileName))}</div>
    <div class="chip" style="background:${ROLE_COLOR[role] || '#6f7478'}"></div>
    <div class="fv" title="Double-click to type a percent">0%</div>
    <div class="vwrap"><input type="range" min="0" max="255" value="${value}"></div>
    <div class="quick"><button data-set="0">0</button><button data-set="128">50</button><button data-set="255">FL</button></div>
  </div>`;
}

/* ---- WLED effects: their own Effect tab, only with a WLED selected ---- */
// Her ask, 2026-11-27: the WLED's motion effects as named buttons on an Effect tab of their own
// beside Dimmer / Color / Beam ("like beam color other effect panel, put effects there"),
// "effect without any colour, so I will choose the colour" — 15 motion effects and None, no
// strobe or blink. The numbers are WLED 0.15.1 effect ids (checked live at
// http://4.3.2.1/json/eff); on the "WLED effect 15ch" profile aux1 is the effect channel.
// A press sets the effect, palette "* Color 1" (aux3 = 2) so palette effects use only her
// colour, and colours 2 and 3 black (aux5–aux10) so the background stays dark. It never touches
// her colour (r/g/b, on the Color tab), the brightness, the speed, the intensity, or the
// Reverse / Mirror switches (aux4 bits 16 / 32), which all live on this same tab.
const WLED_PROFILE = 'WLED effect 15ch';
// Her first 16 stay first, as they were; the rest (her "add more effects also", same day) come in
// three labelled groups. Every id checked live against the strip's /json/eff by emily-39: all of
// them draw one colour from "* Color 1" over black — no strobe or blink, no rainbow or random hue,
// no 2D, no sound.
const WLED_FX_GROUPS = [
  ['Effect', [['None', 0], ['Breathe', 2], ['Wipe', 3], ['Sweep', 6], ['Scan', 10], ['Scan Dual', 11],
    ['Theater', 13], ['Running', 15], ['Android', 27], ['Chase', 28], ['Scanner', 40], ['Lighthouse', 41],
    ['Loading', 47], ['Multi Comet', 59], ['Meteor', 76], ['Sinelon', 92]]],
  ['Move', [['Saw', 16], ['Chase 2', 37], ['Scanner Dual', 60], ['Sinelon Dual', 93], ['Meteor Smooth', 77],
    ['Rolling Balls', 48], ['Bouncing Balls', 91], ['Juggle', 64], ['Tetrix', 44], ['Drip', 96], ['Popcorn', 95],
    ['Rain', 43], ['Ripple', 79], ['Dancing Shadows', 112], ['Washing Machine', 113]]],
  ['Twinkle', [['Twinkle', 17], ['Twinklefox', 80], ['Sparkle', 20], ['Sparkle Dark', 21], ['Dissolve', 18],
    ['Fairy', 49], ['Fireworks', 42], ['Spots', 85]]],
  ['Pulse / flame', [['Fade', 12], ['Heartbeat', 100], ['Candle', 88], ['Fire Flicker', 45], ['Phased', 105],
    ['Perlin Move', 147], ['Flow', 110]]],
];
const WLED_FX = WLED_FX_GROUPS.flatMap(([, list]) => list);
const WLED_FX_ROLES = ['aux1', 'speed', 'aux2', 'aux4'];   // effect, effect speed, intensity, options
const WLED_OPTS = [['Reverse', 16], ['Mirror', 32]];
const wledSelected = () => selectedFixtures().filter((f) => f.profile === WLED_PROFILE);
function wledFxBlock() {
  // Reverse / Mirror sit in the head row, so 46 effects never push them out of sight.
  const button = ([n, v]) => `<button class="wfx" data-fx="${v}"
      title="${esc(n)}${v ? ` (WLED effect ${v}): only your colour moves` : ': solid, no motion'}. Your colour, brightness and speed stay.">${esc(n)}</button>`;
  return `<div class="wledcol" id="wledFx">
    <div class="favhead wledhead"><span>Effect</span>
      <span class="wledopts" id="wledOpts">${WLED_OPTS.map(([n, bit]) => `<button class="wopt" data-bit="${bit}" title="${n} the effect on the strip">${n}</button>`).join('')}</span>
    </div>
    ${WLED_FX_GROUPS.map(([label, list], i) => `${i ? `<div class="favhead"><span>${esc(label)}</span></div>` : ''}
      <div class="wledfx">${list.map(button).join('')}</div>`).join('')}
  </div>`;
}
function paintWledFx() {
  const box = $('#wledFx');
  if (!box) return;
  const f = wledSelected()[0];
  const fx = f ? f.values.aux1 : null;
  const opt = f ? (f.values.aux4 | 0) : 0;
  for (const b of $$('.wfx', box)) b.classList.toggle('is-active', +b.dataset.fx === fx);
  for (const b of $$('#wledOpts .wopt')) b.classList.toggle('is-active', !!(opt & +b.dataset.bit));
}
function wireWledFx() {
  const box = $('#wledFx');
  if (!box) return;
  const send = (patchOf, what) => {
    const list = wledSelected();
    for (const f of list) { const p = patchOf(f); Object.assign(f.values, p); queueFixture(f.id, { values: p }); }
    paintWledFx(); syncAttr(true);
    say(`${what} on ${list.length === 1 ? list[0].name : list.length + ' WLEDs'}`);
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.wfx');
    if (!b) return;
    const patch = { aux1: +b.dataset.fx, aux3: 2, aux5: 0, aux6: 0, aux7: 0, aux8: 0, aux9: 0, aux10: 0 };
    send(() => patch, `${b.textContent}: your colour, brightness and speed stay`);
  });
  $('#wledOpts').addEventListener('click', (e) => {
    const b = e.target.closest('.wopt');
    if (!b) return;
    const bit = +b.dataset.bit;
    const on = !b.classList.contains('is-active');
    send((f) => ({ aux4: on ? ((f.values.aux4 | 0) | bit) : ((f.values.aux4 | 0) & ~bit) }), `${b.textContent} ${on ? 'on' : 'off'}`);
  });
  paintWledFx();
}

/* ---- colour palettes + favourites (Color tab; from the studio desk) ---- */

const swatch = (hex, extra) => `<button class="sw${extra || ''}" data-hex="${hex}" style="background:${hex}" title="${hex}"></button>`;
const strip = (colors) => `<span class="palstrip">${colors.slice(0, 12).map((c) => `<i style="background:${c}"></i>`).join('')}</span>`;

function paletteBlock() {
  const [name, colors] = activePalette();
  const favs = favorites();
  return `<div class="palrow">
      <button class="palbtn" id="palBtn" title="Choose a palette">${esc(name)}<i>▾</i></button>
      <div class="palmenu" id="palMenu" hidden></div>
    </div>
    <div class="swatches" id="palSwatches">${colors.map((c) => swatch(c)).join('')}</div>
    <div class="favhead">
      <span>Favourites</span>
      <button class="palmore${favRemoveMode ? ' is-active' : ''}" id="favMore"
        title="${favRemoveMode ? 'Done removing' : 'Remove favourites'}">•••</button>
    </div>
    <div class="swatches favs" id="favSwatches">${
      favs.length ? favs.map((c) => swatch(c, favRemoveMode ? ' rm' : '')).join('')
        : '<span class="muted favempty">none yet — set a colour, then +</span>'
    }<button class="sw add" id="favAdd" title="Add the current colour to favourites">+</button></div>`;
}

// The palette menu: built-ins, then hers, then the two things you can do to them.
function paletteMenuHtml() {
  const all = allPalettes();
  const rows = all.map(([n, c, id]) => `<button class="palitem${n === paletteName ? ' is-active' : ''}" data-pal="${esc(n)}">
      <span class="paln">${esc(n)}${id ? '<em>mine</em>' : ''}</span>${strip(c)}
      ${id ? `<i class="paldel" data-del="${esc(id)}" title="Delete this palette">✕</i>` : ''}
    </button>`).join('');
  return `<div class="palmenu-list">${rows}</div>
    <div class="palmenu-foot">
      <div class="palsave">
        <input type="text" id="palName" placeholder="name this palette" maxlength="40" autocomplete="off">
        <button class="sq small" id="palSave">Save favourites</button>
      </div>
      <p class="muted">Collect colours in favourites, then save them here as a palette of your own.</p>
    </div>`;
}

// One document-level listener for the whole page: the Color tab is rebuilt on every selection
// change, and a listener added per build would pile up. It closes whichever menu is current.
let closePaletteMenu = null;
document.addEventListener('click', () => { if (closePaletteMenu) closePaletteMenu(); });

function wirePalette() {
  // A menu left on <body> by the previous build would still answer to #palMenu and the
  // new button would drive a detached element. Clear strays before looking anything up.
  $$('body > .palmenu').forEach((m) => m.remove());
  const btn = $('#palBtn'); const menu = $('#palMenu');
  if (!btn || !menu) return;

  const close = () => {
    menu.hidden = true;
    if (menu.parentNode === document.body) $('.palrow').appendChild(menu);
  };
  closePaletteMenu = close;
  // Placed by hand because the menu is fixed and lives on <body>: below the button when
  // there is room, flipped above it when there is not, and never off either edge.
  const place = () => {
    const r = btn.getBoundingClientRect();
    menu.style.width = Math.max(244, r.width) + 'px';
    menu.style.left = Math.round(Math.min(r.left, innerWidth - Math.max(244, r.width) - 8)) + 'px';
    const h = menu.offsetHeight;
    menu.style.top = (r.bottom + 2 + h > innerHeight - 8 && r.top - h - 2 > 8)
      ? Math.round(r.top - h - 2) + 'px'
      : Math.round(Math.min(r.bottom + 2, innerHeight - h - 8)) + 'px';
  };
  const open = () => {
    menu.innerHTML = paletteMenuHtml();
    document.body.appendChild(menu);
    menu.hidden = false;
    place();
    $$('.palitem', menu).forEach((it) => it.addEventListener('click', (e) => {
      // The delete cross sits inside the row — it must not also select the palette.
      const del = e.target.closest('.paldel');
      if (del) {
        e.stopPropagation();
        const gone = (S.colors.palettes || []).find((p) => p.id === del.dataset.del);
        postColors({ palettes: (S.colors.palettes || []).filter((p) => p.id !== del.dataset.del) });
        if (gone && gone.name === paletteName) paletteName = 'Basic';
        say('Deleted palette "' + (gone ? gone.name : '') + '"');
        attrSig = ''; buildAttr();
        return;
      }
      paletteName = it.dataset.pal;
      close(); attrSig = ''; buildAttr();
    }));

    // Save what is in favourites as a named palette. No prompt() — a modal dialog blocks
    // the browser harnesses this project tests the UI with.
    $('#palSave').addEventListener('click', () => {
      const nm = $('#palName').value.trim();
      const favs = favorites();
      if (!favs.length) return say('Favourites are empty — add some colours first', true);
      if (!nm) { $('#palName').focus(); return say('Give the palette a name', true); }
      const list = (S.colors.palettes || []).filter((p) => p.name !== nm);
      list.push({ id: 'pal' + Date.now().toString(36), name: nm, colors: [...favs] });
      postColors({ palettes: list });
      paletteName = nm;
      say(`Saved "${nm}" — ${favs.length} colour${favs.length === 1 ? '' : 's'}`);
      close(); attrSig = ''; buildAttr();
    });
    $('#palName').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#palSave').click(); });
  };

  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden ? open() : close(); });
  menu.addEventListener('click', (e) => e.stopPropagation());
  // Fixed to the viewport, so scrolling the pane would slide the button out from under it.
  $('#attrPanels').addEventListener('scroll', close);

  // Palette swatches apply the colour. Favourites either apply or remove, depending on •••.
  $$('#palSwatches .sw').forEach((b) => b.addEventListener('click', () => applyColor(b.dataset.hex)));
  $$('#favSwatches .sw:not(.add)').forEach((b) => b.addEventListener('click', () => {
    if (!favRemoveMode) return applyColor(b.dataset.hex);
    const i = favorites().indexOf(b.dataset.hex);
    const next = favorites().slice();
    if (i > -1) next.splice(i, 1);
    postColors({ favorites: next });
    attrSig = ''; buildAttr();
  }));
  $('#favAdd').addEventListener('click', () => {
    const favs = favorites();
    if (favs.includes(lastColor)) return say(lastColor + ' is already a favourite');
    if (favs.length >= 64) return say('That is 64 favourites — remove one first', true);
    postColors({ favorites: [...favs, lastColor] });
    say('Added ' + lastColor + ' to favourites');
    attrSig = ''; buildAttr();
  });
  $('#favMore').addEventListener('click', () => { favRemoveMode = !favRemoveMode; attrSig = ''; buildAttr(); });
}

function buildAttr() {
  if (!S) return;
  const roles = selectedRoles();
  // A WLED's effect channels go to their own Effect tab — but only when the fixture that
  // carries the role is the WLED: a Cameo's speed stays under Beam.
  const sf = selectedFixtures();
  const wledRole = (role) => WLED_FX_ROLES.includes(role) && sf.some((f) => f.profile === WLED_PROFILE)
    && sf.filter((f) => profileOf(f).channels.includes(role)).every((f) => f.profile === WLED_PROFILE);
  // Route every role to a tab. Known ones go where TABS says; anything else is placed by
  // its server-published kind, so a new emitter lands in COLOR rather than in the junk
  // drawer, and only genuinely miscellaneous channels end up in OTHER.
  const byTab = new Map();
  for (const role of roles) {
    const known = TABS.find(([, rs]) => rs.includes(role));
    const kind = known ? null : kindOf(role);
    // `speed` is generic — on a par it sets the strobe rate, on a head it can mean pan/tilt
    // speed. Put it with the strobe when there is one, so a dimmer/strobe/speed par keeps
    // its pair together; otherwise leave it in Other rather than misfiling it under Beam.
    const name = wledRole(role) ? 'Effect'
      : role === 'speed' && roles.includes('strobe') ? 'Beam'
      : known ? known[0]
      : kind === 'emitter' ? 'Color'
      : kind === 'level' ? 'Dimmer'
      : kind === 'position' ? 'Position' : 'Other';
    if (!byTab.has(name)) byTab.set(name, []);
    byTab.get(name).push(role);
  }
  const order = TABS.map(([n]) => n);
  order.splice(order.indexOf('Beam') + 1, 0, 'Effect');
  const tabs = [...order, 'Other'].filter((n) => byTab.has(n)).map((n) => [n, byTab.get(n)]);
  const sig = attrTab + '|' + roles.join(',') + '|' + sel.size;
  if (sig === attrSig) return;
  attrSig = sig;

  $('#attrWho').textContent = sel.size
    ? `${sel.size} fixture${sel.size === 1 ? '' : 's'} — ${[...new Set(selectedFixtures().map((f) => f.profile))].join(', ')}`
    : 'nothing selected';

  if (!tabs.length) {
    $('#attrTabs').innerHTML = '';
    $('#autoWhiteWrap').hidden = true;
    $('#attrPanels').innerHTML = '<p class="muted">Select fixtures on the stage below, in the list, or with a group tab.</p>';
    return;
  }
  if (!tabs.some(([n]) => n === attrTab)) attrTab = tabs[0][0];

  $('#attrTabs').innerHTML = tabs.map(([n]) =>
    `<button class="atab${n === attrTab ? ' is-active' : ''}" data-tab="${n}"><i></i>${n}</button>`).join('');
  $$('#attrTabs .atab').forEach((b) => b.addEventListener('click', () => {
    attrTab = b.dataset.tab; attrSig = ''; buildAttr();
  }));

  const active = tabs.find(([n]) => n === attrTab)[1];
  // Auto white sits in the header row, only on the Color tab; wired once.
  const awWrap = $('#autoWhiteWrap'); const aw = $('#autoWhite');
  awWrap.hidden = attrTab !== 'Color';
  aw.checked = autoWhite;
  if (!aw.dataset.wired) { aw.dataset.wired = '1'; aw.addEventListener('change', () => { autoWhite = aw.checked; }); }
  // Read each value from a fixture that actually HAS the role. With everything selected,
  // fixture one is a wash — so the pan/tilt pad recentred to 50/50 and the position faders
  // read 0 while the beams were really at 64/191. The editor was describing a position no
  // fixture in the selection was at.
  const fixtures = selectedFixtures();
  const first = fixtures[0] || { values: {} };
  const holderOf = (role) => fixtures.find((f) => profileOf(f).channels.includes(role)) || first;
  let html = '';

  if (attrTab === 'Color') {
    // Picker and palette share ONE column, with the faders beside them (the studio desk's
    // layout). The palette's Basic row stands where the quick-hue strip used to be; Auto white,
    // which the studio desk dropped but this desk keeps, lives in the attribute header (it
    // cost the column a row, and the Color tab is budgeted to fit without scrolling).
    html += `<div class="colorcol">
      <div class="picker">
        <div class="sqpick" id="sqpick"><div class="dot" style="left:50%;top:0"></div></div>
      </div>
      <div class="palettes">${paletteBlock()}</div>
    </div>`;
  }
  if (attrTab === 'Position') {
    html += `<div class="xypad" id="xypad"><div class="dot" style="left:50%;top:50%"></div></div>`;
  }
  if (attrTab === 'Effect') html += wledFxBlock();
  // On the Effect tab the effect (aux1) and the switches (aux4) are the buttons above, not faders.
  html += `<div class="faders">${active.filter((r) => attrTab !== 'Effect' || (r !== 'aux1' && r !== 'aux4')).map((r) => {
    // the holder is the fixture the value is READ from, so its profile is the one whose
    // channel names apply — a laser's "Size X" must not be labelled by the wash next to it
    const h = holderOf(r);
    return fader(r, h.values[r] ?? 0, h.profile);
  }).join('')}</div>`;
  // Fan: one gesture, N related values across the selection, in the order it was
  // selected (the server's own route, POST api/fan — tested there, never reachable
  // from here until 2026-09-28). Two or more fixtures, or there is nothing to fan.
  if (sel.size >= 2) {
    html += `<div class="fanrow" title="Spread one value across the selection, in the order you selected the fixtures">
      <span class="fanlabel">Fan</span>
      <select id="fanRole" aria-label="Attribute to fan">${active.map((r) => `<option value="${r}">${r}</option>`).join('')}</select>
      <select id="fanStyle" aria-label="How the values spread">${FAN_STYLES.map((st) => `<option value="${st}">${st}</option>`).join('')}</select>
      <label>from <input type="number" id="fanFrom" min="0" max="255" value="0"></label>
      <label>to <input type="number" id="fanTo" min="0" max="255" value="255"></label>
      <button class="sq" id="fanGo">Fan</button>
    </div>`;
  }
  $('#attrPanels').innerHTML = `<div class="apanel">${html}</div>`;

  const fanGo = $('#fanGo');
  if (fanGo) fanGo.addEventListener('click', async () => {
    const role = $('#fanRole').value;
    const style = $('#fanStyle').value;
    const r = await post('api/fan', {
      role, style,
      fixtures: [...sel],   // selection ORDER: a Set keeps the order things were picked in
      from: clamp(+$('#fanFrom').value || 0, 0, 255),
      to: clamp(+$('#fanTo').value || 0, 0, 255),
    });
    if (r.error) { say(r.error, true); return; }
    say(`${role} fanned across ${r.fixtures} fixtures (${style})`);
    touchedAt = 0;   // the fan was the server's write: read it back now, not after the edit guard
    await pullState();
  });

  // faders
  $$('#attrPanels .fader').forEach((el) => {
    const role = el.dataset.role;
    const input = el.querySelector('input');
    input.addEventListener('input', () => { setRole(role, +input.value); syncAttr(true); });
    $$('.quick button', el).forEach((b) => b.addEventListener('click', () => {
      input.value = b.dataset.set; setRole(role, +b.dataset.set); syncAttr(true);
    }));

    // Drag anywhere on the tile — the name, the chip, the number — to change the value.
    // The slider and the typed box still work; scrub() ignores presses on an input or a button.
    scrub(el, {
      get: () => +input.value,
      set: (v) => { input.value = v; setRole(role, v); syncAttr(true); },
    });
    // Double-click the % to type a percent. dblEdit puts its field BESIDE the readout,
    // because syncAttr repaints the readout's text at poll rate.
    dblEdit(el.querySelector('.fv'),
      () => +(+input.value / 255 * 100).toFixed(1),
      (p) => { const v = pctToDmx(p); input.value = v; setRole(role, v); syncAttr(true); },
      { min: 0, max: 100, step: 0.1, fmt: (p) => p.toFixed(1) + '%' });
  });

  const sq = $('#sqpick');
  if (sq) {
    sq.style.touchAction = 'none';   // a finger on the picker must drag colour, not scroll
    const pick = (e) => {
      const r = sq.getBoundingClientRect();
      const x = clamp((e.clientX - r.left) / r.width, 0, 1);
      const y = clamp((e.clientY - r.top) / r.height, 0, 1);
      const [hr, hg, hb] = hueRgb(x * 360);
      const mix = (c) => Math.round(c + (255 - c) * y);   // fade to white downwards
      applyColor('#' + hx(mix(hr)) + hx(mix(hg)) + hx(mix(hb)));
      sq.querySelector('.dot').style.left = (x * 100) + '%';
      sq.querySelector('.dot').style.top = (y * 100) + '%';
    };
    let down = false;
    sq.addEventListener('pointerdown', (e) => { down = true; sq.setPointerCapture(e.pointerId); pick(e); });
    sq.addEventListener('pointermove', (e) => down && pick(e));
    sq.addEventListener('pointerup', () => { down = false; });
    wirePalette();
  }
  if (attrTab === 'Effect') wireWledFx();

  const pad = $('#xypad');
  if (pad) {
    pad.style.touchAction = 'none';   // same: pan/tilt by finger, not page scroll
    const move = (e) => {
      const r = pad.getBoundingClientRect();
      const x = clamp((e.clientX - r.left) / r.width, 0, 1);
      const y = clamp((e.clientY - r.top) / r.height, 0, 1);
      setRole('pan', Math.round(x * 255));
      setRole('tilt', Math.round(y * 255));
      syncAttr(true);
    };
    let down = false;
    pad.addEventListener('pointerdown', (e) => { down = true; pad.setPointerCapture(e.pointerId); move(e); });
    pad.addEventListener('pointermove', (e) => down && move(e));
    pad.addEventListener('pointerup', () => { down = false; });
  }
  syncAttr(true);
}

function hueRgb(h) {
  const c = 1, x = 1 - Math.abs(((h / 60) % 2) - 1);
  const t = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h / 60) % 6];
  return t.map((v) => Math.round(v * 255));
}

function syncAttr(force) {
  if (!S || !sel.size) return;
  const fixtures = selectedFixtures();
  const first = fixtures[0];
  if (!first) return;
  for (const el of $$('#attrPanels .fader')) {
    const role = el.dataset.role;
    const input = el.querySelector('input');
    // From a fixture that has the role — the first fixture may be a wash while the role
    // being read is the beams' tilt. See buildAttr's holderOf for the failure this caused.
    const holder = fixtures.find((f) => profileOf(f).channels.includes(role)) || first;
    const v = holder.values[role] ?? 0;
    if (document.activeElement !== input && (force || +input.value !== v)) input.value = v;
    el.querySelector('.fv').textContent = (v / 255 * 100).toFixed(1) + '%';
    if (role === 'dimmer') el.querySelector('.chip').style.background = cssRgb(liveColor(first));
    else {
      const base = ROLE_COLOR[role] || '#6f7478';
      el.querySelector('.chip').style.opacity = 0.25 + (v / 255) * 0.75;
      el.querySelector('.chip').style.background = base;
    }
  }
  paintWledFx();   // the running WLED effect stays lit as polls and other devices change it
  const pad = $('#xypad');
  if (pad) {
    const mover = fixtures.find((f) => profileOf(f).channels.includes('pan')) || first;
    pad.querySelector('.dot').style.left = ((mover.values.pan ?? 128) / 255 * 100) + '%';
    pad.querySelector('.dot').style.top = ((mover.values.tilt ?? 128) / 255 * 100) + '%';
  }
}

/* =============== fader page =============== */

let fUni = 0;
let faderCells = [];             // cached per-fader refs; 512 querySelectors at 10Hz is waste

// Who holds a manual channel (the desk's holds.js). This interface is "owner"; a script or
// another session holds under its own tag, and a release from here never reaches those
// unless she says so.
const heldBy = (key) => (S && S.rawOwners && S.rawOwners[key]) || 'owner';
const holdersText = (kept) => Object.entries(kept).map(([who, n]) => `${n} by ${who}`).join(', ');
// After a release of her own: if somebody else still holds channels there, name them and ask
// before letting go of theirs too — that is the explicit release-all.
async function offerReleaseOthers(replies, universes) {
  const kept = {};
  for (const r of replies) for (const [who, n] of Object.entries((r && r.kept) || {})) kept[who] = (kept[who] || 0) + n;
  if (!Object.keys(kept).length) return;
  const where = `universe${universes.length === 1 ? '' : 's'} ${universes.map((u) => u + 1).join(', ')}`;
  if (!(await window.deskAsk.ask(`Still held on ${where}: ${holdersText(kept)}.\n\nThose are not yours. Release them too?`, 'Release them'))) {
    say(`released yours; still held on ${where}: ${holdersText(kept)}`);
    return;
  }
  await Promise.all(universes.map((u) => post('api/raw', { clear: true, all: true, universe: u })));
  say(`released every hold on ${where}`);
}

// Channel writes are batched: dragging a fader fires input events far faster than the
// server's debounced save, and one request per event would race it.
const rawPending = new Map();
let rawTimer = null;
let lastRawFlush = 0;
function queueRaw(universe, channel, value) {
  const key = `${universe}:${channel}`;
  rawPending.set(key, { universe, channel, value });
  if (value == null) { if (heldBy(key) === 'owner') delete S.raw[key]; } else { S.raw[key] = value; if (S.rawOwners) S.rawOwners[key] = 'owner'; }
  touchedAt = Date.now();
  // Same leading-edge shape as queueFixture, same reason.
  const flushRaw = () => {
    rawTimer = null;
    lastRawFlush = Date.now();
    const channels = [...rawPending.values()];
    rawPending.clear();
    post('api/raw', { channels });
  };
  if (!rawTimer) {
    if (Date.now() - lastRawFlush > 60) flushRaw();
    else rawTimer = setTimeout(flushRaw, 25);
  }
}

// Setting every channel at once is literal: it includes pan, tilt, shutter and macro,
// which is what a preset desk does. On a patched rig that is violent — heads swing to one
// extreme — so it names exactly what it will drive and asks first. With nothing patched
// there is nothing to warn about, and it just fires.
async function setAllFaders(value) {
  const risky = S.fixtures.filter((f) => f.universe === fUni
    && profileOf(f).channels.some((r) => ['position', 'control', 'fine'].includes(kindOf(r))));
  if (risky.length) {
    const names = risky.slice(0, 4).map((f) => `${f.index}.${f.profile}`).join(', ');
    const more = risky.length > 4 ? ', …' : '';
    const okGo = await window.deskAsk.ask(
      `Set every channel in universe ${fUni + 1} to ${value}?\n\n`
      + `This also drives pan, tilt and control channels on ${risky.length} fixture`
      + `${risky.length === 1 ? '' : 's'} (${names}${more}). Moving heads will swing hard to one extreme.`, 'Set all');
    if (!okGo) return;
  }
  const channels = [];
  for (let ch = 1; ch <= 512; ch++) {
    channels.push({ universe: fUni, channel: ch, value });
    S.raw[`${fUni}:${ch}`] = value;
    if (S.rawOwners) S.rawOwners[`${fUni}:${ch}`] = 'owner';
  }
  syncFaders();
  await post('api/raw', { channels });
  pullState();
}

// All 512 channels, always — a fader exists whether or not anything is patched on it.
// The page scrolls; the patch only decides what each fader is *labelled*.
function buildFaders() {
  fillUniverse($('#fUniverse'), [...new Set([...S.status.universes, fUni, 0])].sort((a, b) => a - b));
  $('#fUniverse').value = fUni;

  const wrap = $('#faderBank');
  // Each fader is named from the patch. A bank of 512 bare numbers means holding a laser
  // by counting channels in your head — ch37 is "Laser · Intensity", and being told so is
  // the difference between a manual hold and a guess. So this DOES depend on the patch
  // now, and the signature has to carry it or a re-address would leave stale names.
  const owner = new Map();
  for (const f of S.fixtures) {
    if (f.universe !== fUni) continue;
    const chans = (S.profiles[f.profile] || {}).channels || [];
    chans.forEach((role, i) => {
      const c = f.address + i;
      if (c >= 1 && c <= 512) owner.set(c, { name: f.name, role, profile: f.profile });
    });
  }
  const sig = fUni + '#' + S.fixtures
    .map((f) => `${f.id}${f.universe}${f.address}${f.profile}${f.name}`).join('|');
  if (wrap.dataset.sig !== sig) {
    wrap.dataset.sig = sig;
    let html = '';
    for (let ch = 1; ch <= 512; ch++) {
      const o = owner.get(ch);
      // Two lines, fixture then channel: at this width the full "Laser · Intensity" would
      // ellipsis away exactly the half that identifies the channel.
      const who = o ? esc(o.name) : '';
      const what = o ? esc(roleLabel(o.role, o.profile)) : '';
      const tip = o ? `${o.name} · ${roleLabel(o.role, o.profile)} (channel ${ch})` : `channel ${ch} — not patched`;
      html += `<div class="mf${o ? '' : ' unpatched'}" data-ch="${ch}" id="mf${ch}" title="${tip}">
        <div class="mf-ch">${String(ch).padStart(3, '0')}</div>
        <div class="mf-who">${who}</div>
        <div class="mf-role">${what}</div>
        <div class="vwrap"><input type="range" min="0" max="255" value="0"></div>
        <input class="mf-num" type="number" min="0" max="255" value="0" title="Type a level, 0–255">
        <div class="mf-wire" title="what is on the wire after the master"></div>
        <button class="mf-rel" title="Release this channel back to the fixtures">↺</button>
      </div>`;
    }
    wrap.innerHTML = html;
    faderCells = $$('.mf', wrap).map((el) => {
      const ch = +el.dataset.ch;
      const input = el.querySelector('input[type=range]');
      const num = el.querySelector('.mf-num');
      const wireEl = el.querySelector('.mf-wire');
      // What the fader SHOWS while following is the post-master wire value; what a hold
      // STORES is pre-master. Handing the shown number straight to the hold made the
      // light drop the moment you touched a fader with the master below full — grab a
      // channel reading 128 at master 50% and the wire fell to 65. Seed the takeover by
      // undoing the master, so the light stays where it was and the fader takes over
      // from there.
      const preMaster = (v) => {
        const wasHeld = S.raw[`${fUni}:${ch}`] != null;
        if (wasHeld) return v;
        const m = (S.master == null ? 255 : S.master) / 255;
        return m > 0 ? clamp(Math.round(v / m), 0, 255) : v;
      };
      input.addEventListener('input', () => { queueRaw(fUni, ch, preMaster(+input.value)); syncFaders(); });
      // typing a level is the same act as moving the fader — both hold the channel
      const typed = () => {
        const v = clamp(Math.round(+num.value || 0), 0, 255);
        num.value = v;
        queueRaw(fUni, ch, v);
        syncFaders();
      };
      num.addEventListener('change', typed);
      num.addEventListener('keydown', (e) => { if (e.key === 'Enter') { typed(); num.blur(); } });
      el.querySelector('.mf-rel').addEventListener('click', () => { queueRaw(fUni, ch, null); syncFaders(); });
      scrub(el, {
        get: () => +input.value,
        set: (v) => { input.value = v; queueRaw(fUni, ch, preMaster(v)); syncFaders(); },
        // No wheel here: this bank is 512 cells you scroll through, and the pointer is
        // always over one of them. Taking the wheel would trade scrolling the page for
        // moving a live channel by accident.
        wheel: false,
      });
      return { el, ch, input, num, wireEl, shown: -1, shownWire: -1, held: false };
    });
  }
  syncFaders();
}

function syncFaders() {
  if (!S || !faderCells.length) return;
  const buf = DMX[fUni] || [];
  for (const c of faderCells) {
    const held = S.raw[`${fUni}:${c.ch}`];
    const wire = buf[c.ch - 1] || 0;
    const isHeld = held != null;
    if (isHeld !== c.held) { c.el.classList.toggle('over', isHeld); c.held = isHeld; }
    // A channel somebody else holds says whose it is, so a fader that will not let go explains itself.
    const by = isHeld ? heldBy(`${fUni}:${c.ch}`) : 'owner';
    if (by !== c.by) {
      if (c.tip == null) c.tip = c.el.title;
      c.el.title = by === 'owner' ? c.tip : `${c.tip} · held by ${by}`;
      c.by = by;
    }
    // an untouched fader follows what the fixtures are doing; grab it and it takes over
    const want = isHeld ? held : wire;
    if (document.activeElement !== c.input && +c.input.value !== want) c.input.value = want;
    if (document.activeElement !== c.num && +c.num.value !== want) c.num.value = want;
    // only show the wire value when the master has pulled it away from the fader
    const wireText = wire === want ? '' : String(wire);
    if (wireText !== c.shownWire) { c.wireEl.textContent = wireText; c.shownWire = wireText; }
  }
  const total = Object.keys(S.raw).filter((k) => k.startsWith(fUni + ':')).length;
  $('#fOverCount').textContent = total
    ? `${total} channel${total === 1 ? '' : 's'} held${S.master < 255 ? ` · master ${Math.round(S.master / 255 * 100)}% scales them: the small number under a fader is what leaves` : ''}`
    : 'nothing held — every fader is following the fixtures';
  if (document.activeElement !== $('#fMaster')) $('#fMaster').value = S.master;
  $('#fMasterOut').textContent = Math.round(S.master / 255 * 100) + '%';
  paintBlackout(S.blackout, ['#fBlackout']);
}

/* =============== limits panel (SETUP) =============== */

let dimLimits = { min: 0, max: 255 };

function syncLimitPanel() {
  const f = selectedFixtures()[0];
  const l = f ? f.limits : { dimMin: 0, dimMax: 255, panMin: 0, panMax: 255, tiltMin: 0, tiltMax: 255 };
  dimLimits = { min: l.dimMin, max: l.dimMax };
  drawDimSlider();
  if (document.activeElement.tagName !== 'INPUT') {
    $('#panMin').value = l.panMin; $('#panMax').value = l.panMax;
    $('#tiltMin').value = l.tiltMin; $('#tiltMax').value = l.tiltMax;
    $('#invPan').checked = !!l.invertPan; $('#invTilt').checked = !!l.invertTilt; $('#swapPT').checked = !!l.swapPT;
    $('#panTrim').value = +l.panTrim || 0; $('#tiltTrim').value = +l.tiltTrim || 0;
  }
  paintTrimStep();
  drawMoveBoxes();
}

// TRIM STEP — how far one arrow press moves a trim: 1, 0.1 or 0.01 of a DMX step, one choice for
// the Setup panel and the Aim page, kept on this device. A fraction only reaches a light whose
// pan/tilt has a fine channel (S.fineNames, published from roles.js, the list the renderer uses);
// a light without one stays in whole steps, and the server rounds its trim the same way.
const TRIM_STEPS = ['1', '0.1', '0.01'];
// A browser that blocks site data throws on localStorage: the step then lives in memory only.
let trimStep = '0.1';
try { const t = localStorage.getItem('trimStep'); if (TRIM_STEPS.includes(t)) trimStep = t; } catch (e) { /* site data blocked */ }
const hasFine = (f, axis) => {
  const names = (S && S.fineNames && S.fineNames[axis]) || [];
  return !!f && profileOf(f).channels.some((c) => names.includes(c));
};
const trimStepFor = (f, axis) => (hasFine(f, axis) ? +trimStep : 1);
const roundTrim = (v, step) => {
  const n = clamp(+v || 0, -255, 255);
  return step >= 1 ? Math.round(n) : Math.round(n * 100) / 100;
};
function paintTrimStep() {
  for (const b of $$('.trimstep button')) b.classList.toggle('on', b.dataset.step === trimStep);
  const f = selectedFixtures()[0];
  $('#panTrim').step = trimStepFor(f, 'pan');
  $('#tiltTrim').step = trimStepFor(f, 'tilt');
  for (const card of $$('#aimBank .aimcard')) {
    const cf = fxById(card.dataset.id);
    for (const [key, axis] of [['panTrim', 'pan'], ['tiltTrim', 'tilt']]) {
      const s = trimStepFor(cf, axis);
      for (const el of $$(`[data-k="${key}"]`, card)) el.step = s;
    }
  }
}
for (const b of $$('.trimstep button')) {
  b.addEventListener('click', () => {
    trimStep = b.dataset.step;
    try { localStorage.setItem('trimStep', trimStep); } catch (e) { /* site data blocked */ }
    paintTrimStep();
  });
}

// TEST MOVE — one press swings these lights a little toward a higher pan or tilt and back
// (desk testmove.js), on the desk side, so it turns each head exactly the way the fader would.
// A head that turns the other way from its neighbours wants Invert; one that moves on the
// other axis wants Swap. Live only: nothing is saved, and the swing ends by itself.
const TEST_MOVE_S = 4;
async function testMove(ids, axis) {
  if (!ids.length) return say('select a light to move', true);
  const r = await post('api/fixtures/testmove', { ids, axis, seconds: TEST_MOVE_S });
  if (!r || r.error) return say((r && r.error) || 'the desk did not answer', true);
  if (!r.moving.length) return say(`none of these lights has ${axis}`, true);
  S.status.testMoving = { ...(S.status.testMoving || {}), ...Object.fromEntries(r.moving.map((id) => [id, axis])) };
  paintTestMove();
  const n = r.moving.length;
  say(`${n} light${n === 1 ? '' : 's'} swinging ${axis} and back for ${TEST_MOVE_S} s. Turns the other way from the rest: Invert. Moves on the other axis: Swap.`);
}
function paintTestMove() {
  const moving = (S && S.status && S.status.testMoving) || {};
  for (const b of $$('.testmove button')) b.classList.toggle('on', [...sel].some((id) => moving[id] === b.dataset.axis));
  for (const card of $$('#aimBank .aimcard')) card.classList.toggle('swinging', !!moving[card.dataset.id]);
}
for (const b of $$('.testmove button')) b.addEventListener('click', () => testMove([...sel], b.dataset.axis));

function drawDimSlider() {
  const pct = (v) => (v / 255) * 100;
  $('#dimMaxVal').textContent = pct(dimLimits.max).toFixed(1) + '%';
  $('#dimMinVal').textContent = pct(dimLimits.min).toFixed(1) + '%';
  $('#dimMaxH').style.top = (100 - pct(dimLimits.max)) + '%';
  $('#dimMinH').style.top = (100 - pct(dimLimits.min)) + '%';
  $('#dimFill').style.top = (100 - pct(dimLimits.max)) + '%';
  $('#dimFill').style.height = (pct(dimLimits.max) - pct(dimLimits.min)) + '%';
}

function drawMoveBoxes() {
  const set = (box, min, max) => {
    const el = $(box).querySelector('i');
    el.style.top = (min / 255 * 100) + '%';
    el.style.height = ((max - min) / 255 * 100) + '%';
  };
  set('#panBox', +$('#panMin').value, +$('#panMax').value);
  set('#tiltBox', +$('#tiltMin').value, +$('#tiltMax').value);
}

function sendLimits(limits) {
  if (!sel.size) return;
  post('api/fixtures/limits', { ids: [...sel], limits });
  for (const f of selectedFixtures()) Object.assign(f.limits, limits);
}

function wireLimits() {
  const track = $('#dimTrack');
  track.style.touchAction = 'none';   // dragging the limit handles must not scroll the pane
  let dragging = null;
  // Two handles on the same spot (a light limited to one level: top = bottom = 0% on her
  // Cameos, 2026-11-27) were stuck: only the handle drawn on top could be pressed, and it
  // could not pass the other. Now, when they overlap, the first movement decides which one
  // moves — up takes the top limit, down the bottom one — so a drag always opens the range.
  const grab = (which) => (e) => {
    e.preventDefault();
    track.setPointerCapture(e.pointerId);
    const h = track.getBoundingClientRect().height || 1;
    const overlap = Math.abs(dimLimits.max - dimLimits.min) / 255 * h < 12;   // a handle is 12 px tall
    dragging = overlap ? { pick: true, y: e.clientY } : which;
  };
  $('#dimMaxH').addEventListener('pointerdown', grab('max'));
  $('#dimMinH').addEventListener('pointerdown', grab('min'));
  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (dragging.pick) {
      const dy = e.clientY - dragging.y;
      if (Math.abs(dy) < 3) return;   // still a press
      dragging = dy < 0 ? 'max' : 'min';
    }
    const r = track.getBoundingClientRect();
    const v = Math.round(clamp(1 - (e.clientY - r.top) / r.height, 0, 1) * 255);
    if (dragging === 'max') dimLimits.max = Math.max(v, dimLimits.min);
    else dimLimits.min = Math.min(v, dimLimits.max);
    drawDimSlider();
    sendLimits({ dimMin: dimLimits.min, dimMax: dimLimits.max });
  });
  const stop = () => { dragging = null; };
  track.addEventListener('pointerup', stop);
  track.addEventListener('pointercancel', stop);
  const setLimit = (which) => (v) => {
    if (which === 'max') dimLimits.max = Math.max(v, dimLimits.min); else dimLimits.min = Math.min(v, dimLimits.max);
    drawDimSlider();
    sendLimits({ dimMin: dimLimits.min, dimMax: dimLimits.max });
  };
  const pctOpts = { min: 0, max: 100, step: 0.1, fmt: (p) => (+p).toFixed(1) + '%' };
  const pct1 = (v) => +(v / 255 * 100).toFixed(1);
  dblEdit($('#dimMaxVal'), () => pct1(dimLimits.max), (p) => setLimit('max')(pctToDmx(p)), pctOpts);
  dblEdit($('#dimMinVal'), () => pct1(dimLimits.min), (p) => setLimit('min')(pctToDmx(p)), pctOpts);

  ['panMin', 'panMax', 'tiltMin', 'tiltMax'].forEach((k) => $('#' + k).addEventListener('input', () => {
    drawMoveBoxes(); sendLimits({ [k]: +$('#' + k).value });
  }));
  [['invPan', 'invertPan'], ['invTilt', 'invertTilt'], ['swapPT', 'swapPT']].forEach(([el, key]) =>
    $('#' + el).addEventListener('change', () => sendLimits({ [key]: $('#' + el).checked })));
  // Home trim: -255..255 (the server clamps the same way), to 0.01 on an axis with a fine
  // channel and whole steps on one without (trimStepFor).
  ['panTrim', 'tiltTrim'].forEach((k) => $('#' + k).addEventListener('change', () => {
    const v = roundTrim($('#' + k).value, trimStepFor(selectedFixtures()[0], k === 'panTrim' ? 'pan' : 'tilt'));
    $('#' + k).value = v; sendLimits({ [k]: v });
  }));
}

/* =============== aim page =============== */

// Pan/tilt home trim per moving light (limits.panTrim / tiltTrim, DMX steps: to 0.01 where the
// axis has a fine channel, whole steps where not — the Step chips). The fader range is
// -128..128; the route and the engine accept -255..255, so a larger trim set on the Setup page
// still shows in the number box (the fader pins at its end).
let aimSig = '';
const aimTimers = new Map();   // `${id}:${key}` -> { last, t, pending }
const aimLights = () => S.fixtures
  .filter((f) => profileOf(f).channels.some((c) => c === 'pan' || c === 'tilt'))
  .sort((a, b) => a.universe - b.universe || a.address - b.address);
// Live at ~20/s: the first move goes at once, then at most one per 50 ms, and the last value always goes.
function aimSend(f, key, v) {
  const k = `${f.id}:${key}`;
  const st = aimTimers.get(k) || { last: 0, t: 0, pending: null };
  aimTimers.set(k, st);
  f.limits = f.limits || {};
  f.limits[key] = v;
  const fire = (val) => { st.last = Date.now(); st.pending = null; post('api/fixtures/limits', { ids: [f.id], limits: { [key]: val } }); };
  const wait = 50 - (Date.now() - st.last);
  if (wait <= 0 && !st.t) { fire(v); return; }
  st.pending = v;
  if (!st.t) st.t = setTimeout(() => { st.t = 0; if (st.pending !== null) fire(st.pending); }, Math.max(wait, 0));
}
function renderAim() {
  const wrap = $('#aimBank');
  const lights = aimLights();
  const sig = lights.map((f) => `${f.id}|${f.name}|${f.universe}|${f.address}`).join(';');
  if (sig !== aimSig) {
    aimSig = sig;
    const byUni = new Map();
    for (const f of lights) { if (!byUni.has(f.universe)) byUni.set(f.universe, []); byUni.get(f.universe).push(f); }
    // The step attribute is set per light by paintTrimStep: the chosen step where the axis has a fine channel, 1 where not.
    const fad = (key, label) => `<div><label>${label}</label><div class="vwrap"><input type="range" data-k="${key}" min="-128" max="128" step="1" value="0" aria-label="${label} trim"></div><input class="aimnum" data-k="${key}" type="number" min="-255" max="255" step="1" value="0" aria-label="${label} trim value"></div>`;
    const moveBtn = (axis) => `<button type="button" class="sq aimmove" data-axis="${axis}" title="Swing every light in this row a little toward a higher ${axis} and back, for ${TEST_MOVE_S} seconds, to see which way each one turns">Move ${axis}</button>`;
    wrap.innerHTML = lights.length
      ? [...byUni].map(([u, fs]) => `<section class="aimuni"><div class="aimhead"><h3>Universe ${u + 1} · ${fs.length} light${fs.length === 1 ? '' : 's'}</h3>${fs.some((f) => profileOf(f).channels.includes('pan')) ? moveBtn('pan') : ''}${fs.some((f) => profileOf(f).channels.includes('tilt')) ? moveBtn('tilt') : ''}</div><div class="aimrow">${fs.map((f) => `<div class="aimcard" data-id="${esc(f.id)}"><div class="aimname" title="${esc(f.name)}">${esc(f.name)}</div><div class="aimaddr">${String(f.address).padStart(3, '0')}</div><div class="aimpair">${fad('tiltTrim', 'Tilt')}${fad('panTrim', 'Pan')}</div><button class="aimzero" title="Reset this light's pan and tilt trim to 0">0</button></div>`).join('')}</div></section>`).join('')
      : '<p class="muted">No moving lights are patched — a light shows here when its profile has a pan or tilt channel.</p>';
    $$('.aimuni', wrap).forEach((section) => {
      $$('.aimmove', section).forEach((b) => b.addEventListener('click', () =>
        testMove($$('.aimcard', section).map((c) => c.dataset.id), b.dataset.axis)));
    });
    $$('.aimcard', wrap).forEach((card) => {
      const set = (key, v, from) => {
        v = roundTrim(v, trimStepFor(fxById(card.dataset.id), key === 'panTrim' ? 'pan' : 'tilt'));
        if (from !== 'range') $(`input[type=range][data-k="${key}"]`, card).value = v;
        if (from !== 'num') $(`.aimnum[data-k="${key}"]`, card).value = v;
        const f = fxById(card.dataset.id);
        if (f) aimSend(f, key, v);
        paintAimCard(card);
      };
      $$('input[type=range]', card).forEach((r) => r.addEventListener('input', () => set(r.dataset.k, r.value, 'range')));
      $$('.aimnum', card).forEach((n) => n.addEventListener('change', () => set(n.dataset.k, n.value, 'num')));
      $('.aimzero', card).addEventListener('click', () => { set('panTrim', 0); set('tiltTrim', 0); });
    });
    paintTrimStep();
  }
  paintTestMove();
  // Follow the desk, except a control being used right now.
  const live = document.activeElement;
  for (const card of $$('.aimcard', wrap)) {
    const f = fxById(card.dataset.id);
    if (!f) continue;
    for (const key of ['panTrim', 'tiltTrim']) {
      const st = aimTimers.get(`${f.id}:${key}`);
      if (st && (st.t || Date.now() - st.last < 600)) continue;
      const v = +(f.limits && f.limits[key]) || 0;
      const r = $(`input[type=range][data-k="${key}"]`, card), n = $(`.aimnum[data-k="${key}"]`, card);
      if (live !== r && +r.value !== clamp(v, -128, 128)) r.value = v;
      if (live !== n && +n.value !== v) n.value = v;
    }
    paintAimCard(card);
  }
}
function paintAimCard(card) {
  card.classList.toggle('moved', $$('.aimnum', card).some((n) => +n.value !== 0));
}
$('#aimResetAll').addEventListener('click', () => {
  $$('#aimBank .aimzero').forEach((b) => b.click());
});

/* =============== scenes =============== */

// Scenes keep their entries for unpatched fixtures — recall skips them, and pruning would
// quietly rewrite a saved look. The preview shows only what will actually light up.
function sceneLive(sc) {
  return sc.fixtures.filter((sf) => S.fixtures.some((f) => f.id === sf.id));
}

// How much of a scene still exists. A scene whose fixtures have all been unpatched fires
// silently and does nothing — the pad has to say so rather than looking live.
function sceneHealth(sc) {
  const live = sc.live != null ? sc.live : sceneLive(sc).length;
  const missing = sc.missing != null ? sc.missing : sc.fixtures.length - live;
  return { live, missing, dead: live === 0 && missing > 0 };
}

// The scene list the eye is actually looking at: the text filter applied. One state,
// shared by the Control bank, the Touch grid, the 1-9 digit row and Go/next/prev — a
// digit must fire the Nth VISIBLE row, not the Nth row of a list that is not on screen.
function textFilteredScenes() {
  const q = sceneFilter.trim().toLowerCase();
  return q ? S.scenes.filter((sc) => sc.name.toLowerCase().includes(q)) : S.scenes;
}

// The text filter only. The Control bank shows one container at a time behind its own
// tabs; the Touch tab row narrows the Touch grid alone (see buildTouch) and deliberately
// does not reach the digit row or Go/next/prev.
function visibleScenes() { return textFilteredScenes(); }

// Counts come from the TEXT-filtered list, not the whole container: typing in the filter
// should show how many matches each container holds, so an empty one reads as empty
// rather than as a tab that does nothing when you press it.
function touchBankCount(b) {
  const q = sceneFilter.trim().toLowerCase();
  return b.sceneIds.filter((id) => {
    const sc = S.scenes.find((s) => s.id === id);
    return sc && (!q || sc.name.toLowerCase().includes(q));
  }).length;
}

// The container the Touch grid is showing. Same resolution as currentContainer(),
// virtual Unfiled included, but against touchBank — and it never writes bankView, so
// the phone cannot move the desk. A stale id (container deleted elsewhere) falls back
// to the first container rather than showing an empty grid with no explanation.
function touchContainer() {
  if (touchBank === UNFILED) {
    const ids = unfiledIds();
    if (ids.length) return { id: UNFILED, name: 'Unfiled', color: '#878d92', sceneIds: ids, virtual: true };
  } else if (touchBank && bankById(touchBank)) return bankById(touchBank);
  if (banks()[0]) return banks()[0];
  const ids = unfiledIds();
  if (ids.length) return { id: UNFILED, name: 'Unfiled', color: '#878d92', sceneIds: ids, virtual: true };
  return null;
}

// One tab per container, in her own order, carrying her colour; Unfiled only while
// something is unfiled, so nothing can vanish and there is nothing to manage when there is
// nothing to file. No "All" tab and no "+": containers are made on Control.
function bankTabsHtml() {
  const cur = touchContainer();
  const open = cur ? cur.id : null;
  const tabs = banks().map((b) =>
    `<button class="btab${open === b.id ? ' is-active' : ''}" data-tab="${esc(b.id)}" style="--bc:${esc(b.color)}">${esc(b.name)}<i>${touchBankCount(b)}</i></button>`).join('');
  const un = unfiledIds().length;
  return tabs + (un
    ? `<button class="btab unfiled${open === UNFILED ? ' is-active' : ''}" data-tab="${UNFILED}" style="--bc: var(--muted)">Unfiled<i>${un}</i></button>`
    : '');
}

function setBankTab(t) {
  if (touchBank === t) return;
  touchBank = t;
  try { localStorage.setItem('touchBank', t); } catch (e) {}
  delete $('#touchGrid').dataset.sig;
  buildTouch();
}

function paintBankTabs() {
  const html = bankTabsHtml();
  const el = $('#tBankTabs');
  if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
}

// Recall that reports failure. A recall whose POST died used to look exactly like a
// recall that worked — same round-trip honesty rule as the blackout button.
// What every press on this page is quantised to. One control, at the top, because it is
// a property of the night rather than of a button: an operator who has decided to run on
// the bar has decided it for everything they are about to press.
let snapTo = 'off';
function recallScene(id) {
  return post('api/scenes/recall', { id, quantize: snapTo }).then((r) => {
    if (r && r.error) say(`scene did not fire — ${r.error}`, true);
    // A press that is waiting has to LOOK like it is waiting, or the desk reads as having
    // ignored it and gets pressed again — which is how two scenes land on one beat.
    if (r && r.inMs) say(`on the ${r.quantized} — ${(r.inMs / 1000).toFixed(1)}s`);
    return pullState();
  });
}

function sceneStrip(sc, n = 14) {
  return sceneLive(sc).slice(0, n).map((sf) => {
    const v = sf.values || {};
    const d = (sf.on === false ? 0 : (v.dimmer ?? 255)) / 255;
    return `<i style="background:rgb(${Math.round((v.r ?? 255) * d)},${Math.round((v.g ?? 255) * d)},${Math.round((v.b ?? 255) * d)})"></i>`;
  }).join('') || '<i style="background:#444"></i>';
}

// ---- The laser look each scene puts live (2026-10-31, the scene link: serverXR/src/laser/sceneLink.js). Read from the
// laser desk (GET laser/desk/api/follows) every 5 s while it answers, backing off to 60 s when it does not; shown small
// on each scene. Nothing shows while the laser desk's "Follow light scenes" is off.
let LASER_LINKS = { on: false, links: {} };
let laserLinksWait = 5000;
const laserLinksUrl = () => location.pathname.replace(/\/light(\/.*)?$/, '/') + 'laser/desk/api/follows';
async function pollLaserLinks() {
  try {
    const r = await fetch(laserLinksUrl(), { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    LASER_LINKS = j && j.on && j.links && typeof j.links === 'object' ? { on: true, links: j.links } : { on: false, links: {} };
    laserLinksWait = 5000;
  } catch (e) {
    LASER_LINKS = { on: false, links: {} };
    laserLinksWait = Math.min(60000, laserLinksWait * 2);
  }
  setTimeout(pollLaserLinks, laserLinksWait);
}
const laserLinkOf = (sc) => { const l = LASER_LINKS.on ? LASER_LINKS.links[sc.id] : null; return l ? String(l.name || l.look || '') : ''; };
const laserLinksSig = () => (LASER_LINKS.on ? Object.entries(LASER_LINKS.links).map(([k, v]) => k + '=' + (v && v.name)).join(',') : 'off');
const laserNoteOf = (sc) => { const n = laserLinkOf(sc); return n ? ` · <span class="lasernote" title="laser: ${esc(n)}">laser: ${esc(n)}</span>` : ''; };
const laserTnoteOf = (sc) => { const n = laserLinkOf(sc); return n ? `<i class="tnote tlaser" title="laser: ${esc(n)}">laser: ${esc(n)}</i>` : ''; };
pollLaserLinks();

/* =============== scene containers (CONTROL) =============== */

// Coloured containers she fills by hand (ported from the studio desk, Daslight-style), one
// tab each across the top of the bank area, tiles in a grid inside. Containers only: every
// scene shows inside one, and scenes that belong to no container appear under an automatic
// "Unfiled" tab, which exists only while there are such scenes — so nothing can vanish, and
// there is nothing to manage when there is nothing unfiled. Server-side these are
// `state.banks` (the wire name stays): replace-whole via POST api/banks, like sets. Which
// tab is open is a browser preference (bankView; the Touch page keeps its own, touchBank).
function banks() { return (S && S.banks) || []; }
function bankById(id) { return banks().find((b) => b.id === id); }
function bankColors() { return (S && S.bankColors) || ['#f5c518', '#f0902f', '#f04ab0', '#a05fd6', '#2f9fe0', '#35d2dd', '#2fd93a', '#e0524a']; }

function unfiledIds() {
  const filed = new Set();
  for (const b of banks()) for (const id of b.sceneIds) filed.add(id);
  return S.scenes.filter((s) => !filed.has(s.id)).map((s) => s.id);
}
// The container the bank area is showing: a real one, the virtual Unfiled, or null.
function currentContainer() {
  if (bankView === UNFILED) {
    const ids = unfiledIds();
    if (ids.length) return { id: UNFILED, name: 'Unfiled', color: '#878d92', sceneIds: ids, virtual: true };
    bankView = banks()[0] ? banks()[0].id : null;
  }
  if (bankView && bankById(bankView)) return bankById(bankView);
  // stale or never set: first container, else Unfiled if there is anything unfiled
  if (banks()[0]) { bankView = banks()[0].id; return banks()[0]; }
  const ids = unfiledIds();
  if (ids.length) { bankView = UNFILED; return { id: UNFILED, name: 'Unfiled', color: '#878d92', sceneIds: ids, virtual: true }; }
  bankView = null;
  return null;
}

function postBanks(list) {
  S.banks = list;
  touchedAt = Date.now();   // pullState keeps S.banks while this is in flight — see the busy guard
  banksPostedAt = Date.now();
  return post('api/banks', { banks: list }).then((r) => { if (r && r.error) say('containers not saved — ' + r.error, true); });
}

function setBankView(v) {
  bankView = v;
  try { if (v) localStorage.setItem('bankView', v); else localStorage.removeItem('bankView'); } catch (e) {}
  delete $('#bankList').dataset.sig;
  buildBank();
}

function addBank() {
  const list = banks().slice();
  const n = list.length + 1;
  const b = { id: 'bank' + Date.now().toString(36), name: 'Container ' + n, color: bankColors()[(n - 1) % bankColors().length], sceneIds: [] };
  list.push(b);
  return postBanks(list).then(() => { setBankView(b.id); return b; });
}

// Scenes into a container: from a drop on its tab, or from a container's own + (which saves
// the look first). Order is arrival order; duplicates are ignored, so dropping the same
// scene twice cannot double it.
function addToBank(bankId, ids) {
  const b = bankById(bankId);
  if (!b) return;
  const have = new Set(b.sceneIds);
  const fresh = ids.filter((id) => !have.has(id) && S.scenes.some((s) => s.id === id));
  if (!fresh.length) return say(`Already in ${b.name}`);
  b.sceneIds = [...b.sceneIds, ...fresh];
  postBanks(banks().slice()).then(() => { delete $('#bankList').dataset.sig; buildBank(); });
  say(`${fresh.length} scene${fresh.length === 1 ? '' : 's'} into ${b.name}`);
}

// The tab row. Rebuilt only when its content changes (names, colours, counts, which is
// open), never on every poll — a drag-over highlight must not be wiped mid-drag.
function ctlTabsHtml() {
  const cur = currentContainer();
  const open = cur ? cur.id : null;
  const rest = banks().map((b) => `<button class="btab${open === b.id ? ' is-active' : ''}" data-bank="${esc(b.id)}" style="--bc:${esc(b.color)}" title="${esc(b.name)} — drop scenes here">${esc(b.name)}<i>${b.sceneIds.filter((id) => S.scenes.some((s) => s.id === id)).length}</i></button>`).join('');
  const un = unfiledIds().length;
  const unfiled = un ? `<button class="btab unfiled${open === UNFILED ? ' is-active' : ''}" data-bank="${UNFILED}" style="--bc: var(--muted)" title="Scenes that are in no container — drag them onto a container">Unfiled<i>${un}</i></button>` : '';
  return rest + unfiled + `<button class="btab add" data-bank="+" title="New container">+</button>`;
}

function paintCtlTabs() {
  const el = $('#bankTabs');
  if (el.querySelector('.tabrename')) return;   // a name is being typed in a tab: hands off
  const html = ctlTabsHtml();
  if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; }
}

// What a scene says about itself, for the tile's tooltip: the things the old scene detail
// pane showed (fade, how many fixtures, what is stored for fixtures no longer patched, the
// manual channels it pins on recall), so nothing about a scene became unreachable.
function sceneTip(sc) {
  const h = sceneHealth(sc);
  const pins = Object.keys(sc.raw || {}).length;
  return `${sc.name} — fade ${(sc.fadeMs / 1000).toFixed(1)}s · ${h.live} fixture${h.live === 1 ? '' : 's'}`
    + (h.dead ? ' · none of its fixtures are patched any more, so firing it does nothing' : h.missing ? ` · ${h.missing} stored for fixtures no longer patched` : '')
    + (pins ? ` · pins ${pins} manual channel${pins === 1 ? '' : 's'} on recall` : '');
}

// The tile grid of one container. Tiles keep the .bankrow shape so the click, long-press,
// context menu and shift/ctrl selection wiring for rows all work on them unchanged.
function bankTilesHtml(b, keyOf) {
  const q = sceneFilter.trim().toLowerCase();
  const scenes = b.sceneIds.map((id) => S.scenes.find((s) => s.id === id)).filter(Boolean)
    .filter((sc) => !q || sc.name.toLowerCase().includes(q));
  const tiles = scenes.map((sc) => {
    const h = sceneHealth(sc);
    // Sentence case, like everything else on the desk — these were block capitals.
    const kind = sc.name.includes('›') ? 'Animation' : sc.name.includes('·') ? 'Static' : sc.name.startsWith('Laser') ? 'Laser' : 'Scene';
    const hk = keyOf[sc.name];
    return `<div class="bankrow tile${h.dead ? ' dead' : ''}" data-id="${sc.id}" draggable="true" style="--bc:${esc(b.color)}" title="${esc(sceneTip(sc))}">
      <div class="txt"><span class="nm">${esc(sc.name)}</span><span class="sub">${kind}${h.dead ? ' · nothing patched' : h.missing ? ` · ${h.missing} missing` : ''}${laserNoteOf(sc)}</span></div>
      ${hk ? `<i class="hk" title="press ${esc(hotkeyLabel(hk))} to fire this scene">${esc(hotkeyLabel(hk))}</i>` : ''}
      <div class="bar"></div></div>`;
  }).join('');
  const head = b.virtual
    ? `<div class="bankhead-row" style="--bc:${esc(b.color)}">
        <span class="nm">${esc(b.name)}</span><span class="cnt">${scenes.length}</span>
        <button class="sq small bankchase" data-chasebank="${esc(b.id)}" title="Put these scenes (or the ones you selected) in the chase and start it">▶ Chase</button>
        <span class="muted">drag these onto a container tab to file them</span>
      </div>`
    : `<div class="bankhead-row" style="--bc:${esc(b.color)}">
        <span class="swatch" data-recolor="${esc(b.id)}" title="Change colour"></span>
        <span class="nm" data-rename="${esc(b.id)}" title="Double-click to rename">${esc(b.name)}</span>
        <span class="cnt">${scenes.length}</span>
        <button class="sq small bankchase" data-chasebank="${esc(b.id)}" title="Put these scenes (or the ones you selected) in the chase and start it${b.holdMs != null ? ` — hold ${b.holdMs / 1000}s, fade ${(b.fadeMs || 0) / 1000}s` : ''}">▶ Chase</button>
        <button class="sq small accent coladd" data-bank="${esc(b.id)}" title="Save the current look as a new scene here">+</button>
        <button class="sq small bankdel" data-delbank="${esc(b.id)}" title="Delete this container — its scenes move to Unfiled">✕ Delete container</button>
      </div>`;
  return head + `<div class="tiles" data-bank="${esc(b.id)}">${tiles || `<p class="muted colempty">${q ? `no match for "${esc(q)}"` : 'Empty — press + to save the current look here, or drag scenes onto this tab'}</p>`}</div>`;
}

// Nothing to show at all: no containers, nothing unfiled.
function bankEmptyHtml() {
  return `<div class="bankhead-row" style="--bc: var(--muted)"><span class="nm">No containers yet</span></div>
    <div class="tiles"><p class="muted colempty">${S.scenes.length ? '' : 'No scenes yet — set a look and press Save scene, or '}press the + tab to make a container.</p></div>`;
}

// A tile that opens with its name in edit, straight after "+" made it — like Daslight's
// "New Scene" with the text selected. Enter commits, Esc keeps the default, blur commits.
function startTileRename(id) {
  const tile = $(`#bankList .bankrow[data-id="${id}"]`);
  const sc = S.scenes.find((s) => s.id === id);
  if (!tile || !sc) return;
  const nm = tile.querySelector('.nm');
  const input = document.createElement('input');
  input.type = 'text'; input.value = sc.name; input.maxLength = 40; input.className = 'tilerename';
  nm.replaceWith(input);
  input.focus({ preventScroll: true }); input.select();
  let done = false;
  const finish = (commit) => {
    if (done) return; done = true;
    const v = input.value.trim();
    input.replaceWith(nm);   // put the name back before the rebuild, or its guard waits forever
    const cur = S.scenes.find((s) => s.id === id) || sc;
    if (commit && v && v !== cur.name) {
      const oldName = cur.name;
      cur.name = v; nm.textContent = v;   // optimistic; the poll confirms
      post('api/scenes/update', { id, name: v }).then((r) => {
        if (r && r.error) say('rename did not reach the desk — ' + r.error, true);
        else { const k = hotkeyOf(oldName); if (k) { sceneHotkeys[k] = v; saveHotkeys(); } }   // a key follows its scene through a rename
        pullState();
      });
    }
    delete $('#bankList').dataset.sig; buildBank();
  };
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();   // the desk's hotkeys must not fire while a name is typed
    if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  // a click inside the field must not recall the scene or start a drag
  input.addEventListener('click', (ev) => ev.stopPropagation());
  input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  tile.draggable = false;
}

// Drag a scene tile onto a container tab. HTML5 drag, not pointer events: the rows
// already own pointerdown for the long-press key binding, and a native drag image is
// what makes "you are carrying a scene" visible. Multi-select travels together.
function wireBankDrag() {
  const list = $('#bankList');
  list.addEventListener('dragstart', (e) => {
    const r = e.target.closest('.bankrow');
    if (!r) return;
    const ids = sceneSel.has(r.dataset.id) && sceneSel.size > 1 ? [...sceneSel] : [r.dataset.id];
    e.dataTransfer.setData('text/plain', ids.join(','));
    e.dataTransfer.effectAllowed = 'copy';
    document.body.classList.add('dragscene');
  });
  list.addEventListener('dragend', () => document.body.classList.remove('dragscene'));
  const tabs = $('#bankTabs');
  const droppable = (t) => t && t.dataset.bank !== UNFILED && t.dataset.bank !== '+';
  tabs.addEventListener('dragover', (e) => {
    const t = e.target.closest('.btab');
    if (!droppable(t)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    t.classList.add('dragover');
  });
  tabs.addEventListener('dragleave', (e) => { const t = e.target.closest('.btab'); if (t) t.classList.remove('dragover'); });
  tabs.addEventListener('drop', (e) => {
    const t = e.target.closest('.btab');
    if (!t) return;
    t.classList.remove('dragover');
    const ids = (e.dataTransfer.getData('text/plain') || '').split(',').filter(Boolean);
    if (!ids.length || !droppable(t)) return;
    e.preventDefault();
    addToBank(t.dataset.bank, ids);
  });
}

function wireBankTabs() {
  $('#bankTabs').addEventListener('click', (e) => {
    const t = e.target.closest('.btab');
    if (!t) return;
    if (t.dataset.bank === '+') return addBank();
    setBankView(t.dataset.bank);
  });
  // Double-click the TAB itself to rename — that is where she goes for it. The field
  // lives inside the tab; paintCtlTabs stands down while it exists (see the guard there),
  // so a poll cannot wipe the half-typed name before Enter.
  $('#bankTabs').addEventListener('dblclick', (e) => {
    const t = e.target.closest('.btab');
    if (!t || !bankById(t.dataset.bank)) return;
    const b = bankById(t.dataset.bank);
    e.preventDefault();
    const input = document.createElement('input');
    input.type = 'text'; input.value = b.name; input.maxLength = 40; input.className = 'tabrename';
    t.textContent = ''; t.appendChild(input);
    input.focus(); input.select();
    let done = false;
    const finish = (commit) => {
      if (done) return; done = true;
      const v = input.value.trim();
      input.remove();   // the repaint guards stand down only once the field is gone
      // Re-find by id: a poll may have replaced S.banks since the double-click, and a
      // rename written onto the old object would post the unrenamed list.
      const cur = bankById(b.id);
      if (commit && cur && v && v !== cur.name) { cur.name = v; postBanks(banks().slice()).then(() => say(`Renamed to "${v}"`)); }
      delete $('#bankTabs').dataset.sig; delete $('#bankList').dataset.sig; buildBank();
    };
    input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (ev) => ev.stopPropagation());
  });
  // Rename (double-click the name), recolour (click the swatch: next palette colour),
  // delete (✕). All on the container head, delegated, because the head is rebuilt with the grid.
  $('#bankList').addEventListener('dblclick', (e) => {
    const n = e.target.closest('[data-rename]');
    if (!n) return;
    const b = bankById(n.dataset.rename); if (!b) return;
    const input = document.createElement('input');
    input.type = 'text'; input.value = b.name; input.maxLength = 40; input.className = 'bankrename';
    n.replaceWith(input); input.focus(); input.select();
    let done = false;
    const finish = (commit) => {
      if (done) return; done = true;
      const v = input.value.trim();
      input.remove();   // or buildBank's guard keeps waiting for the field to go
      const cur = bankById(b.id);   // re-find: S.banks may have been replaced by a poll
      if (commit && cur && v && v !== cur.name) { cur.name = v; postBanks(banks().slice()).then(() => say(`Renamed to "${v}"`)); }
      delete $('#bankList').dataset.sig; buildBank();
    };
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); ev.stopPropagation(); });
    input.addEventListener('blur', () => finish(true));
  });
  $('#bankList').addEventListener('click', (e) => {
    const sw = e.target.closest('[data-recolor]');
    if (sw) {
      const b = bankById(sw.dataset.recolor); if (!b) return;
      const cols = bankColors();
      b.color = cols[(cols.indexOf(b.color) + 1) % cols.length];
      postBanks(banks().slice()).then(() => { delete $('#bankList').dataset.sig; buildBank(); });
      return;
    }
    // ▶ Chase: this container becomes the chase, in its own order, and starts. Two or
    // more selected scenes in it = just those. Filling the chase used to be one right-click
    // per scene, twice over to swap one sequence for another — eight clicks mid-set.
    const ch = e.target.closest('[data-chasebank]');
    if (ch) {
      const b = ch.dataset.chasebank === UNFILED ? currentContainer() : bankById(ch.dataset.chasebank);
      if (!b) return;
      const live = b.sceneIds.filter((id) => S.scenes.some((s) => s.id === id));
      const picked = live.filter((id) => sceneSel.has(id));
      const ids = picked.length >= 2 ? picked : live;
      if (!ids.length) return say(`"${b.name}" has no scenes to chase`, true);
      const body = { sceneIds: ids, enabled: true };
      if (b.holdMs != null) body.holdMs = b.holdMs;
      if (b.fadeMs != null) body.fadeMs = b.fadeMs;
      post('api/chase', body).then((r) => {
        if (r && r.error) return say(r.error, true);
        const c = (r && r.chase) || body;
        say(`chasing ${ids.length} scene${ids.length === 1 ? '' : 's'} from ${b.name}${picked.length >= 2 ? ' (your selection)' : ''} · hold ${(c.holdMs / 1000).toFixed(1)}s · fade ${(c.fadeMs / 1000).toFixed(1)}s`);
        pullState();
      });
      return;
    }
    const del = e.target.closest('[data-delbank]');
    if (del) {
      const b = bankById(del.dataset.delbank); if (!b) return;
      const list = banks().filter((x) => x.id !== b.id);
      postBanks(list).then(() => setBankView(list[0] ? list[0].id : UNFILED));
      say(`Deleted container "${b.name}" — its ${b.sceneIds.length} scene${b.sceneIds.length === 1 ? '' : 's'} moved to Unfiled`);
    }
  }, true);
}
wireBankTabs();
wireBankDrag();

function buildBank() {
  // The library runs to hundreds of scenes, so: filter by substring, one delegated click
  // listener on the list (wired once, below) instead of one per row, and the scroll
  // position survives the rebuild — the poll must not yank the list out from under a
  // browse mid-set.
  const list = $('#bankList');
  // A name being typed (container head or a fresh tile) lives inside this list; a rebuild
  // would remove the field mid-word and nothing would ever commit. Stand down until Enter.
  if (list.querySelector('.bankrename, .tilerename')) return;
  const q = sceneFilter.trim().toLowerCase();
  const scenes = visibleScenes();
  // The container on show: a real one, the virtual Unfiled, or null (nothing yet).
  const bank = currentContainer();
  paintCtlTabs();
  // Reverse hotkey map once per rebuild, not a scan per row — this runs over 500 tiles.
  const keyOf = {};
  for (const k of Object.keys(sceneHotkeys)) keyOf[sceneHotkeys[k]] = k;
  // Structure only — active/sel are classes, toggled below, so a recall never rebuilds
  // 500 rows of innerHTML just to move the highlight one row.
  const sig = scenes.map((sc) => sc.id + sc.name + sc.fadeMs + sceneHealth(sc).missing + sceneHealth(sc).dead).join('|')
    + '#' + q + '#' + bankView + '#' + (bank ? bank.name + bank.color + bank.holdMs + bank.fadeMs + bank.sceneIds.join(',') : '') + '#' + banks().length + '#' + unfiledIds().length
    + '#' + Object.entries(sceneHotkeys).map(([k, n]) => k + n).join(',')
    + '#' + laserLinksSig();
  if (list.dataset.sig !== sig) {
  list.dataset.sig = sig;
  list.classList.add('asbank');
  // The tile grid scrolls on its own — remember where it was.
  const keepScroll = {};
  for (const col of $$('.tiles', list)) keepScroll[col.dataset.bank] = col.scrollTop;
  // Containers only: the open one's tiles, or the empty prompt. Tiles are .bankrow, so
  // the delegated click, long-press, context menu and selection wiring all apply.
  list.innerHTML = bank ? bankTilesHtml(bank, keyOf) : bankEmptyHtml();
  for (const col of $$('.tiles', list)) { const k = col.dataset.bank; if (keepScroll[k] != null) col.scrollTop = keepScroll[k]; }
  delete list.dataset.active; delete list.dataset.selid;   // force the class pass below
  // A tile made by + opens with its name selected for typing, once it exists on screen.
  if (pendingRename && $(`#bankList .bankrow[data-id="${pendingRename}"]`)) { const id = pendingRename; pendingRename = null; startTileRename(id); }
  }
  // Highlight moves are class toggles, not rebuilds.
  const act = String(S.activeScene ?? ''), selId = [...sceneSel].sort().join(',');
  if (list.dataset.active !== act || list.dataset.selid !== selId) {
    list.dataset.active = act; list.dataset.selid = selId;
    for (const r of $$('.bankrow', list)) {
      r.classList.toggle('active', r.dataset.id === act);
      r.classList.toggle('sel', sceneSel.has(r.dataset.id));
    }
    revealActiveRow(act);
  }
}

// A recall (hotkey, chase, Go, another client) must land the eye on the row that fired:
// scroll the active row into the bank's viewport when it is outside it — but never while
// the operator is mid-browse, or the list is yanked out from under the finger.
let bankUserScrollAt = 0;
$('#bankList').addEventListener('wheel', () => { bankUserScrollAt = Date.now(); }, { passive: true });
$('#bankList').addEventListener('touchmove', () => { bankUserScrollAt = Date.now(); }, { passive: true });
function revealActiveRow(act) {
  if (!act || Date.now() - bankUserScrollAt < 1500) return;
  const row = $('#bankList .bankrow.active');
  if (!row) return;
  // The row scrolls inside its own tile grid, so that is the viewport that matters.
  const col = row.closest('.tiles') || $('#bankList');
  const lr = col.getBoundingClientRect(), rr = row.getBoundingClientRect();
  if (rr.top < lr.top || rr.bottom > lr.bottom) row.scrollIntoView({ block: 'nearest' });
}

// One click listener for the whole bank — 500 rows rebuilt every poll must not mean 500
// listeners rebuilt every poll.
$('#bankList').addEventListener('click', (e) => {
  // The lift at the end of a long-press (key binding, below) is not a recall.
  if (suppressBankClick) { suppressBankClick = false; return; }
  const r = e.target.closest('.bankrow');
  if (!r || !r.dataset.id) return;
  const id = r.dataset.id;
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    // Selecting, not firing: a range or a toggle must not send scenes to the rig.
    e.preventDefault();
    if (e.shiftKey) {
      // No anchor yet (first click of the session is a shift-click, or the anchor was
      // deleted): range from the scene on stage, else this click becomes the anchor —
      // shift-clicking twice must select the span, not add one row per click.
      const from = sceneAnchor || activeScene || S.activeScene || id;
      // Range over the rows ON SCREEN, in the order they are drawn: container order is
      // her order, not the library's.
      const order = $$('#bankList .bankrow').map((x) => x.dataset.id);
      const a = order.indexOf(from), b = order.indexOf(id);
      if (!e.ctrlKey && !e.metaKey) sceneSel.clear();
      if (a > -1 && b > -1) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) sceneSel.add(order[i]);
      else sceneSel.add(id);
      if (!sceneAnchor) sceneAnchor = from;
    } else {
      sceneSel.has(id) ? sceneSel.delete(id) : sceneSel.add(id);
      sceneAnchor = id;
    }
    activeScene = id;
    paintSceneSel();
    return;
  }
  sceneSel = new Set([id]);
  sceneAnchor = id;
  activeScene = id;
  recallScene(id);
});

function paintSceneSel() {
  const list = $('#bankList');
  delete list.dataset.selid;   // force buildBank's class pass
  for (const r of $$('.bankrow', list)) r.classList.toggle('sel', sceneSel.has(r.dataset.id));
  list.dataset.selid = [...sceneSel].sort().join(',');
}

// One filter state for the Control bank AND the Touch grid — typing in either box
// filters both, and clearing one clears both.
function setSceneFilter(v) {
  sceneFilter = v;
  for (const el of [$('#sceneFilter'), $('#tSceneFilter')]) {
    if (el && el.value !== v && document.activeElement !== el) el.value = v;
  }
  if (S) { buildBank(); buildTouch(); }
}
$('#sceneFilter').addEventListener('input', () => setSceneFilter($('#sceneFilter').value));
$('#sceneFilterClear').addEventListener('click', () => setSceneFilter(''));

// Delegated once — the tabs are rebuilt on every poll that changes the counts.
$('#tBankTabs').addEventListener('click', (e) => {
  const b = e.target.closest('.btab');
  if (b) setBankTab(b.dataset.tab);
});
$('#tSceneFilter').addEventListener('input', () => setSceneFilter($('#tSceneFilter').value));
$('#tSceneFilterClear').addEventListener('click', () => setSceneFilter(''));

function buildTouch() {
  const wrap = $('#touchGrid');
  const q = sceneFilter.trim().toLowerCase();
  // One container at a time, in the order she filled it — on a phone that is the point.
  // The container tab narrows this grid ONLY: the digit row and Go/next/prev still walk
  // the whole text-filtered library (see visibleScenes).
  const cur = touchContainer();
  const scenes = cur
    ? cur.sceneIds.map((id) => S.scenes.find((s) => s.id === id))
        .filter((sc) => sc && (!q || sc.name.toLowerCase().includes(q)))
    : [];
  // Structure only, like the bank: the active tile is a class toggle below, so a recall
  // never rebuilds a few hundred tiles of innerHTML — which also ate the tap that was
  // mid-flight when the poll landed.
  // The "save some scenes" hint is only true when the desk has nothing else to play: a show
  // that is all looks and cues (MOXIR) has no scenes and does not need telling to save any.
  const hasLooks = looksOf().length > 0;
  const hasCues = !!(CUES && CUES.n);
  paintBankTabs();
  const sig = scenes.map((sc) => sc.id + sc.name + sceneHealth(sc).dead + sceneHealth(sc).missing).join('|') + '#' + q + '#' + (cur ? cur.id + cur.color : '') + '#' + (hasLooks || hasCues ? 1 : 0) + '#' + laserLinksSig();
  if (wrap.dataset.sig !== sig) {
  wrap.dataset.sig = sig;
  let html = '';
  for (const sc of scenes) {
    const h = sceneHealth(sc);
    html += `<button class="tbtn${h.dead ? ' dead' : ''}" data-id="${sc.id}" style="--bc:${esc(cur.color)}">
       <div class="strip">${sceneStrip(sc)}</div><span>${esc(sc.name)}</span>
       ${h.dead ? '<i class="tnote">nothing patched</i>' : h.missing ? `<i class="tnote">${h.missing} missing</i>` : ''}${laserTnoteOf(sc)}</button>`;
  }
  wrap.innerHTML = html || (!cur
    ? (hasLooks || hasCues ? '' : '<p class="muted">Save some scenes on the Control page.</p>')
    : q
      ? `<p class="muted">no scene matches "${esc(q)}" in ${esc(cur.name)}</p>`
      : `<p class="muted">Nothing in ${esc(cur.name)} yet — put scenes in it on Control</p>`);
  delete wrap.dataset.active;   // force the class pass below
  }
  const act = String(S.activeScene ?? '');
  if (wrap.dataset.active !== act) {
    wrap.dataset.active = act;
    for (const b of $$('.tbtn', wrap)) b.classList.toggle('active', b.dataset.id === act);
  }
  // The scene filter is for scenes: with none saved (a looks-and-cues show) it is a dead box.
  $('.touchsearch').hidden = !S.scenes.length && (hasLooks || hasCues);
  $('#tBankTabs').hidden = !S.scenes.length && (hasLooks || hasCues);
  const tf = $('#tSceneFilter');
  if (tf && document.activeElement !== tf && tf.value !== sceneFilter) tf.value = sceneFilter;
  if (document.activeElement !== $('#tMaster')) $('#tMaster').value = S.master;
  $('#tMasterOut').textContent = Math.round(S.master / 255 * 100) + '%';
  if (document.activeElement !== $('#tFxMaster')) $('#tFxMaster').value = S.master;
  $('#tFxMasterOut').textContent = Math.round(S.master / 255 * 100) + '%';
  paintBlackout(S.blackout, ['#tBlackout']);
  buildTouchLooks();
  paintTouchCues();
  buildTouchStrip();
}

// The cue list as the Touch page shows it. CUES is declared up here, not beside the cue
// poller at the foot of the file: showPage() runs before that line and a let is not
// readable until its declaration has run.
let CUES = null;
// The APC40 pad lights' port and what each pad was last sent (midiBindLights). Up here for the
// same reason as CUES: paintCues() paints them and can run before the MIDI section is read.
let midiLedOut = null;
const midiLedSent = new Map();
let midiLookPage = 0;   // which 40 looks the APC40 grid holds (per surface, never saved, never sent to the desk)

// LOOKS: tap one and it goes on the cue layer — the same layer the cue list fires on, so a
// tapped look and a GO are never two things playing at once. The tile that is on is the
// cue layer's look; structure is rebuilt only when the looks change, like the scene grid.
const TOUCH_LOOK_LAYER = 'cue';
function activeLookId() {
  const l = layersOf().find((x) => x.id === TOUCH_LOOK_LAYER);
  return l && l.on && l.level > 0 && l.lookId ? l.lookId : '';
}
// Does a look light anything on what is patched NOW? Only a room's rig looks (`rig-…`,
// show-loop.mjs) are judged: they carry their DMX values per fixture. A look made on the
// desk may be an effect with no stored values, so it is never called dark. A fixture lights
// when its dimmer is up, or — without a dimmer — any colour emitter is. (MOXIR UI audit,
// 2026-10-01: a look whose lamps were not on the desk fired into a black room, no word.)
const EMITTER_ROLE = /^(r|g|b|w|red|green|blue|white|amber|uv|cw|ww)$/;
function lookHealth(l) {
  if (!l || !String(l.id).startsWith('rig-')) return { dead: false };
  const patched = new Set(((S && S.fixtures) || []).map((f) => f.id));
  const vals = (l.steps && l.steps[0] && l.steps[0].values) || {};
  const ids = Object.keys(vals).filter((id) => patched.has(id));
  if (!ids.length) return { dead: true, why: 'nothing patched' };
  const lit = ids.filter((id) => {
    const v = vals[id] || {};
    if (v.dimmer != null) return Number(v.dimmer) > 0;
    return Object.keys(v).some((k) => EMITTER_ROLE.test(k) && Number(v[k]) > 0);
  }).length;
  return lit ? { dead: false, lit } : { dead: true, why: 'lights nothing here' };
}
// The set's own looks kept on a ground version are titled "… · hung rig" (versions file):
// they were made for the hung movers, so they sit in a group of their own, after this
// version's looks — never mixed in beside a ground look of the same name.
const HUNG_RIG = /·\s*hung rig$/;
// The colour strip of a look tile: the colours the look holds on the lamps patched now; the look that is
// playing reads the output frame instead (dmx given), so its strip is what the rig shows.
function lookStrip(l, dmx) {
  return window.deskColour.stripCss(window.deskColour.lookColours(l, S.fixtures, S.profiles, colourOfLamp, dmx));
}
function paintTouchStrips() {
  const act = activeLookId();
  for (const b of $$('.lookbtn')) {
    const l = looksOf().find((x) => x.id === b.dataset.look);
    const strip = b.querySelector('.tstrip');
    if (l && strip) strip.style.background = lookStrip(l, b.dataset.look === act ? DMX : null);
  }
}

function paintTouchColours() { if (page === 'touch') paintTouchStrips(); }   // the stage's lights are painted by paintStage

function buildTouchLooks() {
  const sec = $('#tLooks');
  const wrap = $('#touchLooks');
  const looks = looksOf();
  sec.hidden = !looks.length;
  if (!looks.length) { delete wrap.dataset.sig; return; }
  const sig = looks.map((l) => l.id + '\u0001' + l.name + '\u0001' + (lookHealth(l).dead ? 1 : 0) + '\u0001' + lookStrip(l, null)).join('|');
  if (wrap.dataset.sig !== sig) {
    wrap.dataset.sig = sig;
    const tile = (l) => {
      const h = lookHealth(l);
      const name = l.name.replace(HUNG_RIG, '').trim();
      return `<button class="tbtn lookbtn${h.dead ? ' dead' : ''}" data-look="${esc(l.id)}"${h.dead ? ` data-why="${esc(h.why)}" title="${esc(l.name)} — ${esc(h.why)}"` : ''}>`
        + `<span>${esc(name)}</span><i class="tnote">${h.dead ? esc(h.why) : ''}</i>`
        + `<b class="tstrip" style="background:${lookStrip(l, null)}" aria-hidden="true"></b></button>`;
    };
    const own = looks.filter((l) => !HUNG_RIG.test(l.name));
    const hung = looks.filter((l) => HUNG_RIG.test(l.name));
    wrap.innerHTML = own.map(tile).join('')
      + (hung.length ? `<div class="bankhead">made for the hung rig</div>` + hung.map(tile).join('') : '');
    delete wrap.dataset.active;
  }
  const act = activeLookId();
  if (wrap.dataset.active !== act) {
    wrap.dataset.active = act;
    for (const b of $$('.lookbtn', wrap)) {
      const on = !!act && b.dataset.look === act;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      // a dark look keeps its reason when it is not the one on (lookHealth)
      b.querySelector('.tnote').textContent = on ? 'on now' : (b.dataset.why || '');
    }
  }
}
$('#touchLooks').addEventListener('click', async (e) => {
  const b = e.target.closest('.lookbtn');
  if (!b || !b.dataset.look) return;
  const look = looksOf().find((l) => l.id === b.dataset.look);
  midiLookLed(b.dataset.look);   // pad lights follow the click at once
  const r = await post('api/looks/fire', { id: b.dataset.look });
  midiLookAnswer(b.dataset.look, !(!r || r.error));
  if (!r || r.error) { say(`look did not fire — ${(r && r.error) || 'no answer'}`, true); return; }
  // Mark it now from the answer, not from the next poll: the tile has to be seen to take.
  if (r.layer && S) {
    const ls = layersOf();
    const at = ls.findIndex((x) => x.id === r.layer.id);
    const mine = { id: r.layer.id, name: r.layer.name, on: r.layer.on, level: r.layer.level, lookId: r.layer.lookId };
    if (at >= 0) ls[at] = Object.assign({}, ls[at], mine); else if (S.layers) S.layers.push(mine);
    buildTouchLooks();
  }
  say(`look: ${look ? look.name : r.look.name}`);
  pullState();
});

// The cue bar's headline, from the desk's one NOW (state.now) rather than the cue list alone:
// a look fired by hand is on whatever the list says, and "Nothing fired" beside a lit look
// was the lie. (MOXIR UI audit, 2026-10-01)
function touchHeadline() {
  const n = S && S.now;
  if (!n) return S && 'now' in S ? `Nothing on · ${CUES.n} cues` : (CUES.index >= 0 ? `Cue ${CUES.index + 1}/${CUES.n} · ${CUES.name || ''}` : `${CUES.n} cues`);
  const c = n.cue;
  if (n.source === 'cue' && c) return `${n.name} · cue ${c.index + 1} of ${c.n} · ${c.running ? 'running' : 'stopped'}`;
  if (!c) return `${n.name} · fired by hand`;
  const at = c.index + 1 < c.n ? c.index + 2 : (c.loop ? 1 : 0);
  return `${n.name} · fired by hand · ${at ? `GO resumes at cue ${at}` : 'end of the cue list'}`;
}
function paintTouchCues() {
  const bar = $('#tCueBar');
  bar.hidden = !CUES || !CUES.n;
  if (bar.hidden) return;
  const list = Array.isArray(CUES.list) ? CUES.list : [];
  $('#tCueNow').textContent = touchHeadline();
  const ni = CUES.index + 1 < CUES.n ? CUES.index + 1 : (CUES.loop ? 0 : -1);
  const next = ni >= 0 && list[ni] ? `next ${ni + 1} ${list[ni].name}` : 'last cue';
  const clock = CUES.running ? (CUES.nextInMs != null ? 'auto in ' + Math.ceil(CUES.nextInMs / 1000) + ' s' : 'waits for GO') : 'stopped';
  const missing = CUES.missing && CUES.missing.length ? ' · ' + CUES.missing.length + ' not on the desk' : '';
  $('#tCueNext').textContent = `${next} · ${clock}${missing}`;
  $('#tCueLoop').setAttribute('aria-pressed', CUES.loop ? 'true' : 'false');
  // A switch, not an action: the state is the outline (.toggle.on), the title keeps the word.
  $('#tCueLoop').title = (CUES.loop ? 'Loop on' : 'Loop off') + ' — after the last cue, cue 1 again';
  $('#tCueLoop').classList.toggle('on', !!CUES.loop);
  $('#tCueStop').disabled = !CUES.running;
  $('#tCueBack').disabled = CUES.index <= 0;
}
async function touchCue(route, body, what) {
  const r = await cueAct(route, body);
  // A cue moves the cue layer's look, so the Looks tile that is on has to follow at once. The
  // poll cannot do it: pullState keeps its own layers for 700 ms after any press (the fader
  // guard), so mark it from the cue we know went out, then let the poll confirm.
  const cur = CUES && Array.isArray(CUES.list) ? CUES.list[CUES.index] : null;
  if (cur && what !== 'stop' && !(r && (r.error || r.ended)) && S && Array.isArray(S.layers)) {
    const at = S.layers.findIndex((x) => x.id === TOUCH_LOOK_LAYER);
    if (at >= 0) S.layers[at] = Object.assign({}, S.layers[at], { on: true, level: 1, lookId: cur.lookId });
    else S.layers.push({ id: TOUCH_LOOK_LAYER, name: 'Cues', on: true, level: 1, lookId: cur.lookId });
    buildTouchLooks();
  }
  setTimeout(pullState, 750);
  if (r && r.error) { say(`${what}: ${r.error}`, true); return; }
  if (r && r.ended) { say('end of the cue list'); return; }
  if (what === 'stop') say('cue list stopped — the look stays');
  else if (CUES && CUES.index >= 0) say(`cue ${CUES.index + 1}/${CUES.n} · ${CUES.name || ''}`);
}
$('#tCueGo').addEventListener('click', () => touchCue('api/cues/go', {}, 'GO'));
$('#tCueBack').addEventListener('click', () => touchCue('api/cues/back', {}, 'back'));
$('#tCueStop').addEventListener('click', () => touchCue('api/cues/stop', {}, 'stop'));
$('#tCueLoop').addEventListener('click', () => cueAct('api/cues/loop', { loop: !(CUES && CUES.loop) }));

// One delegated recall for the whole grid, mirroring #bankList — the capture-phase
// long-press suppressor (further down) still eats the lift after a long-press.
$('#touchGrid').addEventListener('click', (e) => {
  const b = e.target.closest('.tbtn');
  if (!b || !b.dataset.id) return;
  recallScene(b.dataset.id);
});

/* =============== scene keyboard macros =============== */

// Right-click (or long-press) a scene tile, press a key, and that key fires the scene.
// Bindings live in THIS browser (localStorage) and point at scene NAMES, not ids — the
// library is about to be regenerated and every id will change; names persist. Resolution
// back to an id happens at recall time, against whatever S.scenes says right now.

const HOTKEY_STORE = 'sceneHotkeys';
let sceneHotkeys = {};                   // { key: sceneName }
try {
  const raw = JSON.parse(localStorage.getItem(HOTKEY_STORE));
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) sceneHotkeys = raw;
} catch (e) { /* private mode or corrupt store: start empty */ }
function saveHotkeys() {
  try { localStorage.setItem(HOTKEY_STORE, JSON.stringify(sceneHotkeys)); }
  catch (e) { /* private mode: the bindings last the session and no longer */ }
}
const hotkeyOf = (name) => Object.keys(sceneHotkeys).find((k) => sceneHotkeys[k] === name);
const hotkeyLabel = (k) => String(k).toUpperCase();

// The popover has grown from "press a key" into a small scene context menu: bind or
// remove a key, rename, set the fade, overwrite with the live look, delete. The key
// bindings stay per-browser; everything else edits the scene on the server by id.
let bindTarget = null;                   // scene NAME while the popover is open (null = closed)
let bindSceneId = null;                  // scene id, for the editing actions
let popMode = 'menu';                    // 'menu' | 'capture' | 'rename' | 'fade'
let popAt = { x: 8, y: 8 };              // where it opened — to re-clamp when it changes size
let popOpenedAt = 0;                     // armed by the LONG-PRESS openers only: the lift
                                         // must not click a menu row; a desktop right-click
                                         // has no synthetic click, so it stays 0 there
let suppressBankClick = false;           // the lift after a long-press must not recall

function popScene() { return (S && S.scenes.find((s) => s.id === bindSceneId)) || null; }

// Every destructive step asks the same way: deskAsk (ui/ask.js), a bar that never blocks the page.
// The old "Sure?" two-step button and the native confirm() box are gone; this is the one helper
// the buttons that destroy a scene, a layer or a look go through.
async function askThen(message, okLabel, fn) {
  if (await window.deskAsk.ask(message, okLabel)) fn();
}

function setPopMode(mode) {
  popMode = mode;
  $('#popMenu').hidden = mode !== 'menu';
  $('#bindHint').hidden = mode !== 'capture';
  $('#popEdit').hidden = mode !== 'rename' && mode !== 'fade';
  $('#popText').hidden = mode !== 'rename';
  $('#popNumWrap').hidden = mode !== 'fade';
}

function placeBindPop(x, y) {
  // measure after unhiding, then clamp so it never opens (or grows) half off-screen
  const pop = $('#bindPop');
  const r = pop.getBoundingClientRect();
  pop.style.left = clamp(x, 8, Math.max(8, window.innerWidth - r.width - 8)) + 'px';
  pop.style.top = clamp(y, 8, Math.max(8, window.innerHeight - r.height - 8)) + 'px';
}

function openBindPop(name, x, y, id) {
  bindTarget = name;
  const sc = S && S.scenes.find((s) => (id != null ? s.id === id : s.name === name));
  bindSceneId = sc ? sc.id : (id != null ? id : null);
  $('#bindName').textContent = name;
  $('#miChase').textContent = S && S.chase.sceneIds.includes(bindSceneId) ? 'Remove from chase' : 'Add to chase';
  $('#miDelete').textContent = sceneSel.size > 1 && sceneSel.has(bindSceneId) ? `Delete ${sceneSel.size} scenes` : 'Delete scene';
  const cur = hotkeyOf(name);
  $('#bindRemove').hidden = !cur;
  if (cur) $('#bindRemove').textContent = `Remove key (${hotkeyLabel(cur)})`;
  const mb = bindSceneId != null && midiBindOf(bindSceneId);
  $('#miMidiRemove').hidden = !mb;
  if (mb) $('#miMidiRemove').textContent = `Remove MIDI pad (${mb.num})`;
  setPopMode('menu');
  $('#bindPop').hidden = false;
  popAt = { x, y };
  placeBindPop(x, y);
  const first = $('#popMenu .popitem:not([hidden])');
  if (first) first.focus();
}
function closeBindPop() {
  bindTarget = null; bindSceneId = null;
  $('#bindPop').hidden = true;
}

// A long-press opens the menu under the finger, and the lift then dispatches a click at
// whatever landed there. Swallow clicks for a beat so releasing cannot pick a row.
$('#bindPop').addEventListener('click', (e) => {
  if (Date.now() - popOpenedAt < 350) { e.preventDefault(); e.stopPropagation(); }
}, true);

function bindKey(key, name) {
  const prev = sceneHotkeys[key];
  // one key per scene: a new binding replaces the scene's old key, and steals the key
  // from whichever scene held it before
  for (const k of Object.keys(sceneHotkeys)) if (sceneHotkeys[k] === name) delete sceneHotkeys[k];
  sceneHotkeys[key] = name;
  saveHotkeys();
  say(prev && prev !== name
    ? `${hotkeyLabel(key)} now fires "${name}" — taken from "${prev}"`
    : `${hotkeyLabel(key)} now fires "${name}"`);
  if (S) buildBank();
}

// Capture phase, so while the popover is up this wins over the app's own keydown
// handler further down. Esc always closes; in capture mode every key is swallowed and
// considered for binding; in menu and edit modes keys pass through so the rename and
// fade inputs can be typed in — the global shortcut handler checks bindTarget itself
// and stands down while the popover is open.
document.addEventListener('keydown', (e) => {
  if (bindTarget == null) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeBindPop(); return; }
  if (popMode !== 'capture') return;
  e.preventDefault(); e.stopPropagation();
  if (e.ctrlKey || e.altKey || e.metaKey) return;          // browser shortcuts stay browser shortcuts
  const key = e.key.toLowerCase();
  // modifier-only presses keep the popover waiting; letters, digits, punctuation and
  // F-keys bind. Space stays the stage pan modifier and B stays the panic key.
  if (['shift', 'control', 'alt', 'meta', 'capslock', ' ', 'tab', 'enter'].includes(key)) return;
  if (!(key.length === 1 || /^f\d{1,2}$/.test(key))) return;
  // The panic key stays the panic key even here: close the popover and fire it.
  if (key === 'b') {
    closeBindPop();
    if (window.deskPanicKeys.blackoutKeyIntent(e, S)) { setBlackout(true); say('B is the blackout key everywhere — blackout on; pick another key to bind'); }
    return;
  }
  bindKey(key, bindTarget);
  closeBindPop();
}, true);

$('#bindRemove').addEventListener('click', () => {
  const k = hotkeyOf(bindTarget);
  if (k) { delete sceneHotkeys[k]; saveHotkeys(); say(`removed ${hotkeyLabel(k)} from "${bindTarget}"`); }
  closeBindPop();
  if (S) buildBank();
});
// A press anywhere outside the popover dismisses it — and the click that press turns
// into must NOT recall the scene under the finger, so both grids' suppressors arm
// BEFORE the close. (The bank's pointerdown handler has already run — bubbling reaches
// document last — so its stale-flag reset cannot undo this.)
document.addEventListener('pointerdown', (e) => {
  if (bindTarget == null || e.target.closest('#bindPop')) return;
  suppressBankClick = true;
  touchSuppressUntil = Date.now() + 350;
  closeBindPop();
});

/* =============== keyboard mappings: any button, any key (ported from the studio desk) =============== */

// Open the panel (the ⌨ in the top bar), click any button on the desk, press a key, and
// that key IS that button from then on: FX pads, Next scene, Tap, a container tab, a page,
// a group... Scenes keep going through sceneHotkeys (by NAME, so the tile badges and the
// right-click "Bind key" stay one truth); everything else lands in deskKeymap as
// {kind, id, label} and fires by clicking the very element it was learned from, so it
// inherits that button's own wiring and its own messages. Bindings are this browser's,
// like the scene keys; Export/Import carry both as one file.
const KEYMAP_STORE = 'deskKeymap';
let deskKeymap = {};                     // { key: { kind, id, label } }
try {
  const raw = JSON.parse(localStorage.getItem(KEYMAP_STORE));
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) deskKeymap = raw;
} catch (e) { /* start empty */ }
function saveKeymap() {
  try { localStorage.setItem(KEYMAP_STORE, JSON.stringify(deskKeymap)); } catch (e) { /* session only */ }
}
let keyLearnTarget = null;               // {kind,id,label,el} while waiting for a key
let keyPanelOpen = false;
let keyFiring = false;                   // a mapping's own click must not be learned as a pick

// An element's own words, without the key badge or the count it carries.
const keyOwnText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();

// What a press in learn mode resolves to. Order matters: a scene tile carries data-id and
// sits inside nothing else mappable; an FX pad has data-fx (the library list uses data-fx
// for fixture keys, hence .fxpad); a container tab has data-bank (Control) or data-tab (Touch).
function keyTargetOf(el) {
  const c = (sel) => el.closest && el.closest(sel);
  let t;
  if ((t = c('.bankrow[data-id], .tbtn[data-id]'))) { const sc = S && S.scenes.find((s) => s.id === t.dataset.id); return sc ? { kind: 'scene', id: sc.name, label: sc.name, el: t } : null; }
  if ((t = c('.fxpad[data-fx]'))) return { kind: 'fx', id: t.dataset.fx, label: 'FX · ' + keyOwnText(t), el: t };
  if ((t = c('.btab[data-bank]')) && t.dataset.bank !== '+') return { kind: 'bank', id: t.dataset.bank, label: 'Container · ' + keyOwnText(t), el: t };
  if ((t = c('.btab[data-tab]'))) return { kind: 'tbank', id: t.dataset.tab, label: 'Container · ' + keyOwnText(t), el: t };
  if ((t = c('.page-tab[data-page]'))) return { kind: 'page', id: t.dataset.page, label: 'Page · ' + keyOwnText(t), el: t };
  if ((t = c('.gtab[data-g]'))) return { kind: 'group', id: t.dataset.g, label: 'Group · ' + keyOwnText(t), el: t };
  if ((t = c('.fxspat'))) return { kind: 'css', id: '.fxspat:nth-of-type(' + ([...t.parentElement.querySelectorAll('.fxspat')].indexOf(t) + 1) + ')', label: 'FX follow · ' + keyOwnText(t), el: t };
  if ((t = c('button[id]')) && !t.closest('#keyPanel') && !t.closest('#bindPop') && !t.closest('#deskAsk')) {
    return { kind: 'btn', id: t.id, label: keyButtonLabel(t), el: t };
  }
  return null;
}
// A button's name for the list: its text, else its title, else its id.
function keyButtonLabel(b) {
  const txt = keyOwnText(b);
  const title = (b.title || '').split(/ — |\(/)[0].trim();
  return (txt && txt.length <= 24 && !/^[^\w]+$/.test(txt) ? txt : '') || title || b.id;
}
// Two things on this desk are deliberately NOT a key's to press: blackout is the one-way B
// (panicKeys.js; a mapped key could release it, or repeat), and the output switch has its
// own two-press arm. Said at the pick, so nobody learns it at the desk.
function keyRefusal(t) {
  if (t.kind !== 'btn' || !t.el) return null;
  if (t.el.matches('.blackout')) return 'Blackout is the B key and only ever turns blackout on — pick something else';
  if (t.id === 'outEnable') return 'The output switch stays a deliberate click — pick something else';
  return null;
}
const KEY_CATEGORY = { scene: 'Scene', fx: 'FX', bank: 'Container', tbank: 'Container', page: 'Page', group: 'Group', css: 'FX', btn: 'Desk' };

// Fire a mapping: find the element it was learned from and click it, hidden or not (a page
// you are not on still has its buttons in the DOM, and click() does not care).
function fireKeymap(m) {
  keyFiring = true;
  try { return fireKeymapInner(m); } finally { keyFiring = false; }
}
function fireKeymapInner(m) {
  let el = null;
  if (m.kind === 'fx') el = $(`.fxpad[data-fx="${CSS.escape(m.id)}"]`);
  else if (m.kind === 'bank') { if (m.id === UNFILED || bankById(m.id)) { setBankView(m.id); return true; } return false; }
  else if (m.kind === 'tbank') { if (m.id === UNFILED || bankById(m.id)) { setBankTab(m.id); return true; } return false; }
  else if (m.kind === 'page') { location.hash = m.id; showPage(m.id); return true; }
  else if (m.kind === 'group') el = $(`.gtab[data-g="${CSS.escape(m.id)}"]`);
  else if (m.kind === 'css') el = $('#fxSpatial ' + m.id);
  else if (m.kind === 'btn') el = document.getElementById(m.id);
  if (!el) return false;
  el.click();
  return true;
}

// The key itself: one printable character or an F-key, no ctrl/alt/meta chords (those stay
// the browser's). Space is the stage pan, Tab walks objects, Enter/Esc/Backspace/Delete
// have their jobs, arrows and the like are not a single character.
function keyFromEvent(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  const key = e.key.toLowerCase();
  if (['shift', 'control', 'alt', 'meta', 'capslock', ' ', 'tab', 'enter', 'escape', 'backspace', 'delete'].includes(key)) return null;
  if (!(key.length === 1 || /^f\d{1,2}$/.test(key))) return null;
  return key;
}
// Keys this desk already spends on something that must not be shadowed: B (panic) and F2
// (renames the selected stage label).
const KEY_RESERVED = {
  b: 'B is the blackout key everywhere — pick another key',
  f2: 'F2 renames the selected label on the stage — pick another key',
};

function bindDeskKey(key, target) {
  // One key, one thing: the key is taken from whatever held it, scene or desk, and a
  // target keeps only its newest key.
  const prevScene = sceneHotkeys[key];
  const prevDesk = deskKeymap[key];
  delete sceneHotkeys[key];
  delete deskKeymap[key];
  if (target.kind === 'scene') {
    for (const k of Object.keys(sceneHotkeys)) if (sceneHotkeys[k] === target.id) delete sceneHotkeys[k];
    sceneHotkeys[key] = target.id;
  } else {
    for (const k of Object.keys(deskKeymap)) if (deskKeymap[k].kind === target.kind && deskKeymap[k].id === target.id) delete deskKeymap[k];
    deskKeymap[key] = { kind: target.kind, id: target.id, label: target.label };
  }
  saveHotkeys(); saveKeymap();
  const taken = prevScene ? ` — taken from "${prevScene}"` : prevDesk ? ` — taken from ${prevDesk.label}` : '';
  say(`${hotkeyLabel(key)} now fires ${target.kind === 'scene' ? `"${target.id}"` : target.label}${taken}`);
  if (S) buildBank();
  paintKeyPanel(); paintKeyBadges();
}
function unbindDeskKey(key) {
  const was = sceneHotkeys[key] ? `"${sceneHotkeys[key]}"` : deskKeymap[key] ? deskKeymap[key].label : null;
  delete sceneHotkeys[key]; delete deskKeymap[key];
  saveHotkeys(); saveKeymap();
  if (was) say(`removed ${hotkeyLabel(key)} from ${was}`);
  if (S) buildBank();
  paintKeyPanel(); paintKeyBadges();
}

// The list: every binding, scenes and desk together, sorted by key.
function paintKeyPanel() {
  if (!keyPanelOpen) return;
  const rows = [
    ...Object.entries(sceneHotkeys).map(([k, name]) => ({ key: k, cat: 'Scene', label: name })),
    ...Object.entries(deskKeymap).map(([k, m]) => ({ key: k, cat: KEY_CATEGORY[m.kind] || 'Desk', label: m.label })),
  ].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  $('#keyList').innerHTML = rows.length
    ? `<table><thead><tr><th>Category</th><th>Target</th><th>Key</th><th></th></tr></thead><tbody>${rows.map((r) =>
      `<tr><td class="cat">${esc(r.cat)}</td><td class="tgt" title="${esc(r.label)}">${esc(r.label)}</td><td class="key"><span class="kbd">${esc(hotkeyLabel(r.key))}</span></td><td class="rm"><button data-unbind="${esc(r.key)}" title="Remove this mapping">✕</button></td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Nothing mapped yet. Click any button on the desk, then press a key.</p>';
  $('#keyLearn').hidden = !keyLearnTarget;
  if (keyLearnTarget) $('#keyLearn').textContent = `Press a key for ${keyLearnTarget.kind === 'scene' ? `"${keyLearnTarget.id}"` : keyLearnTarget.label} — Esc to cancel`;
  $('#keyHint').textContent = keyLearnTarget
    ? 'Press the key you want. Esc picks something else.'
    : (rows.length ? 'Click any button on the desk, then press a key. Click a mapped one to change its key.' : 'Click any button on the desk, then press a key.');
}
// Mapped desk buttons wear their key, the way scene tiles wear theirs.
function paintKeyBadges() {
  for (const b of $$('.kbadge')) b.remove();
  for (const h of $$('.kbadge-host')) h.classList.remove('kbadge-host');
  if (!keyPanelOpen) return;   // badges only while the panel is open — the desk stays clean otherwise
  for (const [k, m] of Object.entries(deskKeymap)) {
    let el = null;
    if (m.kind === 'fx') el = $(`.fxpad[data-fx="${CSS.escape(m.id)}"]`);
    else if (m.kind === 'btn') el = document.getElementById(m.id);
    else if (m.kind === 'group') el = $(`.gtab[data-g="${CSS.escape(m.id)}"]`);
    else if (m.kind === 'bank') el = $(`#bankTabs .btab[data-bank="${CSS.escape(m.id)}"]`);
    else if (m.kind === 'tbank') el = $(`#tBankTabs .btab[data-tab="${CSS.escape(m.id)}"]`);
    else if (m.kind === 'page') el = $(`.page-tab[data-page="${CSS.escape(m.id)}"]`);
    else if (m.kind === 'css') el = $('#fxSpatial ' + m.id);
    if (!el) continue;
    el.classList.add('kbadge-host');
    el.insertAdjacentHTML('beforeend', `<kbd class="kbadge">${esc(hotkeyLabel(k))}</kbd>`);
  }
}
function setKeyLearnTarget(t) {
  if (keyLearnTarget && keyLearnTarget.el) keyLearnTarget.el.classList.remove('keypick');
  keyLearnTarget = t;
  if (t && t.el) t.el.classList.add('keypick');
  paintKeyPanel();
}
function openKeyPanel() {
  keyPanelOpen = true;
  $('#keyPanel').hidden = false;
  $('#keysBtn').classList.add('is-active');
  document.body.classList.add('keylearn');
  paintKeyPanel(); paintKeyBadges();
}
function closeKeyPanel() {
  setKeyLearnTarget(null);
  keyPanelOpen = false;
  $('#keyPanel').hidden = true;
  $('#keysBtn').classList.remove('is-active');
  document.body.classList.remove('keylearn');
  paintKeyBadges();
}
// Drag the head to move the panel off whatever it is covering; where it lands is kept.
(() => {
  const panel = $('#keyPanel'), head = panel.querySelector('.keyhead');
  let drag = null;
  try {
    const p = JSON.parse(localStorage.getItem('keyPanelPos'));
    if (p && isFinite(p.x) && isFinite(p.y)) { panel.classList.add('moved'); panel.style.left = p.x + 'px'; panel.style.top = p.y + 'px'; panel.style.height = (p.h || 600) + 'px'; }
  } catch (e) { /* default dock */ }
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, h: r.height };
    panel.classList.add('moved'); panel.style.height = r.height + 'px';
    try { head.setPointerCapture(e.pointerId); } catch (err) { /* no capture: still tracks */ }
    e.preventDefault();
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const x = clamp(e.clientX - drag.dx, 0, Math.max(0, window.innerWidth - 120));
    const y = clamp(e.clientY - drag.dy, 0, Math.max(0, window.innerHeight - 40));
    panel.style.left = x + 'px'; panel.style.top = y + 'px';
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    try { localStorage.setItem('keyPanelPos', JSON.stringify({ x: parseFloat(panel.style.left) || 8, y: parseFloat(panel.style.top) || 54, h: parseFloat(panel.style.height) || 600 })); } catch (e) { /* this session only */ }
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
  head.addEventListener('dblclick', (e) => {   // back to the dock
    if (e.target.closest('button')) return;
    panel.classList.remove('moved'); panel.style.left = panel.style.top = panel.style.height = '';
    try { localStorage.removeItem('keyPanelPos'); } catch (err) { /* nothing kept */ }
  });
})();
$('#keysBtn').addEventListener('click', () => (keyPanelOpen ? closeKeyPanel() : openKeyPanel()));
$('#keyClose').addEventListener('click', closeKeyPanel);
$('#keyList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unbind]');
  if (b) unbindDeskKey(b.dataset.unbind);
});
// New forgets every mapping, so it asks first, the way every destructive step on this desk does.
$('#keyNew').addEventListener('click', () => {
  askThen('Clear every keyboard mapping, scene keys included?', 'Clear all', () => {
    sceneHotkeys = {}; deskKeymap = {}; saveHotkeys(); saveKeymap();
    if (S) buildBank();
    paintKeyPanel(); paintKeyBadges();
    say('All keyboard mappings cleared');
  });
});
// Export/Import: one JSON file carrying both stores. Import replaces (it is a preset, not
// a merge) and refuses a file that is not ours.
function keymapExportJson() {
  return JSON.stringify({ desk: 'artnet-controller', version: 1, savedAt: new Date().toISOString(), scenes: sceneHotkeys, map: deskKeymap }, null, 2);
}
function keymapImportJson(text) {
  const j = JSON.parse(text);
  if (!j || j.desk !== 'artnet-controller' || !j.scenes || typeof j.scenes !== 'object' || !j.map || typeof j.map !== 'object') throw new Error('not a keyboard-mappings file from this desk');
  const scenes = {}, map = {};
  for (const [k, v] of Object.entries(j.scenes || {})) if (typeof v === 'string' && v) scenes[String(k).toLowerCase()] = v;
  for (const [k, m] of Object.entries(j.map || {})) if (m && typeof m.kind === 'string' && typeof m.id === 'string') map[String(k).toLowerCase()] = { kind: m.kind, id: m.id, label: String(m.label || m.id) };
  sceneHotkeys = scenes; deskKeymap = map;
  saveHotkeys(); saveKeymap();
  if (S) buildBank();
  paintKeyPanel(); paintKeyBadges();
  return Object.keys(scenes).length + Object.keys(map).length;
}
$('#keyExport').addEventListener('click', () => {
  const blob = new Blob([keymapExportJson()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `desk-keys-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  say(`Exported ${Object.keys(sceneHotkeys).length + Object.keys(deskKeymap).length} mappings`);
});
$('#keyImport').addEventListener('click', () => $('#keyImportFile').click());
$('#keyImportFile').addEventListener('change', () => {
  const f = $('#keyImportFile').files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try { say(`Imported ${keymapImportJson(String(rd.result))} mappings`); }
    catch (err) { say('Import failed — ' + err.message, true); }
    $('#keyImportFile').value = '';
  };
  rd.readAsText(f);
});
// Learn mode: with the panel open, the first press on any mappable control is CAUGHT here
// (capture phase, before the control's own handler) and becomes the thing to bind. It has
// to be the POINTERDOWN, not the click: the FX pads and the tiles act on press, and a pad
// that rebuilds its row on press leaves the click with no pad under it.
let keyLearnSwallowUntil = 0;
const keyLearnIgnores = (e) => !keyPanelOpen || keyFiring || e.target.closest('#keyPanel') || e.target.closest('#keysBtn') || e.target.closest('#bindPop') || e.target.closest('#deskAsk');
function keyLearnPick(t) {
  const why = keyRefusal(t);
  if (why) { say(why, true); return; }
  setKeyLearnTarget(t);
}
document.addEventListener('pointerdown', (e) => {
  if (keyLearnIgnores(e) || e.button !== 0) return;
  const t = keyTargetOf(e.target);
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  keyLearnSwallowUntil = Date.now() + 500;   // the click this press turns into must not fire the control
  keyLearnPick(t);
}, true);
document.addEventListener('click', (e) => {
  if (keyLearnIgnores(e)) return;
  if (Date.now() < keyLearnSwallowUntil) { e.preventDefault(); e.stopPropagation(); return; }
  const t = keyTargetOf(e.target);   // a click that arrived without a press (a synthetic one)
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  keyLearnPick(t);
}, true);
// ...and the key that follows is the binding. Capture phase, ahead of every other keydown
// handler; Esc steps back (first out of the pick, then out of the panel) and yields to the
// ask bar and the scene popover, which own their own Esc.
document.addEventListener('keydown', (e) => {
  if (!keyPanelOpen || bindTarget != null || window.deskAsk.isOpen()) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (keyLearnTarget) setKeyLearnTarget(null); else closeKeyPanel(); return; }
  if (!keyLearnTarget) return;
  if (isTypingTarget(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  const key = keyFromEvent(e);
  if (!key || e.repeat) return;
  if (KEY_RESERVED[key]) { say(KEY_RESERVED[key], true); return; }
  const t = keyLearnTarget;
  setKeyLearnTarget(null);
  bindDeskKey(key, t);
}, true);


// ---- the menu rows ----
$('#miBind').addEventListener('click', () => {
  $('#bindHint').textContent = 'Press a key to bind — Esc to cancel';   // midicap may have changed it
  setPopMode('capture'); placeBindPop(popAt.x, popAt.y);
});

// ---- the MIDI map, shared by the scene menu and the MIDI page ---------------------
// One map, two ways in: the "bind a pad" row of this scene menu, and the full control
// surface on the MIDI page. It is stored WITH THE SHOW over api/midi, not in one
// browser's localStorage, so the laptop at the desk and the phone in the room get the
// same controller layout.
//
// In memory:  targetKey -> {type:'cc'|'note'|'bend', ch, num}
// On the wire the server takes flat rows only, so it travels as
//             [{key, type, ch, num}, ...]
// Target keys: 'master', 'fxdepth', 'fix:<id>', 'scene:<0-15>', 'recall:<sceneId>'.
const MIDI_STORE = 'artnet.midi.map.v1';   // the old per-browser map — read once, to offer an import
const MIDI_TYPES = ['cc', 'note', 'bend'];
let midiMap = {};
let midiSaveTimer = null;
let midiMapLoaded = false;

const midiToWire = () => Object.entries(midiMap).slice(0, 400)
  .map(([key, b]) => ({ key: String(key).slice(0, 120), type: b.type, ch: b.ch, num: b.num }));
function midiFromWire(maps) {
  const out = {};
  for (const m of (maps || [])) {
    if (!m || typeof m.key !== 'string' || !MIDI_TYPES.includes(m.type)) continue;
    if (!Number.isFinite(+m.ch) || !Number.isFinite(+m.num)) continue;
    out[m.key] = { type: m.type, ch: +m.ch, num: +m.num };
  }
  return out;
}

// Debounced: turning a knob during "learn" rewrites the map on every message, and the
// desk writes show.json on every POST. 400ms is under the time it takes to reach for
// the next control and far above the rate a wizard pass generates.
function saveMidiMap() {
  midiSayState('saving…');
  clearTimeout(midiSaveTimer);
  midiSaveTimer = setTimeout(() => {
    midiSaveTimer = null;
    midiPaintLights();
    post('api/midi', { midi: { maps: midiToWire() } }).then((r) => {
      if (r && r.error) { midiSayState('NOT saved — ' + r.error, true); say('MIDI map did not save — ' + r.error, true); }
      else midiSayState('saved with the show');
    });
  }, 400);
}

async function loadMidiMap() {
  try {
    const r = await (await fetch('api/midi')).json();
    midiMap = midiFromWire(r.midi && r.midi.maps);
    midiSayState(Object.keys(midiMap).length ? 'loaded from the show' : 'empty');
    midiOfferImport();
  } catch (e) { midiSayState('cannot reach the desk', true); }
  midiMapLoaded = true;
  midiRestoreTry();
}

// The old midi.html kept its map here. Never imported behind the operator's back — a
// stale browser map silently replacing the show's would be a rig moving for no reason.
function midiLocalLegacy() {
  try {
    const raw = JSON.parse(localStorage.getItem(MIDI_STORE));
    return (raw && typeof raw === 'object' && Object.keys(raw).length) ? raw : null;
  } catch (e) { return null; }
}
function midiOfferImport() {
  const btn = $('#miImport');
  const old = midiLocalLegacy();
  const show = !!old && !Object.keys(midiMap).length;
  btn.hidden = !show;
  if (show) btn.textContent = `Import ${Object.keys(old).length} mappings from this browser`;
}

const midiBindOf = (id) => midiMap['recall:' + id];
let midiReady = false;

function initMidi() {
  if (midiReady || !navigator.requestMIDIAccess) return;
  // One access object and ONE handler per input for the whole app: `onmidimessage` is a
  // single property, so a second listener installed by the MIDI page would silently
  // unhook the scene menu's pads (and the other way round).
  navigator.requestMIDIAccess({ sysex: false }).then((access) => {
    midiReady = true;
    midiAccess = access;
    access.onstatechange = () => { midiReleaseAll(); midiListInputs(); };   // a pulled cable or a new controller: every hit and SHIFT let go (R2-2)
    midiListInputs();
    midiPill('#miMidiStat', 'MIDI <b>ready</b>', 'good');
  }).catch((e) => {
    midiPill('#miMidiStat', 'MIDI <b>blocked</b>', 'bad');
    midiExplain('<b class="bad">Access refused:</b> ' + esc(e.message) + '<br>'
      + 'Allow MIDI for this site, and make sure the address is <code>localhost</code>.');
  });
}

// The single dispatcher. Scene recalls bound from the scene menu fire whenever a pad is
// pressed — that is what that menu promises, and a discrete press is a deliberate act.
// Everything else (faders, knobs, the desk-function pads) stays behind the ARM gate on
// the MIDI page, because a physical fader's resting position is not a decision.
function onMidiMessage(e) {
  const [a, , c] = e.data;
  let b = e.data[1];
  midiPageMessage(e);
  // Released: the APC40 darkens a pad it lit under the finger. Forget it and paint it back.
  if ((a & 0xf0) === 0x80 || ((a & 0xf0) === 0x90 && c === 0)) { midiLedSent.delete(b); midiPaintLights(); }
  if ((a & 0xf0) !== 0x90 || c === 0) return;            // note-on only, below here
  const ch = (a & 0x0f) + 1;
  b = midiFoldK2(b).num;   // the same pad on every K2 layer, as the MIDI page reads it
  if (popMode === 'midicap' && bindSceneId != null) {
    // steal the pad from whatever held it, one pad per scene
    for (const k of Object.keys(midiMap)) {
      const m = midiMap[k];
      if (m && m.type === 'note' && m.ch === ch && m.num === b) delete midiMap[k];
    }
    for (const k of Object.keys(midiMap)) if (k === 'recall:' + bindSceneId) delete midiMap[k];
    midiMap['recall:' + bindSceneId] = { type: 'note', ch, num: b };
    saveMidiMap();
    if (page === 'midi') midiDraw();
    say(`pad ${b} now fires "${bindTarget}"`);
    closeBindPop();
    return;
  }
  if (midiLearnRow || midiSceneLearn || midiWizardOn) return;   // the page is mapping, not playing
  for (const k of Object.keys(midiMap)) {
    const m = midiMap[k];
    if (m && m.type === 'note' && m.ch === ch && m.num === b && k.startsWith('recall:')) {
      const id = k.slice(7);
      if (S && S.scenes.some((s) => s.id === id)) recallScene(id);
    }
  }
}

$('#miMidi').addEventListener('click', () => {
  initMidi();
  popMode = 'midicap';
  $('#popMenu').hidden = true;
  $('#bindHint').hidden = false;
  $('#bindHint').textContent = 'Press a pad on the controller — Esc to cancel';
  placeBindPop(popAt.x, popAt.y);
});
$('#miMidiRemove').addEventListener('click', () => {
  delete midiMap['recall:' + bindSceneId];
  saveMidiMap();
  say('MIDI pad removed from "' + bindTarget + '"');
  closeBindPop();
});
initMidi();
// The map is read at boot, not when the MIDI page is first opened: pads bound from the
// scene menu have to work on a surface that never visits it.
loadMidiMap();
$('#miRename').addEventListener('click', () => {
  setPopMode('rename');
  const t = $('#popText');
  t.value = bindTarget || '';
  placeBindPop(popAt.x, popAt.y);
  t.focus(); t.select();
});
$('#miFade').addEventListener('click', () => {
  setPopMode('fade');
  const sc = popScene();
  const n = $('#popNum');
  n.value = sc ? sc.fadeMs : 0;
  placeBindPop(popAt.x, popAt.y);
  n.focus(); n.select();
});

function commitPopEdit() {
  const sc = popScene();
  if (!sc) { closeBindPop(); return; }
  // Every branch here says success only AFTER the server said yes — a toast on a POST
  // that died is the desk lying. Same round-trip rule as the blackout button.
  if (popMode === 'rename') {
    const name = $('#popText').value.trim().slice(0, 60);
    if (!name || name === sc.name) { closeBindPop(); return; }
    const oldName = sc.name;
    post('api/scenes/update', { id: sc.id, name }).then((r) => {
      if (r && r.error) { say(`rename did not reach the desk — ${r.error}`, true); pullState(); return; }
      // Hotkeys are stored by scene NAME — the binding must follow the scene through a
      // rename, or the key would keep firing at a name that no longer exists. Moved
      // only once the server accepted, so a refused rename keeps the key working.
      const k = hotkeyOf(oldName);
      if (k) { sceneHotkeys[k] = name; saveHotkeys(); }
      say(`renamed "${oldName}" to "${name}"`);
      pullState();
    });
  } else if (popMode === 'fade') {
    const ms = Math.max(0, Math.round(+$('#popNum').value || 0));
    const who = sc.name;
    post('api/scenes/update', { id: sc.id, fadeMs: ms }).then((r) => {
      if (r && r.error) say(`fade change did not reach the desk — ${r.error}`, true);
      else say(`"${who}" now fades over ${(ms / 1000).toFixed(1)}s`);
      pullState();
    });
  }
  closeBindPop();
}
$('#popOk').addEventListener('click', commitPopEdit);
$('#popText').addEventListener('keydown', (e) => { if (e.key === 'Enter') commitPopEdit(); });
$('#popNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') commitPopEdit(); });

// "Add to chase" / "Remove from chase" — the include-in-chase checkbox of the old scene detail pane.
$('#miChase').addEventListener('click', () => {
  const sc = popScene();
  closeBindPop();
  if (!sc) return;
  const ids = new Set(S.chase.sceneIds);
  const on = !ids.has(sc.id);
  on ? ids.add(sc.id) : ids.delete(sc.id);
  post('api/chase', { sceneIds: [...ids] }).then((r) => {
    if (r && r.error) return say('chase not changed — ' + r.error, true);
    say(on ? `"${sc.name}" added to the chase (${ids.size})` : `"${sc.name}" taken out of the chase (${ids.size})`);
    pullState();
  });
});
$('#miRestage').addEventListener('click', () => {
  // Read the scene NOW: the press on the ask bar is outside the popover and closes it.
  const sc = popScene();
  if (!sc) { closeBindPop(); return; }
  askThen(`Replace the scene "${sc.name}" with the current look?`, 'Replace', () => {
  const who = sc.name;
  post('api/scenes/update', { id: sc.id, restage: true }).then((r) => {
    if (r && r.error) say(`overwrite did not reach the desk — ${r.error}`, true);
    else say(`"${who}" overwritten with the current look`);
    pullState();
  });
  closeBindPop();
  });
});
$('#miDelete').addEventListener('click', () => {
  // Read the scene NOW: the press on the ask bar is outside the popover and closes it.
  const sc = popScene();
  if (!sc) { closeBindPop(); return; }
  // The right-clicked scene is part of a multi-selection: the delete takes the whole selection.
  const many = sceneSel.has(sc.id) ? [...sceneSel].filter((id) => S.scenes.some((x) => x.id === id)) : [];
  if (many.length > 1) {
    askThen(`Delete ${many.length} scenes? Ctrl+Z brings them back.`, 'Delete', () => {
      post('api/scenes/remove', { ids: many }).then((r) => {
        if (r && r.error) { say(`delete did not reach the desk — ${r.error}`, true); pullState(); return; }
        for (const id of many) { const nm = (S.scenes.find((x) => x.id === id) || {}).name; const k = nm && hotkeyOf(nm); if (k) delete sceneHotkeys[k]; }
        saveHotkeys();
        if (many.includes(activeScene)) activeScene = null;
        sceneSel.clear(); sceneAnchor = null;
        say(`deleted ${many.length} scenes`);
        pullState();
      });
      closeBindPop();
    });
    return;
  }
  askThen(`Delete the scene "${sc.name}"? Ctrl+Z brings it back.`, 'Delete', () => {
  const who = sc.name, id = sc.id;
  post('api/scenes/remove', { id }).then((r) => {
    if (r && r.error) { say(`delete did not reach the desk — ${r.error}`, true); pullState(); return; }
    // Only after the server let go of it: the key must not point at a ghost — and a
    // refused delete must not cost the binding.
    const k = hotkeyOf(who);
    if (k) { delete sceneHotkeys[k]; saveHotkeys(); }
    if (activeScene === id) activeScene = null;
    say(`deleted "${who}"`);
    pullState();
  });
  closeBindPop();
  });
});

// Bindings point at names; the id is looked up at the moment the key lands.
function recallByName(name) {
  const sc = S && S.scenes.find((s) => s.name === name);
  if (!sc) { say(`no scene named "${name}" any more — that key has nothing to fire`); return; }
  activeScene = sc.id;
  recallScene(sc.id);
}

// right-click on a bank row / touch tile: the desk menu (contextmenu.js), see sceneMenu() below

// Long-press is the finger's right-click. Movement (a scroll) or an early lift (a tap)
// cancels it; the mouse is excluded because it has a real right button.
let bankPressTimer = null;
let bankPressAt = null;
const cancelBankPress = () => { clearTimeout(bankPressTimer); bankPressTimer = null; bankPressAt = null; };
$('#bankList').addEventListener('pointerdown', (e) => {
  // A stale suppress flag — the lift-click after a long-press usually lands on the
  // popover, not the list, so the flag was never consumed — must not eat this press.
  suppressBankClick = false;
  if (e.pointerType === 'mouse' || e.button !== 0) return;
  const r = e.target.closest('.bankrow');
  if (!r || !r.dataset.id) return;
  const id = r.dataset.id, x = e.clientX, y = e.clientY;
  cancelBankPress();
  bankPressAt = { x, y };
  bankPressTimer = setTimeout(() => {
    bankPressTimer = null;
    const sc = S && S.scenes.find((s) => s.id === id);
    if (!sc) return;
    suppressBankClick = true;
    popOpenedAt = Date.now();
    openBindPop(sc.name, x, y, sc.id);
  }, 600);
});
$('#bankList').addEventListener('pointermove', (e) => {
  if (bankPressAt && Math.abs(e.clientX - bankPressAt.x) + Math.abs(e.clientY - bankPressAt.y) > 8) cancelBankPress();
});
$('#bankList').addEventListener('pointerup', cancelBankPress);
$('#bankList').addEventListener('pointercancel', cancelBankPress);
$('#bankList').addEventListener('scroll', cancelBankPress);

// The Touch page's big tiles get the same context menu — right-click or the same 600ms
// long-press. The tiles carry their own click listeners (rebuilt with the grid), so the
// lift after a long-press is swallowed by a capture-phase guard on the grid instead of
// a flag inside a delegated handler. The guard self-expires: if the lift-click lands on
// the popover rather than the grid, nothing is left armed to eat the next tap.
let touchSuppressUntil = 0;
$('#touchGrid').addEventListener('click', (e) => {
  if (Date.now() < touchSuppressUntil) {
    touchSuppressUntil = 0;
    e.preventDefault(); e.stopPropagation();
  }
}, true);
let touchPressTimer = null;
let touchPressAt = null;
const cancelTouchPress = () => { clearTimeout(touchPressTimer); touchPressTimer = null; touchPressAt = null; };
$('#touchGrid').addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || e.button !== 0) return;
  const b = e.target.closest('.tbtn');
  if (!b || !b.dataset.id) return;
  const id = b.dataset.id, x = e.clientX, y = e.clientY;
  cancelTouchPress();
  touchPressAt = { x, y };
  touchPressTimer = setTimeout(() => {
    touchPressTimer = null;
    const sc = S && S.scenes.find((s) => s.id === id);
    if (!sc) return;
    touchSuppressUntil = Date.now() + 700;
    popOpenedAt = Date.now();
    openBindPop(sc.name, x, y, sc.id);
  }, 600);
});
$('#touchGrid').addEventListener('pointermove', (e) => {
  if (touchPressAt && Math.abs(e.clientX - touchPressAt.x) + Math.abs(e.clientY - touchPressAt.y) > 8) cancelTouchPress();
});
$('#touchGrid').addEventListener('pointerup', cancelTouchPress);
$('#touchGrid').addEventListener('pointercancel', cancelTouchPress);
$('#touchGrid').addEventListener('scroll', cancelTouchPress);

/* =============== FX =============== */

// The mode list comes from the server (`fxModes`), generated by the same file that does
// the maths — so an effect added to fx.js turns up here without anyone having to remember
// this page exists. "none" is the off pad; the rest are named after themselves.
const fxLabel = (m) => (m === 'none' ? 'Off' : m[0].toUpperCase() + m.slice(1));
const fxRunning = () => !!(S && S.fx && S.fx.enabled && S.fx.mode && S.fx.mode !== 'none');
// Per-fixture effects: a light can carry its own fx.mode (POST api/fx {ids}, or a scene
// that saved one), and it runs whatever the rig-wide mode is. So "is anything moving?" has
// to count those lights too, or the pill hides a rig that is still strobing.
const fxOwners = () => (S ? S.fixtures.filter((f) => f.fx) : []);
const fxAnyRunning = () => fxRunning() || fxOwners().some((f) => f.fx.mode !== 'none');

// One line of plain English for what the engine is doing, used in the FX panel and, in
// short form, in the pill at the top of every page.
function fxSummary() {
  const own = fxOwners().length;
  const ownNote = own ? ` · ${own} light${own === 1 ? '' : 's'} on their own` : '';
  if (!fxRunning()) return own ? `Rig off${ownNote}` : 'Off';
  return `${fxLabel(S.fx.mode)} · ${S.fx.bpm} BPM · ${Math.round(S.fx.depth / 255 * 100)}% depth${ownNote}`;
}

// A pad is for the whole rig: {all: true} hands every light with its own effect back to
// the rig, so the Off pad stops those lights too. The lit pad is only "the same" — and so
// its own off switch — when no light is running something else.
function postRigFx(mode) {
  const same = fxRunning() && S.fx.mode === mode && !fxOwners().length;
  return post('api/fx', { mode: same ? 'none' : mode, all: true }).then(pullState);
}

// The FX pads act on the SELECTION when only part of the rig is selected, and on the whole
// rig when all of it — or none — is (ported from the studio desk). fxPadPress, fxBackToRig
// and fxLitModes are plain functions so another page (the Stage page) can reuse them.
const fxSubset = () => (S && sel.size > 0 && sel.size < S.fixtures.length ? [...sel] : null);
// What a fixture is actually running: its own mode, else the rig-wide one.
const fxModeOf = (f) => (f.fx ? f.fx.mode : (fxRunning() ? S.fx.mode : 'none'));
const fxNames = (list) => (list.length <= 3 ? list.map((f) => f.name).join(', ') : `${list.length} lights`);

// A pad pressed with part of the rig selected: just those lights. Pressing the mode they
// all already run turns them off (held still) — the same escape hatch as the rig pads.
function fxPadSelected(mode, ids) {
  const mine = S.fixtures.filter((f) => ids.includes(f.id));
  const next = mine.every((f) => fxModeOf(f) === mode) ? 'none' : mode;
  // Optimistic, as the server will have it: the post marks the page busy, and a busy poll
  // keeps the page's own fixtures — so without this the pad and "Back to rig" lit up only
  // on the poll after next, ~1.5 s after the press.
  for (const f of mine) f.fx = { mode: next };
  post('api/fx', { mode: next, ids }).then((r) => {
    if (r && r.error) say(r.error, true);
    else say(next === 'none' ? `FX off on ${fxNames(mine)} — the rest keep going` : `${fxLabel(next)} on ${fxNames(mine)} only`);
    pullState();
  });
}

// An FX pad pressed on Control or on the Stage page (stagepage.js): one rule for both.
// Pressing the pad that is already lit turns the engine off, so a mode pad is its own
// escape hatch — you never have to find the Off pad to stop what you started.
function fxPadPress(mode) {
  const ids = fxSubset();
  if (ids) return fxPadSelected(mode, ids);
  const same = fxRunning() && S.fx.mode === mode && !fxOwners().length;
  const hadOwn = fxOwners().length;
  for (const f of S.fixtures) delete f.fx;   // {all:true} clears them on the server too
  return post('api/fx', same ? { mode: 'none', all: true } : { mode, all: true }).then(() => {
    if (hadOwn) say(`${same ? 'FX off' : fxLabel(mode)} on the whole rig`);
    pullState();
  });
}

// "Back to rig": these lights drop their own effect and follow the rig-wide one again.
function fxBackToRig(own) {
  for (const f of own) delete f.fx;   // optimistic — see fxPadSelected
  return post('api/fx', { mode: 'rig', ids: own.map((f) => f.id) }).then(() => {
    say(`${fxNames(own)} follow the rig again`); pullState();
  });
}

// The pads that should be lit: what the selected lights run when part of the rig is
// selected, else the rig-wide mode.
function fxLitModes() {
  const ids = fxSubset();
  return ids ? new Set(S.fixtures.filter((f) => sel.has(f.id)).map(fxModeOf)) : new Set([fxRunning() ? S.fx.mode : 'none']);
}

function buildFx() {
  const modes = (S && S.fxModes) || ['none'];
  const pads = $('#fxPads');
  const sig = modes.join(',');
  if (pads.dataset.sig !== sig) {
    pads.dataset.sig = sig;
    pads.innerHTML = modes.map((m) =>
      `<button class="fxpad${m === 'none' ? ' off' : ''}" data-fx="${m}">${fxLabel(m)}</button>`).join('');
    $$('.fxpad', pads).forEach((b) => b.addEventListener('click', () => fxPadPress(b.dataset.fx)));
  }
  // Who the pads act on, in words — without it "why did everything change" has no answer.
  const tgt = $('#fxTarget');
  const ids = fxSubset();
  const mine = ids ? S.fixtures.filter((f) => sel.has(f.id)) : [];
  const ownSel = mine.filter((f) => f.fx);
  const tSig = (ids ? ids.join(',') : 'rig') + '#' + ownSel.map((f) => f.id + f.fx.mode).join(',') + '#' + fxOwners().length;
  if (tgt.dataset.sig !== tSig) {
    tgt.dataset.sig = tSig;
    tgt.innerHTML = ids
      ? `<span class="muted">Pads act on</span> <b>${esc(fxNames(mine))}</b> <span class="muted">only</span>` +
        (ownSel.length ? ` <button class="sq" id="fxToRig" title="Drop their own effect and follow the rig's again">Back to rig</button>` : '')
      : `<span class="muted">Pads act on the whole rig${fxOwners().length ? ' — lights with their own effect rejoin it' : ''}. Select lights to give them their own.</span>`;
    const back = $('#fxToRig', tgt);
    if (back) back.addEventListener('click', () => fxBackToRig(ownSel));
  }
  // Follow: what drives the effect across the rig — the patch order, or the stage
  // arrangement (left-right, top-bottom, out from the middle). Built from the server's
  // list the same way the pads are.
  const spat = $('#fxSpatial');
  const spatial = (S && S.fxSpatial) || ['patch'];
  const SPATIAL_LABEL = { patch: 'Patch order', 'x': 'Left → right', 'x-': 'Right → left', 'y': 'Top → bottom', 'y-': 'Bottom → top', radial: 'From centre', 'radial-': 'To centre' };
  if (spat.dataset.sig !== spatial.join(',')) {
    spat.dataset.sig = spatial.join(',');
    spat.innerHTML = '<span class="muted">Follow</span>' + spatial.map((m) =>
      `<button class="sq fxspat" data-spat="${m}">${SPATIAL_LABEL[m] || m}</button>`).join('');
    $$('.fxspat', spat).forEach((b) => b.addEventListener('click', () =>
      post('api/fx', { spatial: b.dataset.spat }).then(pullState)));
  }
  $$('.fxspat', spat).forEach((b) => b.classList.toggle('is-active', b.dataset.spat === (S.fx.spatial || 'patch')));
  // FX skips: whole profiles the engine leaves alone — lasers keep lasing while the
  // washes chase. Chips are membership of fx.exclude; lit red = skipped.
  const exBox = $('#fxExclude');
  const exProfiles = [...new Set(S.fixtures.map((f) => f.profile))];
  const exclude = (S.fx && S.fx.exclude) || [];
  const exSig = exProfiles.join(',') + '#' + exclude.join(',');
  if (exBox.dataset.sig !== exSig) {
    exBox.dataset.sig = exSig;
    exBox.innerHTML = exProfiles.length
      ? '<span class="muted">FX skips:</span>' + exProfiles.map((p) =>
        `<button class="sq exchip skip${exclude.includes(p) ? ' is-active' : ''}" data-p="${esc(p)}"
          title="Skip every ${esc(p)} fixture when an effect runs">${esc(p)}</button>`).join('')
      : '';
    $$('.exchip', exBox).forEach((b) => b.addEventListener('click', () => {
      const ex = new Set((S.fx && S.fx.exclude) || []);
      ex.has(b.dataset.p) ? ex.delete(b.dataset.p) : ex.add(b.dataset.p);
      post('api/fx', { exclude: [...ex] }).then(pullState);
    }));
  }
  const liveSet = fxLitModes();
  $$('.fxpad', pads).forEach((b) => b.classList.toggle('is-active', liveSet.has(b.dataset.fx)));
  $('#fxState').textContent = fxSummary();
  $('#fxState').classList.toggle('running', fxAnyRunning());
  if (document.activeElement !== $('#fxDepth')) $('#fxDepth').value = S.fx.depth;
  $('#fxDepthOut').textContent = Math.round(S.fx.depth / 255 * 100) + '%';
  // Depth 0 is a working effect that cannot be seen. Say so rather than letting the pads
  // look lit while the rig sits perfectly still.
  $('#fxDepthOut').classList.toggle('bad', fxRunning() && S.fx.depth === 0);
}

/* =============== LFOs =============== */

// This panel drives the NEW engine api: any change POSTs /api/lfos with the ENTIRE list
// (full replace, max 16). Until the server ships it, state.lfos is undefined and the
// panel says so instead of throwing — same rule as every panel that can outrun its backend.

const LFO_WAVES = ['sine', 'tri', 'saw', 'square', 'random'];
const LFO_BEATS = [0.25, 0.5, 1, 2, 4, 8, 16, 32];

function rigProfiles() { return [...new Set(S.fixtures.map((f) => f.profile))]; }

// Channels an LFO can ride: what the patched profiles actually have, dimmer always
// offered first — the same rule selectedRoles() uses for the attribute editor.
function lfoChannels() {
  const out = ['dimmer'];
  for (const p of rigProfiles()) {
    for (const r of ((S.profiles[p] || {}).channels || [])) if (!out.includes(r)) out.push(r);
  }
  return out;
}

let lfoTimer = null;
function postLfos(immediate) {
  clearTimeout(lfoTimer);
  const send = () => { lfoTimer = null; post('api/lfos', { lfos: S.lfos || [] }); };
  // Sliders stream through the 150ms debounce; buttons and selects go at once. No
  // pullState chained here — the 1.5s poll confirms, and an immediate re-read would
  // race the very slider drag being debounced.
  if (immediate) send(); else lfoTimer = setTimeout(send, 150);
}

function buildLfos() {
  const box = $('#lfoList');
  const lfos = Array.isArray(S.lfos) ? S.lfos : null;
  $('#lfoAdd').disabled = !lfos || lfos.length >= 16;
  $('#lfoAllOff').disabled = !lfos || !lfos.some((l) => l.enabled);
  $('#lfoState').textContent = !lfos ? 'not on this server yet'
    : lfos.length ? `${lfos.filter((l) => l.enabled).length} on · ${lfos.length}/16` : '';
  if (!lfos) {
    if (box.dataset.sig !== 'off') {
      box.dataset.sig = 'off';
      box.innerHTML = '<p class="fxhint muted">The desk is not publishing LFOs yet — restart the server on the new engine and this panel wakes up.</p>';
    }
    return;
  }
  const profiles = rigProfiles();
  // Structure in the sig, values out of it: a wave or target change rebuilds, but a
  // depth/spread drag only re-syncs — a rebuild under a finger kills the drag.
  const sig = lfos.map((l) => [l.id, l.enabled, l.wave, l.channel, l.beats, l.bipolar,
    ((l.targets || {}).profiles || []).join(',')].join('~')).join('|') + '#' + profiles.join(',');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    const chans = lfoChannels();
    box.innerHTML = lfos.map((l, i) => {
      const tp = (l.targets || {}).profiles || [];
      const beats = LFO_BEATS.includes(l.beats) ? LFO_BEATS : [...LFO_BEATS, l.beats].sort((a, b) => a - b);
      const chanList = chans.includes(l.channel) ? chans : [...chans, l.channel];
      return `<div class="lforow${l.enabled ? '' : ' idle'}" data-i="${i}">
        <div class="lfo-top">
          <button class="sq lfo-en${l.enabled ? ' on' : ''}" title="Toggle this LFO">${l.enabled ? 'On' : 'Off'}</button>
          <input class="lfo-name" type="text" maxlength="24" value="${esc(l.name || '')}" title="Name">
          <button class="sq danger lfo-del" title="Delete this LFO">✕</button>
        </div>
        <div class="lfo-row2">
          <select class="lfo-wave" title="Waveform">${LFO_WAVES.map((w) =>
            `<option value="${w}"${w === l.wave ? ' selected' : ''}>${w}</option>`).join('')}</select>
          <select class="lfo-chan" title="Channel it rides">${chanList.map((c) =>
            `<option value="${esc(c)}"${c === l.channel ? ' selected' : ''}>${ROLE_LABEL[c] || c}</option>`).join('')}</select>
          <select class="lfo-beats" title="Cycle length, in beats of the BPM at the top">${beats.map((b) =>
            `<option value="${b}"${b === l.beats ? ' selected' : ''}>${b}b</option>`).join('')}</select>
        </div>
        <label class="lfoslider"><span>Depth</span><input class="lfo-depth" type="range" min="0" max="255" value="${l.depth ?? 128}"><output>${Math.round((l.depth ?? 128) / 255 * 100)}%</output></label>
        <label class="lfoslider"><span>Spread</span><input class="lfo-spread" type="range" min="0" max="1" step="0.01" value="${l.spread ?? 0.5}"><output>${Math.round((l.spread ?? 0.5) * 100)}%</output></label>
        <label class="lfo-bi" title="Bipolar swings both sides of the current value — pan/tilt sway. Unipolar only lifts from it — dimmer waves."><input type="checkbox" class="lfo-bipolar"${l.bipolar ? ' checked' : ''}> bipolar</label>
        <div class="lfo-targets">${profiles.map((p) =>
          `<button class="sq exchip lfo-prof${tp.includes(p) ? ' is-active' : ''}" data-p="${esc(p)}" title="Toggle whether this LFO drives ${esc(p)} fixtures">${esc(p)}</button>`).join('')
          || '<span class="muted">nothing patched yet</span>'}</div>
      </div>`;
    }).join('') || '<p class="fxhint muted">No LFOs — press + Add LFO below.</p>';

    $$('.lforow', box).forEach((row) => {
      $$('.lfoslider', row).forEach((h) => { scrubRange(h, h.querySelector('input')); dblEditRange(h.querySelector('output'), h.querySelector('input')); });
      // Resolve the LFO at EVENT time, not build time: the poll swaps S.lfos for fresh
      // objects without a rebuild when nothing changed, and a listener holding the old
      // array would mutate a copy the next POST never sends. The index stays valid
      // because any change of order or length changes the sig and rebuilds these rows.
      const at = () => (Array.isArray(S.lfos) ? S.lfos[+row.dataset.i] : null);
      row.querySelector('.lfo-en').addEventListener('click', () => {
        const l = at(); if (!l) return;
        l.enabled = !l.enabled; postLfos(true); buildLfos();
      });
      row.querySelector('.lfo-del').addEventListener('click', () => {
        if (!Array.isArray(S.lfos)) return;
        S.lfos.splice(+row.dataset.i, 1); postLfos(true); buildLfos();
      });
      row.querySelector('.lfo-name').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.name = e.target.value.trim().slice(0, 24) || l.name;
        e.target.value = l.name;
        postLfos(true);
      });
      row.querySelector('.lfo-wave').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.wave = e.target.value; postLfos(true); buildLfos();
      });
      row.querySelector('.lfo-chan').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.channel = e.target.value; postLfos(true); buildLfos();
      });
      row.querySelector('.lfo-beats').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.beats = clamp(parseFloat(e.target.value) || 4, 0.25, 64);
        postLfos(true); buildLfos();
      });
      row.querySelector('.lfo-bipolar').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.bipolar = e.target.checked; postLfos(true); buildLfos();
      });
      const depth = row.querySelector('.lfo-depth');
      depth.addEventListener('input', () => {
        const l = at(); if (!l) return;
        l.depth = +depth.value;
        depth.closest('.lfoslider').querySelector('output').textContent = Math.round(l.depth / 255 * 100) + '%';
        postLfos();
      });
      const spread = row.querySelector('.lfo-spread');
      spread.addEventListener('input', () => {
        const l = at(); if (!l) return;
        l.spread = +spread.value;
        spread.closest('.lfoslider').querySelector('output').textContent = Math.round(l.spread * 100) + '%';
        postLfos();
      });
      $$('.lfo-prof', row).forEach((b) => b.addEventListener('click', () => {
        const l = at(); if (!l) return;
        l.targets = l.targets || { profiles: [], ids: [] };
        const tp = new Set(l.targets.profiles || []);
        tp.has(b.dataset.p) ? tp.delete(b.dataset.p) : tp.add(b.dataset.p);
        l.targets.profiles = [...tp];
        postLfos(true); buildLfos();
      }));
    });
  } else {
    // Sync values from the poll without rebuilding — never under a hand mid-drag.
    $$('.lforow', box).forEach((row) => {
      const l = lfos[+row.dataset.i];
      if (!l) return;
      const depth = row.querySelector('.lfo-depth'), spread = row.querySelector('.lfo-spread'), name = row.querySelector('.lfo-name');
      if (document.activeElement !== depth && +depth.value !== l.depth) {
        depth.value = l.depth;
        depth.closest('.lfoslider').querySelector('output').textContent = Math.round(l.depth / 255 * 100) + '%';
      }
      if (document.activeElement !== spread && Math.abs(+spread.value - l.spread) > 0.005) {
        spread.value = l.spread;
        spread.closest('.lfoslider').querySelector('output').textContent = Math.round(l.spread * 100) + '%';
      }
      if (document.activeElement !== name && name.value !== (l.name || '')) name.value = l.name || '';
    });
  }
}

$('#lfoAdd').addEventListener('click', () => {
  if (!S || !Array.isArray(S.lfos) || S.lfos.length >= 16) return;
  // The defaults are a look that reads immediately: a slow dimmer wave across the whole
  // rig, half depth, offset half a cycle across the fixtures. Beams wanting pan/tilt
  // sway switch the channel and tick bipolar.
  S.lfos.push({
    id: 'lfo-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: 'LFO ' + (S.lfos.length + 1),
    enabled: true, wave: 'sine', channel: 'dimmer', beats: 4,
    depth: 128, spread: 0.5, bipolar: false,
    targets: { profiles: rigProfiles(), ids: [] },
  });
  postLfos(true);
  buildLfos();
});

// The kill switch: every LFO off in one press, one full-list POST — the per-row toggles
// stay for surgery, this is for "the rig is swaying and the song is over". Shared by
// the rail header button and the Touch strip's Master tab.
function allLfosOff() {
  if (!S || !Array.isArray(S.lfos)) return;
  let n = 0;
  for (const l of S.lfos) if (l.enabled) { l.enabled = false; n++; }
  if (!n) return;
  postLfos(true);
  buildLfos();
  say(`all LFOs off — ${n} stopped`);
}
$('#lfoAllOff').addEventListener('click', (e) => {
  e.stopPropagation();   // the rail header folds on click; the kill button must not fold it
  allLfosOff();
});

/* =============== audio-reactive =============== */

// The microphone lives in THIS browser: getUserMedia + an AnalyserNode, levels computed
// ~20×/s and streamed to the desk as POST /api/audio. The meters are painted straight
// from the analyser — the state poll is far too slow to draw music.

const mic = {
  stream: null, ctx: null, analyser: null, timer: null, freq: null,
  lowHist: [], lastBeat: 0, beatGaps: [], bpm: 120, beatFlash: 0,
};

// Fire-and-forget: no await, and deliberately NOT post() — post() stamps touchedAt, and
// at 20Hz the state poll would consider the UI permanently busy and stop applying the
// server's answers to anything.
function firePost(url, body) {
  try {
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  } catch (e) { /* a dropped level packet costs nothing */ }
}

async function startMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    say('this browser will not open a mic here — the mic needs localhost or HTTPS, so a phone on http://LAN-IP is refused', true);
    return;
  }
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    const insecure = location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname);
    say(insecure
      ? 'mic refused — browsers only allow it on localhost or HTTPS, not on http://' + location.hostname + '. Enable it on the machine running the desk instead.'
      : 'mic refused — allow microphone access for this page in the browser and press the button again', true);
    return;
  }
  mic.ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (mic.ctx.state === 'suspended') mic.ctx.resume();
  mic.analyser = mic.ctx.createAnalyser();
  mic.analyser.fftSize = 1024;
  mic.analyser.smoothingTimeConstant = 0.5;
  mic.ctx.createMediaStreamSource(mic.stream).connect(mic.analyser);
  mic.freq = new Uint8Array(mic.analyser.frequencyBinCount);
  mic.timer = setInterval(micTick, 50);              // ~20Hz, matching the POST rate
  $('#micBtn').textContent = 'Mic off';
  $('#micBtn').classList.add('accent');
}

function stopMic() {
  clearInterval(mic.timer); mic.timer = null;
  if (mic.stream) mic.stream.getTracks().forEach((t) => t.stop());
  if (mic.ctx) { try { mic.ctx.close(); } catch (e) { /* already closed */ } }
  mic.stream = null; mic.ctx = null; mic.analyser = null;
  mic.lowHist = []; mic.beatGaps = []; mic.lastBeat = 0; mic.beatFlash = 0;
  $('#micBtn').textContent = 'Enable mic';
  $('#micBtn').classList.remove('accent');
  $('#beatBpm').textContent = '';
  paintAudioMeters(0, 0, 0, 0);
}

function micTick() {
  if (!mic.analyser) return;
  mic.analyser.getByteFrequencyData(mic.freq);
  const hz = mic.ctx.sampleRate / 2 / mic.freq.length;   // Hz per bin
  let sum = 0, low = 0, mid = 0, high = 0, nl = 0, nm = 0, nh = 0;
  for (let i = 0; i < mic.freq.length; i++) {
    const v = mic.freq[i] / 255, f = (i + 0.5) * hz;
    sum += v;
    if (f < 150) { low += v; nl++; }
    else if (f <= 2000) { mid += v; nm++; }
    else { high += v; nh++; }
  }
  const level = sum / mic.freq.length;
  low = nl ? low / nl : 0; mid = nm ? mid / nm : 0; high = nh ? high / nh : 0;

  // Beat: low-band energy clear of its own rolling average (~2s of history), with a
  // 240ms refractory so one kick cannot count twice.
  mic.lowHist.push(low);
  if (mic.lowHist.length > 40) mic.lowHist.shift();
  const avg = mic.lowHist.reduce((s, v) => s + v, 0) / mic.lowHist.length;
  const now = Date.now();
  let beat = false;
  if (low > avg * 1.35 && low > 0.05 && now - mic.lastBeat > 240) {
    beat = true;
    const gap = now - mic.lastBeat;
    if (mic.lastBeat && gap < 2000) {                  // a gap after silence is not a tempo
      mic.beatGaps.push(gap);
      if (mic.beatGaps.length > 8) mic.beatGaps.shift();
      const sorted = [...mic.beatGaps].sort((a, b) => a - b);
      mic.bpm = clamp(Math.round(60000 / sorted[Math.floor(sorted.length / 2)]), 60, 200);
    }
    mic.lastBeat = now;
    mic.beatFlash = now;
  }
  firePost('api/audio', { level, low, mid, high, beat, bpm: mic.bpm });
  paintAudioMeters(level, low, mid, high);
}

function paintAudioMeters(level, low, mid, high) {
  const set = (id, v) => {
    const el = $('#' + id + ' i');
    if (el) el.style.width = Math.round(clamp(v, 0, 1) * 100) + '%';
  };
  set('amLevel', level); set('amLow', low); set('amMid', mid); set('amHigh', high);
  set('tAmLevel', level);   // the Touch strip's meter follows the same analyser tick
  const dot = $('#beatDot');
  if (dot) dot.classList.toggle('hit', Date.now() - mic.beatFlash < 140);
  const tdot = $('#tBeatDot');
  if (tdot) tdot.classList.toggle('hit', Date.now() - mic.beatFlash < 140);
  if (mic.timer && mic.beatGaps.length) $('#beatBpm').textContent = '~' + mic.bpm + ' BPM heard';
}

// The mapping half talks to the server: how the levels drive the rig.
let audCfgTimer = null;
function postAudioCfg(patch, debounce) {
  const cur = S.audioCfg || { enabled: false, mode: 'level', amount: 255, release: 300 };
  // useBeats defaults TRUE when the field is missing (the backend may predate it) —
  // `!== false` keeps that default while still carrying an explicit false forward, so a
  // patch to any other field never silently flips the beat source back on.
  S.audioCfg = {
    enabled: cur.enabled, mode: cur.mode, amount: cur.amount, release: cur.release,
    useBeats: cur.useBeats !== false, ...patch,
  };
  clearTimeout(audCfgTimer);
  const send = () => { audCfgTimer = null; post('api/audiocfg', S.audioCfg); };
  if (debounce) audCfgTimer = setTimeout(send, 150); else send();
}

function buildAudio() {
  const cfg = S.audioCfg;
  // No config in the state yet: the panel renders disabled instead of throwing. The mic
  // button stays live — capture is purely client-side and harmless to start early.
  ['audEnable', 'audMode', 'audAmount', 'audRelease', 'audUseBeats'].forEach((id) => { $('#' + id).disabled = !cfg; });
  if (cfg) {
    if (document.activeElement !== $('#audEnable')) $('#audEnable').checked = !!cfg.enabled;
    if (document.activeElement !== $('#audMode')) $('#audMode').value = cfg.mode || 'level';
    if (document.activeElement !== $('#audAmount')) $('#audAmount').value = cfg.amount ?? 255;
    if (document.activeElement !== $('#audRelease')) $('#audRelease').value = cfg.release ?? 300;
    // Missing on an older backend = ON, the engine's default — the checkbox must not
    // claim OFF for a server that has never heard of the field.
    if (document.activeElement !== $('#audUseBeats')) $('#audUseBeats').checked = cfg.useBeats !== false;
  }
  const useBeats = !cfg || cfg.useBeats !== false;
  $('#audUseBeatsHint').textContent = useBeats
    ? 'ON — beat-pump follows beats the mic hears'
    : 'OFF — beat-pump runs on the steady BPM clock';
  $('#audAmountOut').textContent = Math.round(+$('#audAmount').value / 255 * 100) + '%';
  $('#audReleaseOut').textContent = $('#audRelease').value + 'ms';
  // "Reacting" with nothing arriving is a rig that sits still for no visible reason —
  // the exact silent-failure shape this app keeps having to name out loud.
  const fresh = !!(S.audio && S.audio.fresh);
  $('#audioNoSig').hidden = !(cfg && cfg.enabled && !fresh);
  $('#audioState').textContent = !cfg ? 'not on this server yet'
    : cfg.enabled ? (fresh ? 'reacting' : 'no signal')
    : mic.timer ? 'mic live, not reacting' : 'off';
  $('#audioState').classList.toggle('running', !!(cfg && cfg.enabled && fresh));
}

$('#micBtn').addEventListener('click', () => { mic.timer ? stopMic() : startMic(); });
$('#audEnable').addEventListener('change', (e) => { if (S) postAudioCfg({ enabled: e.target.checked }); });
$('#audUseBeats').addEventListener('change', (e) => { if (S) postAudioCfg({ useBeats: e.target.checked }); });
$('#audMode').addEventListener('change', (e) => { if (S) postAudioCfg({ mode: e.target.value }); });
$('#audAmount').addEventListener('input', (e) => {
  $('#audAmountOut').textContent = Math.round(+e.target.value / 255 * 100) + '%';
  if (S) postAudioCfg({ amount: +e.target.value }, true);
});
$('#audRelease').addEventListener('input', (e) => {
  $('#audReleaseOut').textContent = e.target.value + 'ms';
  if (S) postAudioCfg({ release: +e.target.value }, true);
});

// Set when a mode/targets control is changed, cleared by Apply: the form then stops following.
let outDirty = false;
let outLastPress = null, outLastOn = null;   // go-live arm (panicKeys.js)
const goArm = window.deskPanicKeys.createArm(
  { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h) },
  () => buildOutput());
let driverPending = null;   // a driver chosen on the radios, not yet switched to
let driverLastLive = null;  // the live driver seen by the previous poll
function buildOutput() {
  const n = S.status.nodes.length;
  const serial = S.output.driver === 'enttec';
  const ser = S.status.serial;
  // Unicast with no valid target falls back to broadcast on the wire (targetsFor() in
  // server.js), so saying plain "unicast" here would describe a mode the packets are not
  // actually using — a typo'd address quietly turned the desk into a broadcaster while
  // both status lines kept claiming unicast.
  const unicastEmpty = S.output.mode === 'unicast' && !S.output.targets.length;
  const on = !!S.output.enabled;
  if (on !== outLastOn) goArm.cancel();   // output switched on or off (here or elsewhere) ends the arm
  outLastOn = on;
  // The switch says which state it is IN, not which state pressing it would reach: an
  // operator glancing at this in the dark is asking "is the rig live?", not "what will
  // this button do?". The line beside it says the consequence in words.
  const btn = $('#outEnable');
  // While the go-live arm is live the poll leaves the prompt alone (it erased it every 1.5 s).
  if (!window.deskPanicKeys.keepArmPrompt(goArm.state.armed)) {
  btn.textContent = on ? 'Output is ON' : 'Output is OFF';
  btn.classList.toggle('on', on);
  $('#outEnableWhat').textContent = on
    ? 'frames are leaving this machine'
    : 'nothing leaves this machine — the desk runs, the rig stays dark';
  }
  $('#outSummary').textContent = (on ? '' : 'OFF · ') + (serial
    ? `${S.output.serialPort}${ser && ser.connected ? '' : ' — not open'}`
    : unicastEmpty ? 'unicast with no target — sending broadcast'
    : `${S.output.mode}${S.output.mode === 'unicast' ? ' → ' + S.output.targets.join(', ') : ''} · ${n} node${n === 1 ? '' : 's'}`);
  // Which pane is showing must ALWAYS follow the server, guard or no guard. This used to
  // sit below the focus check, and because clicking a driver radio leaves that radio
  // focused, every later poll bailed out before the swap: the show moved onto the serial
  // port and the panel carried on showing Broadcast/Unicast until you clicked elsewhere.
  // The most consequential switch in the app read as broken at the moment of use.
  // A pending (not yet applied) choice keeps its radio; the poll must not snap it back.
  driverPending = window.deskPanicKeys.driverPoll(driverPending, driverLastLive, S.output.driver || 'artnet');
  driverLastLive = S.output.driver || 'artnet';
  if (!driverPending) $$('input[name=driver]').forEach((r) => { r.checked = r.value === (S.output.driver || 'artnet'); });
  paintDriverSwitch();
  $('#artnetOut').hidden = serial;
  $('#serialOut').hidden = !serial;
  buildSerial();
  // The form follows the live output on every poll, except the one control being edited
  // right now: a poll must not overwrite an address mid-type, and a form that keeps what
  // it loaded is how a stale value ends up posted over the live one (2026-10-30).
  const editing = document.activeElement;
  const typing = editing && editing.matches && editing.matches('input[type=text], input[type=number]')
    && editing.closest('.outbox');
  // While any control of the form is being edited, none follows the live state; edited
  // values stay until Apply. (outputFormEditing, outputPatch.js)
  if (!window.deskOutputPatch.outputFormEditing(editing, outDirty)) {
    $$('input[name=mode]').forEach((r) => { r.checked = r.value === S.output.mode; });
    $('#targets').value = S.output.targets.join(', ');
    // The way back from "broadcast keeps off the laser network": only meaningful for Art-Net broadcast.
    $('#broadcastAllRow').hidden = !(S.output.driver === 'artnet' && S.output.mode === 'broadcast');
    $('#broadcastAll').checked = !!S.output.broadcastAll;
    $('#strobeLimit').checked = !!S.output.strobeLimit;
    $('#refreshHz').value = S.output.refreshHz || 40;
  }
  if (typing) return;
  const nodes = S.status.nodes;
  const sending = new Set(S.output.mode === 'unicast' ? S.output.targets : []);
  // Rebuilt only when something about the list changed. Every poll used to replace the
  // rows, so a "Send here" pressed across a poll boundary landed on a button that no
  // longer existed. The age text is quantised to what is shown, not the millisecond.
  const ageText = (n) => n.ageMs == null ? 'never' : n.ageMs < 1500 ? 'now' : n.ageMs < 60000 ? Math.round(n.ageMs / 1000) : 'm' + Math.round(n.ageMs / 60000);
  const nodeSig = nodes.map((n) => [n.ip, n.name, n.shortName, n.manual, sending.has(n.ip), n.ageMs != null && n.ageMs > 20000, ageText(n)].join('|')).join(';');
  const ifaceSig = S.status.interfaces.map((i) => i.iface + i.address + i.netmask).join() + S.status.broadcast.join() + (S.status.broadcastExcluded || []).map((e) => e.broadcast).join();
  if ($('#ifaces').dataset.sig !== ifaceSig) {
    $('#ifaces').dataset.sig = ifaceSig;
    $('#ifaces').innerHTML = S.status.interfaces.map((i) => `${i.iface} — ${i.address}/${i.netmask}`).join('<br>')
      + '<br>broadcast: ' + S.status.broadcast.join(', ')
      + (S.status.broadcastExcluded || []).map((e) => `<br>not sent to ${esc(e.broadcast)} (${esc(e.iface)}) — ${esc(e.reason)}`).join('');
  }
  $('#err').textContent = S.status.lastError
    ? (S.output.driver === 'enttec' ? '' : 'socket: ') + S.status.lastError
    : '';
  buildPhone();
  if ($('#nodes').dataset.sig === nodeSig) return;
  $('#nodes').dataset.sig = nodeSig;
  $('#nodes').innerHTML = nodes.length
    ? nodes.map((n) => {
      // A node that answered an hour ago and has since been unplugged is worse than an
      // empty list, so say how long ago it last spoke. A hand-added device has nothing to
      // be stale about until it answers: it is in the list because the address was typed,
      // and "no reply yet" is a normal resting state for gear that never speaks at all.
      const age = n.ageMs || 0;
      const heard = n.ageMs != null;
      const stale = heard && age > 20000;
      const ago = age < 1500 ? 'just now' : age < 60000 ? Math.round(age / 1000) + 's ago' : Math.round(age / 60000) + 'm ago';
      const when = !heard ? 'added by hand — no reply yet' : stale ? 'last seen ' + ago : ago;
      const live = sending.has(n.ip);
      return `<div class="node${stale ? ' stale' : ''}"><span class="ip">${n.ip}</span>
        <span>${n.name || n.shortName || '—'}</span>
        <span class="muted">${live ? 'sending · ' : ''}${when}</span>
        <button class="sq use" data-ip="${n.ip}">${live ? 'Sending' : 'Send here'}</button>
        ${n.manual ? `<button class="sq drop" data-ip="${n.ip}" title="remove this device">✕</button>` : ''}</div>`;
    }).join('')
    : `<div class="node muted">No device yet. Nothing has answered an ArtPoll — many nodes never
       reply, and Art-Net gear often ships on a 2.x.x.x address the broadcast cannot reach.
       Type the address printed on the device above and press Add: the show goes straight to it,
       no discovery needed.</div>`;
  // $$ (querySelectorAll), NOT $ — $ returns one element/null, and .forEach on that threw
  // a TypeError that killed every panel built after buildOutput in renderAll's chain.
  $$('#nodes .use').forEach((b) => b.addEventListener('click', () =>
    post('api/output', { mode: 'unicast', targets: [b.dataset.ip] }).then(pullState)));
  $$('#nodes .drop').forEach((b) => b.addEventListener('click', () =>
    post('api/nodes/remove', { address: b.dataset.ip }).then(pullState)));
}

// The desk's address for a phone, computed live from the server's interface list — a
// hotspot deals the laptop a fresh IP, so a printed URL goes stale the moment the network
// changes. The QR is the point: nobody types an IP on a phone in the dark. It is a fixed
// version-3 code that self-checks its geometry and refuses to render rather than show a
// square no camera reads; past its 42-byte capacity the URL simply shows as text.
function buildPhone() {
  const box = $('#phoneList');
  const port = location.port || 80;
  // Wherever this desk is mounted — '/' alone, '/light/' inside di.iiii. A page opened
  // for a space hands the phone the desk's root: it follows whatever show is loaded,
  // which is that space's, and its address still fits the QR (show.js).
  const base = window.deskShow ? window.deskShow.rootPath(location.pathname) : location.pathname.replace(/[^/]*$/, '');
  // The host's own word on its bind. A `di up` without --lan listens on loopback
  // only, and the LAN guard refuses phones besides — whatever the interface list
  // says, no phone can open that URL, and a QR for it is worse than none. A desk
  // that was never told (an older host) keeps trusting the interface list.
  const listen = S.status.listen;
  const reachable = !listen || (listen.lan && S.status.lanAllowed !== false);
  const ifs = reachable ? (S.status.interfaces || []).filter((i) => i.address && i.address !== '127.0.0.1') : [];
  const sig = (reachable ? 'lan' : 'local') + ':' + ifs.map((i) => i.address).join(',') + ':' + port;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  if (!reachable) {
    box.innerHTML = '<span class="muted">Phones cannot reach this desk — start it with: <b>di up --lan</b></span>';
    $('#phoneQr').innerHTML = '';
    return;
  }
  if (!ifs.length) {
    box.innerHTML = '<span class="muted">No network — join a wifi or a hotspot and this fills in.</span>';
    $('#phoneQr').innerHTML = '';
    return;
  }
  box.innerHTML = ifs.map((i) =>
    `<div>http://${i.address}:${port}${base}#touch <span class="muted">· ${esc(i.iface)}</span></div>`).join('')
    + '<div class="muted">Same wifi or hotspot as this machine, then scan:</div>';
  const url = `http://${ifs[0].address}:${port}${base}#touch`;
  try {
    const svg = window.qrSvg && window.qrSvg(url, 148);
    $('#phoneQr').innerHTML = svg || '';
  } catch (e) {
    // A broken QR renders as nothing, with the URL text above still doing the job.
    $('#phoneQr').innerHTML = '';
  }
}

// The serial widget gives no reply to read, so everything shown here is inferred: whether
// the port opened, and whether frames are still leaving it. A count that has stopped
// moving is the only symptom a stalled USB link has, so it is shown rather than hidden.
function buildSerial() {
  const ports = S.status.serialPorts || [];
  const sel = $('#serialPort');
  const want = S.output.serialPort;
  const list = ports.includes(want) ? ports : [want, ...ports];
  const sig = list.join(',') + '|' + want;
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.innerHTML = list.map((p) =>
      `<option value="${p}"${p === want ? ' selected' : ''}>${p}${ports.includes(p) ? '' : ' — not present'}</option>`).join('')
      || '<option>no serial ports found</option>';
  }
  const ser = S.status.serial;
  const box = $('#serialStat');
  if (!ser) { box.innerHTML = '<span class="muted">Not selected.</span>'; return; }
  // A patch this widget physically cannot carry. Said first, and said whatever else is
  // going on, because the symptom is fixtures that are simply dark for no visible reason.
  const unreachable = (ser.unreachable || []).length
    ? `<div class="bad">Universe ${ser.unreachable.map((u) => u + 1).join(', ')} ${ser.unreachable.length === 1 ? 'is' : 'are'} patched but cannot leave this widget — it has one DMX output, universe 1. Those fixtures will not light.</div>`
    : '';
  if (!ser.connected) {
    box.innerHTML = unreachable + `<span class="bad">Port not open.</span> <span class="muted">${ser.lastError || ''}</span>`;
    return;
  }
  const age = ser.ageMs;
  const idle = age == null || age > 3000;
  // The port can be open and transmitting at a speed nobody chose. That is not an error,
  // but it is the one thing that would make a working desk feel sluggish for no reason
  // visible anywhere else, so it gets said out loud rather than hidden behind a baud number.
  if (ser.baudUnset) {
    box.innerHTML = unreachable + `<span class="warn">Open, speed not set</span> <span class="muted">${ser.lastError || ''}</span>`;
    return;
  }
  box.innerHTML = unreachable + `<span class="${idle ? 'muted' : 'good'}">Open at ${ser.baud} baud</span>
    <span class="muted">· ${ser.packetsSent} frame${ser.packetsSent === 1 ? '' : 's'} sent`
    + (age == null ? ' · nothing sent yet' : ` · last ${age < 1200 ? 'just now' : Math.round(age / 1000) + 's ago'}`)
    + (ser.writeAvgMs != null ? ` · writes ${ser.writeAvgMs}ms` : '')
    + (ser.dropped ? ` · ${ser.dropped} skipped, the link cannot keep up` : '') + '</span>';
}

/* =============== the stack: layers, looks, steps =============== */
// Same cap as MAX_STEPS in looks.js (the server cuts anything above it, so the editor stops here too).
const MAX_LOOK_STEPS = 320;
/* A look is a list of steps; a layer is a look under a finger. Scene, palette, chase and
   wave stopped being four objects on the server, so they are one editor here: the step
   list IS the difference between them, and the words under it say which one you have
   built. The layer stack and the library share a column because a fader and the thing it
   is playing are one thought — this desk already has Scenes and Chase on opposite sides
   of the page, and that split is exactly why nobody can tell what the chase is playing. */

// The mask vocabulary. Fetched from the server once on boot so this file cannot drift
// from looks.js; the literal is only the shape to render before the first answer lands.
let LOOK_KINDS = ['all', 'intensity', 'colour', 'position', 'beam'];
const KIND_LABEL = {
  all: 'everything', intensity: 'intensity', colour: 'colour',
  position: 'position', beam: 'beam',
};
// What the phase spread reads. Patch is the desk's old behaviour; the rest turn a wave
// into a shape in the room, the way the stage view already lets the old FX engine's
// chase and radar modes work — brought into looks so it can be layered and coloured.
let LOOK_SPATIAL = ['patch', 'x', 'x-', 'y', 'y-', 'radial', 'radial-', 'angle', 'angle-'];
const SPATIAL_LABEL = {
  patch: 'patch order', x: 'left → right', 'x-': 'right → left',
  y: 'front → back', 'y-': 'back → front',
  radial: 'centre → out', 'radial-': 'out → centre',
  angle: 'round, clockwise', 'angle-': 'round, anti-clockwise',
};
const MERGE_LABEL = {
  htp: 'HTP — adds light',
  ltp: 'LTP — takes over',
};

let selLayer = null;        // the layer a look click assigns to, and whose menu is open
let selLook = null;         // the look shown in the step editor
const layerOpen = new Set();  // layer ids whose mask/merge/rate row is unfolded
let renameLook = null;      // look id whose inline rename field is showing

const looksOf = () => (Array.isArray(S && S.looks) ? S.looks : []);
// The looks as the APC40 pads see them (padOrder, or desk order): midiCues.js padLooks, the one mapping.
// The order this tab just set wins for 3 s over a state poll that was already in flight (it would bring the old one back).
let midiOrderWin = null;
function curPadOrder() { return midiOrderWin && Date.now() - midiOrderWin.at < 3000 ? midiOrderWin.order : (S && S.padOrder); }
function padLooksOf() { return window.deskMidiCues ? window.deskMidiCues.padLooks(Array.isArray(S && S.looks) ? S.looks : [], curPadOrder()) : looksOf(); }
const layersOf = () => (Array.isArray(S && S.layers) ? S.layers : []);
const lookById = (id) => looksOf().find((l) => l.id === id) || null;
const layerById = (id) => layersOf().find((l) => l.id === id) || null;
const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// The same mask rule as looks.js kindAllows(), read through the server's roleKinds so it
// cannot fall behind the engine — the identical reason kindOf() exists.
function lookAllows(kind, role) {
  if (!kind || kind === 'all') return true;
  const k = kindOf(role);
  if (kind === 'intensity') return k === 'level';
  if (kind === 'colour') return k === 'emitter';
  if (kind === 'position') return k === 'position' || role === 'panFine' || role === 'tiltFine';
  if (kind === 'beam') return k === 'control' || k === 'fine';
  return true;
}

// A layer is contributing when it is on, points at a look that exists, and is off zero.
// This is the whole reason the pane exists: a stack you cannot read is a stack you are
// afraid of, and "which of these is actually in the room" is the only live question.
function layerLive(l) {
  return !!(l && l.on && l.lookId && l.level > 0 && lookById(l.lookId));
}

// Dragging a fader posts api/layer and nothing else. Same leading-edge shape as
// queueFixture and queueRaw: the FIRST move goes out at once so the rig answers as the
// finger starts, and only the rest of the burst is coalesced.
const layerPending = new Map();
let layerTimer = null;
let lastLayerFlush = 0;
function queueLayer(id, patch) {
  const cur = layerPending.get(id) || { id };
  Object.assign(cur, patch);
  layerPending.set(id, cur);
  touchedAt = Date.now();
  const flushLayers = () => {
    layerTimer = null;
    lastLayerFlush = Date.now();
    const jobs = [...layerPending.values()];
    layerPending.clear();
    jobs.forEach((j) => post('api/layer', j));
  };
  if (!layerTimer) {
    if (Date.now() - lastLayerFlush > 60) flushLayers();
    else layerTimer = setTimeout(flushLayers, 25);
  }
}

// A look the desk just made or replaced, into the list this page holds: by its id, the way putLook does. A poll that
// already carries it must not leave it twice (the look pads go by position).
function addLookLocal(look) {
  if (!S || !S.looks) return;
  const at = S.looks.findIndex((l) => l.id === look.id);
  if (at >= 0) S.looks[at] = look; else S.looks.push(look);
}

// Write one look back. The library route is replace-whole; this one is add-or-replace,
// because a person editing one look must not have to send the other five hundred.
async function putLook(look, note) {
  const r = await post('api/looks/add', { look });
  if (r && r.error) { say(r.error, true); return null; }
  const at = looksOf().findIndex((l) => l.id === look.id);
  if (at >= 0) S.looks[at] = r.look; else if (S.looks) S.looks.push(r.look);
  if (note) say(note);
  buildLooks(); buildSteps(); buildLayers();
  return r.look;
}

/* ---- the layer stack ---- */

// The count in the pane head. Painted from the drag as well as from the poll: a fader
// that has visibly reached the rig while the head still reads "0 contributing" is the
// status line contradicting the room, which is the one thing this pane exists to stop.
function paintLayerState() {
  const layers = layersOf();
  $('#layerState').textContent = layers.length
    ? `${layers.filter(layerLive).length} contributing · ${layers.length}/64`
    : '';
}

function buildLayers() {
  const box = $('#layerList');
  const layers = layersOf();
  const looks = looksOf();
  $('#layerAdd').disabled = layers.length >= 64;
  paintLayerState();

  // Top of the stack at the top of the list: priority is the render order, and the pane
  // must read the way the light does. Ties keep the order the operator put them in.
  const shown = layers.map((l, i) => ({ l, i }))
    .sort((a, b) => (b.l.priority - a.l.priority) || (b.i - a.i))
    .map((x) => x.l);

  // Structure in the signature, dragged values out of it — a level or a name change must
  // never rebuild these rows, because a rebuild under a finger kills the drag.
  const sig = shown.map((l) => [l.id, l.on, l.lookId, l.mask, l.merge, l.rate, l.priority].join('~')).join('|')
    + '#' + looks.map((l) => l.id + ':' + l.name).join(',')
    + '#' + selLayer + '#' + [...layerOpen].sort().join(',');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = shown.map((l) => {
      const opts = ['<option value="">— empty —</option>'].concat(looks.map((k) =>
        `<option value="${esc(k.id)}"${k.id === l.lookId ? ' selected' : ''}>${esc(k.name)}</option>`)).join('');
      const open = layerOpen.has(l.id);
      return `<div class="layerrow${layerLive(l) ? '' : ' idle'}${l.id === selLayer ? ' is-sel' : ''}" data-id="${esc(l.id)}">
        <div class="lay-top">
          <button class="sq lay-on${l.on ? ' on' : ''}" title="Take this layer out of the stack without losing its fader">${l.on ? 'On' : 'Off'}</button>
          <input class="lay-name" type="text" maxlength="60" value="${esc(l.name)}" title="Name this layer">
          <span class="lay-live" title="lit when this layer is actually reaching the rig"></span>
          <button class="sq lay-more" title="Mask, merge, rate and remove">⋯</button>
        </div>
        <select class="lay-look" title="Which look this layer plays">${opts}</select>
        <label class="lfoslider"><span>Level</span><input class="lay-level" type="range" min="0" max="100" value="${Math.round(l.level * 100)}"><output>${Math.round(l.level * 100)}%</output></label>
        <div class="lay-adv"${open ? '' : ' hidden'}>
          <label title="Which attributes this layer is allowed to set, whatever its look holds">Mask
            <select class="lay-mask">${LOOK_KINDS.map((k) =>
              `<option value="${k}"${k === l.mask ? ' selected' : ''}>${KIND_LABEL[k] || k}</option>`).join('')}</select></label>
          <label title="HTP only ever adds light — a dimmer effect that takes light away needs LTP">Merge
            <select class="lay-merge">${Object.keys(MERGE_LABEL).map((m) =>
              `<option value="${m}"${m === l.merge ? ' selected' : ''}>${MERGE_LABEL[m]}</option>`).join('')}</select></label>
          <label title="Speed against the desk clock — 0.5 runs this layer at half time">Rate
            <input class="lay-rate" type="number" min="0.01" max="64" step="0.25" value="${l.rate}"></label>
          <label title="Where this layer sits in the stack — higher wins">Priority
            <input class="lay-prio" type="number" min="0" max="999" step="1" value="${l.priority}"></label>
          <button class="sq danger lay-del" title="Remove this layer from the stack">Remove layer</button>
        </div>
      </div>`;
    }).join('') || '<p class="fxhint muted">No layers. Press + Layer, or use a starter below — a starter builds the look and the layer together.</p>';

    $$('.layerrow', box).forEach((row) => {
      $$('.lfoslider', row).forEach((h) => { scrubRange(h, h.querySelector('input')); dblEditRange(h.querySelector('output'), h.querySelector('input')); });
      // Resolve by id at EVENT time: the poll swaps S.layers for fresh objects without a
      // rebuild whenever nothing structural moved, and a listener holding the old object
      // would edit a copy the next POST never sends.
      const id = row.dataset.id;
      const at = () => layerById(id);
      row.addEventListener('pointerdown', () => { selLayer = id; buildLayers(); buildLooks(); }, true);
      row.querySelector('.lay-on').addEventListener('click', () => {
        const l = at(); if (!l) return;
        l.on = !l.on; queueLayer(id, { on: l.on }); buildLayers();
      });
      row.querySelector('.lay-more').addEventListener('click', () => {
        layerOpen.has(id) ? layerOpen.delete(id) : layerOpen.add(id);
        buildLayers();
      });
      row.querySelector('.lay-name').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.name = e.target.value.trim().slice(0, 60) || l.name;
        e.target.value = l.name;
        queueLayer(id, { name: l.name });
      });
      row.querySelector('.lay-look').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.lookId = e.target.value || null;
        queueLayer(id, { lookId: l.lookId });
        buildLayers(); buildSteps();
      });
      const lev = row.querySelector('.lay-level');
      lev.addEventListener('input', () => {
        const l = at(); if (!l) return;
        l.level = +lev.value / 100;
        lev.closest('.lfoslider').querySelector('output').textContent = Math.round(l.level * 100) + '%';
        row.classList.toggle('idle', !layerLive(l));
        row.querySelector('.lay-live').classList.toggle('on', layerLive(l));
        paintLayerState();
        queueLayer(id, { level: l.level });
      });
      row.querySelector('.lay-mask').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.mask = e.target.value; queueLayer(id, { mask: l.mask }); buildLayers();
      });
      row.querySelector('.lay-merge').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.merge = e.target.value; queueLayer(id, { merge: l.merge }); buildLayers();
      });
      row.querySelector('.lay-rate').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.rate = clamp(parseFloat(e.target.value) || 1, 0.01, 64);
        e.target.value = l.rate;
        queueLayer(id, { rate: l.rate }); buildLayers();
      });
      row.querySelector('.lay-prio').addEventListener('change', (e) => {
        const l = at(); if (!l) return;
        l.priority = clamp(Math.round(+e.target.value) || 0, 0, 999);
        e.target.value = l.priority;
        queueLayer(id, { priority: l.priority }); buildLayers();
      });
      row.querySelector('.lay-del').addEventListener('click', (e) => askThen('Remove this layer?', 'Remove', async () => {
        const r = await post('api/layers/remove', { id });
        if (r && r.error) return say(r.error, true);
        if (selLayer === id) selLayer = null;
        layerOpen.delete(id);
        S.layers = layersOf().filter((l) => l.id !== id);
        buildLayers();
      }));
    });
  } else {
    // Values from the poll without a rebuild — never under a hand mid-drag.
    $$('.layerrow', box).forEach((row) => {
      const l = layerById(row.dataset.id);
      if (!l) return;
      const lev = row.querySelector('.lay-level');
      const name = row.querySelector('.lay-name');
      if (document.activeElement !== lev && Math.round(l.level * 100) !== +lev.value) {
        lev.value = Math.round(l.level * 100);
        lev.closest('.lfoslider').querySelector('output').textContent = lev.value + '%';
      }
      if (document.activeElement !== name && name.value !== l.name) name.value = l.name;
      row.classList.toggle('idle', !layerLive(l));
      row.querySelector('.lay-live').classList.toggle('on', layerLive(l));
    });
  }
}

$('#layerAdd').addEventListener('click', async () => {
  if (!S) return;
  const r = await post('api/layers/add', { name: `Layer ${layersOf().length + 1}` });
  if (r && r.error) return say(r.error, true);
  if (S.layers) S.layers.push(r.layer);
  selLayer = r.layer.id;
  buildLayers(); buildLooks();
  say('layer added at the top of the stack, fader at 0 — nothing changed in the room');
});

/* ---- the look library ---- */

function buildLooks() {
  const box = $('#lookList');
  const looks = looksOf();
  const used = new Set(layersOf().map((l) => l.lookId).filter(Boolean));
  $('#lookState').textContent = looks.length ? `${looks.length} look${looks.length === 1 ? '' : 's'}` : '';

  const sig = looks.map((l) => [l.id, l.name, l.kind, l.steps.length, used.has(l.id)].join('~')).join('|')
    + '#' + selLook + '#' + renameLook + '#' + selLayer;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;

  box.innerHTML = looks.map((l) => {
    const n = l.steps.length;
    const words = `${KIND_LABEL[l.kind] || l.kind} · ${n} step${n === 1 ? '' : 's'}${used.has(l.id) ? ' · on a layer' : ''}`;
    return `<div class="lookrow${l.id === selLook ? ' is-sel' : ''}" data-id="${esc(l.id)}">
      ${l.id === renameLook
        ? `<input class="lk-name" type="text" maxlength="60" value="${esc(l.name)}" title="Enter to rename, Escape to leave it">`
        : `<button class="lk-pick" title="Open in the step editor${selLayer ? ' and put it on the selected layer' : ' — select a layer first to assign it'}">
             <b>${esc(l.name)}</b><span class="muted">${words}</span>
           </button>
           <button class="sq lk-ren" title="Rename">✎</button>
           <button class="sq danger lk-del" title="Delete this look">✕</button>`}
    </div>`;
  }).join('') || '<p class="fxhint muted">No looks yet. Record the stage, or press a starter above.</p>';

  $$('.lookrow', box).forEach((row) => {
    const id = row.dataset.id;
    const pick = row.querySelector('.lk-pick');
    if (pick) pick.addEventListener('click', async () => {
      selLook = id;
      // Clicking a look while a layer is selected is the assignment gesture — one press,
      // no dialog, the way Resolume drops a clip into a layer slot.
      const layer = layerById(selLayer);
      if (layer) {
        layer.lookId = id;
        queueLayer(layer.id, { lookId: id });
        say(`"${lookById(id).name}" is on "${layer.name}"${layer.level > 0 && layer.on ? '' : ' — its fader is still down'}`);
      }
      buildLooks(); buildSteps(); buildLayers();
    });
    const ren = row.querySelector('.lk-ren');
    if (ren) ren.addEventListener('click', () => { renameLook = id; buildLooks(); });
    const del = row.querySelector('.lk-del');
    if (del) del.addEventListener('click', (e) => askThen('Delete this look?', 'Delete', async () => {
      const r = await post('api/looks/remove', { id });
      if (r && r.error) return say(r.error, true);
      S.looks = looksOf().filter((l) => l.id !== id);
      for (const l of layersOf()) if (l.lookId === id) l.lookId = null;
      if (selLook === id) selLook = null;
      // The server empties any layer that pointed here rather than deleting it: the
      // operator put that fader in the stack, and it keeps its place.
      say(r.emptied ? `look deleted — ${r.emptied} layer${r.emptied === 1 ? '' : 's'} emptied, not removed` : 'look deleted');
      buildLooks(); buildSteps(); buildLayers();
    }));
    const field = row.querySelector('.lk-name');
    if (field) {
      field.focus(); field.select();
      const commit = async () => {
        const look = lookById(id);
        renameLook = null;
        if (!look) return buildLooks();
        const name = field.value.trim().slice(0, 60);
        if (!name || name === look.name) return buildLooks();
        await putLook(Object.assign({}, look, { name }));
      };
      field.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { e.preventDefault(); renameLook = null; buildLooks(); }
      });
      field.addEventListener('blur', commit);
    }
  });
}

$('#lookRecord').addEventListener('click', async () => {
  if (!S) return;
  if (!S.fixtures.length) return say('nothing patched to record', true);
  const kind = $('#lookKind').value || 'all';
  const chosen = selectedFixtures();
  const r = await post('api/looks/capture', {
    name: $('#lookName').value.trim() || undefined,
    kind,
    // Record the selection if there is one, the whole rig if there is not — the same
    // rule every other verb on this desk follows.
    fixtures: chosen.length ? chosen.map((f) => f.id) : undefined,
  });
  if (r && r.error) return say(r.error, true);
  $('#lookName').value = '';
  addLookLocal(r.look);
  selLook = r.look.id;
  buildLooks(); buildSteps();
  say(`recorded "${r.look.name}" — ${KIND_LABEL[kind]} of ${chosen.length ? chosen.length + ' selected' : 'every'} fixture${!chosen.length || chosen.length > 1 ? 's' : ''}`);
});

/* ---- the step editor ---- */

// What this look actually is, in words. One step is a scene; two that snap are a chase;
// two that crossfade and are spread across the rig are a wave. That distinction is the
// whole content model, and it is invisible in a list of numbers.
// Every attribute in this look that points at a palette rather than holding a number,
// as paletteId -> how many cells name it.
function lookRefs(look) {
  const refs = new Map();
  for (const step of look.steps) {
    for (const cell of Object.values(step.values || {})) {
      for (const v of Object.values(cell)) {
        if (v && typeof v === 'object' && v.ref) refs.set(v.ref, (refs.get(v.ref) || 0) + 1);
      }
    }
  }
  return refs;
}

function lookInWords(look) {
  const n = look.steps.length;
  const kind = look.kind === 'all' ? '' : ` ${KIND_LABEL[look.kind]}`;
  if (n === 1) return `One step — a${kind || ' scene'}${kind ? ' palette' : ''}, held still. Add a second step to make it move.`;
  const moving = look.steps.some((s) => s.transition > 0.02);
  const spread = Math.abs(look.phase) >= 1;
  const shape = moving
    ? (spread ? 'a wave travelling across the rig' : 'a pulse, the whole rig breathing together')
    : (spread ? 'a chase walking round the rig' : 'a flash, every fixture snapping together');
  const bpm = look.bpm || (S && S.fx ? S.fx.bpm : 120);
  return `${n} steps, ${moving ? 'crossfading' : 'snapping'}, ${spread ? 'spread across the rig' : 'in unison'} — ${shape}. `
    + `One loop every ${look.measure} beat${look.measure === 1 ? '' : 's'} at ${bpm} BPM${look.bpm ? ' (its own tempo)' : ' (the desk clock)'}.`;
}

// Reference state has to be visible at all times. The one thing every desk in the field
// gets support tickets about is an operator who cannot tell whether an edit will change
// two hundred looks or quietly orphan one, so this says it in words, on the look.
function refsInWords(look) {
  const refs = lookRefs(look);
  if (!refs.size) return '';
  const names = [...refs.keys()].map((id) => {
    const p = lookById(id);
    return p ? p.name : 'a palette that is gone';
  });
  return `Follows ${names.join(' and ')} — change ${refs.size === 1 ? 'it' : 'them'} and this look changes with ${refs.size === 1 ? 'it' : 'them'}.`;
}

// The stage as it stands, as one step, through this look's mask. Recorded per fixture:
// a snapshot is a per-fixture thing, and '*' is reserved for the values that walk.
function stageStep(look) {
  const ids = look.fixtures.length ? look.fixtures : S.fixtures.map((f) => f.id);
  const values = {};
  for (const id of ids) {
    const f = S.fixtures.find((x) => x.id === id);
    if (!f) continue;
    const cell = {};
    for (const [role, v] of Object.entries(f.values || {})) if (lookAllows(look.kind, role)) cell[role] = v;
    if (Object.keys(cell).length) values[id] = cell;
  }
  return { values, width: 1, transition: look.steps.length ? look.steps[look.steps.length - 1].transition : 0 };
}

function buildSteps() {
  const box = $('#stepBox');
  const look = lookById(selLook);
  $('#stepTitle').textContent = look ? look.name : 'No look selected';
  if (!look) {
    box.dataset.sig = 'none';
    box.innerHTML = '<p class="fxhint muted">Pick a look above to see its steps. One step is a scene; two are a chase or a wave, depending on transition and phase.</p>';
    return;
  }
  const sig = look.id + '#' + JSON.stringify(look.steps.map((s) => s.transition))
    + '#' + look.phase + '#' + look.measure + '#' + look.bpm + '#' + look.spatial + '#' + look.steps.length
    + '#' + [...lookRefs(look).keys()].join(',')
    + '#' + (S.looks || []).filter((l) => l.steps.length === 1 && l.kind !== 'all').map((l) => l.id + l.name).join();
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;

  // Every one-step look narrower than "everything" is a palette: a colour, a position,
  // a beam. That is the whole definition, so the picker simply lists them.
  const palettes = (S.looks || []).filter((l) => l.id !== look.id && l.steps.length === 1 && l.kind !== 'all');
  const refWords = refsInWords(look);
  box.innerHTML = `
    <p class="stepwords muted">${esc(lookInWords(look))}</p>
    ${refWords ? `<p class="stepwords good">${esc(refWords)}</p>` : ''}
    ${look.steps.map((s, i) => `<div class="steprow" data-i="${i}">
      <b>${i + 1}</b>
      <input class="st-trans" type="range" min="0" max="1" step="0.05" value="${s.transition}" title="0 snaps to the next step — that is a chase. 1 never stops moving — that is a wave.">
      <output>${s.transition <= 0.02 ? 'snap' : s.transition >= 0.98 ? 'smooth' : Math.round(s.transition * 100) + '%'}</output>
      <button class="sq danger st-del" title="Delete this step"${look.steps.length < 2 ? ' disabled' : ''}>✕</button>
    </div>`).join('')}
    <div class="inline"><button class="sq" id="stepAdd" title="Record the stage as it stands as one more step">+ Step from stage</button></div>
    <div class="inline" title="Point this look's values at a palette instead of holding numbers. Re-record the palette later and every look that follows it is right, without touching them.">
      <select id="stepRefPick">
        <option value="">follow a palette&hellip;</option>
        ${palettes.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(KIND_LABEL[p.kind] || p.kind)}</option>`).join('')}
      </select>
      <button class="sq" id="stepRef"${palettes.length ? '' : ' disabled'}>Follow</button>
      ${refWords ? '<button class="sq" id="stepUnref" title="Copy the palette\'s numbers in and stop following it">Stop following</button>' : ''}
    </div>
    <div class="stepnums">
      <label title="Degrees of offset spread across the selection. 0 is the whole rig in unison; 360 walks one full cycle round it.">Phase
        <input class="st-phase" type="number" min="-3600" max="3600" step="45" value="${look.phase}"></label>
      <label title="Beats for one full loop of this look, against the desk's BPM">Measure
        <input class="st-measure" type="number" min="0.25" max="64" step="0.25" value="${look.measure}"></label>
      <label title="Leave empty to follow the desk clock at the top of the page">BPM
        <input class="st-bpm" type="number" min="1" max="600" step="1" value="${look.bpm == null ? '' : look.bpm}" placeholder="clock"></label>
      <label title="What the phase spread reads. Patch order is the desk's old behaviour; the rest read where fixtures actually sit on the stage — a wave becomes a line crossing the room, a ring, or a beam turning round it. Drag a fixture on the stage and any of these moves with it.">Follow
        <select class="st-spatial">${LOOK_SPATIAL.map((s) =>
          `<option value="${s}"${s === (look.spatial || 'patch') ? ' selected' : ''}>${esc(SPATIAL_LABEL[s] || s)}</option>`).join('')}</select></label>
    </div>`;

  const edit = (patch) => putLook(Object.assign({}, lookById(selLook), patch));

  $$('.steprow', box).forEach((row) => {
    const i = +row.dataset.i;
    row.querySelector('.st-trans').addEventListener('change', (e) => {
      const l = lookById(selLook); if (!l || !l.steps[i]) return;
      const steps = l.steps.map((s, n) => (n === i ? Object.assign({}, s, { transition: +e.target.value }) : s));
      edit({ steps });
    });
    row.querySelector('.st-del').addEventListener('click', () => {
      const l = lookById(selLook); if (!l || l.steps.length < 2) return;
      edit({ steps: l.steps.filter((s, n) => n !== i) });
    });
  });
  $('#stepAdd').addEventListener('click', () => {
    const l = lookById(selLook); if (!l) return;
    if (!S.fixtures.length) return say('nothing patched to record', true);
    if (l.steps.length >= MAX_LOOK_STEPS) return say('that is as many steps as a look holds', true);
    edit({ steps: l.steps.concat([stageStep(l)]) });
  });
  // Follow: every role this palette carries stops being a number in this look and
  // becomes a pointer at it. The values on the wire do not change — the look is simply
  // saying WHERE they came from, which is what makes re-pointing the palette work.
  $('#stepRef').addEventListener('click', () => {
    const l = lookById(selLook);
    const palette = lookById($('#stepRefPick').value);
    if (!l || !palette) return say('pick a palette first', true);
    const carried = new Set();
    for (const cell of Object.values(palette.steps[0].values || {})) for (const role of Object.keys(cell)) carried.add(role);
    if (!carried.size) return say('that palette holds nothing', true);
    let touched = 0;
    const steps = l.steps.map((step) => {
      const values = {};
      for (const [fixtureId, cell] of Object.entries(step.values || {})) {
        const next = {};
        for (const [role, v] of Object.entries(cell)) {
          if (carried.has(role)) { next[role] = { ref: palette.id }; touched++; } else next[role] = v;
        }
        values[fixtureId] = next;
      }
      return Object.assign({}, step, { values });
    });
    if (!touched) return say(`nothing in this look uses what ${palette.name} holds`, true);
    putLook(Object.assign({}, l, { steps }), `${l.name} follows ${palette.name} now`);
  });
  const unref = $('#stepUnref');
  if (unref) unref.addEventListener('click', () => {
    const l = lookById(selLook);
    if (!l) return;
    // Breaking the link copies the numbers in rather than emptying the look: the same
    // rule the desk uses when a palette is deleted. Nothing silently goes dark.
    let kept = 0;
    const steps = l.steps.map((step) => {
      const values = {};
      for (const [fixtureId, cell] of Object.entries(step.values || {})) {
        const next = {};
        for (const [role, v] of Object.entries(cell)) {
          if (v && typeof v === 'object' && v.ref) {
            const p = lookById(v.ref);
            const src = p && p.steps[0] ? (p.steps[0].values[fixtureId] || p.steps[0].values['*']) : null;
            if (src && src[role] != null) { next[role] = src[role]; kept++; continue; }
            continue;
          }
          next[role] = v;
        }
        if (Object.keys(next).length) values[fixtureId] = next;
      }
      return Object.assign({}, step, { values });
    });
    putLook(Object.assign({}, l, { steps }), `${l.name} holds its own numbers again (${kept} kept)`);
  });
  box.querySelector('.st-phase').addEventListener('change', (e) => edit({ phase: clamp(+e.target.value || 0, -3600, 3600) }));
  box.querySelector('.st-measure').addEventListener('change', (e) => edit({ measure: clamp(parseFloat(e.target.value) || 1, 0.25, 64) }));
  box.querySelector('.st-bpm').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    edit({ bpm: v === '' ? null : clamp(parseFloat(v) || 120, 1, 600) });
  });
  box.querySelector('.st-spatial').addEventListener('change', (e) => edit({ spatial: e.target.value }));
}

/* ---- one-press starters ---- */
/* Each builds a look out of whatever is patched, puts it on a new layer, and BRINGS IT
   UP. A layer added with + Layer arrives at 0 on purpose — nothing an operator adds
   mid-show may change the room before they touch its fader — but a starter is not that:
   it is a button labelled "Colour chase" pressed by someone who wants a colour chase,
   and one that changes nothing reads as broken. The fader is right there, and so is
   Blackout. */

// Emitter roles the rig actually has. A colour step that names channels nobody owns is a
// look that does nothing and says nothing about why.
function rigRoles(pred) {
  const out = new Set();
  for (const f of (S ? S.fixtures : [])) {
    for (const role of Object.keys(f.values || {})) if (pred(role)) out.add(role);
  }
  return [...out];
}

// One colour, as a full emitter cell: every other emitter in the rig is written to 0, or
// a rig with amber and white in it turns everything into pale mud.
function colourCell(r, g, b) {
  const cell = {};
  for (const role of rigRoles((x) => kindOf(x) === 'emitter')) cell[role] = 0;
  const rgb = { r, g, b };
  for (const k of Object.keys(rgb)) if (k in cell) cell[k] = rgb[k];
  return cell;
}

async function startLook(look, layer, note) {
  const made = await post('api/looks/add', { look });
  if (made && made.error) return say(made.error, true);
  addLookLocal(made.look);
  const r = await post('api/layers/add', Object.assign({ lookId: made.look.id }, layer));
  if (r && r.error) return say(r.error, true);
  if (S.layers) S.layers.push(r.layer);
  // A starter's rate is not in the add route's vocabulary, so it is set the same way a
  // fader move is — one small request against the layer that was just made.
  // Up, over a second rather than in one jump: the room is told what is happening
  // instead of being hit with it, and there is a beat in which to pull the fader back.
  const patch = { level: 1 };
  if (layer.rate) patch.rate = layer.rate;
  await post('api/layer', Object.assign({ id: r.layer.id }, patch));
  r.layer.level = 1;
  if (layer.rate) r.layer.rate = layer.rate;
  selLayer = r.layer.id;
  selLook = made.look.id;
  buildLayers(); buildLooks(); buildSteps();
  say(note);
}

$('#stColour').addEventListener('click', () => {
  if (!S || !S.fixtures.length) return say('patch some fixtures first', true);
  if (!rigRoles((x) => kindOf(x) === 'emitter').length) return say('nothing in the rig has a colour channel', true);
  // Magenta against cyan: both saturated, both read at a distance on a dark rig, and
  // they are far enough apart in hue that the walk round the rig is unmistakable.
  startLook({
    id: newId('lk'), name: 'Colour chase', kind: 'colour', measure: 2, phase: 360,
    fixtures: S.fixtures.map((f) => f.id),
    steps: [
      { values: { '*': colourCell(255, 20, 110) }, width: 1, transition: 0 },
      { values: { '*': colourCell(0, 190, 255) }, width: 1, transition: 0 },
    ],
  }, { name: 'Colour chase', mask: 'colour', merge: 'htp' },
  'colour chase running — its fader is at the top of the stack');
});

$('#stSweep').addEventListener('click', () => {
  if (!S || !S.fixtures.length) return say('patch some fixtures first', true);
  if (!rigRoles((x) => x === 'dimmer').length) return say('nothing in the rig has a dimmer channel', true);
  // LTP, not HTP: a brightness wave has to be able to take light away, and HTP against
  // the fixtures' own values would only ever add — the trough would simply not happen.
  startLook({
    id: newId('lk'), name: 'Sweep', kind: 'intensity', measure: 4, phase: 360,
    fixtures: S.fixtures.map((f) => f.id),
    steps: [
      { values: { '*': { dimmer: 255 } }, width: 1, transition: 1 },
      { values: { '*': { dimmer: 0 } }, width: 1, transition: 1 },
    ],
  }, { name: 'Sweep', mask: 'intensity', merge: 'ltp' },
  'sweep running, on LTP so its trough is real — its fader is at the top of the stack');
});

$('#stStrobe').addEventListener('click', () => {
  if (!S || !S.fixtures.length) return say('patch some fixtures first', true);
  if (!rigRoles((x) => x === 'dimmer').length) return say('nothing in the rig has a dimmer channel', true);
  startLook({
    id: newId('lk'), name: 'Strobe', kind: 'intensity', measure: 0.5, phase: 0,
    fixtures: S.fixtures.map((f) => f.id),
    steps: [
      { values: { '*': { dimmer: 255 } }, width: 1, transition: 0 },
      { values: { '*': { dimmer: 0 } }, width: 1, transition: 0 },
    ],
  }, { name: 'Strobe', mask: 'intensity', merge: 'ltp' },
  'strobe running — its fader is at the top of the stack');
});

$('#stLine').addEventListener('click', () => {
  if (!S || !S.fixtures.length) return say('patch some fixtures first', true);
  if (!rigRoles((x) => x === 'dimmer').length) return say('nothing in the rig has a dimmer channel', true);
  // spatial 'x' + phase reads stage x instead of patch order — a line, not a chase that
  // happens to look like one from wherever the fixtures were plugged in.
  startLook({
    id: newId('lk'), name: 'Line sweep', kind: 'intensity', measure: 4, phase: 360, spatial: 'x',
    fixtures: S.fixtures.map((f) => f.id),
    steps: [
      { values: { '*': { dimmer: 0 } }, width: 1, transition: 1 },
      { values: { '*': { dimmer: 255 } }, width: 1, transition: 1 },
    ],
  }, { name: 'Line sweep', mask: 'intensity', merge: 'ltp' },
  'line sweep running, crossing the room left to right — drag a fixture on the stage and watch it move inside the line');
});

$('#stRadar').addEventListener('click', () => {
  if (!S || !S.fixtures.length) return say('patch some fixtures first', true);
  if (!rigRoles((x) => x === 'dimmer').length) return say('nothing in the rig has a dimmer channel', true);
  // spatial 'angle' walks the phase round the centre of the room instead of across an
  // axis — the wave the two-step model was always able to make, read as a rotation.
  startLook({
    id: newId('lk'), name: 'Radar', kind: 'intensity', measure: 6, phase: 360, spatial: 'angle',
    fixtures: S.fixtures.map((f) => f.id),
    steps: [
      { values: { '*': { dimmer: 0 } }, width: 3, transition: 1 },
      { values: { '*': { dimmer: 255 } }, width: 1, transition: 0.3 },
    ],
  }, { name: 'Radar', mask: 'intensity', merge: 'ltp' },
  'radar running — a beam turning round the room; move a fixture on the stage to put it in the beam\'s path');
});

$('#stGrid').addEventListener('click', async () => {
  if (!S || !S.fixtures.length) return say('patch some fixtures first', true);
  if (!rigRoles((x) => x === 'dimmer').length) return say('nothing in the rig has a dimmer channel', true);
  // Two waves at right angles, both HTP so where they cross reads brighter — a grid
  // of light moving through the room out of two looks the desk already knows how to
  // run, stacked instead of a third thing built to do both at once.
  const ids = S.fixtures.map((f) => f.id);
  await startLook({
    id: newId('lk'), name: 'Grid — rows', kind: 'intensity', measure: 5, phase: 360, spatial: 'x',
    fixtures: ids,
    steps: [{ values: { '*': { dimmer: 40 } }, width: 1, transition: 1 }, { values: { '*': { dimmer: 255 } }, width: 1, transition: 1 }],
  }, { name: 'Grid — rows', mask: 'intensity', merge: 'htp' }, 'grid rows running');
  await startLook({
    id: newId('lk'), name: 'Grid — columns', kind: 'intensity', measure: 7, phase: 360, spatial: 'y',
    fixtures: ids,
    steps: [{ values: { '*': { dimmer: 40 } }, width: 1, transition: 1 }, { values: { '*': { dimmer: 255 } }, width: 1, transition: 1 }],
  }, { name: 'Grid — columns', mask: 'intensity', merge: 'htp' }, 'grid running — two waves crossing the room; different measures so the crossing point keeps moving');
});

// The mask vocabulary comes from the server, so this page cannot offer a lane looks.js
// would refuse. Until it answers, the select renders from the literal above.
function fillLookKinds() {
  const sel2 = $('#lookKind');
  sel2.innerHTML = LOOK_KINDS.map((k) =>
    `<option value="${k}">${KIND_LABEL[k] || k}</option>`).join('');
}
fillLookKinds();
fetch('api/looks').then((r) => r.json()).then((d) => {
  if (!d) return;
  if (Array.isArray(d.kinds) && d.kinds.length) { LOOK_KINDS = d.kinds; fillLookKinds(); }
  if (Array.isArray(d.spatial) && d.spatial.length) LOOK_SPATIAL = d.spatial;
}).catch(() => { /* the state poll reports a desk that is not answering */ });

/* ---- the phone's layer faders ---- */
// Fifth tab on the live strip rather than a corner of Master: a layer fader is the
// control you reach for most during a song, and burying it under three other things
// would put the stack one gesture further away than the master it sits above.
function buildTouchLayers() {
  const box = $('#tLayerList');
  const layers = layersOf();
  const shown = layers.map((l, i) => ({ l, i }))
    .sort((a, b) => (b.l.priority - a.l.priority) || (b.i - a.i))
    .map((x) => x.l);
  const sig = shown.map((l) => [l.id, l.name, l.on, l.lookId].join('~')).join('|');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = shown.map((l) => {
      const look = lookById(l.lookId);
      return `<div class="tlay${layerLive(l) ? '' : ' idle'}" data-id="${esc(l.id)}">
        <button class="ls-big tl-on${l.on ? ' on' : ''}" title="Take this layer out of the stack">${l.on ? 'On' : 'Off'}</button>
        <label class="ls-fader"><span>${esc(l.name)}${look ? '' : ' · empty'}</span><input class="tl-level" type="range" min="0" max="100" value="${Math.round(l.level * 100)}"><output>${Math.round(l.level * 100)}%</output></label>
      </div>`;
    }).join('') || '<p class="ls-note muted">No layers yet — build one on the Control page, then it appears here.</p>';

    $$('.tlay', box).forEach((row) => {
      const id = row.dataset.id;
      $$('.ls-fader', row).forEach((h) => { scrubRange(h, h.querySelector('input[type=range]')); dblEditRange(h.querySelector('output'), h.querySelector('input[type=range]')); });
      row.querySelector('.tl-on').addEventListener('click', () => {
        const l = layerById(id); if (!l) return;
        l.on = !l.on; queueLayer(id, { on: l.on }); buildTouchLayers();
      });
      const lev = row.querySelector('.tl-level');
      lev.addEventListener('input', () => {
        const l = layerById(id); if (!l) return;
        l.level = +lev.value / 100;
        row.querySelector('output').textContent = Math.round(l.level * 100) + '%';
        row.classList.toggle('idle', !layerLive(l));
        queueLayer(id, { level: l.level });
      });
    });
  } else {
    $$('.tlay', box).forEach((row) => {
      const l = layerById(row.dataset.id);
      if (!l) return;
      const lev = row.querySelector('.tl-level');
      if (document.activeElement !== lev && Math.round(l.level * 100) !== +lev.value) {
        lev.value = Math.round(l.level * 100);
        row.querySelector('output').textContent = lev.value + '%';
      }
      row.classList.toggle('idle', !layerLive(l));
    });
  }
}

/* =============== render =============== */

// One broken panel must never blank the panels built after it: each build runs inside its
// own guard, and a failure is named in the console ONCE instead of being rethrown into
// pullState's catch — where it used to masquerade as "server offline" and silently kill
// the rest of renderAll's chain every poll.
const buildFailures = new Set();
function safeBuild(name, fn) {
  try { fn(); }
  catch (e) {
    if (!buildFailures.has(name)) {
      buildFailures.add(name);
      console.error(`${name}() threw — that panel is stale, the rest still render:`, e);
    }
  }
}

// The wire the frames really leave on, named for the title line: pure, so test-wire can run it.
function wireName(driver, serialPort) {
  if (driver === 'enttec') return `ENTTEC on ${serialPort || 'no port'}`;
  return driver === 'sacn' ? 'sACN' : 'Art-Net';
}

function renderAll(busy) {
  const st = S.status;
  const wire = S.output.driver === 'enttec'
    ? `${S.output.serialPort}${st.serial && st.serial.connected ? '' : ' not open'}`
    : `${S.output.mode} · ${st.nodes.length} node${st.nodes.length === 1 ? '' : 's'}`;
  const whose = S.show && S.show.space && window.deskShow ? window.deskShow.whose(S.show) + ' · ' : '';
  $('#showName').textContent = `— ${whose}${S.fixtures.length} fixtures · ${st.universes.length} universe${st.universes.length === 1 ? '' : 's'} · ${wire}`;
  const wl = wireName(S.output.driver, S.output.serialPort);
  $('#wireLine').textContent = `· ${wl}`;
  document.title = `Light · ${wl}`;
  paintShow(S.show);
  if (page === 'aim') renderAim();
  // Go steps the desk's SCENES, so with none it would press and do nothing: hide it then.
  // (MOXIR UI audit, 2026-10-01)
  $('#goBtn').hidden = !S.scenes.length;
  paintControlScenes();

  // A channel held on the Fader page overrides the fixtures everywhere, so a scene or a
  // colour fader can appear to do nothing. Say so on every page, not just the one that
  // did it — this is the whole class of bug that keeps biting: right answer, no signal.
  const heldCount = Object.keys(S.raw).length;
  const pill = $('#heldPill');
  pill.hidden = heldCount === 0;
  if (heldCount) {
    // Name the universes: the pill's click lands on the Fader page, and a page showing
    // universe 1 while the holds live on universe 2 reads "nothing held" — the pill and
    // the page it points at flatly contradicting each other.
    const unis = [...new Set(Object.keys(S.raw).map((k) => +k.split(':')[0]))].sort((a, b) => a - b);
    pill.dataset.uni = unis[0];
    const where = unis.length === 1 ? ` on universe ${unis[0] + 1}` : ` on universes ${unis.map((u) => u + 1).join(', ')}`;
    pill.textContent = `${heldCount} channel${heldCount === 1 ? '' : 's'} held${where} — fixtures overridden`;
  }

  // Same reasoning as the held-channel pill above. An effect modulates every fixture from
  // the Control page, so from the Setup or Fader page a rig that is strobing or chasing
  // has no visible cause at all — the faders read steady and the stage view moves anyway.
  const fxPill = $('#fxPill');
  fxPill.hidden = !fxAnyRunning();
  if (!fxPill.hidden) fxPill.textContent = `FX: ${fxSummary()}`;

  // Same again for LFOs: a wave riding a channel is set up on the Control rail and then
  // invisible from every other page — a rig that sways with no visible cause. Any
  // enabled LFO gets named in the top bar, on every page.
  const lfoPill = $('#lfoPill');
  const lfoOn = Array.isArray(S.lfos) ? S.lfos.filter((l) => l.enabled).length : 0;
  lfoPill.hidden = !lfoOn;
  if (lfoOn) lfoPill.textContent = `LFO: ${lfoOn} riding`;

  // Blackout is now in the top bar too, so it is reachable and visible from every page —
  // including Setup, which had no blackout control and no way to tell the rig was in one.
  paintBlackout(S.blackout, ['#topBlackout']);

  // Output liveness, always on screen. A rig whose frames have stopped arriving falls back
  // to its built-in auto programs and runs a show nobody asked for, and until now the only
  // symptom was a frame total two clicks deep inside a collapsed panel. A rate that has
  // gone quiet is the signal, so this shows a rate and turns red when it stalls.
  // Input: a console driving the desk. Hidden while input is off; otherwise it says who
  // the room is following, or since when nothing has arrived — never silent.
  const inSum = st.input && st.input.summary;
  const ip = $('#inPill');
  ip.hidden = !(inSum && inSum.enabled);
  if (!ip.hidden) {
    ip.textContent = 'in: ' + (inSum.live ? inSum.text.replace(/^Following /, '').replace(/ on \d+ of \d+ universes?$/, '') : inSum.level === 'error' ? 'error' : 'no signal');
    ip.title = inSum.text;
    ip.classList.toggle('stale', !inSum.live);
  }
  if (page === 'setup' && !IN && st.input) { IN = st.input; paintInput(); }
  const wp = $('#wirePill');
  wp.classList.toggle('off', !S.output.enabled);
  if (!S.output.enabled) {
    // The loudest thing this pill can say. A desk that is patched, cued and running
    // while the wire switch is off looks completely healthy from every other reading on
    // the page — and inside di.iiii that is the state it starts in.
    wp.hidden = false;
    wp.classList.add('stale', 'off');
    wp.textContent = 'output off';
    wp.title = 'Nothing is leaving this machine. Open Output and switch it on.';
  } else if (st.bus && st.bus.status === 'unreachable') {
    // The bus says a route cannot be reached (port not open, socket down, a node that spoke and went
    // quiet, sends failing). Louder than a frame counter: frames "sent" into a dead route still count.
    const bad = st.bus.routes.filter((r) => r.status === 'unreachable');
    wp.hidden = false;
    wp.classList.add('stale');
    wp.textContent = bad.length > 1 ? `${bad.length} outputs unreachable` : `${bad[0].name} unreachable`;
    wp.title = bad.map((r) => `${r.name}: ${r.reason}`).join('\n');
  } else if (S.output.driver === 'enttec' && st.serial) {
    const s = st.serial;
    const stalled = !s.connected || s.ageMs == null || s.ageMs > 2000;
    wp.hidden = false;
    wp.classList.toggle('stale', stalled);
    wp.textContent = !s.connected ? `${s.port} not open`
      : stalled ? `${s.port} stalled ${Math.round((s.ageMs || 0) / 1000)}s`
      : `${s.port} live`;
    wp.title = s.lastError || `${s.packetsSent.toLocaleString()} frames sent`;
  } else {
    // Art-Net and sACN had no liveness reading at all — the only confirmation frames
    // were going out was the rig itself, and a house node that ignores ArtPoll (most of
    // them) left even the node count at zero. The frame counter is the honest signal.
    const sent = st.packetsSent || 0;
    wp.hidden = false;
    wp.classList.toggle('stale', !sent);
    wp.textContent = sent ? `${S.output.driver === 'sacn' ? 'sACN' : 'Art-Net'} · ${sent.toLocaleString()} frames`
      : `${S.output.driver === 'sacn' ? 'sACN' : 'Art-Net'} · nothing sent yet`;
    wp.title = st.lastError || (sent ? 'frames are leaving this machine' : 'patch a fixture — an empty rig has no universe to send');
  }

  // Show-file health (status.save): a save that failed is a show that will not survive a
  // restart, so the pill stays until a save succeeds. The desk retries by itself.
  const svp = $('#savePill');
  const sv = st.save;
  if (svp) {
    const bad = !!(sv && sv.ok === false);
    svp.hidden = !bad;
    if (bad) {
      svp.textContent = 'Show not saved — retrying';
      svp.title = [sv.lastError, sv.lastOkAt ? 'last saved ' + new Date(sv.lastOkAt).toLocaleTimeString() : 'not saved since the desk started']
        .filter(Boolean).join(' · ');
    }
  }

  const nextSig = S.fixtures.map((f) => `${f.id}${f.profile}${f.name}${f.universe}${f.address}${f.index}`).join('|')
    + '#' + S.groups.map((g) => g.id + g.name).join('|')
    + '#' + (S.strips || []).map((t) => `${t.id}${t.name}${t.pixels}${t.order}${t.startUniverse}${t.startAddress}${t.pixelsPerUniverse}${JSON.stringify(t.layout)}`).join('|');
  const structural = nextSig !== structSig;
  if (structural) { structSig = nextSig; safeBuild('buildStages', buildStages); safeBuild('buildGroups', buildGroups); attrSig = ''; }

  if (page === 'setup') {
    if (structural || !$('#libTree').children.length) { safeBuild('buildTree', buildTree); safeBuild('buildGrid', buildGrid); }
    syncLibForm();
  }
  if (document.activeElement !== $('#bpm')) $('#bpm').value = S.fx.bpm;

  if (page === 'control') {
    safeBuild('buildBank', buildBank);
    safeBuild('buildOutput', buildOutput);
    safeBuild('buildSends', buildSends);
    safeBuild('buildFx', buildFx);
    safeBuild('buildLfos', buildLfos);
    safeBuild('buildLayers', buildLayers);
    safeBuild('buildLooks', buildLooks);
    safeBuild('buildSteps', buildSteps);
    safeBuild('buildAudio', buildAudio);
    safeBuild('buildAttr', buildAttr);
    if (document.activeElement !== $('#master')) $('#master').value = S.master;
    $('#masterOut').textContent = Math.round(S.master / 255 * 100) + '%';
    paintSubNote();
    paintBlackout(S.blackout, ['#blackout']);
    if (document.activeElement !== $('#chaseHold')) $('#chaseHold').value = (S.chase.holdMs / 1000).toFixed(1);
    if (document.activeElement !== $('#chaseFade')) $('#chaseFade').value = (S.chase.fadeMs / 1000).toFixed(1);
    $('#chaseToggle').textContent = S.chase.enabled ? 'Stop' : 'Start';
    const nsteps = S.chase.sceneIds.length;
    $('#chaseToggle').classList.toggle('inert', !nsteps && !S.chase.enabled);
    $('#chaseToggle').title = nsteps ? 'Run the chase' : 'Right-click a scene → Add to chase';
    $('#chaseCount').textContent = nsteps ? `${nsteps} scene${nsteps === 1 ? '' : 's'}` : 'no scenes yet';
  }
  if (page === 'touch') safeBuild('buildTouch', buildTouch);
  // Each small stage opens framed, ONCE — this runs on every poll, and a fit here on every
  // poll was what threw away her zoom on Touch. See fitFirstTime.
  fitFirstTime(page);
  if (page === 'stage' && window.stagePageRender) safeBuild('stagePageRender', window.stagePageRender);   // stagepage.js
  if (page === 'fader') safeBuild('buildFaders', buildFaders);

  if (menuOpen) $('#statusStrip').textContent = menuText();

  paintStage();
  paintTouchColours();
  paintSelection();
  if (!busy) syncAttr();
  if (page === 'midi') safeBuild('buildMidi', buildMidi);
}

/* =============== MIDI page =============== */
/* The control surface. It drives the desk through exactly the HTTP routes every other
   page uses — it cannot stop or slow the DMX loop. Three things stand between a knob
   and the rig:
     - the ARM gate: midiSend() drops everything while it reads "safe";
     - soft takeover: a fader is ignored until it crosses the value the desk already
       holds, so arming never jumps the room;
     - a coalescing queue: merged by route, one request in flight, 25/s ceiling. */

let midiAccess = null;
let midiInput = null;
let midiArmed = false;
let midiMsgCount = 0;
let midiLearnRow = null;         // target key waiting for a control
let midiWizardOn = false;
let midiSceneLearn = null;       // scene id waiting for a pad
let midiBank = 0;
let midiTargets = [];
let midiSig = '';
let midiKnobBank = null;           // the device-knob bank (MIDI channel) last heard
// XONE:K2 layers (2026-11-27, read off Emily's K2): Layer adds 36, then 72, to every button's note. The page folds
// that back so one binding works on all three layers, and keeps which layer the press came from (1..3) for the
// container pads, where Layer pages through the container 16 scenes at a time.
let midiNoteLayer = 1;
const midiIsK2 = () => !!(midiInput && /xone:?\s*k2/i.test(midiInput.name || ''));
// Group faders this page is moving: id -> {level, pan, tilt}. Read instead of S while armed (the slow poll holds
// values back mid-gesture, as it does for the master); emptied on arm so it never starts from an old session.
const midiSubs = {};
const midiPickup = {};           // target key -> true while waiting to be caught
const midiLastVal = {};          // target key -> last incoming 0..1
const midiSeenCC = new Set();
const midiSeenNote = new Set();

// A mirror of the values this page drives. Soft takeover needs something to compare a
// fader against, and re-reading a 500-scene state blob per message is not that. While
// disarmed it is refreshed from the desk; while armed this page is the one moving them.
const midiLive = { strobeU: 0.5, master: 255, blackout: false, fxDepth: 255, fxBpm: 120, fxMode: null,
  fxOn: false, holdMs: 2000, fadeMs: 800, chase: false, allDim: 255,
  xf: 0.5, base: {}, wrote: {}, side: { left: 'A', right: 'A', back: 'A' }, solo: new Set(), shift: false, freeze: null };

/* ---- the send queue ---- */
const midiPending = new Map();
let midiFlushing = false;
let midiFlushTimer = null;

function midiBlind() {
  const MIDI_BLIND_MS = 1700;   // the busy window (700 ms) + one poll (750 ms) + margin
  midiLive.blindUntil = Date.now() + MIDI_BLIND_MS;
  clearTimeout(midiLive.blindTimer);
  midiLive.blindTimer = setTimeout(() => { midiLive.blindTimer = null; const f = midiLive.relevel; midiLive.relevel = null; if (f && midiArmed) f(); }, MIDI_BLIND_MS + 50);
}
// `last`: a pad press (note target) is a whole call; pressed again it goes to the back of the
// queue, so the last press wins (press A, B, A -> A ends on air).
function midiSend(route, body, key, last) {
  if (!midiArmed || midiLiveWait) return;
  // These change the desk's dimmers behind the page's mirror (R2-1, #1404 review): until a poll has brought the new values, the
  // fader bases are unknown, so a SOLO / A-B / crossfader press waits for them instead of writing an old level back.
  if (/^api\/(fixtures\/all|looks\/fire|scenes\/recall|cues\/)/.test(route)) midiBlind();
  const k = key || route;
  if (last) midiPending.delete(k);
  const cur = midiPending.get(k);
  // A pad press (a look, and the autoplay-off that goes with it) is one decision, not a stream of
  // values: it leaves at once. Only moving values (faders, knobs) wait the 40 ms to be merged.
  const urgent = !!last || k.startsWith('lookpad:');
  if (cur) { Object.assign(cur.body, body); if (urgent) cur.urgent = true; }
  else midiPending.set(k, { route, body: Object.assign({}, body), urgent });
  // A hit (its press or its release) leaves before the queued fader writes: a flash must not wait behind 30 dimmer posts.
  if (k.startsWith('hold:') && midiPending.size > 1) { const it = midiPending.get(k); const rest = [...midiPending].filter(([x]) => x !== k); midiPending.clear(); midiPending.set(k, it); for (const [x, v] of rest) midiPending.set(x, v); }
  if (urgent && !midiFlushing) { clearTimeout(midiFlushTimer); midiFlushTimer = null; midiFlush(); }
  else if (!midiFlushTimer && !midiFlushing) midiFlushTimer = setTimeout(midiFlush, 40);
}

async function midiFlush() {
  midiFlushTimer = null;
  if (midiFlushing) return;
  midiFlushing = true;
  try {
    while (midiPending.size) {
      const [k, item] = midiPending.entries().next().value;
      midiPending.delete(k);
      // Tell the slow poll this page is mid-gesture, exactly as a finger on a fader
      // does — without it a poll landing between messages snaps the value back.
      touchedAt = Date.now();
      try {
        const bodyText = JSON.stringify(item.body);
        const r = await fetch(item.route, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          // No keepalive here: Chrome rejected keepalive posts in the simulation (an 11 KB api/raw hold, small api/chase posts) so the
          // hold never left. The page-close clears are NOT queued: midiPageClose sends them as direct keepalive fetches.
          body: bodyText,
        });
        if (item.route === 'api/looks/fire' && item.body && item.body.id) midiLookAnswer(item.body.id, r.ok);
        if (item.route === 'api/master' && item.body && 'blackout' in item.body && midiBlackoutOv) {
          if (r.ok) midiBlackoutOv.answeredAt = Date.now(); else midiBlackoutOv = null;
        }
        if (!r.ok) {
          let why = 'HTTP ' + r.status;
          try { const j = await r.json(); if (j && j.error) why = j.error; } catch (e) { /* no body */ }
          say(`a MIDI press was refused by the desk — ${why}`, true);
        }
      } catch (e) {
        if (item.route === 'api/looks/fire' && item.body) midiLookAnswer(item.body.id, false);
        // The pill is the poll's, and the poll would paint over a flag set here within a
        // second and a half. A send that died says so where messages go on every page.
        console.warn('midi send failed', item.route, e && e.message);   // kept: the cause of a lost hold is otherwise invisible
        say('a MIDI move did not reach the desk', true);
      }
      // 25/s ceiling for moving values; a pad press neither waits for it nor makes the next press wait.
      if (!item.urgent && ![...midiPending.values()].some((i) => i.urgent)) await new Promise((r) => setTimeout(r, 40));
    }
  } finally { midiFlushing = false; }
}

/* ---- what a control can be pointed at ---- */
// Rebuilt whenever the rig changes. Continuous targets expose read() so soft takeover
// knows where the desk currently is; both read() and apply() speak 0..1.
// The switches this page flipped in the last moments (midiCues.js cueView): a poll that left
// before the press landed must not undo a second press.
const midiCueSent = {};
// Hold-to-flash state (see the Hits group): target key -> { channels, timer }.
const midiHeld = new Map();
function midiHoldDown(key, fixtures, maxMs) {
  const mp = window.deskMidiPatch;
  if (!midiArmed || !mp || midiHeld.has(key)) return;
  const channels = [];
  for (const f of fixtures) channels.push(...mp.flashChannels(f, S.profiles[f.profile]));
  if (!channels.length) return;
  midiHeld.set(key, { channels, timer: setTimeout(() => midiHoldUp(key), maxMs || mp.MAX_HOLD_MS) });
  midiSend('api/raw', { owner: mp.HOLD_OWNER, channels }, 'hold:' + key, true);
}
function midiHoldUp(key) {
  const h = midiHeld.get(key);
  if (!h) return;
  clearTimeout(h.timer);
  clearInterval(h.beat);
  midiHeld.delete(key);
  if (h.channels && h.channels.length) midiSend('api/raw', { owner: window.deskMidiPatch.HOLD_OWNER, channels: window.deskMidiPatch.releaseOf(h.channels) }, 'hold:' + key, true);
  // a strobe hit's software part (fixtures with no strobe channel) goes back to the rig's own effect
  if (h.fxIds && h.fxIds.length) midiSend('api/fx', { mode: 'rig', ids: h.fxIds }, 'hold:fx:' + key, true);
}
// Strobe hits (N7314): hold-to-flash plus the strobe. The bar's strobe channel is held at the rate knob, 1-20 Hz (3 Hz with the desk's Strobe limit on, N7618) in
// midiPatch.js (capStrobeDmx); fixtures with no strobe channel get the software strobe (fx.js); a shutter is never written.
function midiStrobeDown(key, kind, list, maxMs) {
  const mp = window.deskMidiPatch;
  if (!midiArmed || !mp || midiHeld.has(key)) return;
  mp.setStrobeLimit(!!(S && S.output && S.output.strobeLimit));   // N7618: the 3 Hz cap only when the desk setting is on
  const hit = mp.strobeHit(list || (S && S.fixtures) || [], (f) => S.profiles[f.profile], kind, midiLive.strobeU);
  if (!hit.holds.length && !hit.fxIds.length) return;
  const h = { channels: hit.holds, fxIds: hit.fxIds, strobe: true, timer: setTimeout(() => midiHoldUp(key), maxMs || mp.MAX_HOLD_MS) };
  midiHeld.set(key, h);
  if (hit.holds.length) midiSend('api/raw', { owner: mp.HOLD_OWNER, channels: hit.holds }, 'hold:' + key, true);
  // The software strobe is a LEASE on the desk (api/fx flash:true, 3 s): it flashes the lamps even from a dark look, and the
  // desk lets go by itself if this page stops renewing it (reload, closed tab, pulled cable: R3-I2).
  if (hit.fxIds.length) {
    const lease = () => midiSend('api/fx', { mode: 'strobe', flash: true, ids: hit.fxIds }, 'hold:fx:' + key, true);
    lease();
    h.beat = setInterval(lease, 1000);
  }
}
// The rate knob turned while a strobe is held: the held strobe channel follows (through the cap only when the desk setting output.strobeLimit is on).
function midiStrobeRate() {
  const mp = window.deskMidiPatch;
  mp.setStrobeLimit(!!(S && S.output && S.output.strobeLimit));
  const dmx = mp.strobeDmxFromUnit(midiLive.strobeU);
  for (const [key, h] of midiHeld) {
    if (!h.strobe || !h.channels) continue;
    const lim = !!(S && S.output && S.output.strobeLimit);   // off (default) = the lamp's whole band 4..103, on = the 3 Hz cap
    const upd = h.channels.filter((c) => mp.isStrobeRate(c.value, lim)).map((c) => ({ ...c, value: dmx }));
    if (!upd.length) continue;
    h.channels = h.channels.map((c) => (mp.isStrobeRate(c.value, lim) ? { ...c, value: dmx } : c));
    midiSend('api/raw', { owner: mp.HOLD_OWNER, channels: upd }, 'hold:strobe-rate:' + key, true);
  }
}
// Every hit lets go: disarm, a new controller, page close. Goes out even as the gate closes.
function midiReleaseAll() {
  midiLive.shift = false;   // SHIFT is not a hold: a pulled cable or a new controller must not leave it down (F2, #1404 review)
  midiSend('api/fx', { clearFlash: true }, 'hold:clearflash', true);   // every software-strobe lease, the first thing out
  if (midiHeld.size && window.deskMidiPatch) midiSend('api/raw', { owner: window.deskMidiPatch.HOLD_OWNER, clear: true }, 'hold:clearall', true);
  for (const key of [...midiHeld.keys()]) {
    const t = midiTargets.find((x) => x.key === key);
    if (t && t.up) t.up(); else midiHoldUp(key);
  }
}

// Page close: the queue is awaited one fetch at a time and never runs once the page is gone, so the two clears leave as direct
// keepalive fetches (~60 bytes each, far under the 64 KB keepalive budget): every software-strobe lease and every raw hold of ours.
function midiPageClose() {
  midiLive.shift = false;
  const post = (route, body) => { try { fetch(route, { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true, body: JSON.stringify(body) }).catch(() => {}); } catch (e) { /* the page is going */ } };
  post('api/fx', { clearFlash: true });
  if (window.deskMidiPatch) post('api/raw', { owner: window.deskMidiPatch.HOLD_OWNER, clear: true });
  for (const h of midiHeld.values()) { clearTimeout(h.timer); clearInterval(h.beat); }
  midiHeld.clear(); midiPending.clear();
}

function buildMidiTargets() {
  const T = [];
  const cc = (key, label, read, apply) => T.push({ key, label, kind: 'cc', read, apply });
  const pad = (key, label, apply) => T.push({ key, label, kind: 'note', apply });
  const fixtures = (S && S.fixtures) || [];
  const chansOf = (f) => ((S.profiles[f.profile] || {}).channels || []);
  // An endless knob (the K2's encoders): dev's relative target (a cc with rel: true, stepped by midiPatch.relDelta),
  // plus a text for the value column, since it has no position of its own.
  const rel = (key, label, step, text) => T.push({ key, label, kind: 'cc', rel: true, read: () => 0, apply: () => {}, step, text });

  // GROUP FADERS (2026-11-27, Emily's K2): on top of the scene, like the master (engine.js subFrame). Pulled down,
  // the scene keeps running darker; pushed back up, it is the scene as saved. No fixture value is written.
  const subs = (S && S.submasters) || [];
  if (subs.length) {
    T.push({ group: 'Group faders  (on top of the scene)' });
    for (const s of subs) {
      if (s.id === 'strobe') continue;   // the strobe column has its own STROBE DIMMER
      if (s.id.startsWith('apc-')) continue;   // the APC40's own group faders sit on its track faders
      cc('sub:' + s.id, `${s.name}  fader  (${s.fixtureIds.length})`, () => midiSubGet(s.id, 'level') / 255,
        (u) => midiSubSet(s.id, { level: Math.round(u * 255) }));
      // The beams fader and the LED knob go back to full on every scene picked by hand, and waiting to be caught up
      // there read as "not working" (her words, 11-28): these two act at once from wherever the control sits.
      if (s.id === 'beams' || s.id === 'led') T[T.length - 1].noPickup = true;
    }
  }

  // ENDLESS KNOBS: each step moves from wherever the desk is now, so there is nothing to catch.
  T.push({ group: 'Endless knobs' });
  if (midiSub('beams')) {
    // Every beam by the same amount, on top of the scene's own pan/tilt and LFOs, so a fan keeps its shape.
    rel('rpan', 'Beams pan  (moves every beam)',
      (d) => midiSubSet('beams', { pan: clamp(midiSubGet('beams', 'pan') + d, -255, 255) }),
      () => midiSigned(midiSubGet('beams', 'pan')));
    rel('rtilt', 'Beams tilt  (moves every beam)',
      (d) => midiSubSet('beams', { tilt: clamp(midiSubGet('beams', 'tilt') + d, -255, 255) }),
      () => midiSigned(midiSubGet('beams', 'tilt')));
  }
  // Tempo and depth start from the desk's own fields, not a mirror: a Tap (on screen or on the K2) changes the
  // tempo behind this page's back, and the next turn must go on from there instead of jumping back.
  // Tempo does what the BPM field does: the chase steps once a beat.
  rel('rbpm', 'FX tempo  (1 bpm a step)', (d) => {
    const bpm = clamp(Math.round((+$('#bpm').value || midiLive.fxBpm) + d), 20, 300);
    $('#bpm').value = bpm; midiLive.fxBpm = bpm;
    midiSend('api/fx', { bpm });
    midiSend('api/chase', { holdMs: Math.round(60000 / bpm) });
  }, () => (+$('#bpm').value || midiLive.fxBpm) + ' bpm');
  rel('rdepth', 'FX depth', (d) => {
    const depth = clamp(Math.round((+$('#fxDepth').value || 0) + d * 4), 0, 255);
    $('#fxDepth').value = depth; midiLive.fxDepth = depth;
    $('#fxDepthOut').textContent = Math.round(depth / 255 * 100) + '%';
    midiSend('api/fx', { depth });
  }, () => Math.round((+$('#fxDepth').value || 0) / 2.55) + '%');

  T.push({ group: 'Faders & knobs' });

  cc('master', 'Master', () => midiLive.master / 255,
    (u) => { midiLive.master = Math.round(u * 255); midiSend('api/master', { master: midiLive.master }); });

  cc('alldim', 'All fixtures dimmer', () => midiLive.allDim / 255,
    (u) => { midiLive.allDim = Math.round(u * 255); midiSend('api/fixtures/all', { values: { dimmer: midiLive.allDim } }); });

  cc('fxdepth', 'FX depth', () => midiLive.fxDepth / 255,
    (u) => { midiLive.fxDepth = Math.round(u * 255); midiSend('api/fx', { depth: midiLive.fxDepth }); });

  cc('fxbpm', 'FX tempo  20–300', () => (midiLive.fxBpm - 20) / 280,
    (u) => { midiLive.fxBpm = Math.round(20 + u * 280); midiSend('api/fx', { bpm: midiLive.fxBpm }); });

  cc('hold', 'Chase hold  50–2000ms', () => (midiLive.holdMs - 50) / 1950,
    (u) => { midiLive.holdMs = Math.round(50 + u * 1950); midiSend('api/chase', { holdMs: midiLive.holdMs }); });

  cc('fade', 'Chase fade  0–2000ms', () => midiLive.fadeMs / 2000,
    (u) => { midiLive.fadeMs = Math.round(u * 2000); midiSend('api/chase', { fadeMs: midiLive.fadeMs }); });

  // Two group knobs read far better on a small controller than fifteen per-fixture ones.
  // The old page split them by the profile NAMES "Wash 8ch"/"Beam 16ch", which do not
  // exist on this desk — so membership is read off the channel roles instead, which is
  // what actually decides whether a fixture can move.
  const movers = fixtures.filter((f) => chansOf(f).includes('pan') || chansOf(f).includes('tilt'));
  const statics = fixtures.filter((f) => !chansOf(f).includes('pan') && !chansOf(f).includes('tilt'));
  const spread = (list, values) => (u) => {
    const v = Math.round(u * 255);
    for (const f of list) midiSend('api/fixture', { id: f.id, values: values(v) }, 'api/fixture:' + f.id);
  };
  if (statics.length) {
    cc('washdim', `Static fixtures dimmer  (${statics.length})`, () => 1, spread(statics, (v) => ({ dimmer: v })));
  }
  if (movers.length) {
    cc('beamdim', `Movers dimmer  (${movers.length})`, () => 1, spread(movers, (v) => ({ dimmer: v })));
    cc('beampan', 'Movers pan', () => 0.5, spread(movers, (v) => ({ pan: v })));
    cc('beamtilt', 'Movers tilt', () => 0.5, spread(movers, (v) => ({ tilt: v })));
  }

  // Then every fixture on its own, for whatever faders are left over.
  for (const f of fixtures) {
    cc('fix:' + f.id, f.name + '  dimmer', () => 1,
      (u) => midiSend('api/fixture', { id: f.id, values: { dimmer: Math.round(u * 255) } }, 'api/fixture:' + f.id));
  }

  // Every fixture used to offer exactly one target: its dimmer. On a laser that is the least
  // interesting channel it has — pattern, rotation, size and colour are the performance, and
  // none of them could reach a knob at all. So any fixture carrying channels a colour par does
  // not have gets a row per channel.
  //
  // Deliberately not every fixture: eight RGB pars would add twenty-four rows of r/g/b nobody
  // maps, and a mapping table you have to scroll past is how the one row you wanted gets lost.
  // The test is whether the profile has a channel that is neither the level nor an emitter —
  // that is exactly the set of fixtures whose channels DO something a colour picker cannot.
  const plain = new Set(['dimmer', 'r', 'g', 'b', 'w', 'a', 'y', 'uv', 'lime', 'warm', 'cool']);
  for (const f of fixtures) {
    const chans = chansOf(f);
    if (!chans.some((role) => !plain.has(role))) continue;
    for (const role of chans) {
      // The dimmer already has its own row above; a second one would bind two controls to
      // one value and they would fight.
      if (role === 'dimmer') continue;
      cc(`ch:${f.id}:${role}`, `${f.name}  ${roleLabel(role, f.profile)}`,
        () => (f.values && f.values[role] != null ? f.values[role] : 0) / 255,
        (u) => midiSend('api/fixture', { id: f.id, values: { [role]: Math.round(u * 255) } },
          `api/fixture:${f.id}:${role}`));
    }
  }

  // ---- the full patch (owner N7277; pure parts in midiPatch.js, design apc40-full-patch-design.md) ----
  // Group dimmers and switches, layer level and rate, tempo (tap, nudge, relative knob), zoom, the
  // colour effect, hold-to-flash hits, blackout release and panic. Movers STROBE is not here on
  // purpose: a venue safety decision, the owner's.
  const mp = window.deskMidiPatch;
  if (mp) {
    const rel = (key, label, step) => T.push({ key, label, kind: 'cc', rel: true, read: () => 0, apply: () => {}, step });
    const sendFx = (body, key) => midiSend('api/fx', body, key);
    const groups = mp.rigGroups(fixtures, S && S.groups).filter((g) => g.ids.length);

    T.push({ group: 'Groups  (left truss · right truss · back bars)' });
    for (const g of groups) {
      const ids = g.ids;
      cc(`grp:${g.key}:dim`, `${g.label} dimmer  (${ids.length})`, () => mp.groupSubRead((S && S.submasters) || [], g),   // the desk's group fader at catch time, never the copy taken at build
        (u) => { midiLive.base[g.key] = u; applyLevels([g.key], [g.key]); });
      pad(`grp:${g.key}:on`, `${g.label} on / off  (a press flips it)`, () => {
        if (!midiArmed) return;
        // flips what the desk shows now, not a copy; the LED follows at once
        const to = !mp.groupIsOn((S && S.fixtures) || [], g);
        for (const id of ids) { const f = fxById(id); if (f) f.on = to; midiSend('api/fixture', { id, on: to }, 'api/fixture:on:' + id, true); }
        midiPaintLights();
        midiFlash(`${g.label} ${to ? 'on' : 'off'}`);
      });
    }

    T.push({ group: 'Layer  (the Cues layer)' });
    const cueLayer = () => layerById(TOUCH_LOOK_LAYER);
    cc('layerlevel', 'Layer level  (Cues)', () => { const l = cueLayer(); return l && Number.isFinite(+l.level) ? +l.level : 1; },
      (u) => midiSend('api/layer', { id: TOUCH_LOOK_LAYER, level: Math.round(u * 1000) / 1000 }, 'api/layer:level'));
    cc('layerrate', 'Layer rate  (look speed 1/8x - 8x, centre 1x)', () => { const l = cueLayer(); return mp.unitFromRate(l ? l.rate : 1); },
      (u) => midiSend('api/layer', { id: TOUCH_LOOK_LAYER, rate: mp.rateFromUnit(u) }, 'api/layer:rate'));

    // Movement size (N7315): the Cues layer's pan/tilt swing around each look's own centre, 0-100 %, 100 = as written.
    cc('headscale', 'Movement size  (head swing 0-100 %, 100 = as the look is written)', () => { const l = cueLayer(); return l && Number.isFinite(+l.headScale) ? +l.headScale : 1; },
      (u) => { const v = mp.headScaleFromUnit(Math.round(u * 100) / 100); const l = cueLayer(); if (l) { if (v < 1) l.headScale = v; else delete l.headScale; } midiSend('api/layer', { id: TOUCH_LOOK_LAYER, headScale: v }, 'api/layer:headscale'); });

    // The 8 device knobs, one bank per TRACK SELECT (page = MIDI channel); each ring shows the desk's value.
    T.push({ group: 'Effect knobs  (device knobs 1-8, banked by TRACK SELECT 1-4)' });
    for (const k of mp.KNOBS) {
      cc(k.key, `${k.pageName}: ${k.label}  [${k.unitLabel}]  (bank ${k.ch} knob ${k.num - 15})`,
        () => { const u = mp.knobUnit(k, k.read(S)); return u === undefined ? 0.5 : u; },
        (u) => {
          const r = mp.knobSend(k, u, S);
          if (!r) return;
          if (r.route === 'api/lfos') S.lfos = r.body.lfos;   // the next knob of this page edits this list, not a stale one
          midiSend(r.route, r.body, 'kn:' + k.key);
        });
    }

    T.push({ group: 'Tempo  (tap · nudge · knob)' });
    const tapper = mp.createTapper();
    pad('tap', 'Tap tempo  (the beat and the speed)', () => {
      if (!midiArmed) return;
      const r = tapper.tap(Date.now());
      if (r.bpm != null) midiLive.fxBpm = r.bpm;
      midiLive.epochMine = { v: r.epoch, at: Date.now() };   // a poll in flight must not hand the old epoch back to a nudge (F5)
      if (S && S.fx) S.fx.epoch = r.epoch;
      sendFx(r, 'fx:tap');
      midiFlash(r.bpm != null ? `tap tempo ${r.bpm} BPM` : 'tap tempo: the beat is here, tap again for the speed');
    });
    const nudge = (dir) => () => {
      if (!midiArmed) return;
      const mine = midiLive.epochMine && Date.now() - midiLive.epochMine.at < 3000 ? midiLive.epochMine.v : null;   // our last write wins over a poll that left before it
      const e = mp.nudgeEpoch(mine != null ? mine : S && S.fx ? S.fx.epoch : 0, dir, Date.now());
      midiLive.epochMine = { v: e, at: Date.now() };
      if (S && S.fx) S.fx.epoch = e;   // a second press before the poll moves on from here
      sendFx({ epoch: e }, 'fx:nudge');
      midiFlash(`beat nudge ${dir > 0 ? '+' : '-'}${mp.NUDGE_MS} ms`);
    };
    pad('nudge:-', `Beat nudge  -${mp.NUDGE_MS} ms  (earlier)`, nudge(-1));
    pad('nudge:+', `Beat nudge  +${mp.NUDGE_MS} ms  (later)`, nudge(1));
    rel('tempo:rel', 'FX tempo  relative knob  (1 click = 1 BPM)', (d) => {
      midiLive.fxBpm = mp.bpmStep(midiLive.fxBpm, d);
      sendFx({ bpm: midiLive.fxBpm }, 'fx:bpm');
      midiFlash('FX tempo ' + midiLive.fxBpm + ' BPM');
    });

    T.push({ group: 'Beam and colour' });
    const zoomers = fixtures.filter((f) => mp.zoomRoles(S.profiles[f.profile]).length);
    if (zoomers.length) {
      cc('zoom', `Zoom  (${zoomers.length} fixtures with a zoom channel)`,
        () => { const f = zoomers[0] && fxById(zoomers[0].id); return f && f.values && f.values.zoom != null ? f.values.zoom / 255 : 0; },
        (u) => { const v = Math.round(u * 255); for (const f of zoomers) midiSend('api/fixture', { id: f.id, values: Object.fromEntries(mp.zoomRoles(S.profiles[f.profile]).map((r) => [r, v])) }, 'api/fixture:zoom:' + f.id); });
    }
    const cfx = () => (S && S.colorFx) || {};
    const sendCfx = (body, key, last) => { if (S) S.colorFx = Object.assign({}, cfx(), body); midiSend('api/colorfx', body, key, last); };
    cc('cfxamount', 'Colour FX amount', () => (cfx().amount != null ? cfx().amount : 255) / 255, (u) => sendCfx({ amount: Math.round(u * 255) }, 'cfx:amount'));
    cc('cfxbeats', 'Colour FX beats  (1 2 4 8 16 32)', () => mp.unitFromCfxBeats(cfx().beats), (u) => sendCfx({ beats: mp.cfxBeatsFromUnit(u) }, 'cfx:beats'));
    cc('cfxspread', 'Colour FX spread', () => (cfx().spread != null ? cfx().spread : 0.5), (u) => sendCfx({ spread: Math.round(u * 1000) / 1000 }, 'cfx:spread'));
    rel('cfxmode:rel', 'Colour FX mode  relative knob  (none hue chase swap)', (d) => {
      const m = mp.cfxModeStep(cfx().mode, d);
      if (m !== cfx().mode) { sendCfx({ mode: m }, 'cfx:mode'); midiFlash('colour FX ' + m); }
    });
    let cfxLast = 'hue';
    pad('cfxon', 'Colour FX on / off  (back to the last mode)', () => {
      if (!midiArmed) return;
      const cur = cfx().mode;
      if (cur && cur !== 'none') cfxLast = cur;
      const m = mp.cfxToggle(cur, cfxLast);
      sendCfx({ mode: m }, 'cfx:mode');
      midiFlash('colour FX ' + m);
    });

    // Hold-to-flash: white on while the pad is held, back on release. A raw hold sits over every look
    // and still rides the master and the blackout (midiPatch.js); the page releases it on pad up, on
    // disarm, on page close, and after MAX_HOLD_MS if the release never comes.
    T.push({ group: 'Hits  (on while held)' });
    const hit = (key, label, targets) => T.push({ key, label, kind: 'note',
      apply: () => midiHoldDown(key, targets()),
      up: () => midiHoldUp(key) });
    hit('hit:white', 'Hit: white flash, every fixture', () => fixtures);
    for (const g of groups.filter((x) => x.key !== 'back')) hit(`hit:${g.key}`, `Hit: ${g.label} flash`, () => fixtures.filter((f) => g.ids.includes(f.id)));
    // Strobe (N7314). Rate = track knob 1, 1-3 Hz; the page caps it (midiPatch.capStrobeDmx). Hits release on pad up, disarm, close.
    cc('strobe:rate', 'Strobe rate  1-20 Hz  (hits below; no cap, 3 Hz only with Strobe limit on)', () => midiLive.strobeU, (u) => { midiLive.strobeU = u; midiStrobeRate(); });
    T.push({ key: 'hit:strobe-all', label: 'Hit: strobe, back bars + soft strobe on the rest (hold)', kind: 'note',
      apply: () => midiStrobeDown('hit:strobe-all', 'all'), up: () => midiHoldUp('hit:strobe-all') });
    T.push({ key: 'hit:strobe-movers', label: 'Hit: strobe, movers, software only (hold)', kind: 'note',
      apply: () => midiStrobeDown('hit:strobe-movers', 'movers'), up: () => midiHoldUp('hit:strobe-movers') });
    const swapUp = () => {
      const h = midiHeld.get('hit:swap'); if (!h) return;
      clearTimeout(h.timer); midiHeld.delete('hit:swap');
      sendCfx(h.was, 'cfx:hit');
    };
    T.push({ key: 'hit:swap', label: 'Hit: colour swap, while held', kind: 'note',
      apply: () => {
        if (!midiArmed || midiHeld.has('hit:swap')) return;
        const was = { mode: cfx().mode || 'none', amount: cfx().amount != null ? cfx().amount : 255 };
        midiHeld.set('hit:swap', { was, timer: setTimeout(swapUp, mp.MAX_HOLD_MS) });
        sendCfx({ mode: 'swap', amount: 255 }, 'cfx:hit');
      },
      up: swapUp });


    // ---- map-all (owner 2026-11-27, agent-reports-2026-11-27/apc40-map-all.md) ----
    // Columns = tracks 1-8: left truss, right truss, back bars, movers, all, zoom, layer, colour FX. Everything below goes
    // through midiSend (ARM gate); a hit lets go on note-off, disarm, page close or its own timer.
    T.push({ group: 'Columns  (clip stop · solo · record arm · A/B · activator · crossfader)' });
    const colKeys = ['left', 'right', 'back'];
    const gById = Object.fromEntries(groups.map((g) => [g.key, g]));
    const colName = ['Left truss', 'Right truss', 'Back bars', 'Movers', 'All'];
    const moverFx = () => fixtures.filter((f) => mp.isMover(f, S.profiles[f.profile]));
    const colFx = (n) => (n <= 3 ? fixtures.filter((f) => ((gById[colKeys[n - 1]] || {}).ids || []).includes(f.id)) : n === 4 ? moverFx() : n === 5 ? fixtures : []);
    const soloIds = () => { const out = new Set(); for (const n of midiLive.solo) for (const f of colFx(n)) out.add(f.id); return out; };
    // A group's level = its fader x the crossfader (by side) x solo; the fader's own value is remembered per group.
    function applyLevels(keys, fresh) {
      if (!apcSubsReady(() => applyLevels(keys, fresh))) return;
      const solo = soloIds();
      // Blind: a desk-side change the page does not mirror is in flight (midiBlind). The press is remembered and applied from the
      // desk's own values once the poll has brought them; only a fader (fresh) sets its own base and goes out now.
      const blind = Date.now() < (midiLive.blindUntil || 0);
      if (blind && !(fresh && fresh.length)) { midiLive.relevel = () => applyLevels(allKeys()); return; }
      for (const key of keys) {
        const g = gById[key]; if (!g) continue;
        // The base is what the fader last set; when the desk moved the group since (scene recall, its own fader) the live
        // level is the base, so a SOLO / A-B / crossfader press never writes an old level back (F1, #1404 review).
        // The group's level is a desk GROUP FADER (`apc-<key>`, engine.js subFrame): a multiplier on top of whatever plays,
        // like the master. It used to be written into the lamps' dimmers, which a running look overwrites, so the fader
        // did nothing under a look (owner N7670). Solo is its own group fader (`apc-solo`, below): levels multiply.
        const live = mp.groupSubRead((S && S.submasters) || [], g);
        const xf = mp.xfadeFactor(midiLive.side[key], midiLive.xf);
        midiLive.base[key] = fresh && fresh.includes(key) ? midiLive.base[key] : mp.groupBase(midiLive.base[key], midiLive.wrote[key], live, xf);
        const v = Math.round(255 * midiLive.base[key] * xf);
        midiSubSet(mp.groupSubId(g), { level: v });
        // The page's mirror follows at once, as the lamps' dimmers did before: until the next poll a crossfader, A/B or
        // SOLO press and the pickup read this level, never the one before the move (#1404 F1; review r1 MUST 2).
        const sm = midiSub(mp.groupSubId(g)); if (sm) sm.level = v;
        midiLive.wrote[key] = v / 255;
      }
      apcSoloApply(solo);
    }
    // The APC40's desk group faders: one per truss group + `apc-solo` (the lamps a SOLO leaves at SOLO_REST). Made on the
    // desk the first time a fader moves while ARMED, kept with the show like the K2's; the K2 preset keeps them.
    let apcSubsBusy = null;
    let apcSubsGaveUp = false;   // the desk kept refusing this list (its limits): one try per page build, no loop
    function apcSubsWant() {
      const want = colKeys.filter((k) => gById[k]).map((k) => ({ id: mp.groupSubId(gById[k]), name: `APC ${gById[k].label}`, fixtureIds: gById[k].ids }));
      want.push({ id: 'apc-solo', name: 'APC solo (the others)', fixtureIds: null });
      return want;
    }
    function apcSubsReady(retry) {
      const have = new Map(((S && S.submasters) || []).map((s) => [s.id, s]));
      const want = apcSubsWant();
      const isStale = (m) => want.some((w) => { const h = m.get(w.id); return !h || (w.fixtureIds && h.fixtureIds.join(',') !== w.fixtureIds.join(',')); });
      if (!isStale(have)) return true;
      if (!midiArmed || midiLiveWait || apcSubsBusy || apcSubsGaveUp) return false;
      const ids = new Set(want.map((w) => w.id));
      // Every other group fader (the K2's) goes back as this page last moved it, so a whole-list post never snaps it back.
      const list = ((S && S.submasters) || []).filter((s) => !ids.has(s.id)).map((s) => ({ ...s, ...(midiSubs[s.id] || {}) })).concat(want.map((w) => {
        const h = have.get(w.id) || {};
        return { level: 255, pan: 0, tilt: 0, ...h, ...(midiSubs[w.id] || {}), id: w.id, name: w.name, fixtureIds: w.fixtureIds || h.fixtureIds || [] };
      }));
      submastersTouchedAt = Date.now();
      apcSubsBusy = post('api/submasters', { submasters: list }).then((r) => {
        if (!r || r.error) { midiFlash('APC group faders not made — ' + ((r && r.error) || 'no answer')); return; }
        S.submasters = r.submasters || list;
        // Kept as asked, ids AND lamps (the desk trims past 16 faders, 512 lamps or long ids): else one try, no loop.
        if (isStale(new Map(S.submasters.map((s) => [s.id, s])))) { apcSubsGaveUp = true; midiFlash('APC group faders not kept by the desk (too many group faders?)'); return; }
        if (retry) retry();
      }).finally(() => { apcSubsBusy = null; });
      return false;
    }
    function apcSoloApply(solo) {
      const rest = new Set();
      if (solo && solo.size) for (const k of colKeys) for (const id of ((gById[k] || {}).ids || [])) if (!solo.has(id)) rest.add(id);
      const cur = midiSub('apc-solo');
      const ids = [...rest];
      if (cur && cur.fixtureIds.join(',') === ids.join(',')) return;
      if (!midiArmed || midiLiveWait) return;
      submastersTouchedAt = Date.now();
      // No solo = the fader goes back to full, so the rail under the master says "solo" only while one is on.
      const list = ((S && S.submasters) || []).map((s) => (s.id === 'apc-solo'
        ? { ...s, fixtureIds: ids, level: ids.length ? Math.round(255 * mp.SOLO_REST) : 255 } : { ...s, ...(midiSubs[s.id] || {}) }));
      post('api/submasters', { submasters: list }).then((r) => { if (r && !r.error) S.submasters = r.submasters || list; });
    }
    const allKeys = () => colKeys.filter((k) => gById[k]);
    cc('xfade', 'Crossfader  (side A <-> side B of the three groups; centre = both full)', () => midiLive.xf,
      (u) => { midiLive.xf = u; applyLevels(allKeys()); });
    for (let n = 1; n <= 8; n++) {
      // A/B: 1-3 flip the group's side, 4 swaps every side, 5-8 time and crossfader reset.
      pad('ab:' + n, n <= 3 ? `A/B ${n}  ${colName[n - 1]} side A / B` : ['', '', '', 'A/B 4  swap every side', 'A/B 5  half time', 'A/B 6  double time', 'A/B 7  rate back to 1x', 'A/B 8  crossfader to centre'][n - 1], () => {
        if (!midiArmed) return;
        if (n <= 3) { const k = colKeys[n - 1]; midiLive.side[k] = midiLive.side[k] === 'A' ? 'B' : 'A'; applyLevels([k]); midiFlash(`${colName[n - 1]} side ${midiLive.side[k]}`); }
        else if (n === 4) { for (const k of colKeys) midiLive.side[k] = midiLive.side[k] === 'A' ? 'B' : 'A'; applyLevels(allKeys()); midiFlash('sides swapped'); }
        else if (n === 8) { midiLive.xf = 0.5; applyLevels(allKeys()); midiFlash('crossfader centre'); }
        else {
          const l = layerById(TOUCH_LOOK_LAYER);
          const to = n === 7 ? 1 : mp.rateStep(l ? l.rate : 1, n === 6 ? 1 : -1);
          if (l) l.rate = to;
          midiSend('api/layer', { id: TOUCH_LOOK_LAYER, rate: to }, 'api/layer:rate');
          midiFlash('layer rate ' + to + 'x');
        }
        midiPaintLights();
      });
    }
    // Clip stop = release the column (back to neutral). With SHIFT held it releases every column.
    const zoomersAll = () => fixtures.filter((f) => mp.zoomRoles(S.profiles[f.profile]).length);
    function releaseCol(n) {
      if (n <= 5) {
        const hadSolo = midiLive.solo.size;
        midiLive.solo.delete(n);
        if (n === 5) midiLive.solo.clear();
        if (midiLive.solo.size !== hadSolo) applyLevels(allKeys());   // the others come back from 15 %
        for (const f of colFx(n)) { f.on = true; midiSend('api/fixture', { id: f.id, on: true }, 'api/fixture:on:' + f.id, true); }
        if (n <= 3) { midiLive.base[colKeys[n - 1]] = 1; applyLevels([colKeys[n - 1]], [colKeys[n - 1]]); }
        else if (n === 5) { for (const k of allKeys()) midiLive.base[k] = 1; applyLevels(allKeys(), allKeys()); }
        else for (const f of colFx(4)) midiSend('api/fixture', { id: f.id, values: { dimmer: 255 } }, 'api/fixture:' + f.id);
      } else if (n === 6) {
        for (const f of zoomersAll()) midiSend('api/fixture', { id: f.id, values: Object.fromEntries(mp.zoomRoles(S.profiles[f.profile]).map((r) => [r, 0])) }, 'api/fixture:zoom:' + f.id);
      } else if (n === 7) {
        const l = layerById(TOUCH_LOOK_LAYER); if (l) { l.level = 1; l.rate = 1; delete l.headScale; }
        midiSend('api/layer', { id: TOUCH_LOOK_LAYER, level: 1, rate: 1, headScale: 1 }, 'api/layer:release');
      } else sendCfx({ mode: 'none' }, 'cfx:mode', true);   // urgent: the colour effect stops now, not behind the dimmer posts (F3)
    }
    for (let n = 1; n <= 8; n++) {
      pad('col:release:' + n, `Clip stop ${n}  release column ${n}  (shift: every column)`, () => {
        if (!midiArmed) return;
        if (midiLive.shift) { for (let i = 8; i >= 1; i--) releaseCol(i); midiFlash('every column released')   /* 8 first: the colour FX stop leaves first */; } else { releaseCol(n); midiFlash(`column ${n} released`); }
        midiPaintLights();
      });
    }
    T.push({ key: 'shift', label: 'Shift  (hold: clip stop releases every column)', kind: 'note',
      apply: () => { if (midiArmed) midiLive.shift = true; }, up: () => { midiLive.shift = false; } });
    // Solo 1-4: the column stays, the rest sits at 15 %. Solo 5-8: the colour effect mode, direct.
    for (let n = 1; n <= 8; n++) {
      pad('solo:' + n, n <= 4 ? `Solo ${n}  ${colName[n - 1]}  (others to ${Math.round(mp.SOLO_REST * 100)} %)` : `Solo ${n}  colour FX ${mp.CFX_MODES[n - 5]}`, () => {
        if (!midiArmed) return;
        if (n <= 4) { if (midiLive.solo.has(n)) midiLive.solo.delete(n); else midiLive.solo.add(n); applyLevels(allKeys()); midiFlash(midiLive.solo.size ? 'solo ' + [...midiLive.solo].map((i) => colName[i - 1]).join(' + ') : 'solo off'); }
        else { sendCfx({ mode: mp.CFX_MODES[n - 5] }, 'cfx:mode'); midiFlash('colour FX ' + mp.CFX_MODES[n - 5]); }
        midiPaintLights();
      });
    }
    // Record arm: a flash that ends on note-off, or after ARM_FLASH_MS (a toggle button may never send its note-off in Mode 0).
    const armKeys = (n) => 'arm:' + n;
    for (let n = 1; n <= 8; n++) {
      const key = armKeys(n);
      const down = () => (n <= 5 ? midiHoldDown(key, colFx(n), mp.ARM_FLASH_MS)   // 6 left, 7 right (software strobe), 8 back bars (strobe channel, capped)
        : midiStrobeDown(key, 'all', colFx(n - 5), mp.ARM_FLASH_MS));
      T.push({ key, label: n <= 5 ? `Record arm ${n}  hold: white flash, ${colName[n - 1]}` : `Record arm ${n}  hold: strobe ${colName[n - 6]}  (rate: track knob 1)`, kind: 'note', apply: down, up: () => midiHoldUp(key) });
    }
    // Activator 4-8 (1-3 are the group switches above).
    const layerOn = () => { const l = layerById(TOUCH_LOOK_LAYER); return !l || l.on !== false; };
    const actDo = {
      4: () => { const to = !colFx(4).every((f) => f.on !== false); for (const f of colFx(4)) { f.on = to; midiSend('api/fixture', { id: f.id, on: to }, 'api/fixture:on:' + f.id, true); } midiFlash('movers ' + (to ? 'on' : 'off')); },
      5: () => { const to = !fixtures.every((f) => f.on !== false); for (const f of fixtures) { f.on = to; midiSend('api/fixture', { id: f.id, on: to }, 'api/fixture:on:' + f.id, true); } midiFlash('all ' + (to ? 'on' : 'off')); },
      6: () => { const to = !layerOn(); const l = layerById(TOUCH_LOOK_LAYER); if (l) l.on = to; midiSend('api/layer', { id: TOUCH_LOOK_LAYER, on: to }, 'api/layer:on', true); midiFlash('Cues layer ' + (to ? 'on' : 'off')); },
      7: () => { const l = layerById(TOUCH_LOOK_LAYER); const frozen = l && Number.isFinite(+l.headScale) && l.headScale === 0; const to = frozen ? 1 : 0; if (l) { if (to < 1) l.headScale = 0; else delete l.headScale; } midiSend('api/layer', { id: TOUCH_LOOK_LAYER, headScale: to }, 'api/layer:head', true); midiFlash(to ? 'heads move' : 'heads frozen'); },
      8: () => { midiReleaseAll(); midiFlash('every hold and strobe released'); },
    };
    const actLabel = { 4: 'movers on / off', 5: 'all on / off', 6: 'Cues layer on / off', 7: 'freeze the heads', 8: 'release every hold and strobe' };
    for (let n = 4; n <= 8; n++) pad('act:' + n, `Activator ${n}  ${actLabel[n]}`, () => { if (!midiArmed) return; actDo[n](); midiPaintLights(); });

    T.push({ group: 'Transport extras  (user · arrows · device and bank buttons)' });
    pad('lookpage:home', 'Look page  first', () => midiLookPageStep(-1000));
    const fxStep = (d) => () => { if (!midiArmed) return; midiLive.fxDepth = Math.max(0, Math.min(255, midiLive.fxDepth + d)); midiSend('api/fx', { depth: midiLive.fxDepth }, 'fx:depth'); midiFlash('FX depth ' + midiLive.fxDepth); };
    pad('fx:up', 'FX depth  +32', fxStep(32));
    pad('fx:down', 'FX depth  -32', fxStep(-32));
    const spreadStep = (d) => () => {
      if (!midiArmed) return;
      const list = mp.KNOB_PAGES[0].knobs[1].values; const cur = list.indexOf(S && S.fx ? S.fx.spatial : 'patch');
      const to = list[(Math.max(0, cur) + d + list.length) % list.length];
      if (S && S.fx) S.fx.spatial = to;
      midiSend('api/fx', { spatial: to }, 'fx:spatial', true); midiFlash('FX spread ' + to);
    };
    pad('spread:prev', 'FX spread  previous', spreadStep(-1));
    pad('spread:next', 'FX spread  next', spreadStep(1));

    T.push({ group: 'Safety' });
    pad('blackoutoff', 'Blackout release  (always off)', () => {
      if (!midiArmed) return;
      midiLive.blackout = false; midiBlackoutSentAt = Date.now();
      midiBlackoutOv = { value: false, at: Date.now(), answeredAt: null };
      midiSend('api/master', { blackout: false });
      midiPaintLights();
    });
    pad('panic', 'Panic  (blackout, chase off, FX off, cues stop)', () => {
      if (!midiArmed) return;
      midiLive.blackout = true; midiBlackoutSentAt = Date.now();
      midiBlackoutOv = { value: true, at: Date.now(), answeredAt: null };
      midiLive.chase = false; midiLive.fxOn = false;
      midiSend('api/master', { blackout: true });
      midiSend('api/chase', { enabled: false });
      midiSend('api/fx', { enabled: false, all: true });
      midiSend('api/cues/stop', {}, 'panic:cues', true);
      midiPaintLights();
      midiFlash('PANIC: blackout, chase off, FX off, cues stopped');
    });
  }

  // The looks on the grid (midiCues.js lookAt): slot k of this page fires looks[40 * page + k],
  // with the call a tap on that look's tile on the desk makes (api/looks/fire), through the
  // ARM gate. Looked up at the press, so a changed look list never fires a stale look.
  T.push({ group: 'Looks on the grid  (desk order, 40 a page)' });
  if (window.deskMidiCues) {
    pad('lookpage:prev', 'Look page  previous', () => midiLookPageStep(-1));
    pad('lookpage:next', 'Look page  next', () => midiLookPageStep(1));
    for (const t of window.deskMidiCues.lookPadTargets()) {
      const k = Number(t.key.slice(8));
      pad(t.key, t.label, () => midiLookPress(k));
    }
  }

  T.push({ group: 'Pads & buttons' });

  pad('blackout', 'Blackout  on / off  (a press flips it)', midiBlackoutPress);
  pad('chaseon', 'Chase run / stop', () => {
    midiLive.chase = !midiLive.chase;
    midiSend('api/chase', { enabled: midiLive.chase });
  });
  pad('fxon', 'FX on / off', () => {
    midiLive.fxOn = !midiLive.fxOn;
    // Off stops the lights with an effect of their own as well (see postRigFx).
    midiSend('api/fx', midiLive.fxOn ? { enabled: true } : { enabled: false, all: true });
  });
  pad('fxnext', 'FX mode  next', () => midiStepFx(1));
  pad('fxprev', 'FX mode  prev', () => midiStepFx(-1));
  pad('bankup', 'Scene bank  +', () => midiSetBank(midiBank + 1));
  pad('bankdn', 'Scene bank  −', () => midiSetBank(midiBank - 1));

  for (let i = 0; i < 16; i++) pad('scene:' + i, 'Scene pad ' + (i + 1), () => midiRecallPad(i));

  // The cue list (midiCues.js): transport first, then one pad per cue. The body is read at
  // the press, from the desk's last cue state, so a switch never flips from a stale label.
  T.push({ group: 'Cues' });
  const mc = window.deskMidiCues;
  const cueNow = () => {
    if (!mc) return [];
    const view = mc.cueView(CUES, midiCueSent, Date.now());
    return [...mc.cueTransport(view), ...mc.cuePadTargets(view)];
  };
  for (const t of cueNow()) {
    pad(t.key, t.label, () => {
      const now = cueNow().find((x) => x.key === t.key);
      if (!now) { midiFlash(`${t.label}: not in the cue list any more`); return; }
      // Keyed per pad: two pads inside one flush are two cues, sent in press order, never
      // merged into one POST (a shared key would keep only the last index).
      midiSend(now.route, now.body, 'cue:' + now.key, true);
      if (midiArmed) mc.noteSent(midiCueSent, now.body, Date.now());
      midiFlash(midiArmed ? now.label : now.label + '  (not armed — nothing sent)');
    });
  }

  // The pushes of the endless knobs, and the container the pads play (the one open on the Control page).
  if (midiSub('beams')) {
    pad('rpan0', 'Beams pan  back to the scene', () => midiSubSet('beams', { pan: 0 }));
    pad('rtilt0', 'Beams tilt  back to the scene', () => midiSubSet('beams', { tilt: 0 }));
  }
  pad('tap', 'Tap tempo', () => { if (midiArmed) $('#tapBtn').click(); });
  pad('depthfull', 'FX depth  full', () => midiSetDepth(255));
  pad('contprev', 'Container  previous', () => midiStepContainer(-1));
  pad('contnext', 'Container  next', () => midiStepContainer(1));
  for (let i = 0; i < 16; i++) {
    pad('kpad:' + i, `Container pad ${i + 1}  (K2 Layer 2: +16 · Layer 3: pick a container)`, () => midiContainerPad(i));
  }

  // THE K2 LAYOUT (2026-11-27, the picture Emily confirmed): the live layer on top of the scene, column by column.
  // Held buttons act while pressed and let go on release (note-off).
  const hold = (key, label, down, up) => T.push({ key, label, kind: 'note', apply: down, up });
  const k2cc = (key, label, target, field, toVal, fromVal) => T.push({ key, label, kind: 'cc',
    read: () => fromVal(k2Get(target, field)), apply: (u) => k2Set(target, { [field]: toVal(u) }) });
  const byte = (u) => Math.round(u * 255);

  if (midiSub('strobe')) {
    T.push({ group: 'K2 · 1 Strobe  (Thunder Wash)' });
    rel('k2:strobeColour', 'Strobe colour  (red pink violet blue white)', (d) => k2StepColour('strobe', d),
      () => k2ColourName(k2Get('strobe', 'colour')));
    pad('k2:strobeWhite', 'Strobe colour → white', () => { k2Idx.strobe = 4; k2Set('strobe', { colour: [255, 255, 255] }); });
    k2cc('k2:strobeSpeed', 'Strobe speed  (1 → 30 a second)', 'strobe', 'speed', (u) => Math.round(11 + u * 239), (v) => (v - 11) / 239);
    k2cc('k2:strobeFlash', 'Strobe flash length', 'strobe', 'flash', byte, (v) => v / 255);
    k2cc('k2:strobeWhiteIn', 'Strobe white in the colour', 'strobe', 'white', byte, (v) => v / 255);
    k2cc('k2:strobeLevel', 'STROBE DIMMER', 'strobe', 'level', byte, (v) => v / 255);
    for (const [key, label, kind] of [['k2:holdWhite', 'WHITE strobe, dimmer 80  (hold)', 'white'],
      ['k2:holdSoft', 'WHITE strobe soft, dimmer 40  (hold)', 'soft'], ['k2:holdColour', 'COLOUR strobe full  (hold)', 'colour']]) {
      hold(key, label, () => k2HoldDown(key, 'strobe', { hold: kind }), () => k2HoldUp(key, 'strobe', { hold: null }));
    }
  }
  for (const [g, nm] of [['bulbs', 'Bulbs'], ['beams', 'Beams']]) {
    if (!midiSub(g)) continue;
    T.push({ group: `K2 · ${g === 'bulbs' ? 2 : 3} ${nm}` });
    rel(`k2:${g}Colour`, `${nm} colour  (red pink violet blue cyan)`, (d) => k2StepColour(g, d),
      () => { const c = k2Get(g, 'colour'); return c ? k2ColourName(c) : 'scene'; });
    pad(`k2:${g}Scene`, `${nm} colour → back to the scene`, () => { k2Idx[g] = -1; k2Set(g, { colour: null }); });
    if (g === 'bulbs') {
      k2cc('k2:bulbsMotion', 'Bulbs motion amount  (0 = still)', 'bulbs', 'motion', (u) => u, (v) => v);
      // A selector, not a level: the knob's place IS the effect, so it never waits to be caught.
      T.push({ key: 'k2:bulbsFx', label: 'Bulbs effect  (off · shine · ping-pong · breath · once)', kind: 'cc', noPickup: true,
        read: () => k2FxUnit(k2Get('bulbs', 'fx')), apply: (u) => k2PickFx('bulbs', u) });
    }
    if (g === 'beams') {
      // Full right is the scene's own zoom again, so the knob always has a way home.
      k2cc('k2:beamsZoom', 'Beam zoom  (full right = the scene)', 'beams', 'zoom', (u) => (u >= 0.98 ? null : byte(u)), (v) => (v == null ? 1 : v / 255));
      k2cc('k2:beamsRing', 'Ring glow', 'beams', 'ring', byte, (v) => v / 255);
    }
    k2cc(`k2:${g}White`, `${nm} colour → white`, g, 'white', (u) => u, (v) => v);
    pad(`k2:${g}Mute`, `${nm} on / off`, () => {
      if (!midiArmed) return;
      const off = !k2Get(g, 'mute');
      k2Set(g, { mute: off }); say(`K2: ${nm} ${off ? 'OFF' : 'on'}`, off);
    });
    hold(`k2:${g}Strobe`, g === 'beams' ? 'Beams strobe one by one, 3 a second  (hold)' : `${nm} strobe 3 a second  (hold)`,
      () => k2HoldDown(`k2:${g}Strobe`, g, { strobe: true }), () => k2HoldUp(`k2:${g}Strobe`, g, { strobe: false }));
    hold(`k2:${g}Flash`, `${nm} WHITE chase, one ${g === 'bulbs' ? 'column at a time, dimmer 80' : 'beam at a time'}  (hold)`,
      () => k2HoldDown(`k2:${g}Flash`, g, { flash: true }), () => k2HoldUp(`k2:${g}Flash`, g, { flash: false }));
  }
  T.push({ group: 'K2 · 4 Whole room' });
  k2cc('k2:roomMotion', 'Scene LFO depth  (0 = everything still)', 'room', 'motion', (u) => u, (v) => v);
  k2cc('k2:roomStrobe', 'Colour strobe on everything  (3 a second)', 'room', 'strobe', (u) => u, (v) => v);
  pad('k2:blackout', 'BLACKOUT  (press again = back)', k2Blackout);
  pad('k2:nextColour', 'Next colour  (whole room)', k2NextColour);
  pad('k2:turn', 'Colour turn red ↔ cyan  on / off', () => {
    if (!midiArmed) return;
    const on = !k2Get('room', 'turn');
    k2Set('room', { turn: on }); say('K2: colour turn ' + (on ? 'ON' : 'off'));
  });

  // Her K2's own sections first in the mapping table; the generic targets follow.
  const k2At = T.findIndex((t) => t.group && t.group.startsWith('K2 ·'));
  if (k2At > 0) T.unshift(...T.splice(k2At));
  midiTargets = T;
}

// ---- group faders, containers ---------------------------------------------------
function midiSub(id) { return ((S && S.submasters) || []).find((s) => s.id === id) || null; }
function midiSubGet(id, k) {
  const neutral = k === 'level' ? 255 : 0;
  const m = midiSubs[id];
  if (midiArmed && m && m[k] != null) return m[k];
  const s = midiSub(id);
  return s && Number.isFinite(s[k]) ? s[k] : neutral;
}
function midiSubSet(id, patch) {
  if (!midiArmed || !midiSub(id)) return;
  midiSubs[id] = Object.assign(midiSubs[id] || {}, patch);
  submastersTouchedAt = Date.now();
  midiSend('api/submaster', Object.assign({ id }, midiSubs[id]), 'api/submaster:' + id);
  paintSubNote();
}
const midiSigned = (v) => (v > 0 ? '+' + v : String(v));
// "FX depth full" is the depth knob turned all the way: same field, same post.
function midiSetDepth(depth) {
  if (!midiArmed) return;
  $('#fxDepth').value = depth; midiLive.fxDepth = depth;
  $('#fxDepthOut').textContent = Math.round(depth / 255 * 100) + '%';
  midiSend('api/fx', { depth });
}

// The pads play the container open on the Control page, in its own order: pad 1 is its first scene. On a K2,
// layer 2 plays scenes 17-32 and layer 3 plays 33-48 of the same container.
function midiContainerPad(i) {
  if (!midiArmed || !S) return;
  // Layer 3 (her layout): the grid picks the container instead, pad 1 = the first tab on the Control page.
  if (midiNoteLayer === 3) {
    const list = banks().map((b) => b.id);
    if (unfiledIds().length) list.push(UNFILED);
    if (!list[i]) { say(`K2: there is no container ${i + 1}`); return; }
    setBankView(list[i]);
    const now = currentContainer();
    say(`K2 pads → ${now ? now.name : '—'}  (Layer back to 1 to play it)`);
    return;
  }
  const cur = currentContainer();
  if (!cur) { say('K2: no container is open', true); return; }
  const ids = cur.sceneIds.filter((id) => S.scenes.some((s) => s.id === id));
  const n = (midiNoteLayer - 1) * 16 + i;
  const sc = S.scenes.find((s) => s.id === ids[n]);
  if (!sc) { say(`K2: ${cur.name} has no scene ${n + 1}`); return; }
  midiSend('api/scenes/recall', { id: sc.id }, 'recall');
  k2SceneReset();
  say(`K2 → ${sc.name}`);
}

function midiStepContainer(dir) {
  if (!midiArmed || !S) return;
  const list = banks().map((b) => b.id);
  if (unfiledIds().length) list.push(UNFILED);
  if (!list.length) return;
  const cur = currentContainer();
  let i = list.indexOf(cur ? cur.id : null);
  i = i < 0 ? 0 : (i + dir + list.length) % list.length;
  setBankView(list[i]);
  const now = currentContainer();
  say(`K2 pads → ${now ? now.name : '—'}`);
}

// The rail under the master says when a group fader or the K2's live layer is not where a scene expects it, so a
// pulled-down fader or a forgotten mute can never look like a broken scene. Silent when nothing is changed.
function paintSubNote() {
  const el = $('#subNote');
  if (!el) return;
  const parts = [];
  for (const s of (S && S.submasters) || []) {
    if (s.id === 'strobe') continue;   // no fader of its own: the K2's strobe column says it below
    const lvl = midiSubGet(s.id, 'level'), pan = midiSubGet(s.id, 'pan'), tilt = midiSubGet(s.id, 'tilt');
    if (lvl < 255) parts.push(`${s.name} ${Math.round(lvl / 2.55)}%`);
    if (pan) parts.push(`${s.name} pan ${midiSigned(pan)}`);
    if (tilt) parts.push(`${s.name} tilt ${midiSigned(tilt)}`);
  }
  for (const id of ['bulbs', 'beams', 'led']) {
    const nm = { bulbs: 'Bulbs', beams: 'Beams', led: 'LED' }[id];
    const c = k2Get(id, 'colour');
    if (c && !k2Get('room', 'turn')) parts.push(`${nm} ${k2ColourName(c)}`);
    if (k2Get(id, 'mute')) parts.push(`${nm} OFF`);
    if (k2Get(id, 'white') > 0) parts.push(`${nm} white ${Math.round(k2Get(id, 'white') * 100)}%`);
    if (k2Get(id, 'motion') < 1) parts.push(`${nm} motion ${Math.round(k2Get(id, 'motion') * 100)}%`);
    if (k2Get(id, 'zoom') != null) parts.push(`${nm} zoom ${Math.round(k2Get(id, 'zoom') / 2.55)}%`);
    if (k2Get(id, 'ring') > 0) parts.push(`${nm} ring ${Math.round(k2Get(id, 'ring') / 2.55)}%`);
    if (k2Get(id, 'fx')) parts.push(`${nm} ${K2_FX_NAME[k2Get(id, 'fx')] || k2Get(id, 'fx')}`);
  }
  if (k2Get('room', 'motion') < 1) parts.push(`LFO depth ${Math.round(k2Get('room', 'motion') * 100)}%`);
  if (k2Get('room', 'strobe') > 0) parts.push(`colour strobe ${Math.round(k2Get('room', 'strobe') * 100)}%`);
  if (k2Get('room', 'turn')) parts.push('colour turn ON');
  if (k2Get('strobe', 'level') > 0) parts.push(`STROBE ${Math.round(k2Get('strobe', 'level') / 2.55)}%`);
  const html = parts.map(esc).join('<br>');
  el.hidden = !parts.length;
  if (el.innerHTML !== html) el.innerHTML = html;
}

// ---- the K2 live layer (live.js on the desk) ------------------------------------
// What Emily's K2 plays on top of the scene: the strobe column (Thunder Wash), colours, motion depth, mutes, held
// flashes. The desk keeps it on the engine, never in the show. This page keeps a mirror of what it sent while armed,
// for soft takeover, and reads the desk's own `S.live` otherwise.
const K2_STROBE_COLS = [['red', [255, 0, 0]], ['pink', [255, 0, 170]], ['violet', [141, 0, 170]], ['blue', [0, 0, 255]], ['white', [255, 255, 255]]];
const K2_COLS = [['red', [255, 0, 0]], ['pink', [255, 0, 170]], ['violet', [141, 0, 170]], ['blue', [0, 0, 255]], ['cyan', [0, 210, 255]]];
const K2_DEFAULT = { room: { motion: 1, strobe: 0, turn: false }, strobe: { level: 0, speed: 120, colour: [255, 255, 255], white: 0, flash: 128 },
  group: { colour: null, white: 0, motion: 1, zoom: null, ring: 0, mute: false, fx: null } };
const k2Mirror = { room: {}, strobe: {}, bulbs: {}, beams: {}, led: {} };
const K2_LIVE_ROUTE = 'api/live';
const k2Holds = new Map();          // binding key -> { target, body } while the button is down
const k2Idx = { strobe: 4, bulbs: -1, beams: -1, led: -1, room: -1 };   // where each colour knob is in its list
let k2BlackAt = 0;
let k2SeenSeq = null;               // the desk's live.seq last seen: it moves on every scene picked by hand

// A scene picked by hand puts the K2's look back to the scene's own (desk: live.js resetLook). Forget this page's copy
// of it, so a toggle reads the desk again and the colour knobs start from the scene; the look knobs then act at once
// from wherever they sit, rather than waiting to be caught. Faders, the strobe column and held buttons are untouched.
const K2_LOOK_KEYS = ['k2:bulbsMotion', 'k2:bulbsWhite', 'k2:bulbsFx', 'k2:beamsWhite', 'k2:beamsZoom', 'k2:beamsRing',
  'k2:roomMotion', 'k2:roomStrobe'];
// With no argument the look is neutral (this page just picked a scene, so the desk will reset it the same way); with
// the desk's own S.live it is copied from there (a scene picked somewhere else).
function k2SceneReset(src) {
  const look = { colour: null, white: 0, motion: 1, zoom: null, ring: 0, mute: false, fx: null };
  for (const g of ['bulbs', 'beams', 'led']) {
    const d = src && src.groups && src.groups[g];
    for (const f of Object.keys(look)) k2Mirror[g][f] = d && d[f] !== undefined ? d[f] : look[f];
    const c = k2Mirror[g].colour;
    k2Idx[g] = c ? K2_COLS.findIndex(([, v]) => v.join() === c.join()) : -1;
  }
  const room = { motion: 1, strobe: 0, turn: false };
  for (const f of Object.keys(room)) k2Mirror.room[f] = src && src.room && src.room[f] !== undefined ? src.room[f] : room[f];
  k2Idx.room = -1;
  for (const k of K2_LOOK_KEYS) { midiPickup[k] = false; delete midiLastVal[k]; }
  // The beams fader and the LED knob went back to full on the desk. They act at once (noPickup, her ask 11-28), so the
  // first move sets the level from wherever the control sits. With no `src` the desk's answer is not in yet: hold full.
  for (const id of ['beams', 'led']) {
    if (!midiSub(id)) continue;
    if (src) { if (midiSubs[id]) delete midiSubs[id].level; } else midiSubs[id] = Object.assign(midiSubs[id] || {}, { level: 255 });
    const k = 'sub:' + id;
    midiPickup[k] = false; delete midiLastVal[k];
  }
  paintSubNote();
}
// The bulbs' effect knob: five equal stretches, left to right.
const K2_FX = [null, 'shine', 'pingpong', 'breath', 'once'];
const K2_FX_NAME = { shine: 'shine', pingpong: 'ping-pong', breath: 'breath', once: 'once' };
const k2FxUnit = (fx) => (K2_FX.indexOf(fx || null) + 0.5) / K2_FX.length;
function k2PickFx(g, u) {
  if (!midiArmed) return;
  const fx = K2_FX[Math.min(K2_FX.length - 1, Math.floor(u * K2_FX.length))];
  if (fx === (k2Get(g, 'fx') || null)) return;   // still inside the same stretch: nothing new ('once' fires on the way in)
  k2Set(g, { fx });
  say(`K2: ${g} effect → ${fx ? K2_FX_NAME[fx] : 'off (the scene)'}`);
}

function k2Get(target, field) {
  const m = k2Mirror[target];
  if (midiArmed && m && m[field] !== undefined) return m[field];
  const live = S && S.live;
  const src = live ? (target === 'room' ? live.room : target === 'strobe' ? live.strobe : live.groups && live.groups[target]) : null;
  if (src && src[field] !== undefined) return src[field];
  const d = target === 'room' ? K2_DEFAULT.room : target === 'strobe' ? K2_DEFAULT.strobe : K2_DEFAULT.group;
  return d[field];
}
function k2Set(target, patch, key) {
  if (!midiArmed) return;
  Object.assign(k2Mirror[target], patch);
  midiSend('api/live', Object.assign({ target }, patch), 'api/live:' + (key || target));
  paintSubNote();
}
const k2ColourName = (c) => {
  const hit = [...K2_COLS, ...K2_STROBE_COLS].find(([, v]) => v.join() === (c || []).join());
  return hit ? hit[0] : 'colour';
};

// A held button: the press goes out at once and again every second while it stays down; the desk lets go 2.5 s after
// the last one by itself. Release sends `up` — or, for the strobe's three holds, the one still held.
function k2HoldDown(key, target, down) {
  if (!midiArmed) return;
  k2Holds.set(key, { target, body: down });
  k2Set(target, down, 'hold:' + key);
}
function k2HoldUp(key, target, up) {
  if (!k2Holds.delete(key)) return;
  const other = [...k2Holds.entries()].find(([, h]) => h.target === target && 'hold' in h.body && 'hold' in up);
  k2Set(target, other ? other[1].body : up, 'hold:' + key);
}
setInterval(() => {
  if (!midiArmed) return;
  for (const [k, h] of k2Holds) midiSend('api/live', Object.assign({ target: h.target }, h.body), 'api/live:hold:' + k);
}, 1000);
// Arming: the group faders and the K2 live layer start from the desk, not from what an old session left in the mirrors.
function k2ArmReset() {
  for (const k of Object.keys(midiSubs)) delete midiSubs[k];
  for (const t of Object.keys(k2Mirror)) k2Mirror[t] = {};
}
// Disarming lets go of every held button at once — straight to the desk, since the queue drops everything while safe.
function k2ReleaseAll() {
  const offs = { strobe: { hold: null } };
  for (const [, h] of k2Holds) {
    const off = h.target === 'strobe' ? offs.strobe : ('flash' in h.body ? { flash: false } : { strobe: false });
    fetch(K2_LIVE_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ target: h.target }, off)) }).catch(() => {});
  }
  k2Holds.clear();
}

// Colour knobs: one detent = one colour. A group starts on the scene's own colours (-1); the first step either way
// lands on the list, and the push goes back to the scene. The strobe's list ends on white, which its push picks.
function k2StepColour(target, d) {
  const list = target === 'strobe' ? K2_STROBE_COLS : K2_COLS;
  const n = list.length;
  let i = k2Idx[target];
  i = i < 0 ? (d > 0 ? 0 : n - 1) : (i + (d > 0 ? 1 : -1) + n) % n;
  k2Idx[target] = i;
  if (target === 'strobe') k2Set('strobe', { colour: list[i][1] });
  else { k2Set(target, { colour: list[i][1] }); if (k2Get('room', 'turn')) k2Set('room', { turn: false }); }
  say(`K2: ${target === 'strobe' ? 'Strobe' : target} → ${list[i][0]}`);
}
function k2NextColour() {
  if (!midiArmed) return;
  const i = k2Idx.room = (k2Idx.room + 1) % K2_COLS.length;
  for (const g of ['bulbs', 'beams', 'led']) { k2Idx[g] = i; k2Set(g, { colour: K2_COLS[i][1] }); }
  if (k2Get('room', 'turn')) k2Set('room', { turn: false });
  say('K2: whole room → ' + K2_COLS[i][0]);
}
// Blackout from the K2 is a toggle (her layout: press = dark, press again = back). Read from the desk unless this
// page pressed it in the last two seconds, so a quick second press is not undone by a poll that has not caught up.
function k2Blackout() {
  if (!midiArmed || !S) return;
  const cur = Date.now() - k2BlackAt < 2000 ? midiLive.blackout : !!S.blackout;
  midiLive.blackout = !cur; k2BlackAt = Date.now();
  midiSend('api/master', { blackout: !cur });
  say(cur ? 'K2: blackout OFF' : 'K2: BLACKOUT', !cur);
}
// The strobe speed knob covers the Thunder Wash's whole strobe range, 11..250 = about 1 to 30 flashes a second
// (her call: the strobe at the back may go past the room's 3-a-second rule; bulbs and beams never do).
const k2SpeedHz = (v) => 1 + (v - 11) / 239 * 29;

// ---- device presets ---------------------------------------------------------
// The wizard maps whatever you wiggle, in the order you wiggle it. That is the right
// answer for an unknown controller and the wrong one for a controller whose layout is
// fixed and known. A preset is a plain list of [control -> target key], matched on the
// port NAME, because that is the only thing a browser can tell us about the hardware.
//
// XONE:K2, read off Emily's own K2 on 2026-11-27 (every control once, then Layer):
//   MIDI channel 2 by default here (the preset takes whatever channel the K2 has been seen on);
//   4 endless knobs CC 0-3 (1 = a step clockwise, 127 = a step back), their pushes notes 52-55;
//   12 knobs CC 4-7 / 8-11 / 12-15; 12 buttons above the faders notes 48-51 / 44-47 / 40-43;
//   4 faders CC 16-19; the 4x4 grid under them notes 36-39 / 32-35 / 28-31 / 24-27, top row first.
//   Layer adds 36, then 72, to every button (midiFoldK2 folds it back) and sends 12 / 16 / 20 itself.
// The preset that was here came off a different K2: channel 1, and blackout / chase / FX on 12 / 16 / 20,
// which are all the Layer button. On this K2 it mapped nothing that answered.
const MIDI_PRESETS = [{
  match: /apc\s*40/i,
  name: 'Akai APC40 mkII',
  // Master fader, PLAY = GO, bank arrows = look pages, the 5 x 8 grid = the desk's looks (midiCues.js).
  build: () => !window.deskMidiCues ? [] : window.deskMidiCues.apc40Preset(midiTargets.filter((t) => t.key).map((t) => t.key)),
}, {
  match: /xone:?\s*k2/i,
  name: 'Allen & Heath XONE:K2',
  groups: true,
  // Her confirmed layout (2026-11-27, K2-plan-light-desk.png). Each column, top to bottom: endless knob (and its
  // push), knob, button, knob, button, knob, button, fader. Master stays on screen only; fader 4 is faulty on her K2
  // (stops at 91, drifts), so it is left unbound and the LED level sits on the knob above it.
  build: (ch) => {
    const out = [];
    const cc = (num, key) => out.push({ key, type: 'cc', ch, num });
    const note = (num, key) => out.push({ key, type: 'note', ch, num });
    const column = (enc, push, k1, b1, k2, b2, k3, b3, fader, [e, p, a, x, b, y, c, z, f]) => {
      if (e) cc(enc, e); if (p) note(push, p);
      if (a) cc(k1, a); if (x) note(b1, x);
      if (b) cc(k2, b); if (y) note(b2, y);
      if (c) cc(k3, c); if (z) note(b3, z);
      if (f) cc(fader, f);
    };
    column(0, 52, 4, 48, 8, 44, 12, 40, 16, ['k2:strobeColour', 'k2:strobeWhite', 'k2:strobeSpeed', 'k2:holdWhite',
      'k2:strobeFlash', 'k2:holdSoft', 'k2:strobeWhiteIn', 'k2:holdColour', 'k2:strobeLevel']);
    column(1, 53, 5, 49, 9, 45, 13, 41, 17, ['k2:bulbsColour', 'k2:bulbsScene', 'k2:bulbsMotion', 'k2:bulbsStrobe',
      'k2:bulbsWhite', 'k2:bulbsMute', 'k2:bulbsFx', 'k2:bulbsFlash', 'sub:bulbs']);
    column(2, 54, 6, 50, 10, 46, 14, 42, 18, ['k2:beamsColour', 'k2:beamsScene', 'k2:beamsZoom', 'k2:beamsStrobe',
      'k2:beamsWhite', 'k2:beamsMute', 'k2:beamsRing', 'k2:beamsFlash', 'sub:beams']);
    column(3, 55, 7, 51, 11, 47, 15, 43, 19, ['rbpm', 'tap', 'k2:roomMotion', 'k2:blackout',
      'k2:roomStrobe', 'k2:nextColour', 'sub:led', 'k2:turn', null]);
    // The grid: the open container's scenes, reading order; Layer 2 = the next 16, Layer 3 = pick a container.
    [36, 37, 38, 39, 32, 33, 34, 35, 28, 29, 30, 31, 24, 25, 26, 27].forEach((n, i) => note(n, 'kpad:' + i));
    return out;
  },
}];

function midiPresetFor(portName) {
  return MIDI_PRESETS.find((p) => p.match.test(String(portName || ''))) || null;
}

// The channel the controller has actually been heard on, or null.
function midiSeenChannel() {
  const any = [...midiSeenCC, ...midiSeenNote][0];
  return any ? +any.split(':')[0] : null;
}

// The K2's groups, read off the patch. The studio's master Dimmer (a fixture that is one dimmer channel and nothing
// else) is in none of them, ever: nothing on the K2 may reach the room's real master. Bulbs are the plain colour
// lights; a static light with a strobe channel (the Thunder Wash) is the K2's strobe column, never a bulb.
function k2GroupsFromPatch() {
  const fx = (S && S.fixtures) || [];
  const chans = (f) => ((S.profiles[f.profile] || {}).channels || []);
  const isRoomMaster = (f) => { const c = chans(f); return c.length === 1 && c[0] === 'dimmer'; };
  const mover = (f) => chans(f).includes('pan') || chans(f).includes('tilt');
  const led = (f) => !mover(f) && /wled|pixel|strip/i.test(f.profile + ' ' + f.name);
  const use = fx.filter((f) => !isRoomMaster(f));
  const old = new Map(((S && S.submasters) || []).map((s) => [s.id, s]));
  const keep = (id, name, list) => Object.assign({ level: 255, pan: 0, tilt: 0 }, old.get(id) || {},
    { id, name, fixtureIds: list.map((f) => f.id) });
  return [
    keep('bulbs', 'Bulbs', use.filter((f) => !mover(f) && !led(f) && !chans(f).includes('strobe'))),
    keep('beams', 'Beams', use.filter(mover)),
    keep('led', 'LED', use.filter(led)),
    keep('strobe', 'Strobe', use.filter((f) => !mover(f) && !led(f) && chans(f).includes('strobe'))),
  ].filter((s) => s.fixtureIds.length);
}

async function midiApplyPreset() {
  // The open input if there is one, otherwise whatever the picker is showing — so the
  // preset can be applied from the name alone, before MIDI access has been granted.
  const sel = $('#miInputs');
  const port = (midiInput && midiInput.name)
    || (sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : '');
  const preset = midiPresetFor(port);
  if (!preset) {
    midiFlash(`no preset for "${port || 'this device'}" — use the wizard`);
    return;
  }
  if (preset.groups) {
    const list = k2GroupsFromPatch().concat(((S && S.submasters) || []).filter((s) => s.id.startsWith('apc-')));
    const r = await post('api/submasters', { submasters: list });
    if (r && r.error) { midiFlash('group faders not made — ' + r.error); return; }
    S.submasters = (r && r.submasters) || list;
  }
  buildMidiTargets();                       // group faders and 'ch:' targets depend on the current patch
  const known = new Set(midiTargets.filter((t) => t.key).map((t) => t.key));
  const ch = midiSeenChannel() || 2;
  // A preset is the whole layout: what an older layout bound and this one does not is let go. Scenes bound to a pad
  // by hand (recall:) stay.
  for (const k of Object.keys(midiMap)) if (!k.startsWith('recall:')) delete midiMap[k];
  let n = 0;
  for (const b of preset.build(ch)) {
    if (!known.has(b.key)) continue;        // a rig with no movers has no pan knob
    midiAssign(b.key, b.type, b.ch, b.num);
    n++;
  }
  midiDraw(); midiDrawSceneGrid(); paintSubNote();
  midiPrefSet({ preset: preset.name });
  const g = (S.submasters || []).map((s) => `${s.name} ${s.fixtureIds.length}`).join(', ');
  midiFlash(`${preset.name}: ${n} controls on channel ${ch}${g ? ' · group faders: ' + g : ''}`);
}

// Look pages. The page change never touches the rig (no midiSend), so it works armed or not.
function midiLookPageStep(dir) {
  const mc = window.deskMidiCues;
  if (!mc) return;
  const n = padLooksOf().length;
  const was = midiLookPage;
  midiLookPage = mc.clampLookPage(midiLookPage + dir, n);
  if (midiLookPage !== was) midiRepaintLookPads();
  midiDrawLookPage();
  midiFlash(`look page ${midiLookPage + 1}/${mc.lookPageCount(n)}` + (midiLookPage === was ? '  (end of the list)' : ''));
}
// All 40 pads are sent again on a page change: forgetting them makes the diff send them all.
function midiRepaintLookPads() {
  if (!window.deskMidiCues) return;
  for (let k = 0; k < window.deskMidiCues.LOOK_PADS; k++) {
    const b = midiMap['lookpad:' + k];
    if (b && b.type === 'note') midiLedSent.delete(b.num);
  }
  midiPaintLights();
}
function midiDrawLookPage() {
  const el = $('#miLookPage');
  if (!el || !window.deskMidiCues) return;
  const mc = window.deskMidiCues, n = padLooksOf().length;
  midiLookPage = mc.clampLookPage(midiLookPage, n);
  // Looks, not slots: an order has empty slots and repeats, and a look made after it may have no pad.
  const total = looksOf().length, onPads = new Set(padLooksOf().filter(Boolean).map((l) => l.id)).size;
  const off = curPadOrder() && total > onPads ? ` (${total - onPads} not on the pads)` : '';
  el.textContent = `look page ${midiLookPage + 1}/${mc.lookPageCount(n)} · ${total} looks${off}`;
}

function midiStepFx(dir) {
  const modes = (S && S.fxModes) || [];
  if (!modes.length) return;
  let i = modes.indexOf(midiLive.fxMode);
  if (i < 0) i = 0;
  midiLive.fxMode = modes[(i + dir + modes.length) % modes.length];
  midiSend('api/fx', { mode: midiLive.fxMode, all: true });   // for the whole rig, like the pads
  midiFlash('FX mode → ' + midiLive.fxMode);
}

function midiRecallPad(i) {
  if (!S) return;
  const sc = S.scenes[midiBank * 16 + i];
  if (!sc) { midiFlash(`pad ${i + 1}: no scene in this bank`); return; }
  midiSend('api/scenes/recall', { id: sc.id }, 'recall');
  midiFlash('recall → ' + sc.name);
}

function midiSetBank(n) {
  if (!S) return;
  midiBank = clamp(n, 0, Math.max(0, Math.ceil(S.scenes.length / 16) - 1));
  midiDrawBank();
}

/* ---- incoming ---- */
const midiKeyFor = (type, ch, num) => Object.keys(midiMap).find((k) => {
  const b = midiMap[k];
  return b && b.type === type && b.ch === ch && b.num === num;
}) || null;

function midiPageMessage(e) {
  const [a, b, c] = e.data;
  const type = a & 0xf0, ch = (a & 0x0f) + 1;
  midiMsgCount++;
  // The press goes first and the log after it: the log's scroll forces a layout (74 ms on a
  // full desk, measured), and the press must not wait for a line of text to be drawn.
  if (type === 0xb0) {                                    // control change
    midiSeenCC.add(ch + ':' + b);
    // Clamped: a controller sending a byte above 127 is out of spec, and without this it
    // drives a target past full and reads "157%" in the value column.
    if (midiApc) midiApc.live({ type: 'cc', ch, num: b, unit: clamp(c / 127, 0, 1), raw: c });   // the drawing shows every real move, bound or not
    midiHandle('cc', ch, b, clamp(c / 127, 0, 1), c);
    midiMonitor('cc', `ch${mpad(ch, 2)}  CC ${mpad(b, 3)}   ${mpad(c, 3)}${midiBar(c / 127)}`);
  } else if (type === 0x90 && c > 0) {                    // note on
    // A K2's Layer 2 / 3 notes fold back onto layer 1 (midiFoldK2), so one binding works on all three layers.
    const k = midiFoldK2(b);
    midiNoteLayer = k.layer;
    midiSeenNote.add(ch + ':' + k.num);
    if (midiApc) midiApc.live({ type: 'note', ch, num: b, down: true });
    midiHandle('note', ch, k.num, 1);
    midiMonitor('note', `ch${mpad(ch, 2)}  NOTE ${mpad(k.num, 3)} on  vel ${mpad(c, 3)}${k.layer > 1 ? `   (layer ${k.layer}, sent ${b})` : ''}`);
  } else if (type === 0x80 || (type === 0x90 && c === 0)) {
    const k = midiFoldK2(b);
    midiMonitor('other', `ch${mpad(ch, 2)}  NOTE ${mpad(k.num, 3)} off`);
    if (midiApc) midiApc.live({ type: 'note', ch, num: b, down: false });
    midiRelease(ch, k.num);   // a held button lets go

  } else if (type === 0xe0) {                             // pitch bend — some faders use it
    const v = ((c << 7) | b) / 16383;
    midiHandle('bend', ch, 0, v);
    midiMonitor('cc', `ch${mpad(ch, 2)}  BEND      ${Math.round(v * 127)}${midiBar(v)}`);
  } else {
    midiMonitor('other', `ch${mpad(ch, 2)}  0x${a.toString(16)} ${b} ${c}`);
  }
  midiPill('#miMsgStat', `msgs <b>${midiMsgCount}</b>`);
  $('#miSeen').textContent = `seen: ${midiSeenCC.size} controls, ${midiSeenNote.size} pads`;
}

// A pad let go. Only a hit (a target with up()) cares; everything else fires on the press.
// The K2's held buttons (WHITE strobe, Bulbs strobe …) are such targets too: they let go here.
function midiRelease(ch, num) {
  if (midiLearnRow || midiWizardOn || midiSceneLearn) return;
  const key = midiKeyFor('note', ch, num);
  const t = key && midiTargets.find((x) => x.key === key);
  if (t && t.up) t.up();
  // ACTIVATOR: a press flips it, on the note-on, whatever the press length (owner N7276; R3-I4: the old "flip again on a
  // note-off of 600 ms or more" turned every long press back). The note-off of a momentary button never flips.
}

// The K2's buttons sit on notes 24-55 in layer 1, 60-91 in layer 2 and 96-127 in layer 3; Layer itself sends
// 12 / 16 / 20 and is never folded. Any other controller passes through untouched.
function midiFoldK2(n) {
  if (!midiIsK2()) return { num: n, layer: 1 };
  if (n >= 96) return { num: n - 72, layer: 3 };
  if (n >= 60) return { num: n - 36, layer: 2 };
  return { num: n, layer: 1 };
}

function midiHandle(type, ch, num, unit, raw) {
  // A scene armed on the grid takes the next PAD, whatever it was bound to before.
  if (midiSceneLearn) {
    if (type !== 'note') { midiSceneMsg('that was a fader — press a pad for a scene'); return; }
    midiAssign('recall:' + midiSceneLearn, type, ch, num);
    const sc = S && S.scenes.find((s) => s.id === midiSceneLearn);
    midiSceneMsg(`bound "${sc ? sc.name : midiSceneLearn}" ← ch${ch} note ${num}`);
    midiSceneLearn = null; midiDraw(); midiDrawSceneGrid();
    return;
  }
  if (midiLearnRow) { midiAssign(midiLearnRow, type, ch, num); midiLearnRow = null; midiDraw(); return; }
  if (midiWizardOn && !midiKeyFor(type, ch, num)) { midiWizardAssign(type, ch, num); return; }

  const key = midiKeyFor(type, ch, num);
  if (!key) return;
  if (key.startsWith('recall:')) return;   // handled by the shared dispatcher, ungated
  let t = midiTargets.find((x) => x.key === key);
  // Targets are rebuilt on the MIDI page; a cue list loaded while another page was open
  // has pads the list does not know yet. Rebuild once instead of dropping the press.
  if (!t) { buildMidiTargets(); t = midiTargets.find((x) => x.key === key); }
  if (!t) return;

  if (t.kind === 'note') { if (type !== 'note') return; t.apply(); midiHit(key); return; }
  if (type === 'note') return;
  // A relative encoder (TEMPO, CUE LEVEL): clicks, not a position, so no takeover; Safe sends nothing.
  if (t.rel) {
    if (!midiArmed) return;
    const d = window.deskMidiPatch ? window.deskMidiPatch.relDelta(raw) : 0;
    if (d) { t.step(d); midiHit(key); }
    return;
  }
  // Safe: a fader only records where it is. Applying it would move the mirror the takeover reads
  // (a master pulled to 0 in Safe, then ARM, then 1/127 = caught at once = the rig goes dark).
  if (!midiArmed || midiLiveWait) { midiLastVal[key] = unit; return; }

  // A device knob bank change: the unit re-sends all 8 positions on the new channel. Those are positions, not turns, so
  // every knob waits to be caught again (else the bank change would jump every value).
  if (key.startsWith('kn:') && midiKnobBank !== ch) {
    if (midiKnobBank != null) for (const k of Object.keys(midiMap)) if (k.startsWith('kn:')) { midiPickup[k] = true; delete midiLastVal[k]; }
    midiKnobBank = ch;
  }
  // soft takeover: ignore until the physical control crosses the desk's value
  if (midiPickup[key] && !t.noPickup) {
    const target = t.read ? t.read() : 0;
    if (!Number.isFinite(target)) { midiLastVal[key] = unit; return; }   // never catch on a target that is not a number (N1)
    const prev = midiLastVal[key];
    midiLastVal[key] = unit;
    const crossed = prev != null
      && ((prev <= target && unit >= target) || (prev >= target && unit <= target));
    if (!crossed && Math.abs(unit - target) > 0.02) { if (page === 'midi') midiDraw(); return; }
    // Caught. Redraw so the row stops reading "catch →" — a control that is live and
    // still says it is waiting is the same lie the pickup marker exists to prevent.
    midiPickup[key] = false;
    if (page === 'midi') midiDraw();
  }
  midiLastVal[key] = unit;
  t.apply(unit);
  midiHit(key);
}

function midiAssign(key, type, ch, num) {
  // one control drives one target — take it off whatever had it
  for (const k of Object.keys(midiMap)) {
    const b = midiMap[k];
    if (b && b.type === type && b.ch === ch && b.num === num) delete midiMap[k];
  }
  midiMap[key] = { type, ch, num };
  const tgt = midiTargets.find((x) => x.key === key);
  midiPickup[key] = type !== 'note' && !(tgt && tgt.rel);   // a relative knob has no position either; a pad has no position to catch; only faders and knobs wait for takeover
  delete midiLastVal[key];
  saveMidiMap();
}

function midiWizardAssign(type, ch, num) {
  const want = (type === 'note') ? 'note' : 'cc';
  const next = midiTargets.find((t) => t.key && t.kind === want && !t.rel && !midiMap[t.key]);
  if (!next) { midiFlash(`every ${want} target is already mapped`); return; }
  midiAssign(next.key, type, ch, num);
  midiFlash(`bound ${next.label}  ←  ${midiDescribe(midiMap[next.key])}`);
  midiDraw();
}

function midiMapByNumber() {
  const cmp = (a, b) => (a[0] - b[0]) || (a[1] - b[1]);
  const ccs = [...midiSeenCC].map((s) => s.split(':').map(Number)).sort(cmp);
  const nts = [...midiSeenNote].map((s) => s.split(':').map(Number)).sort(cmp);
  if (!ccs.length && !nts.length) { midiFlash('nothing seen yet — move a fader and press a pad first'); return; }
  let n = 0;
  for (const t of midiTargets) {
    if (!t.key) continue;
    if (t.kind === 'cc' && !t.rel && ccs.length) { const c = ccs.shift(); midiAssign(t.key, 'cc', c[0], c[1]); n++; }
    else if (t.kind === 'note' && nts.length) { const c = nts.shift(); midiAssign(t.key, 'note', c[0], c[1]); n++; }
  }
  midiDraw();
  midiFlash(`mapped ${n} controls by number`);
}

/* ---- drawing ---- */
// The mirror of what the desk holds. Read from the desk while Safe, and once more at ARM.
// midiLiveWait: armed before the desk's first state arrived. Nothing that reads the mirror may act then (the
// mirror holds the page's defaults, master 255): the first state fills it, see midiLiveArrived.
let midiLiveWait = false;
function midiRefreshLive() {
  // Only a real desk state counts (N1): an error body or a half state must not end the wait with the page's defaults.
  if (!S || !Number.isFinite(S.master) || !S.fx || !S.chase) return false;
  midiLive.master = S.master;
  midiLive.fxDepth = S.fx.depth; midiLive.fxBpm = S.fx.bpm;
  midiLive.fxMode = S.fx.mode; midiLive.fxOn = !!S.fx.enabled;
  midiLive.holdMs = S.chase.holdMs; midiLive.fadeMs = S.chase.fadeMs;
  midiLive.chase = !!S.chase.enabled;
  return true;
}
// Called with every state this page applies. While armed and still waiting for the first one, the mirror is
// read from the desk's real values and every fader must be caught again from there (I1 of the #1394 review).
function midiLiveArrived() {
  if (!midiArmed || !midiLiveWait || !S) return;
  if (!midiRefreshLive()) return;   // not a desk state: keep waiting, the next poll tries again
  midiLiveWait = false;
  midiLive.blackout = midiBlackoutNow();
  for (const k of Object.keys(midiMap)) if (midiMap[k].type !== 'note') { midiPickup[k] = true; delete midiLastVal[k]; }
  midiDraw();
  midiPaintLights();
}

function buildMidi() {
  // While disarmed the desk is the authority on where everything sits, so takeover has
  // a true reference the moment you arm.
  // The pad toggles, so a poll that left before the press landed must not undo the mirror: what this
  // page sent in the last 2.5 s wins (same rule as the cue switches, midiCues.js SENT_WINS_MS).
  if (S) midiLive.blackout = midiBlackoutNow();   // by request time, not the old 2.5 s age (L7)
  if (!midiArmed) midiRefreshLive();
  // While armed this page is the one moving the master, and the slow poll deliberately
  // holds S.master back mid-gesture — so read the mirror, or the pill reports a value the
  // rig left several seconds ago.
  // The desk readout is the app's own poll, not a second one of this page's: a "—" on a
  // page that is plainly talking to the desk is a dead instrument.
  midiPill('#miDeskStat', `desk <b>${pollFails ? 'error' : 'ok'}</b>`, pollFails ? 'bad' : 'good');
  const mv = midiArmed ? midiLive.master : (S ? S.master : null);
  const black = midiBlackoutNow();
  midiPill('#miMasterStat', `master <b>${mv == null ? '—' : mv}</b>${black ? ' · BLACK' : ''}`, black ? 'bad' : '');
  const sig = (S ? S.fixtures.map((f) => f.id + f.name + f.profile + ':' + f.universe).join('|') + '#' + S.scenes.length + '#' + (S.groups || []).map((g) => g.name + (g.ids || []).length).join('|') : '')
    + '#' + (S && Array.isArray(S.looks) ? S.looks.map((l) => l.id).join(',') : '') + '#' + (CUES && Array.isArray(CUES.list) ? CUES.list.map((c) => c.id + c.name).join('|') + (CUES.autoplay ? 'A' : '') + (CUES.loop ? 'L' : '') : '');
  if (sig !== midiSig) { midiSig = sig; buildMidiTargets(); midiDraw(); midiDrawBank(); }
  midiApcUpdate();
}

// The drawn APC40 (apc40draw.js): the pane's picture of the controller. It shows the same
// colours the pad lights are sent (apc40Lights), so it cannot disagree with the real unit, and
// a click on it goes through the same target.apply() + ARM gate as the real pad.
let midiApc = null;
// Brightness x 100 of every look by id (GET api/midi/padorder), for the drawn APC40's column headers.
let midiPadBright = null, midiPadBrightBusy = false;
async function midiLoadPadBright() {
  if (midiPadBrightBusy) return;
  midiPadBrightBusy = true;
  try {
    const r = await (await fetch('api/midi/padorder')).json();
    const m = {};
    for (const p of (r && r.pads) || []) if (p.id) m[p.id] = p.brightness;
    midiPadBright = m;
  } catch (e) { midiPadBright = midiPadBright || {}; }
  midiPadBrightBusy = false;
  midiApcUpdate();
}
// The pad order is a desk setting, not a MIDI message: it never touches the rig, so it needs no ARM.
async function midiSetPadOrder(body, said) {
  // Every pad changes at once, under the fingers of whoever plays (an armed controller may be in ANOTHER tab): always ask.
  if (!window.confirm('This moves looks to other pads on every controller now. Continue?')) return;
  const r = await post('api/midi/padorder', body);
  const note = $('#miOrderNote');
  if (!r || r.error) { if (note) note.textContent = 'not changed: ' + ((r && r.error) || 'no answer'); return; }
  if (S) S.padOrder = r.padOrder;
  midiOrderWin = { order: r.padOrder, at: Date.now() };
  midiPadBright = null;   // the shading needs the scores again (the GET sends none while the order is off)
  midiLookPage = 0;
  midiRepaintLookPads(); midiDrawLookPage(); midiApcUpdate();
  if (note) note.textContent = said;
  midiFlash(said);
}
$('#miOrderBright').addEventListener('click', () => midiSetPadOrder({ mode: 'brightness' }, 'pads: dark (left) to bright (right)'));
$('#miOrderDesk').addEventListener('click', () => midiSetPadOrder({ clear: true }, 'pads: desk order'));
// The blackout the pad and its LED go by: the desk's last reading (state.onAir.blackout / api/onair), with the
// pad's own send held over it until a reading ASKED FOR after the desk answered that send has arrived.
let midiBlackoutOv = null;   // { value, at, answeredAt|null }
function midiBlackoutNow() {
  const desk = onAirNow.known ? onAirNow.blackout : !!(S && S.blackout);
  const o = midiBlackoutOv;
  if (!o) return desk;
  const readAt = onAirNow.known ? onAirNow.at : layersAskedAt;
  if ((o.answeredAt != null && readAt >= o.answeredAt) || Date.now() - o.at > 10000) { midiBlackoutOv = null; return desk; }
  return o.value;
}
let midiBlackoutSentAt = 0;   // when the blackout pad last sent (see buildMidi)
function midiApcPress(key) {
  let t = midiTargets.find((x) => x.key === key);
  if (!t) { buildMidiTargets(); t = midiTargets.find((x) => x.key === key); }
  if (!t || t.kind !== 'note') return;
  t.apply(); midiHit(key);
}
// A click or drag on the drawn unit is a controller message through the SAME door as the real APC40 (midiHandle / midiRelease:
// the desk's own binding map, soft takeover, the ARM gate), never a second copy of what each control does.
function midiApcMsg(m) {
  if (!midiArmed || midiLearnRow || midiWizardOn || midiSceneLearn) return;
  if (m.type === 'note' && !m.down) { midiRelease(m.ch, m.num); return; }
  // A drawn fader has its own takeover (the drag), so it skips the real unit's pickup; afterwards the REAL unit must catch
  // the desk again and forgets its last value, else its next move jumps the rig (round 3, finding 2).
  const key = m.type === 'cc' ? midiKeyFor('cc', m.ch, m.num) : null;
  const tg = key && midiTargets.find((x) => x.key === key);
  const pos = !!(tg && !tg.rel);
  if (pos) midiPickup[key] = false;
  try { midiHandle(m.type, m.ch, m.num, m.unit, m.raw); }
  finally { if (pos) { midiPickup[key] = true; delete midiLastVal[key]; } }
}
// What the desk reads for every bound fader / knob (0..1), so a change made anywhere on the desk moves the drawn control.
function midiApcValues() {
  const out = {};
  for (const t of midiTargets) { if (t.group || t.kind !== 'cc' || t.rel || !t.read || !midiMap[t.key]) continue; try { const u = t.read(); if (Number.isFinite(u)) out[t.key] = u; } catch (e) { /* a target that cannot read yet */ } }
  const mp = window.deskMidiPatch;
  if (mp && S) { try { Object.assign(out, mp.knobRings(S)); } catch (e) { /* no rings yet */ } }
  return out;
}
function midiApcUpdate() {
  if (page !== 'midi' || !window.deskApc40Draw || !$('#miApc')) return;
  if (!midiPadBright && !midiPadBrightBusy && S) midiLoadPadBright();
  if (!midiApc) midiApc = window.deskApc40Draw.create($('#miApc'), { press: midiApcPress, send: midiApcMsg, armed: () => midiArmed });
  const mv = midiArmed ? midiLive.master : (S ? S.master : null);
  midiApc.update({
    map: midiMap, cues: CUES, state: { blackout: midiBlackoutNow() },
    looks: padLooksOf(), order: curPadOrder(), bright: midiPadBright, page: midiLookPage, activeId: lookOnAirId(),
    master: mv == null ? undefined : mv / 255, values: midiApcValues(), strobeLimit: !!(S && S.output && S.output.strobeLimit),
  });
}

function midiDraw() {
  const body = $('#miMapBody');
  if (!body) return;
  let html = '', n = 0;
  for (const t of midiTargets) {
    if (t.group) { html += `<tr class="migrp"><td colspan="4">${esc(t.group)}</td></tr>`; continue; }
    const b = midiMap[t.key];
    if (b) n++;
    const bind = b
      ? (midiPickup[t.key] && !t.rel && !t.noPickup
        ? `<span class="mibind pickup">catch → ${midiPct(t)}</span>`
        : `<span class="mibind">${midiDescribe(b)}</span>`)
      : '<span class="mibind none">—</span>';
    html += `<tr data-key="${esc(t.key)}"${midiLearnRow === t.key ? ' class="learning"' : ''}>
      <td class="mitgt">${esc(t.label)}</td>
      <td>${bind}</td>
      <td class="mival">${b ? midiValText(t) : ''}</td>
      <td class="miact"><button class="sq small" data-learn="${esc(t.key)}">${midiLearnRow === t.key ? 'move it…' : 'learn'}</button>${b ? ` <button class="sq small danger" data-clear="${esc(t.key)}" title="Unbind">✕</button>` : ''}</td>
    </tr>`;
  }
  // Direct scene binds live outside the target table — they are made by tapping a scene.
  const direct = Object.keys(midiMap).filter((k) => k.startsWith('recall:'));
  if (direct.length) {
    html += '<tr class="migrp"><td colspan="4">Scenes — direct binds</td></tr>';
    for (const k of direct) {
      n++;
      const sc = S && S.scenes.find((s) => s.id === k.slice(7));
      html += `<tr>
        <td class="mitgt${sc ? '' : ' missing'}">${esc(sc ? sc.name : k.slice(7))}</td>
        <td><span class="mibind">${midiDescribe(midiMap[k])}</span></td>
        <td class="mival"></td>
        <td class="miact"><button class="sq small danger" data-clear="${esc(k)}" title="Unbind">✕</button></td>
      </tr>`;
    }
  }
  body.innerHTML = html;
  $('#miMapCount').textContent = n ? `${n} bound` : 'nothing bound';
}

function midiDescribe(b) {
  if (b.type === 'note') return `ch${b.ch}  note ${b.num}`;
  if (b.type === 'bend') return `ch${b.ch}  bend`;
  return `ch${b.ch}  CC ${b.num}`;
}
const midiPct = (t) => (t.read ? Math.round(t.read() * 100) + '%' : '—');
function midiValText(t) {
  if (t.kind === 'note') return '';
  if (t.rel) return t.text ? t.text() : '';
  const v = midiLastVal[t.key];
  return v == null ? '—' : Math.round(v * 100) + '%';
}

function midiHit(key) {
  if (page !== 'midi') return;
  if (midiApc) midiApc.hit(key);
  const tr = $(`tr[data-key="${CSS.escape(key)}"]`);
  if (!tr) return;
  tr.classList.add('hit');
  clearTimeout(tr._t);
  tr._t = setTimeout(() => tr.classList.remove('hit'), 160);
  const t = midiTargets.find((x) => x.key === key);
  if (tr.children[2] && t) tr.children[2].textContent = midiValText(t);
}

function midiDrawBank() {
  if (!S) return;
  const max = Math.max(1, Math.ceil(S.scenes.length / 16));
  $('#miBankLabel').textContent = `pad bank ${midiBank + 1}/${max} · ${S.scenes.length} scenes`;
  midiDrawLookPage();
  midiDrawSceneGrid();
}

function midiDrawSceneGrid() {
  if (!S) return;
  const q = ($('#miSceneFilter').value || '').toLowerCase();
  const chips = S.scenes.filter((s) => !q || s.name.toLowerCase().includes(q)).map((s) => {
    const b = midiMap['recall:' + s.id];
    const cls = midiSceneLearn === s.id ? ' learning' : b ? ' bound' : '';
    return `<button class="michip${cls}" data-scene="${esc(s.id)}" title="${b ? midiDescribe(b) + ' — tap to clear' : 'tap, then press a pad on the controller'}">${esc(s.name)}${b ? ` <i>${b.num}</i>` : ''}</button>`;
  }).join('');
  $('#miSceneGrid').innerHTML = chips || '<span class="empty">no scene matches</span>';
}

/* ---- monitor and status ---- */
function midiMonitor(cls, text) {
  if (page !== 'midi') return;   // the log is only ever read here; keep the show cheap
  const m = $('#miMon');
  const first = m.firstChild;
  if (first && first.className === 'empty') m.innerHTML = '';
  const d = document.createElement('div');
  d.className = cls; d.textContent = text;
  m.appendChild(d);
  while (m.children.length > 220) m.removeChild(m.firstChild);
  m.scrollTop = m.scrollHeight;
}
const mpad = (n, w) => String(n).padStart(w, ' ');
const midiBar = (u) => '  ' + '█'.repeat(Math.round(clamp(u, 0, 1) * 20)).padEnd(20, '·');
const midiFlash = (m) => { $('#miWizNote').textContent = m; if (midiApc) midiApc.say(m); };
const midiSceneMsg = (m) => { $('#miSceneMsg').textContent = m; };
function midiPill(sel, html, cls) {
  const e = $(sel);
  if (!e) return;
  e.innerHTML = html;
  e.className = 'mipill' + (cls ? ' ' + cls : '');
}
const midiSayState = (t, bad) => {
  const e = $('#miSaveStat');
  e.textContent = 'map: ' + t;
  e.classList.toggle('bad', !!bad);
};
const midiExplain = (html) => { $('#miCheckNote').innerHTML = html; };

/* ---- devices ---- */
function midiListInputs() {
  if (!midiAccess) return;
  const sel = $('#miInputs');
  const ins = [...midiAccess.inputs.values()];
  const saved = midiPrefs().inputName || '';
  if (!ins.length) {
    sel.innerHTML = '<option value="">— no MIDI inputs found —</option>';
    midiPill('#miMidiStat', 'MIDI <b>no devices</b>', 'bad');
    midiBindInput('');
    return;
  }
  const opts = ins.map((i) =>
    `<option value="${esc(i.id)}">${esc(i.name + (i.manufacturer ? '  ·  ' + i.manufacturer : ''))}</option>`).join('');
  // The remembered port is matched by its exact name and by nothing else: if it is absent, no other port is
  // taken in its place. With nothing remembered, a real device is picked; a loopback/"through" port never
  // is, because it never sends anything (L5 of the #1394 review). The operator's own choice (change) wins.
  const cur = sel.value ? ins.find((i) => i.id === sel.value) : null;
  const pick = cur || (saved ? ins.find((i) => i.name === saved) : ins.find((i) => !/through|loopmidi/i.test(i.name))) || null;
  if (!pick) {
    sel.innerHTML = `<option value="">${saved ? esc('— ' + saved + ' — not connected —') : '— choose an input —'}</option>` + opts;
    sel.value = '';
    midiBindInput('');
    midiPill('#miMidiStat', saved ? `MIDI <b>${esc(saved)} not connected</b>` : `MIDI <b>${ins.length} in, none chosen</b>`, 'bad');
    midiAccessReady = true;
    midiRestoreTry();
    return;
  }
  sel.innerHTML = opts;
  sel.value = pick.id;
  midiBindInput(pick.id);
  midiPill('#miMidiStat', `MIDI <b>${ins.length} in</b>`, 'good');
  midiAccessReady = true;
  midiRestoreTry();
}

function midiBindInput(id) {
  if (!midiAccess) return;
  for (const i of midiAccess.inputs.values()) i.onmidimessage = null;
  midiInput = midiAccess.inputs.get(id) || null;
  if (midiInput) midiInput.onmidimessage = onMidiMessage;
  midiBindLights();
}

// ---- pad lights (midiCues.js apc40Lights) ----
// The output port with the input's name, only for a controller whose lights we know (the
// APC40 mkII). Lights never move the rig, so they follow the desk whether the page is armed or
// not: the pads show the show even in Safe.
function midiBindLights() {
  midiLedOut = null;
  midiLedSent.clear();
  if (!midiAccess || !midiInput || !/apc\s*40/i.test(midiInput.name || '')) return;
  midiLedOut = [...midiAccess.outputs.values()].find((o) => o.name === midiInput.name)
    || [...midiAccess.outputs.values()].find((o) => /apc\s*40/i.test(o.name || '')) || null;
  midiPaintLights();
}
// One painter (midiCues.js createLedPainter): lights go out at the press (optimistic), the
// answer of api/looks/fire corrects them, the next poll confirms them.
let midiPainter = null;
// Is each rig group on, as the desk shows it now (the activator LEDs).
// Lights of the per-track buttons: { key: velocity } (0 off, 1 on, 2 = the second colour of the A/B buttons).
function midiColLeds() {
  const mp = window.deskMidiPatch;
  if (!mp || !S) return {};
  const out = {};
  const ks = ['left', 'right', 'back'];
  for (let n = 1; n <= 3; n++) out['ab:' + n] = midiLive.side[ks[n - 1]] === 'B' ? 2 : 1;
  for (let n = 1; n <= 4; n++) out['solo:' + n] = midiLive.solo.has(n) ? 1 : 0;
  const cm = (S.colorFx && S.colorFx.mode) || 'none';
  for (let n = 5; n <= 8; n++) out['solo:' + n] = mp.CFX_MODES[n - 5] === cm ? 1 : 0;
  const fx = S.fixtures || [];
  const mv = fx.filter((f) => mp.isMover(f, S.profiles[f.profile]));
  out['act:4'] = mv.length && mv.every((f) => f.on !== false) ? 1 : 0;
  out['act:5'] = fx.length && fx.every((f) => f.on !== false) ? 1 : 0;
  const l = layerById(TOUCH_LOOK_LAYER);
  out['act:6'] = !l || l.on !== false ? 1 : 0;
  out['act:7'] = l && l.headScale === 0 ? 0 : 1;
  out['act:8'] = midiHeld.size ? 1 : 0;
  return out;
}
function midiGroupOn() {
  const mp = window.deskMidiPatch;
  if (!mp || !S) return {};
  const out = {};
  for (const g of mp.rigGroups(S.fixtures, S.groups)) if (g.ids.length) out[g.key] = mp.groupIsOn(S.fixtures, g);
  return out;
}
// Each device-knob ring shows the desk's value (midiPatch.knobRings); none before the desk's state arrives.
function midiRings() { try { return S && window.deskMidiPatch ? window.deskMidiPatch.knobRings(S) : {}; } catch (e) { return {}; } }
function midiLeds() {
  if (!midiPainter && window.deskMidiCues) {
    midiPainter = window.deskMidiCues.createLedPainter({
      sent: midiLedSent,
      out: () => midiLedOut,
      armed: () => midiArmed,   // only the armed tab owns the pads' lights (a getter: midiArmed is declared further down)
      map: () => midiMap,
      cues: () => CUES,
      state: () => ({ blackout: midiBlackoutNow(), groupOn: midiGroupOn(), rings: midiRings(), cols: midiColLeds() }),
      looks: () => padLooksOf(),   // a function declaration, hoisted: the const looksOf is further down
      page: () => midiLookPage,
      setPage: (p) => { midiLookPage = p; },
      polledId: () => lookOnAirId(),
      polledAt: () => (onAirNow.known ? onAirNow.at : layersAskedAt),
      now: () => Date.now(),
    });
  }
  return midiPainter;
}
// Lights never decide whether a press fires: a throw here is the LEDs' problem, not the tile's or the pad's.
function midiLookLed(id) { try { const p = midiLeds(); if (p) p.pressLook(id); } catch (e) { console.error('pad light', e); } }

// The blackout pad (a toggle, owner N7276): one press sets blackout on, the next sets it off. Safe sends nothing; while the
// page waits for the desk's first state it sends nothing either, and sets no guess and no override (N2 of the #1394 review).
function midiBlackoutPress() {
  if (!midiArmed) return;
  if (midiLiveWait) { midiFlash('blackout: waiting for the desk — nothing sent'); return; }
  // The press flips what the DESK shows now (also after the page's own button or the B key), not a copy
  // that only the MIDI page refreshes (I1 of the #1389 review).
  const intent = window.deskPanicKeys.midiBlackoutToggle(midiBlackoutNow());
  midiLive.blackout = intent.blackout; midiBlackoutSentAt = Date.now();
  midiBlackoutOv = { value: intent.blackout, at: Date.now(), answeredAt: null };
  midiSend('api/master', intent);
  midiPaintLights();   // the LED follows the press at once
}

// A look pad press (slot k of this page). One call: the fire carries autoplayOff, ALWAYS (N4 of the #1394 review): the desk
// acts on it only when play-in-order is on (desk.js POST api/looks/fire), so it is a no-op otherwise, and it no longer
// depends on this tab's cue view, which a hidden tab does not refresh. While the page waits for the desk's first state
// nothing is sent, so nothing shows as taken (N2): the press is refused the way a Safe press is.
function midiLookPress(k) {
  const mcl = window.deskMidiCues;
  const fire = mcl.lookPadFire(padLooksOf(), midiLookPage, k);
  if (!fire) { midiFlash(`look pad ${k + 1}: empty (page ${midiLookPage + 1})`); return; }
  const l = mcl.lookAt(padLooksOf(), midiLookPage, k);
  const n = midiLookPage * mcl.LOOK_PADS + k + 1;
  if (midiArmed && midiLiveWait) { midiFlash(`${n} ${l.name}  (waiting for the desk — nothing sent)`); return; }
  // The owner's rule (cuerun.js, 2026-10-09): you press, the scene changes, and auto play stops.
  fire.body = Object.assign({}, fire.body, { autoplayOff: true });
  if (midiArmed) mcl.noteSent(midiCueSent, { autoplay: false }, Date.now());
  midiSend(fire.route, fire.body, 'lookpad:' + k, true);
  midiLookLed(fire.body.id);   // the pad goes red now, not at the next poll
  midiFlash(`${n} ${l.name}` + (midiArmed ? '' : '  (not armed — nothing sent)'));
}
function midiLookAnswer(id, ok) { try { if (midiPainter) midiPainter.answer(id, ok); } catch (e) { console.error('pad light', e); } }
// The pads' lights go out now; the picture of the controller on the MIDI page is redrawn after them, at most
// every 250 ms: redrawing it took 90-170 ms on a full desk (measured), and that must not hold up the lights
// or the next look on air reading.
let midiApcTimer = null, midiApcAt = 0, midiApcSig = '';
function midiApcSoon() {
  if (page !== 'midi' || midiApcTimer) return;
  midiApcTimer = setTimeout(() => {
    midiApcTimer = null;
    // Only when something it draws has changed: the 1 s cue paint and every state poll land here.
    const c = CUES || {};
    const sig = [lookOnAirId(), midiLookPage, midiArmed, midiBlackoutNow(),
      midiArmed ? midiLive.master : (S && S.master), c.index, c.running, c.autoplay, c.loop, c.n, S && S.looksRev, !!(S && S.output && S.output.strobeLimit), Object.keys(midiMap).sort().map((k) => { const b = midiMap[k]; return k + ':' + b.type + b.ch + '.' + b.num; }).join(','), JSON.stringify(midiApcValues())].join('|');
    if (sig === midiApcSig) return;
    midiApcSig = sig; midiApcAt = Date.now(); midiApcUpdate();
  }, Math.max(0, midiApcAt + 250 - Date.now()));
}
function midiPaintLights() { const p = midiLeds(); if (p) p.paint(); midiApcSoon(); }
// The look on air as the pads and the picture read it: the desk's own answer, else the cue layer.
function lookOnAirId() { return onAirNow.known ? onAirNow.lookId : activeLookId(); }

function midiEnable() {
  if (!navigator.requestMIDIAccess) {
    midiPill('#miMidiStat', 'MIDI <b>unsupported</b>', 'bad');
    // The single most common reason this page looks broken, said plainly.
    midiExplain('<b class="bad">This browser has no Web MIDI here.</b> Use Chrome or Edge, '
      + 'and open the desk at <code>localhost</code> or over <code>https</code> — on a plain '
      + 'LAN address the browser refuses Web MIDI outright and the device list stays empty.');
    return;
  }
  initMidi();
  $('#miEnable').disabled = true;
  $('#miEnable').textContent = 'MIDI enabled';
  midiPrefSet({ enabled: true });
}

/* ---- wiring ---- */
$('#miEnable').addEventListener('click', midiEnable);
$('#miRescan').addEventListener('click', midiListInputs);
$('#miInputs').addEventListener('change', (e) => {
  midiBindInput(e.target.value);
  const o = e.target.selectedOptions[0];
  // Remembered only when the operator chooses: an automatic pick is never stored.
  if (e.target.value) midiPrefSet({ input: e.target.value, inputName: o ? o.textContent.split('  ·  ')[0] : '' });
});
$('#miClearMon').addEventListener('click', () => { $('#miMon').innerHTML = '<div class="empty">cleared</div>'; });

// Exactly one armed tab. Arming here sends a claim; any other armed desk tab of this browser
// goes back to Safe. LEDs belong to the armed tab alone (midiPaintLights), so two tabs never
// paint over each other.
let midiClaim = null;
const midiTabId = Math.random().toString(36).slice(2);
try {
  midiClaim = new BroadcastChannel('di-light-midi');
  midiClaim.onmessage = (e) => {
    if (e.data && e.data.claim && e.data.claim !== midiTabId && midiArmed) midiSetArmed(false, true);
  };
} catch (e) { midiClaim = null; }

// Every LED the map uses, dark: Safe = dark pads.
function midiLedsOff() {
  if (!midiLedOut) return;
  try {
    for (const k of Object.keys(midiMap)) {
      const b = midiMap[k];
      if (b && b.type === 'note' && b.ch === 1 && Number.isInteger(b.num)) midiLedOut.send([0x90, b.num, 0]);
      else if (b && b.type === 'note' && /^(grp:\w+:on|act:\d|solo:\d|ab:\d)$/.test(k) && b.ch >= 1 && b.ch <= 8) midiLedOut.send([0x90 | (b.ch - 1), b.num, 0]);
      else if (b && b.type === 'cc' && /^kn:/.test(k) && b.ch >= 1 && b.ch <= 9) midiLedOut.send([0xB0 | (b.ch - 1), b.num + 8, 0]);   // ring off
    }
  } catch (e) { /* port gone */ }
  midiLedSent.clear();
}

// ---- the look on air, fast (only while armed) ----
// GET api/onair is ~80 bytes and the desk answers it in about 2 ms: it is polled every 150 ms by the
// ARMED tab only, so a look changed by play in order, a cue GO, a tap or another tab reaches the pads
// within 250 ms (150 ms wait + the reply + one paint). The slow state poll (1.5 s) stays as it is.
const MIDI_ONAIR_MS = 150;
let midiOnAirTimer = null;
let midiOnAirGone = false;   // an older desk answers 404: the state poll carries it, so stop asking
async function midiOnAirTick() {
  midiOnAirTimer = null;
  if (!midiArmed || midiOnAirGone) return;
  const askedAt = Date.now();
  try {
    const r = await fetch('api/onair', { cache: 'no-store' });
    if (r.status === 404) midiOnAirGone = true;
    else if (r.ok && midiArmed && applyOnAir(await r.json(), askedAt)) midiPaintLights();
  } catch (e) { /* the slow poll reports a desk that is gone */ }
  if (midiArmed && !midiOnAirGone && !midiOnAirTimer) midiOnAirTimer = setTimeout(midiOnAirTick, MIDI_ONAIR_MS);
}
function midiOnAirStart() { if (!midiOnAirTimer && !midiOnAirGone) midiOnAirTimer = setTimeout(midiOnAirTick, 0); }
function midiOnAirStop() { clearTimeout(midiOnAirTimer); midiOnAirTimer = null; }

// ---- what this browser remembers of MIDI (localStorage): enable, input, preset. Never ARM. ----
// Enable, the chosen input and the preset belong to the browser. ARM is never stored anywhere: every load,
// reload, show-change reload and session restore starts Safe, and only a press on ARM arms (owner's rule).
const MIDI_PREF_KEY = 'lightdeskMidiPrefs';
function midiPrefs() {
  try { const p = JSON.parse(localStorage.getItem(MIDI_PREF_KEY)); return p && typeof p === 'object' ? p : {}; } catch (e) { return {}; }
}
function midiPrefSet(patch) {
  try { localStorage.setItem(MIDI_PREF_KEY, JSON.stringify(Object.assign(midiPrefs(), patch))); } catch (e) { /* this session only */ }
}
function midiSetArmed(on, byClaim) {
  if (!on && midiArmed) midiReleaseAll();   // a held flash lets go before the gate closes
  midiArmed = on;
  if (on) { midiSend('api/raw', { owner: 'apc40', clear: true }, 'hold:clear', true); midiSend('api/fx', { clearFlash: true }, 'hold:clearflash', true); }   // a hit whose release never came (crash, sleep, reload) lets go on ARM
  const b = $('#miArm');
  b.className = 'miarm ' + (midiArmed ? 'live' : 'safe');
  b.textContent = midiArmed ? 'ARMED — sending to rig' : 'Safe — not sending';
  if (midiArmed) {
    try { if (midiClaim) midiClaim.postMessage({ claim: midiTabId }); } catch (e) { /* no channel */ }
    // Every fader must be caught again, so arming can never jump the rig: the mirror is read
    // from the desk now, and where a fader was in Safe is forgotten.
    midiLiveWait = !midiRefreshLive();   // no state yet: the first one fills the mirror (midiLiveArrived)
    for (const k of Object.keys(midiMap)) {
      const tg = midiTargets.find((x) => x.key === k);
      if (midiMap[k].type !== 'note' && !(tg && tg.rel)) { midiPickup[k] = true; delete midiLastVal[k]; }
    }
    k2ArmReset();   // group faders and the K2 live layer start from the desk, not an old session
    midiDraw();
    midiLedSent.clear();
    midiPaintLights();   // full repaint
    midiOnAirStart();
    say('MIDI armed — the controller is driving the rig');
  } else {
    midiLiveWait = false;
    // what is still queued is dropped, except a hit's release: it must still reach the rig
    for (const k of [...midiPending.keys()]) if (!k.startsWith('hold:') && k !== 'cfx:hit') midiPending.delete(k);
    k2ReleaseAll();   // a K2 button held down while disarming must not stay held
    midiOnAirStop();
    // Another tab took over: it owns the lights now, so ours stay as the claimer painted them.
    if (byClaim) midiLedSent.clear(); else midiLedsOff();
    if (midiPainter) midiPainter.reset();   // a press dropped from the queue leaves no guess behind (L1)
    if (byClaim) midiDraw();
    say(byClaim ? 'MIDI safe — another desk tab took over the controller' : 'MIDI safe — the controller is not sending');
  }
}
$('#miArm').addEventListener('click', () => midiSetArmed(!midiArmed));

// After a reload: MIDI comes back on its own when this browser had it on (enable, input, preset). ARM never does.
let midiAccessReady = false;
let midiRestored = false;
function midiRestoreTry() {
  if (midiRestored || !midiAccessReady || !midiMapLoaded) return;
  midiRestored = true;
  const prefs = midiPrefs();
  // The remembered preset, only onto an EMPTY map (nothing of the show's is overwritten).
  if (prefs.preset && !Object.keys(midiMap).length && midiInput && midiPresetFor(midiInput.name) && midiPresetFor(midiInput.name).name === prefs.preset) midiApplyPreset();
}
if (midiPrefs().enabled) midiEnable();
window.addEventListener('pagehide', () => { if (midiArmed) { midiPageClose(); midiLedsOff(); } });

$('#miWizard').addEventListener('click', () => {
  midiWizardOn = !midiWizardOn;
  const b = $('#miWizard');
  b.textContent = midiWizardOn ? 'Stop wizard' : 'Start wizard';
  b.classList.toggle('accent', !midiWizardOn);
  b.classList.toggle('danger', midiWizardOn);
  midiFlash(midiWizardOn
    ? 'wizard running — move one fader / press one pad at a time'
    : 'wizard stopped');
});
$('#miByNum').addEventListener('click', midiMapByNumber);
$('#miPreset').addEventListener('click', midiApplyPreset);
$('#miClearMap').addEventListener('click', async () => {
  if (!(await window.deskAsk.ask('Clear the whole MIDI map? Every surface on this desk loses it.', 'Clear map'))) return;
  midiMap = {};
  for (const k of Object.keys(midiPickup)) delete midiPickup[k];
  for (const k of Object.keys(midiLastVal)) delete midiLastVal[k];
  saveMidiMap(); midiDraw(); midiDrawSceneGrid(); midiFlash('map cleared');
});

$('#miImport').addEventListener('click', () => {
  const old = midiLocalLegacy();
  if (!old) return;
  for (const [k, b] of Object.entries(old)) {
    if (b && MIDI_TYPES.includes(b.type)) midiMap[k] = { type: b.type, ch: +b.ch, num: +b.num };
  }
  saveMidiMap(); midiDraw(); midiDrawSceneGrid();
  $('#miImport').hidden = true;
  say(`imported ${Object.keys(old).length} mappings into the show`);
});

$('#miMapBody').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const l = btn.dataset.learn, c = btn.dataset.clear;
  if (l) { midiLearnRow = (midiLearnRow === l) ? null : l; midiDraw(); }
  if (c) {
    delete midiMap[c]; delete midiPickup[c]; delete midiLastVal[c];
    saveMidiMap(); midiDraw(); midiDrawSceneGrid();
  }
});

// Tap a scene to arm it for the next pad; tap a bound one to let it go. The old page
// used right-click, which a phone at the desk cannot do at all.
$('#miSceneGrid').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-scene]');
  if (!chip) return;
  const id = chip.dataset.scene;
  if (midiMap['recall:' + id]) {
    delete midiMap['recall:' + id];
    saveMidiMap(); midiSceneMsg('bind cleared'); midiDrawSceneGrid(); midiDraw();
    return;
  }
  midiSceneLearn = (midiSceneLearn === id) ? null : id;
  const sc = S && S.scenes.find((s) => s.id === id);
  midiSceneMsg(midiSceneLearn ? `press a pad for "${sc ? sc.name : id}"…` : '');
  midiDrawSceneGrid();
});
$('#miSceneFilter').addEventListener('input', midiDrawSceneGrid);
$('#miSceneFilterClear').addEventListener('click', () => { $('#miSceneFilter').value = ''; midiDrawSceneGrid(); });

/* =============== the way back to the project =============== */

// Read once, on load: ?space=&project=[&label=] when a project opened the desk, else what
// this tab kept (from.js has the rules). The page tabs only ever change the hash, so the
// links painted here stand through every switch; the kept copy covers a reload or an
// address that lost its query. Nothing known → nothing shown, and the desk is as it was.
(function paintFrom() {
  let kept = null;
  try { kept = window.sessionStorage; } catch (e) { kept = null; }
  const noStore = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const from = window.deskFrom ? window.deskFrom.readFrom(location.search, kept || noStore) : null;
  const links = from && window.deskFrom.projectLinks(from);
  if (!links) return;
  const back = $('#fromBack');
  // Opened from a rig page (&from=, from.js): the way back is that page — the rig's
  // steps row is there, one click to every other step. Otherwise the Studio, as before.
  back.textContent = '← ' + from.label + (links.rig ? ' · ' + links.rigLabel : '');
  back.href = links.rig || links.studio;
  back.title = links.rig ? 'Back to the ' + links.rigLabel + ' of ' + from.label : 'Back to ' + from.label + ' in Studio';
  for (const [id, href, tool] of [['#fromStudio', links.studio, 'Studio'],
    ['#fromNodes', links.nodes, 'Nodes'], ['#fromProjection', links.projection, 'Projection']]) {
    $(id).href = href;
    $(id).title = 'Open ' + from.label + ' in ' + tool;
  }
  // The visualiser: this desk beside the room. Inside the visualiser already (framed),
  // the link would open a visualiser within a visualiser — it is hidden there.
  let framed = false;
  try { framed = window.self !== window.top; } catch (e) { framed = true; }
  const vis = $('#fromVisualise');
  if (vis) {
    vis.href = links.visualise;
    vis.title = 'The desk beside ' + from.label + ' — move a fader, watch the lamps';
    vis.hidden = framed;
  }
  back.hidden = false;
  $('#fromTools').hidden = false;
})();

/* =============== which show this desk is running =============== */

// The desk runs one show at a time. A page opened for a space (space/<id>/, see show.js)
// asks for that space's show; the bare desk runs whatever is loaded. What to say about it
// comes from show.js; this paints it and does what its one button says.
const SHOW_KEY = window.deskShow ? window.deskShow.keyFromPath(location.pathname) : null;
const SAID_KEY = 'di.light.said';
let showSig = '';
let showStuck = null;   // a refusal that stays said (no such space here), not repainted by polls
function paintShow(show) {
  const n = showStuck || (window.deskShow ? window.deskShow.note(show, SHOW_KEY) : null);
  const sig = n ? n.text + '|' + (n.button || '') + '|' + (n.action || '') : '';
  if (sig === showSig) return;
  showSig = sig;
  $('#showNote').hidden = !n;
  if (!n) return;
  $('#showNoteText').textContent = n.text;
  $('#showNoteBtn').hidden = !n.button;
  $('#showNoteBtn').textContent = n.button || '';
  $('#showNoteBtn').dataset.action = n.action || '';
}
// After a show changes the page starts again from the top, so every panel reads the
// new show rather than half of the old one. What it should say then is kept for the tab.
function reloadSaying(text) {
  try { if (text) sessionStorage.setItem(SAID_KEY, text); } catch (e) { /* the reload still happens */ }
  // From the top: a reload restores the scroll it had, and on a phone that hid the page
  // head under the sticky bar. A new show is a new page.
  try { history.scrollRestoration = 'manual'; } catch (e) { /* an old browser restores; harmless */ }
  window.scrollTo(0, 0);
  location.reload();
}
$('#showNoteBtn').addEventListener('click', async () => {
  const btn = $('#showNoteBtn');
  const action = btn.dataset.action;
  btn.disabled = true;
  const r = action === 'copy'
    ? await post('api/show/copy-machine', {})
    // The press is the operator's decision, so it may change a live room.
    : await post('api/show/open', action === 'open-machine' ? { space: null, live: true } : { live: true });
  btn.disabled = false;
  if (!r || r.error) { say((r && r.error) || 'the desk did not answer', true); return; }
  reloadSaying(action === 'copy' && window.deskShow ? window.deskShow.copied(r.show) : null);
});
(function sayAfterReload() {
  let text = null;
  try { text = sessionStorage.getItem(SAID_KEY); sessionStorage.removeItem(SAID_KEY); } catch (e) { text = null; }
  if (text) say(text);
})();
// Opened for a space: load its show, once. Never by itself while output is on — then the
// sentence and its button ask. Once per tab per few seconds, so two tabs opened for two
// spaces at the same moment cannot take turns reloading each other for ever.
(async function openThisSpacesShow() {
  if (!SHOW_KEY) return;
  let show = null;
  try { show = await (await fetch('api/show')).json(); } catch (e) { return; }
  if (!show || show.space === SHOW_KEY) return;
  const mark = 'di.light.autoOpened.' + SHOW_KEY;
  let recent = false;
  try { recent = Date.now() - Number(sessionStorage.getItem(mark) || 0) < 15000; } catch (e) { recent = false; }
  if (show.live || recent) { paintShow(show); return; }
  try { sessionStorage.setItem(mark, String(Date.now())); } catch (e) { /* guarded by the server's answer anyway */ }
  const r = await post('api/show/open', {});
  if (r && r.ok) { reloadSaying(null); return; }
  showStuck = { text: (r && r.error) || 'The desk could not load this space\'s show.', button: null, action: null };
  showSig = '';
  paintShow(null);
})();

/* =============== wiring =============== */

function showPage(name) {
  page = ['setup', 'control', 'stage', 'touch', 'fader', 'aim', 'camera', 'midi'].includes(name) ? name : 'setup';
  $$('.page-tab').forEach((x) => x.classList.toggle('is-active', x.dataset.page === page));
  $$('.page').forEach((p) => p.classList.toggle('is-active', p.dataset.page === page));
  structSig = ''; attrSig = '';
  if (page === 'setup') setupNeedFit = true;
  tool = tools[page] || 'select';   // each page keeps its own Select / Hand
  // Opening MIDI re-reads the show's map, so a layout mapped on the laptop is already
  // there on the phone. Skipped mid-edit: a pending save is newer than the server.
  if (page === 'midi' && !midiSaveTimer) loadMidiMap();
  if (window.stagePageShown) window.stagePageShown(page);   // stagepage.js
  if (window.cameraPageShown) window.cameraPageShown(page);   // camera.js
  if (S) renderAll(false);
}
$$('.page-tab').forEach((t) => t.addEventListener('click', () => {
  location.hash = t.dataset.page;      // #touch on a phone opens straight into the pads
  showPage(t.dataset.page);
}));
$('#heldPill').addEventListener('click', () => {
  const u = +($('#heldPill').dataset.uni || 0);
  if (!Number.isNaN(u)) fUni = u;   // land on a universe that actually holds something
  location.hash = 'fader'; showPage('fader'); buildFaders();
});
$('#fxPill').addEventListener('click', () => { location.hash = 'control'; showPage('control'); });
$('#lfoPill').addEventListener('click', () => { location.hash = 'control'; showPage('control'); });
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));

menuOpen = false;
// Live, and honest about which wire the show is on. A frozen frame total is
// indistinguishable from a stalled link, which is the one thing it exists to show.
function menuText() {
  const st = S.status;
  const wire = S.output.driver === 'enttec'
    ? `${S.output.serialPort} · ${st.serial && st.serial.connected ? st.serial.baud + ' baud' : 'not open'}`
    : `${S.output.mode} → ${(S.output.mode === 'unicast' ? S.output.targets : st.broadcast).join(', ')}`;
  return `${st.packetsSent.toLocaleString()} frames sent · universes ${st.universes.map((u) => u + 1).join(', ')} · ${wire} · show saved to ${S.show ? S.show.file : 'data/show.json'}`;
}
$('#menuBtn').addEventListener('click', () => {
  const s = $('#statusStrip');
  menuOpen = s.hidden;
  s.hidden = !s.hidden;
  s.classList.remove('bad');
  if (menuOpen && S) s.textContent = menuText();
});

// library / patch
$('#pAddress').addEventListener('input', () => pin('pAddress'));
$('#pIndex').addEventListener('input', () => pin('pIndex'));
$('#newProfile').addEventListener('click', () => openBuilder([], null));
$('#builderClose').addEventListener('click', closeBuilder);
$('#builderCancel').addEventListener('click', closeBuilder);
$('#builderSave').addEventListener('click', saveBuilder);
$('#builderDelete').addEventListener('click', deleteBuilder);
$('#builderAddCustom').addEventListener('click', () => {
  const box = $('#builderCustom');
  const role = box.value.trim().replace(/[^A-Za-z0-9]/g, '');
  if (!role) { box.focus(); return; }
  bChans.push(role); box.value = ''; renderBuilder();
});
$('#builderCustom').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#builderAddCustom').click(); });
$('#builder').addEventListener('click', (e) => { if (e.target.id === 'builder') closeBuilder(); });
$('#libSearch').addEventListener('input', buildTree);
$('#libClear').addEventListener('click', () => { $('#libSearch').value = ''; buildTree(); });
$('#pUniverse').addEventListener('change', () => {
  if ($('#pUniverse').value === 'new') {
    const u = Math.max(...S.status.universes) + 1;
    $('#pUniverse').dataset.list = '';
    fillUniverse($('#pUniverse'), [...S.status.universes, u], true);
    $('#pUniverse').value = u;
  }
  unpin('pAddress');
  suggestAddress();
});
$('#patchBtn').addEventListener('click', async () => {
  const u = +$('#pUniverse').value || 0;
  const r = await post('api/fixtures/add', {
    profile: libProfile, name: libProfile, universe: u,
    address: +$('#pAddress').value, count: +$('#pCount').value, index: +$('#pIndex').value,
  });
  const n = (r.added || []).length;
  const want = +$('#pCount').value || 1;
  $('#patchHint').textContent = !n ? 'no room at that address'
    : n < want ? `patched ${n} of ${want} — no room for the other ${want - n}`
    : `patched ${n} × ${libProfile}`;
  if (n) {
    gridUni = u;
    sel = new Set(r.added.map((f) => f.id));
    const last = r.added[n - 1];
    unpin('pAddress', 'pIndex');
    $('#pAddress').value = last.address + S.profiles[last.profile].channels.length;
    $('#pIndex').value = last.index + 1;
    // Held: the poll that follows re-suggests the first free run, which after a patch
    // into a gap is BEHIND what was just placed. It unpins again on the next patch.
    pin('pAddress');
  }
  structSig = ''; pullState();
});
$('#unpatchBtn').addEventListener('click', unpatchSelection);
$('#gridUniverse').addEventListener('change', (e) => {
  if (e.target.value === 'new') { e.target.value = gridUni; return; }
  gridUni = +e.target.value; buildGrid();
});
$('#uniPrev').addEventListener('click', () => { gridUni = Math.max(0, gridUni - 1); buildGrid(); });
$('#uniNext').addEventListener('click', () => { gridUni = Math.min(32767, gridUni + 1); buildGrid(); });

$$('.addGroupBtn').forEach((b) => b.addEventListener('click', () => {
  if (!sel.size) { say('select some fixtures first, then press + to make a group'); return; }
  post('api/groups/add', { name: `${S.groups.length + 1} - ${selectedFixtures()[0].profile}`, ids: [...sel] }).then(pullState);
}));

// Stage toolbars: Select / Hand is this page's own — the other pages keep theirs.
$$('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => {
  const name = viewName(b);
  tools[name] = b.dataset.tool;
  tool = tools[name];
  const pane = b.closest('.stagepane');
  $$('.tool[data-tool]', pane).forEach((x) => x.classList.toggle('is-active', x.dataset.tool === tools[name]));
  stageFor(b).classList.toggle('hand', tools[name] === 'hand');
}));
// Snap to grid: one switch for every stage, remembered in this browser. Not an arrange tool —
// it only decides where a light, label or object lands when it is dropped.
function paintSnap() {
  $$('.snapBtn').forEach((x) => {
    x.classList.toggle('is-active', snap);
    x.title = snap
      ? 'Snap to grid is ON — lights, labels and objects land on the grid lines. Click to move them freely (not an arrange tool)'
      : 'Snap to grid is OFF — things land exactly where you let go. Click to land on the grid lines (not an arrange tool)';
  });
}
paintSnap();
$$('.snapBtn').forEach((b) => b.addEventListener('click', () => {
  snap = !snap;
  try { localStorage.setItem('lightdeskSnap', snap ? '1' : '0'); } catch (e) { /* this session only */ }
  paintSnap();
  say(snap ? 'Snap to grid on — lights, labels and objects land on the grid lines' : 'Snap to grid off — they land exactly where you let go');
}));
// Light size − / +: this stage's view only, remembered here, never saved in the show.
function paintNodeSize() {
  for (const b of $$('.nodeSmaller, .nodeBigger')) {
    const name = viewName(b), i = NODE_SIZES.indexOf(nodeSize[name]), up = b.classList.contains('nodeBigger');
    const pct = Math.round(nodeSize[name] * 100);
    b.disabled = up ? i >= NODE_SIZES.length - 1 : i <= 0;
    b.title = `Lights ${up ? 'bigger' : 'smaller'} on this view — now ${pct}% (kept in this browser, not in the show)`;
  }
}
paintNodeSize();
$$('.nodeSmaller, .nodeBigger').forEach((b) => b.addEventListener('click', () => {
  const name = viewName(b), i = NODE_SIZES.indexOf(nodeSize[name]);
  const j = clamp(i + (b.classList.contains('nodeBigger') ? 1 : -1), 0, NODE_SIZES.length - 1);
  nodeSize[name] = NODE_SIZES[j];
  try { localStorage.setItem('lightdeskNodeSize.' + name, String(nodeSize[name])); } catch (e) { /* this session only */ }
  paintNodeSize(); placeStages();
  say(`Lights ${Math.round(nodeSize[name] * 100)}% on this view`);
}));
$$('.rowBtn').forEach((b) => b.addEventListener('click', () => arrange('row')));
$$('.colBtn').forEach((b) => b.addEventListener('click', () => arrange('column')));
$$('.gridBtn').forEach((b) => b.addEventListener('click', () => arrange('grid')));
$$('.circleBtn').forEach((b) => b.addEventListener('click', () => arrange('circle')));
// Change the zoom while keeping one screen point fixed — the cursor for the wheel, the
// viewport centre for the buttons. Without this, zooming in walks the rig off-screen.
function zoomAt(stage, cx, cy, nz) {
  const v = viewOf(stage);
  if (stage.closest('#touchStage')) touchHandView = true;
  nz = clamp(nz, 0.01, stage.closest('#touchStage') ? 16 : 4);   // same ceiling as fitStage
  const r = stage.getBoundingClientRect();
  const mx = cx - r.left, my = cy - r.top;
  v.x = mx - (mx - v.x) * (nz / v.zoom);
  v.y = my - (my - v.y) * (nz / v.zoom);
  v.zoom = nz;
  slidersOf(stage).forEach((o) => { o.value = Math.round(v.zoom * 100); });
  placeStages();
}
const stageFor = (el) => el.closest('.stagepane').querySelector('.stage');
// Setup, Control and Touch frame the rig the first time they are seen with lights on them;
// after that the view is hers until she presses Fit. (Touch used to re-frame on EVERY poll,
// so a zoom snapped back out 1.5 s later; Setup and Control never framed at all and opened
// on the rig crammed into a corner.) The Stage page does the same in stagepage.js (spFit).
// On a cold load the page can show before the first state, so it tries for a few seconds.
const viewFitted = { setup: false, control: false, touch: false };
const viewFitting = { setup: false, control: false, touch: false };
function fitFirstTime(name) {
  if (!(name in viewFitted) || viewFitted[name] || viewFitting[name]) return;
  viewFitting[name] = true;
  const tryFit = (left) => {
    const st = document.querySelector(`.page[data-page="${name}"] .stage`);
    if (S && S.fixtures.length && st && st.clientWidth && page === name) {
      fitStage(st);
      viewFitted[name] = true; viewFitting[name] = false;
    } else if (left > 0 && page === name) setTimeout(() => tryFit(left - 1), 250);
    else viewFitting[name] = false;
  };
  requestAnimationFrame(() => tryFit(20));
}
// Frame every fixture with some margin. This is also the rescue: whatever the pan and
// zoom have done, one press brings the whole rig back on screen.
// Setup map full screen: the whole .bottom-split (map + Aim panel) goes full screen so the Aim
// panel stays usable; the same Fullscreen API route stagepage.js uses.
const mapFullEl = () => document.querySelector('.page[data-page="setup"] .bottom-split');
function mapFullOn() { return !!document.fullscreenElement && document.fullscreenElement === mapFullEl(); }
function toggleMapFull() {
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  const el = mapFullEl();
  if (!el || !el.requestFullscreen) { say('This browser cannot go full screen', true); return; }
  el.requestFullscreen().then(() => say('Map full screen — Esc leaves'))
    .catch((err) => say(`Full screen refused — ${err.message}`, true));
}
document.addEventListener('fullscreenchange', () => {
  const b = $('#mapFullBtn'); if (!b) return;
  const on = mapFullOn();
  b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Leave full screen (Esc)' : 'Map full screen (Shift+F) — Esc leaves';
  if (window.deskMenu && window.deskMenu.close) window.deskMenu.close();
  setupNeedFit = true;                                   // zoom-to-fit on enter and on exit
  requestAnimationFrame(() => requestAnimationFrame(() => placeStages()));
});
$('#mapFullBtn') && $('#mapFullBtn').addEventListener('click', toggleMapFull);
window.addEventListener('keydown', (e) => {
  if (e.key !== 'F' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (page !== 'setup' || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || '')) || e.target.isContentEditable) return;
  e.preventDefault(); toggleMapFull();
});

function fitStage(stage) {
  const v = viewOf(stage);
  if (stage.closest('#touchStage')) touchHandView = false;
  const r = stage.getBoundingClientRect();
  if (!S || !S.fixtures.length) { v.zoom = 1; v.x = 0; v.y = 0; placeStages(); return; }
  const pts = [...S.fixtures, ...(S.markers || [])];   // the stage labels are framed too
  const xs = pts.map((f) => f.x), ys = pts.map((f) => f.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const padR = mapFullOn() && $('#aimPane') ? 250 : 0;   // full screen: the Aim panel floats at the right edge, keep the plan clear of it
  const { sc, ox, oy } = stageMap(r.width, r.height);
  const bw = Math.max(0.08, x1 - x0) * sc, bh = Math.max(0.08, y1 - y0) * sc;
  // The Touch pane has no zoom slider and is a small glance at the rig: a compact rig (her
  // lights 0.1 apart) needs more than 4x there, or every light lands on one spot.
  const touch = !!stage.closest('#touchStage');
  const maxZoom = touch ? 16 : 4;
  // Air around the rig: 35 px each side and 96 px in height frame the Setup plan's labels. The Touch
  // box has no labels and is only ~100-200 px tall: 96 px of air left 11 px for the whole rig, so
  // every light sat on one spot (owner N6944, 2026-11-26, "the minimap it bagged"). There the air is
  // 16 px around the 16 px squares.
  const airX = touch ? 32 : 70, airY = touch ? 32 : 96;
  v.zoom = clamp(Math.min((r.width - airX - padR) / bw, (r.height - airY) / bh, maxZoom), 0.01, maxZoom);   // 35 px of air each side: the short labels stay inside
  v.x = (r.width - padR) / 2 - (ox + (x0 + x1) / 2 * sc) * v.zoom;
  v.y = r.height / 2 - (touch ? 0 : 8) - (oy + (y0 + y1) / 2 * sc) * v.zoom;   // 8 px up: the name under the last row stays inside
  slidersOf(stage).forEach((o) => { o.value = Math.round(v.zoom * 100); });
  placeStages();
}
$$('.fitBtn').forEach((b) => b.addEventListener('click', () => fitStage(stageFor(b))));
$$('.zoom').forEach((z) => z.addEventListener('input', () => {
  const stage = stageFor(z);
  const r = stage.getBoundingClientRect();
  zoomAt(stage, r.left + r.width / 2, r.top + r.height / 2, +z.value / 100);
}));
$$('.zoomIn').forEach((b) => b.addEventListener('click', () => {
  const stage = stageFor(b); const r = stage.getBoundingClientRect();
  zoomAt(stage, r.left + r.width / 2, r.top + r.height / 2, viewOf(stage).zoom * 1.25);
}));
$$('.zoomOut').forEach((b) => b.addEventListener('click', () => {
  const stage = stageFor(b); const r = stage.getBoundingClientRect();
  zoomAt(stage, r.left + r.width / 2, r.top + r.height / 2, viewOf(stage).zoom / 1.25);
}));

// attribute editor buttons
// 'All' REPLACES the selection rather than adding to it — adding kept ghost ids from
// fixtures another client had unpatched, and the count in the header included them.
$('#attrAll').addEventListener('click', () => { sel = new Set(S.fixtures.map((f) => f.id)); paintSelection(); });
$('#attrNone').addEventListener('click', () => { sel.clear(); paintSelection(); });
$('#attrOn').addEventListener('click', () => { setRole('dimmer', 255); syncAttr(true); });
$('#attrOff').addEventListener('click', () => {
  for (const f of selectedFixtures()) { f.on = false; queueFixture(f.id, { on: false }); }
  syncAttr(true); paintSelection();   // the faders must not keep reading full for a fixture that is off
});

// master / blackout
$('#master').addEventListener('input', (e) => {
  S.master = +e.target.value;
  $('#masterOut').textContent = Math.round(S.master / 255 * 100) + '%';
  post('api/master', { master: S.master });
});
// The Touch page has the master twice — its Master tab and beside Speed on the FX tab —
// and both move together.
['#tMaster', '#tFxMaster'].forEach((id) => $(id).addEventListener('input', (e) => {
  S.master = +e.target.value;
  const pct = Math.round(S.master / 255 * 100) + '%';
  $('#tMasterOut').textContent = pct; $('#tFxMasterOut').textContent = pct;
  if (id === '#tMaster') $('#tFxMaster').value = S.master; else $('#tMaster').value = S.master;
  post('api/master', { master: S.master });
}));
// Value gestures on the static sliders: the whole row is the grab surface, the readout
// takes a typed value. (The dynamic rows — LFOs, layers — do the same where they are built.)
scrubRange($('#railMaster'), $('#master'));
$$('.fxfader, .ls-fader').forEach((h) => scrubRange(h, h.querySelector('input[type=range]')));
// Hold and Fade read in seconds, so they are left out of the typed readouts: the generic
// field would take and show milliseconds.
[['#masterOut', '#master'], ['#fMasterOut', '#fMaster'], ['#tMasterOut', '#tMaster'], ['#tFxMasterOut', '#tFxMaster'], ['#fxDepthOut', '#fxDepth'],
  ['#tFxDepthOut', '#tFxDepth'], ['#tSpeedOut', '#tSpeed'], ['#audAmountOut', '#audAmount'], ['#tAudAmountOut', '#tAudAmount'], ['#audReleaseOut', '#audRelease']]
  .forEach(([o, i]) => dblEditRange($(o), $(i)));
// The panic button is the one control that must never claim to have worked. Everything
// else here is optimistic on purpose — it feels better and a failed poll corrects it a
// second later — but a Blackout that goes red on a request that never arrived is the desk
// telling her the rig is dark while it is at full. So this one waits for the answer and
// puts itself back if it did not get one.
// One place that paints the blackout buttons, so the label and the fill never disagree and
// every copy (header, Touch strip, Fader, Control, the framed visualiser) says the same
// thing: ON reads as a state to release, not just a different fill (MOXIR UI audit).
const BLACKOUT_ALL = ['#blackout', '#tBlackout', '#fBlackout', '#topBlackout', '#spBlackout'];
const BLACKOUT_LABEL = { on: 'Blackout ON · tap to release', off: 'Blackout' };
function paintBlackout(on, sels = BLACKOUT_ALL) {
  sels.forEach((s) => {
    const el = $(s);
    if (!el) return;
    el.classList.toggle('on', !!on);
    el.textContent = on ? BLACKOUT_LABEL.on : BLACKOUT_LABEL.off;
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
let blackoutPending = false;
const toggleBlackout = () => setBlackout(!S.blackout);
// The B key and the MIDI pad only ever call this with true (blackoutKeyIntent, panicKeys.js).
const setBlackout = async (want) => {
  if (blackoutPending || !S) return;   // two fast presses computed the same `want` and sent it twice
  blackoutPending = true;
  const pills = BLACKOUT_ALL;
  paintBlackout(want);
  pills.forEach((s) => { const el = $(s); if (el) el.classList.add('pending'); });
  const r = await post('api/master', { blackout: want });
  blackoutPending = false;
  pills.forEach((s) => { const el = $(s); if (el) el.classList.remove('pending'); });
  if (r && r.error) {
    // Put the button back where it was and say so where she is looking, on any page.
    paintBlackout(S.blackout);
    say(`blackout did not reach the desk — ${r.error}`, true);
    return;
  }
  S.blackout = want;
  paintBlackout(S.blackout);
};
$('#blackout').addEventListener('click', toggleBlackout);
$('#topBlackout').addEventListener('click', toggleBlackout);
$('#wirePill').addEventListener('click', () => {
  // Straight to the panel that explains it, with the panel actually open.
  location.hash = 'control'; showPage('control');
  const d = document.querySelector('.outdetails'); if (d) d.open = true;
});
$('#tBlackout').addEventListener('click', toggleBlackout);

// scenes / chase
// "+" on a container saves into it; "Save scene" in the top bar saves the look wherever you are.
// Either way the new tile opens with its name selected: type the name, Enter; Esc keeps "New Scene".
function saveLookIntoBank(bankId) {
  const typed = '';   // there is no name box: a new scene is "New Scene", renamed on its tile
  const goOn = (b) => post('api/scenes/save', { name: typed || 'New Scene' }).then((r) => {
    if (r && r.error) return say('scene was not saved — ' + r.error, true);
    if (r.scene) {
      activeScene = r.scene.id;
      sceneSel = new Set([r.scene.id]); sceneAnchor = r.scene.id;
      if (!S.scenes.some((s) => s.id === r.scene.id)) S.scenes.push(r.scene);   // addToBank checks the library
      if (b) { if (bankView !== b.id) setBankView(b.id); addToBank(b.id, [r.scene.id]); }
      else { delete $('#bankList').dataset.sig; buildBank(); }
      if (!typed) pendingRename = r.scene.id;   // not named yet: let her, right on the tile
      delete $('#bankList').dataset.sig; buildBank();
    }
    pullState();
  });
  const b = bankId ? bankById(bankId) : (bankView !== UNFILED ? currentContainer() : null);
  if (b && !b.virtual) return goOn(b);
  if (bankView === UNFILED) return goOn(null);   // saving while looking at Unfiled: it lands there
  if (!banks().length) return addBank().then(goOn);
  goOn(banks()[0]);
}
$('#bankList').addEventListener('click', (e) => {
  const b = e.target.closest('.coladd');
  if (b) { e.stopPropagation(); saveLookIntoBank(b.dataset.bank); }
}, true);   // capture: the row-recall listener must never see a + press
const stepScene = (dir) => {
  // Steps walk the FILTERED list when the filter is active — Go/next/prev move through
  // what is on screen, same as the digit keys. Unfiltered, this is the whole library.
  const scenes = visibleScenes();
  if (!scenes.length) return;
  const i = scenes.findIndex((s) => s.id === (activeScene || S.activeScene));
  // The active scene can be outside the filtered list; next is then the first row and
  // previous the last, not the second-to-last.
  const j = i < 0 ? (dir > 0 ? 0 : scenes.length - 1) : (i + dir + scenes.length) % scenes.length;
  const next = scenes[j] || scenes[0];
  activeScene = next.id;
  recallScene(next.id);
};
$('#sceneNext').addEventListener('click', () => stepScene(1));
$('#scenePrev').addEventListener('click', () => stepScene(-1));
$('#goBtn').addEventListener('click', () => stepScene(1));
$('#fUniverse').addEventListener('change', (e) => {
  if (e.target.value === 'new') { e.target.value = fUni; return; }
  fUni = +e.target.value; buildFaders();
});
$('#fJump').addEventListener('change', (e) => {
  const ch = clamp(+e.target.value | 0, 1, 512);
  const el = $('#mf' + ch);
  if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900); }
});
$('#fReleaseAll').addEventListener('click', () => {
  // scoped to the universe on screen — silently wiping holds on universes she cannot see
  // would be a nasty surprise on a big rig
  for (const k of Object.keys(S.raw)) if (k.startsWith(fUni + ':') && heldBy(k) === 'owner') delete S.raw[k];
  syncFaders();
  const u = fUni;
  post('api/raw', { clear: true, universe: u }).then((r) => offerReleaseOthers([r], [u])).then(pullState);
});
$('#fAllZero').addEventListener('click', () => setAllFaders(0));
// Every channel in the universe to full is a whiteout with no undo, and on a universe of
// plain washes the existing confirm does not fire at all — it only asks when the universe
// holds position or control channels. Ask every time.
$('#fAllFull').addEventListener('click', async () => {
  if (!(await window.deskAsk.ask('Hold every channel in this universe at full? That is a whiteout, and there is no undo.', 'Whiteout'))) return;
  setAllFaders(255);
});

// Set all to a typed level. Same guard as the two presets — it is the same act.
function setAllTyped() {
  const box = $('#fSetAllVal');
  if (box.value.trim() === '') {
    // Not #fOverCount — syncFaders owns that text and rewrites it 10x a second, so a
    // message there is erased before it can be read. Mark the field itself instead.
    box.classList.add('bad');
    setTimeout(() => box.classList.remove('bad'), 1200);
    box.focus();
    return;
  }
  const v = clamp(Math.round(+box.value || 0), 0, 255);
  box.value = v;
  setAllFaders(v);
}
// Save from any page, including the Fader page — a scene stores the held channels as well
// as the fixture values, so a manual look saves exactly as it sounds.
$('#saveNow').addEventListener('click', async () => {
  const btn = $('#saveNow');
  const typed = '';   // the name box is gone: a new scene is "New Scene", renamed on its tile
  const r = await post('api/scenes/save', { name: typed });
  if (r.scene) {
    activeScene = r.scene.id;
    // confirm on the button itself; nothing else rewrites it
    btn.textContent = 'Saved · ' + r.scene.name;
    btn.classList.add('ok');
    setTimeout(() => { btn.textContent = 'Save scene'; btn.classList.remove('ok'); }, 1600);
  }
  pullState();
});

$('#fSetAll').addEventListener('click', setAllTyped);
$('#fSetAllVal').addEventListener('keydown', (e) => { if (e.key === 'Enter') setAllTyped(); });
$('#fMaster').addEventListener('input', (e) => {
  S.master = +e.target.value; syncFaders(); post('api/master', { master: S.master });
});
$('#fBlackout').addEventListener('click', () => toggleBlackout());
$('#chasePause').addEventListener('click', () => post('api/chase', { enabled: false }).then(pullState));
$('#chaseToggle').addEventListener('click', () => {
  // Start on an EMPTY chase is refused by the server on purpose (an armed empty list is a
  // landmine: the first scene added later would start a chase nobody asked for). Say so,
  // rather than letting the button flip back to "Start" on the next poll with no word.
  if (!S.chase.enabled && !S.chase.sceneIds.length) {
    return say('nothing in the chase yet — right-click a scene and choose "Add to chase"', true);
  }
  post('api/chase', { enabled: !S.chase.enabled }).then(pullState);
});
$('#chaseHold').addEventListener('change', (e) => post('api/chase', { holdMs: Math.round(+e.target.value * 1000) }));
$('#chaseFade').addEventListener('change', (e) => post('api/chase', { fadeMs: Math.round(+e.target.value * 1000) }));

// output
$('#discover').addEventListener('click', async () => {
  const address = $('#pollAddress').value.trim();
  $('#pollResult').textContent = 'polling…';
  const r = await post('api/discover', address ? { address } : {});
  $('#pollResult').textContent = r.polled ? 'polled ' + r.polled.join(', ') : (r.error || '');
  // the node burst is spread over ~520ms, so give it time before reading replies back
  setTimeout(async () => {
    await pullState();   // the verdict must come from the state AFTER the poll
    if (!S.status.nodes.length) $('#pollResult').textContent += ' — no reply';
    // A scan result describes one moment. Left on screen it describes an hour ago.
    setTimeout(() => { if ($('#pollResult').textContent) $('#pollResult').textContent = ''; }, 15000);
  }, 1400);
});
$('#pollAddress').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#discover').click(); });

// Add a device by address. This is the path that works with no internet and no discovery:
// the address is on the back of the box, and typing it is enough to put the show on it.
async function addNodeByIp() {
  const address = $('#addNodeIp').value.trim();
  const name = $('#addNodeName').value.trim();
  if (!address) return say('type the device IP first — the four numbers printed on it', true);
  const r = await post('api/nodes/add', { address, name });
  if (r && r.error) return say(r.error, true);
  $('#addNodeIp').value = ''; $('#addNodeName').value = '';
  await pullState();
  say(`sending to ${address}${name ? ' — ' + name : ''}`);
}
$('#addNode').addEventListener('click', addNodeByIp);
[$('#addNodeIp'), $('#addNodeName')].forEach((el) =>
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') addNodeByIp(); }));
$('#broadcastAll').addEventListener('change', (e) => {
  post('api/output', { broadcastAll: e.target.checked }).then(pullState);
});
$('#strobeLimit').addEventListener('change', (e) => {
  post('api/output', { strobeLimit: e.target.checked }).then(pullState);
});
$('#saveOutput').addEventListener('click', () => {
  const entries = $('#targets').value.split(',').map((s) => s.trim()).filter(Boolean);
  // The server silently drops anything that is not an address, and unicast with nothing
  // left falls back to broadcast — so a typo has to be named here, before it becomes an
  // invisible mode change on the wire.
  const bad = entries.filter((t) => !/^\d+\.\d+\.\d+\.\d+$/.test(t));
  if (bad.length) say(`${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} not an IP address — fix it and apply again`, true);
  // Only what differs from the live output travels (deskOutputPatch, outputPatch.js).
  const patch = window.deskOutputPatch.outputPatch(null, S && S.output, {
    mode: ($$('input[name=mode]').find((r) => r.checked) || {}).value || 'broadcast',
    targets: entries,
  });
  if (!Object.keys(patch).length) return pullState();
  outDirty = false;
  post('api/output', patch).then(pullState);
});
$$('input[name=mode]').forEach((r) => r.addEventListener('change', () => { outDirty = true; }));
$('#targets').addEventListener('input', () => { outDirty = true; });

/* ---- more than one device at once ---- */
// A universe list typed as "2" or "2,3" or "2 3". Empty means every universe the desk
// has, which is right for a node mirroring the whole rig and wrong for a widget.
function parseUniverses(text) {
  return [...new Set(String(text || '').split(/[^0-9]+/).filter(Boolean).map((n) => Math.max(0, Math.min(32767, +n))))]
    .sort((a, b) => a - b);
}

function buildSends() {
  const list = (S.status && S.status.extra) || [];
  const box = $('#sendList');
  $('#sendsWhat').textContent = list.length
    ? `${list.length} beside the main output`
    : 'the main output is the only one';
  const sig = JSON.stringify(list);
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = list.map((s) => {
      const where = s.driver === 'enttec' ? s.serialPort : (s.targets.join(', ') || 'nowhere');
      const unis = s.universes.length ? `universe ${s.universes.map((u) => u + 1).join(', ')}` : 'every universe';
      const state = !s.enabled ? 'off'
        : s.connected ? (s.packetsSent ? `${s.packetsSent.toLocaleString()} frames` : 'open')
        : (s.lastError || 'not open');
      return `<div class="sendrow${s.enabled && s.connected ? '' : ' dead'}" data-id="${esc(s.id)}">
        <b>${esc(s.driver === 'enttec' ? 'USB PRO' : s.driver === 'sacn' ? 'sACN' : 'Art-Net')}</b>
        <span>${esc(where)}</span>
        <span class="muted">${esc(unis)}</span>
        <span class="muted st">${esc(state)}</span>
        <button class="sq small snd-on">${s.enabled ? 'On' : 'Off'}</button>
        <button class="sq small danger snd-x" title="Stop sending to this device and forget it">✕</button>
      </div>`;
    }).join('') || '';
    $$('.sendrow', box).forEach((row) => {
      const id = row.dataset.id;
      row.querySelector('.snd-on').addEventListener('click', async () => {
        const s = ((S.status && S.status.extra) || []).find((x) => x.id === id);
        const r = await post('api/output/send', { id, enabled: !(s && s.enabled) });
        await pullState();
        if (r && r.error) say(r.error, true);
      });
      row.querySelector('.snd-x').addEventListener('click', async () => {
        await post('api/output/send/remove', { id });
        await pullState();
        say('that device is no longer being sent to');
      });
    });
  }
}

$('#sendAdd').addEventListener('click', async () => {
  const driver = $('#sendDriver').value;
  const where = $('#sendWhere').value.trim();
  const universes = parseUniverses($('#sendUni').value);
  if (driver === 'enttec' && !where) return say('name the serial port the second widget is on', true);
  if (driver !== 'enttec' && !where) return say('give the device an IP address', true);
  // A widget is one DMX line. Adding one without saying which universe would leave it
  // silently carrying universe 1 while the operator believes it is carrying the other.
  if (driver === 'enttec' && !universes.length) return say('say which universe this widget carries — it can only carry one', true);
  const body = { driver, universes };
  if (driver === 'enttec') body.serialPort = where; else body.targets = where.split(/[ ,]+/).filter(Boolean);
  const r = await post('api/output/send', body);
  if (r && r.error) return say(r.error, true);
  $('#sendWhere').value = ''; $('#sendUni').value = '';
  await pullState();
  say(`sending ${universes.length ? 'universe ' + universes.map((u) => u + 1).join(', ') : 'every universe'} to ${where} as well`);
});

// The wire switch. Turning output ON is the one action in this panel that can change a
// room, so it is confirmed the first time it is pressed in a session — but only the
// first: an operator who has decided to go live should not be asked again all night.
$('#outEnable').addEventListener('click', async (e) => {
  const on = !!(S && S.output.enabled);
  const now = Date.now();
  const act = window.deskPanicKeys.goLivePress({ on, armedAt: goArm.state.armed ? goArm.state.armedAt : null, lastPress: outLastPress }, now, e.detail);
  outLastPress = now;
  if (act === 'ignore') return;   // a double click or a bounce never passes the two-press check
  if (act === 'arm') {
    goArm.start(now);
    $('#outEnable').textContent = 'Press again to go live';
    $('#outEnableWhat').textContent = window.deskPanicKeys.armPrompt(S && S.output.driver, S && S.output.serialPort);
    return;
  }
  goArm.cancel();
  const res = await post('api/output', window.deskOutputPatch.outputPatch(null, null, 'enabled', !on));
  await pullState();
  if (res && res.error) return say(res.error, true);
  say(!on ? 'output ON — the rig is live' : 'output OFF — nothing is leaving this machine');
});

// The driver radios only CHOOSE; one button applies. A radio keeps focus after a click, so an
// arrow key used to retarget live DMX (ENTTEC flipped to Art-Net mid-show, 2026-10-30).
function paintDriverSwitch() {
  const c = window.deskPanicKeys.driverChoice(driverPending, S && S.output.driver, S && S.output.enabled);
  if (!c.visible) driverPending = null;
  const b = $('#driverSwitch');
  b.hidden = !c.visible; b.textContent = c.label;
}
$$('input[name=driver]').forEach((r) => {
  r.addEventListener('change', () => {
    driverPending = r.value;
    paintDriverSwitch();
    if (!$('#driverSwitch').hidden) return;
    // chose the driver already applied: nothing to switch
    driverPending = null;
  });
  r.addEventListener('click', () => { if (!r.matches(':focus-visible')) r.blur(); });
});
$('#driverSwitch').addEventListener('click', async () => {
  const c = window.deskPanicKeys.driverChoice(driverPending, S && S.output.driver, S && S.output.enabled);
  if (!c.visible) return;
  const port = S.output.serialPort || 'its serial port';
  if (c.confirm && !(await window.deskAsk.ask(`Output is live. Switch it to ${c.name}${driverPending === 'enttec' ? ' on ' + port : ''}?\n\nThe rig will be driven through the other cable.`, 'Switch to ' + c.name))) return;
  const driver = driverPending;
  driverPending = null;
  // Only the driver: the serial port is the desk's own, and the form's copy may be old.
  const res = await post('api/output', window.deskOutputPatch.outputPatch(null, S && S.output, 'driver', driver));
  await pullState();
  if (res && res.error) return say(res.error, true);   // #serialStat is rebuilt by the poll and would eat this
  say(`driver switched to ${c.name}`);
});
// The README's remedy for "n skipped, the link cannot keep up" is to lower this. It had
// no control anywhere in the interface. Restarting the send loop is a frame or two of
// gap on the wire, which is why it commits on change, not on every keystroke.
$('#refreshHz').addEventListener('change', async () => {
  const hz = Math.max(1, Math.min(44, Math.round(+$('#refreshHz').value) || 40));
  $('#refreshHz').value = hz;
  const res = await post('api/output', window.deskOutputPatch.outputPatch(null, null, 'refreshHz', hz));
  await pullState();
  if (res && res.error) say(res.error, true);
});
$('#serialPort').addEventListener('change', async () => {
  const res = await post('api/output', window.deskOutputPatch.outputPatch(null, null, 'serialPort', $('#serialPort').value));
  await pullState();
  if (res && res.error) say(res.error, true);   // #serialStat is rebuilt by the poll and would eat this
});
// Identify answers into its own line, not #serialStat: the poll rebuilds the status line
// every 1.5s, so an answer written there was erased while she was still reading it — the
// diagnostic the README sends you to was transient by accident.
$('#identify').addEventListener('click', async () => {
  const line = $('#identifyLine');
  line.innerHTML = '<span class="muted">checking…</span>';
  const r = await post('api/serial/identify', { port: $('#serialPort').value });
  const at = new Date().toLocaleTimeString();
  if (!r.ok) { line.innerHTML = `<span class="bad">${esc(r.error || 'no widget on that port')}</span> <span class="muted">· ${at}</span>`; return; }
  const name = (r.device && r.device.device) || 'serial port';
  const sub = `${esc(name)}${r.serial ? ' · serial ' + esc(r.serial) : ''}${r.baud ? ' · ' + r.baud + ' baud' : ''} · ${at}`;
  if (r.held) { line.innerHTML = `<span class="warn">${esc(r.label)}</span> <span class="muted">· ${sub}</span>`; return; }
  line.innerHTML = r.protocol === false
    ? `<span class="warn">${esc(r.label)}</span> <span class="muted">· port opens · ${sub}</span>`
    : `<span class="good">${esc(r.label)}</span> <span class="muted">· ${sub}</span>`;
});

$('#snap').addEventListener('change', (e) => {
  snapTo = e.target.value;
  say(snapTo === 'off' ? 'presses land immediately' : `presses land on the next ${snapTo}`);
});

// Tap tempo maths, pure so test-tap.js can run it. A tempo needs at least 3 taps (2
// intervals); a gap under 250 ms is a double tap and restarts the run, one over 3 s is a
// pause and does too; a result at the input's ends (20 / 300) is a mistake to say, not a
// tempo to save. (MOXIR UI audit, 2026-10-01: two taps 200 ms apart saved 300 BPM.)
function tapTempo(timesMs) {
  let run = [];
  let tooFast = false;
  for (const t of timesMs) {
    const gap = run.length ? t - run[run.length - 1] : Infinity;
    if (gap < 250) { tooFast = true; run = [t]; }
    else if (gap > 3000) run = [t];
    else run.push(t);
  }
  if (run.length < 3) {
    return tooFast ? { reject: 'taps too close together — tap the beat again' } : { reject: 'keep tapping — a tempo needs 3 taps', quiet: true };
  }
  const bpm = Math.round(60000 / ((run[run.length - 1] - run[0]) / (run.length - 1)));
  if (bpm >= 300 || bpm <= 20) return { reject: `${bpm} BPM is off the scale — not saved` };
  return { bpm };
}
let taps = [];
$('#tapBtn').addEventListener('click', () => {
  const now = Date.now();
  taps.push(now); taps = taps.slice(-8);
  // A tap says two things and the desk only ever heard one of them: how fast, and WHERE.
  // The anchor goes with every tap, so the beat grid starts under the finger — that is
  // what makes a wave begin on the downbeat and a quantised press land in the track
  // rather than at the right speed in the wrong place.
  post('api/fx', { epoch: now });
  const t = tapTempo(taps);
  if (t.reject) { if (!t.quiet) say(t.reject, true); return; }
  $('#bpm').value = t.bpm;
  $('#bpm').dispatchEvent(new Event('change'));
});
// One tempo for the desk. The chase and the effects both run off this field, so tapping a
// tempo moves everything that is beat-driven rather than leaving the two silently at
// different speeds — which looks like an effect that "will not sync" and has no visible cause.
$('#bpm').addEventListener('change', () => {
  const bpm = clamp(+$('#bpm').value, 20, 300);
  post('api/chase', { holdMs: Math.round(60000 / bpm) });
  post('api/fx', { bpm }).then(pullState);
});

$('#fxDepth').addEventListener('input', () => {
  $('#fxDepthOut').textContent = Math.round(+$('#fxDepth').value / 255 * 100) + '%';
});
// Debounced at 40ms, the same as the fixture and raw-channel queues, so a drag is a
// stream of small moves rather than one jump at the end.
let fxDepthTimer = null;
$('#fxDepth').addEventListener('input', () => {
  clearTimeout(fxDepthTimer);
  fxDepthTimer = setTimeout(() => post('api/fx', { depth: +$('#fxDepth').value }), 40);
});
$('#fxDepth').addEventListener('change', () => post('api/fx', { depth: +$('#fxDepth').value }).then(pullState));
setInterval(() => {
  const bpm = clamp(+$('#bpm').value || 120, 20, 300);
  const bar = $('#bpmBar');
  bar.style.transition = 'none'; bar.style.width = '100%';
  requestAnimationFrame(() => { bar.style.transition = `width ${60 / bpm}s linear`; bar.style.width = '0%'; });
}, 500);

// Is this element one you TYPE prose or numbers into? Only those may keep the letter B
// from the panic key — a focused fader, checkbox, radio, button or select is not typing.
const isTypingTarget = (el) => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable
  || (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button|submit|reset|color)$/i.test(el.type || 'text')));

// A clicked button keeps keyboard focus, and the next key pressed reached the scene
// shortcuts: Chase Start, then a digit meant for the BPM box, and a scene fired on the
// rig. A pointer click hands focus back; keyboard users (focus-visible) keep theirs.
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('button');
  if (b && !b.matches(':focus-visible')) b.blur();
});

document.addEventListener('keydown', (e) => {
  // PANIC FIRST. B must fire before every guard below: the old order ate it whenever
  // focus lingered on any input — including the fader that was just dragged — and while
  // the scene popover was open. Only real typing keeps the letter; the popover's
  // capture-mode handler swallows keys before this and fires the blackout itself.
  if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.altKey && !e.metaKey && !isTypingTarget(e.target)) {
    e.preventDefault();
    if (bindTarget != null) closeBindPop();   // the menu yields to the panic key
    // One-way and never on auto-repeat: a held or doubled B must not switch the rig back on.
    if (window.deskPanicKeys.blackoutKeyIntent(e, S)) setBlackout(true);
    return;
  }
  // While the scene popover is open, its capture-phase handler owns Esc and (in bind
  // mode) every key; in menu/rename/fade mode keys still bubble here, and a key pressed
  // with focus on a menu row must not fire a shortcut — so stand down entirely.
  if (bindTarget != null) return;
  // Undo / redo. Before the input guard for sliders and checkboxes (a dragged fader keeps
  // focus until it changes), but a field she is TYPING in keeps the browser's own text undo.
  // e.code as well as e.key, so it works on the Russian and Armenian layouts too.
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !isTypingTarget(e.target)) {
    const k = (e.key || '').toLowerCase();
    if (e.code === 'KeyZ' || k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (e.code === 'KeyY' || k === 'y') { e.preventDefault(); redo(); return; }
  }
  if (/input|select|textarea/i.test(e.target.tagName)) return;
  if (e.key === ' ') { spaceHeld = true; e.preventDefault(); document.body.classList.add('space'); }
  if (e.key === 'Escape') { if (!$('#builder').hidden) { closeBuilder(); return; } sel.clear(); paintSelection(); }
  // Delete only, only on Setup, and never while the fixture builder is open. Backspace is
  // removed outright: it is what people press to go back, and it was silently unpatching.
  if (e.key === 'Delete' && page === 'setup' && $('#builder').hidden) { e.preventDefault(); unpatchSelection(); }
  // Custom scene keys, bound via the tile's right-click menu. They outrank the built-in
  // 1-9 row (return, below) but never the panic keys above, and a chord with
  // ctrl/alt/meta is left to the browser. The popover-open case never reaches here — the
  // bindTarget guard at the top stood the whole handler down.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && sceneHotkeys[e.key.toLowerCase()] != null && S) {
    e.preventDefault();
    recallByName(sceneHotkeys[e.key.toLowerCase()]);
    return;
  }
  // Desk mappings (the keyboard-mappings panel): a bound key clicks the very button it was
  // learned from. Not on auto-repeat: a held key must not run Next scene through the show.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && deskKeymap[e.key.toLowerCase()]) {
    e.preventDefault();
    if (!e.repeat) fireKeymap(deskKeymap[e.key.toLowerCase()]);
    return;
  }
  // With the filter active, 1-9 fire the Nth VISIBLE row — the row the eye is counting —
  // not the Nth row of the unfiltered library. Unfiltered, nothing changes.
  if (/^[1-9]$/.test(e.key) && S) {
    const sc = visibleScenes()[+e.key - 1];
    if (sc) { activeScene = sc.id; recallScene(sc.id); }
  }
});

document.addEventListener('keyup', (e) => {
  if (e.key === ' ') { spaceHeld = false; document.body.classList.remove('space'); }
});

// A range input keeps focus after a drag, and focus guards then treat the next keypress
// as "typing" — a fader you touched a minute ago must not eat the digit row or make
// Space scroll. Let go the moment the drag commits.
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t && t.matches && t.matches('input[type=range]')) t.blur();
});
// Losing focus with Space down (alt-tab) would leave pan mode stuck on.
window.addEventListener('blur', () => { spaceHeld = false; document.body.classList.remove('space'); });

$$('.stage').forEach(wireStage);

// ---- resize handling -----------------------------------------------------------
// Fixture positions are percentages of .stage-inner, which tracks the stage box, so they
// re-derive from the CURRENT container size by themselves. What did NOT survive a resize
// was the pan: view.x/y are screen pixels chosen against the old box, so shrinking the
// window slid the framed rig off-centre or clean off-screen. Rescale the pan by the same
// ratio the box changed by — the view keeps framing exactly what it framed — and re-place
// so the label-crowding pass reruns against the new width.
const stageSizes = new WeakMap();
let touchHandView = false;   // the Touch view was panned or zoomed by hand: a resize keeps it (only the fit button frames it again)
function handleStageResize() {
  let rescaled = false, touchRefit = null;
  const setupStage = document.querySelector('.page[data-page="setup"] .stage');
  const was = setupStage && stageSizes.get(setupStage);
  if (setupStage && setupStage.clientWidth && (!was || was.w !== setupStage.clientWidth || was.h !== setupStage.clientHeight)) setupNeedFit = true;
  for (const stage of $$('.stage')) {
    const w = stage.clientWidth, h = stage.clientHeight;
    const v = viewOf(stage);
    const prev = stageSizes.get(stage);
    stageSizes.set(stage, { w, h });
    // The Touch glance box is framed to its box: when the box changes size (window tiled or resized, phone
    // turned, the stage folded open) the old zoom no longer frames the rig (cut off, or a speck in the
    // middle), so it is framed again, unless a finger or the zoom buttons set the view by hand.
    if (stage.closest('#touchStage') && w && h && (!prev || prev.w !== w || prev.h !== h) && !touchHandView && S && S.fixtures.length) { touchRefit = stage; continue; }
    // Only a stage that is actually on screen may steer its view — the hidden
    // page's stage reads 0×0, and 0-ratio maths would wipe the pan.
    if (!prev || !prev.w || !prev.h || !w || !h || rescaled) continue;
    if (prev.w === w && prev.h === h) continue;
    v.x *= w / prev.w;
    v.y *= h / prev.h;
    rescaled = true;   // one visible stage drives; never apply the ratio twice
  }
  if (touchRefit) { fitStage(touchRefit); return; }   // fitStage places every stage
  placeStages();
}
if (window.ResizeObserver) {
  const ro = new ResizeObserver(handleStageResize);
  $$('.stage').forEach((s) => ro.observe(s));
}
// Debounced fallback so a browser without ResizeObserver still recovers on resize.
let stageResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(stageResizeTimer);
  stageResizeTimer = setTimeout(handleStageResize, 120);
});

/* =============== resizable pane splits =============== */

// Each .splitter bar drags one knob: a --sp-* grid-column var on its parent section
// (vertical bars) or the section's --sp-h height (horizontal bars, % of the page so a
// window resize keeps the proportion). Sizes persist per bar id; double-click clears
// the inline value so the stylesheet default — including its responsive media-query
// overrides — takes over again. Below 1100px the bars are display:none and the stacked
// responsive layout wins outright.
const SPLIT_STORE = 'paneSplits';
let paneSplits = {};
try {
  const raw = JSON.parse(localStorage.getItem(SPLIT_STORE));
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) paneSplits = raw;
} catch (e) { /* private mode or corrupt store: stylesheet defaults */ }
function savePaneSplits() {
  try { localStorage.setItem(SPLIT_STORE, JSON.stringify(paneSplits)); }
  catch (e) { /* private mode: sizes last the session and no longer */ }
}

// pane: which neighbour of the bar the var sizes (the fixed grid column); flexSel: the
// 1fr pane in the same section, which must keep working room no matter what; rows have
// neither — they drag the section's height between min/max % of the page.
const SPLIT_DEFS = {
  'setup-lib':  { axis: 'x', varName: '--sp-1', pane: 'prev', flexSel: '.patch',     min: 240, max: 680 },
  'setup-sel':  { axis: 'x', varName: '--sp-1', pane: 'next', flexSel: '.stagepane', min: 110, max: 420 },
  'setup-lim':  { axis: 'x', varName: '--sp-2', pane: 'next', flexSel: '.stagepane', min: 280, max: 780 },
  'setup-rows': { axis: 'y', min: 22, max: 78 },
  'ctl-stack':  { axis: 'x', varName: '--sp-3', pane: 'next', flexSel: '.scenearea', min: 230, max: 560 },
  'ctl-rail':   { axis: 'x', varName: '--sp-2', pane: 'next', flexSel: '.scenearea', min: 220, max: 560 },
  'ctl-sel':    { axis: 'x', varName: '--sp-1', pane: 'next', flexSel: '.stagepane', min: 110, max: 420 },
  'ctl-attr':   { axis: 'x', varName: '--sp-2', pane: 'next', flexSel: '.stagepane', min: 320, max: 960 },
  // The Stage page: stage | inspector (Emily, 2026-11-23: "make the grid smaller and the inspector bigger").
  'sp-insp':    { axis: 'x', varName: '--sp-insp', pane: 'next', flexSel: '.bigstage', min: 240, max: 900 },
  'ctl-rows':   { axis: 'y', min: 22, max: 78 },
};

function wireSplitters() {
  $$('.splitter').forEach((bar) => {
    const def = SPLIT_DEFS[bar.dataset.split];
    if (!def) return;
    const isRow = def.axis === 'y';
    // a row bar sits between its section and the groups strip; a column bar lives
    // inside the grid it resizes
    const section = isRow ? bar.previousElementSibling : bar.parentElement;
    const apply = (v) => {
      if (isRow) section.style.setProperty('--sp-h', v + '%');
      else section.style.setProperty(def.varName, Math.round(v) + 'px');
    };
    // restore a saved size — clamped, in case it was written on a bigger screen
    const saved = paneSplits[bar.dataset.split];
    if (typeof saved === 'number' && isFinite(saved)) apply(clamp(saved, def.min, def.max));

    let drag = null;
    bar.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return;
      e.preventDefault();
      const paneEl = def.pane === 'prev' ? bar.previousElementSibling
        : def.pane === 'next' ? bar.nextElementSibling : null;
      const flexEl = def.flexSel ? $(def.flexSel, section) : null;
      drag = {
        x: e.clientX, y: e.clientY,
        startW: paneEl ? paneEl.getBoundingClientRect().width : 0,
        startH: isRow ? section.getBoundingClientRect().height : 0,
        pageH: isRow ? Math.max(1, bar.parentElement.getBoundingClientRect().height) : 1,
        flexW: flexEl ? flexEl.getBoundingClientRect().width : 0,
        sign: def.pane === 'prev' ? 1 : -1,   // a pane right of the bar grows by dragging LEFT
      };
      bar.classList.add('dragging');
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!drag) return;
      let v;
      if (isRow) {
        const h = drag.startH + (e.clientY - drag.y);
        v = Math.round(clamp(h / drag.pageH * 100, def.min, def.max) * 10) / 10;
      } else {
        const dx = (e.clientX - drag.x) * drag.sign;
        // the 1fr pane keeps at least 240px — a splitter must never crush the stage
        const roomMax = drag.startW + Math.max(0, drag.flexW - 240);
        v = Math.round(clamp(drag.startW + dx, def.min, Math.min(def.max, roomMax)));
      }
      paneSplits[bar.dataset.split] = v;
      apply(v);
    });
    const drop = () => {
      if (!drag) return;
      drag = null;
      bar.classList.remove('dragging');
      savePaneSplits();
      handleStageResize();   // belt and braces — the .stage ResizeObserver also fires
    };
    bar.addEventListener('pointerup', drop);
    bar.addEventListener('pointercancel', drop);
    bar.addEventListener('dblclick', () => {
      delete paneSplits[bar.dataset.split];
      savePaneSplits();
      if (isRow) section.style.removeProperty('--sp-h');
      else section.style.removeProperty(def.varName);
      handleStageResize();
    });
  });
}
wireSplitters();

/* =============== right rail: foldable sections =============== */

// The rail stacks Master + FX + LFO + Audio + Output and scrolls; folding a section
// keeps the rest reachable on a short window. A fold is a browser preference, like the
// hotkeys — it lives in localStorage, not on the server. The Output block is a native
// <details> and folds itself.
const FOLD_STORE = 'railFold';
let railFold = {};
try {
  const raw = JSON.parse(localStorage.getItem(FOLD_STORE));
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) railFold = raw;
} catch (e) { /* private mode or corrupt store: everything open */ }
$$('.railpane > .pane-head').forEach((head) => {
  const h2 = $('h2', head);
  if (!h2) return;
  const key = h2.textContent.trim();
  head.classList.add('foldable');
  head.title = 'Click to fold this section';
  const setFold = (fold) => {
    head.classList.toggle('folded', fold);
    // the body is every sibling up to the next section head (or the Output <details>)
    for (let el = head.nextElementSibling;
      el && !el.classList.contains('pane-head') && el.tagName !== 'DETAILS';
      el = el.nextElementSibling) el.classList.toggle('railfold', fold);
  };
  // FX, LFO and Audio start folded on a first run (the studio desk's budget: the rail fits
  // without scrolling); a stored choice, either way, always wins.
  if (!(key in railFold) && ['FX', 'LFO', 'Audio'].includes(key)) railFold[key] = true;
  if (railFold[key]) setFold(true);
  head.addEventListener('click', () => {
    const fold = !head.classList.contains('folded');
    railFold[key] = fold;
    try { localStorage.setItem(FOLD_STORE, JSON.stringify(railFold)); } catch (e) {}
    setFold(fold);
  });
});

/* =============== TOUCH live strip =============== */

// The thumb-edge control strip on the Touch page: FX / Audio / Set / Master in four
// tabs, so a whole set runs from one page one-handed. Tab choice and fold state are
// browser preferences (localStorage), like the hotkeys and the pane splits.

let lsTab = 'fx';
// On a phone the open strip takes about half the screen and the looks and cue bar get
// what is left (MOXIR, 2026-10-01): folded by default there, one tap on a tab opens it.
// A saved preference still wins.
let lsFolded = typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches;
try {
  const raw = JSON.parse(localStorage.getItem('touchStrip'));
  if (raw && typeof raw === 'object') { lsTab = raw.tab || 'fx'; lsFolded = !!raw.fold; }
} catch (e) { /* private mode or corrupt store: defaults */ }
function saveStripPrefs() {
  try { localStorage.setItem('touchStrip', JSON.stringify({ tab: lsTab, fold: lsFolded })); } catch (e) {}
}
function applyStrip() {
  $('#liveStrip').classList.toggle('folded', lsFolded);
  $('#lsFold').textContent = lsFolded ? '▴' : '▾';
  $('#lsFold').title = lsFolded ? 'Open the strip' : 'Collapse the strip';
  $$('.ls-tab').forEach((b) => b.classList.toggle('is-active', b.dataset.ls === lsTab));
  $$('.ls-panel').forEach((p) => p.classList.toggle('is-active', p.dataset.ls === lsTab));
}
$$('.ls-tab').forEach((b) => b.addEventListener('click', () => {
  lsFolded = false;                      // tapping any tab reopens a folded strip
  lsTab = b.dataset.ls;
  saveStripPrefs(); applyStrip();
  if (S) buildTouchStrip();
}));
$('#lsFold').addEventListener('click', () => { lsFolded = !lsFolded; saveStripPrefs(); applyStrip(); });

// The Touch stage folds to its head row: on a phone the pads are the job and the stage is a
// glance; the fold is remembered like the strip's. On a wide screen the folded pane
// collapses to a thin tool column (.stage-folded on the head drives the grid).
let tsFolded = false;
try { tsFolded = localStorage.getItem('touchStage') === 'folded'; } catch (e) { /* private mode */ }
function applyTouchStage() {
  const pane = $('#touchStage');
  pane.classList.toggle('folded', tsFolded);
  pane.parentElement.classList.toggle('stage-folded', tsFolded);
  $('#tsFold').textContent = tsFolded ? '▴' : '▾';
  $('#tsFold').title = tsFolded ? 'Open the stage' : 'Collapse the stage';
  // Opening the fold keeps the view she had; a stage never framed yet frames now.
  if (!tsFolded && S) requestAnimationFrame(() => { if (viewFitted.touch) placeStages(); else fitFirstTime('touch'); });
}
$('#tsFold').addEventListener('click', () => {
  tsFolded = !tsFolded;
  try { localStorage.setItem('touchStage', tsFolded ? 'folded' : 'open'); } catch (e) { /* private mode */ }
  applyTouchStage();
});
applyTouchStage();
// the audio mode list is the Control rail's list — one source, no drift
$('#tAudMode').innerHTML = $('#audMode').innerHTML;
applyStrip();

// ---- live sets: ordered scene lists for a show ----------------------------------
// Server contract: state.sets = [{id, name, sceneIds}], POST /api/sets {sets} replaces
// the whole list. Until the server ships it, sets live in THIS browser (localStorage) —
// the builder works either way, and says which world it is in. Steps store scene IDS,
// so a renamed scene follows and a deleted one shows as "missing" instead of firing.
const SETS_STORE = 'liveSets';
let localSets = [];
try {
  const raw = JSON.parse(localStorage.getItem(SETS_STORE));
  if (Array.isArray(raw)) localSets = raw.filter((s) => s && typeof s === 'object');
} catch (e) { /* private mode or corrupt store: start empty */ }

let liveSet = { setId: null, pos: -1 };  // which set is playing, and where in it
try {
  const raw = JSON.parse(localStorage.getItem('liveSetPos'));
  if (raw && typeof raw === 'object') liveSet = { setId: raw.setId || null, pos: Number.isFinite(raw.pos) ? raw.pos : -1 };
} catch (e) {}
function saveLiveSetPos() { try { localStorage.setItem('liveSetPos', JSON.stringify(liveSet)); } catch (e) {} }

let spOpen = false, spEdit = false;      // the ordered list, and whether it shows edit tools

const serverHasSets = () => !!(S && Array.isArray(S.sets));
const getSets = () => (serverHasSets() ? S.sets : localSets);
const currentSet = () => getSets().find((s) => s.id === liveSet.setId) || null;
const newSetId = () => 'set-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function saveSets(sets) {
  // Client-side validation per the contract: names capped at 40, and the POSTed
  // sceneIds only ever name scenes the desk actually has. The local copy keeps missing
  // ids so their rows can say "missing" instead of silently vanishing mid-edit.
  const clean = sets.map((st) => ({
    id: st.id || newSetId(),
    name: String(st.name || 'Set').trim().slice(0, 40) || 'Set',
    sceneIds: Array.isArray(st.sceneIds) ? st.sceneIds.slice() : [],
  }));
  if (serverHasSets()) {
    S.sets = clean;
    const valid = new Set(S.scenes.map((s) => s.id));
    const posted = clean.map((st) => ({ ...st, sceneIds: st.sceneIds.filter((id) => valid.has(id)) }));
    post('api/sets', { sets: posted }).then((r) => {
      if (r && r.error) say(`set change did not reach the desk — ${r.error}`, true);
      pullState();
    });
  } else {
    localSets = clean;
    try { localStorage.setItem(SETS_STORE, JSON.stringify(clean)); } catch (e) {}
  }
  buildTouchStrip();
}

function goSetStep(i) {
  const st = currentSet();
  if (!st || !st.sceneIds.length) return;
  const pos = clamp(i, 0, st.sceneIds.length - 1);
  liveSet.pos = pos;
  saveLiveSetPos();
  const sc = S.scenes.find((x) => x.id === st.sceneIds[pos]);
  if (!sc) say(`step ${pos + 1} points at a scene that no longer exists`, true);
  else { activeScene = sc.id; recallScene(sc.id); }
  buildTouchStrip();
}

$('#setNext').addEventListener('click', () => goSetStep(liveSet.pos + 1));
$('#setPrev').addEventListener('click', () => goSetStep(liveSet.pos - 1));

// A set could only ever be stepped by hand. Playing one is the same list handed to the
// chase, which is the thing that already knows how to advance on a clock — so "Play" is
// load-and-arm rather than a second player that could drift out of step with the first.
// Pressing it while that same set is running stops it, so the button is its own undo.
// The set as the chase will actually hold it: ids of scenes that still exist, in order.
// POST /api/chase drops dead ids, so every comparison with the chase must use this list,
// never st.sceneIds — otherwise a set holding a deleted scene never reads as running.
function setLiveIds(st, scenes) {
  const have = new Set((scenes || []).map((x) => x.id));
  return ((st && st.sceneIds) || []).filter((id) => have.has(id));
}
function setIsRunning(chase, st, scenes) {
  const ids = setLiveIds(st, scenes);
  return !!(chase && chase.enabled && ids.length
    && chase.sceneIds.length === ids.length && chase.sceneIds.every((id, i) => id === ids[i]));
}
// What Play posts. sync:'clock' is explicit: a chase left in 'beat' sync ignores the Hold
// slider, which would make the set play at a speed the screen does not show.
function setPlayBody(st, scenes, holdMs, fadeMs) {
  return { sceneIds: setLiveIds(st, scenes), holdMs, fadeMs, sync: 'clock', enabled: true };
}

$('#setPlay').addEventListener('click', () => {
  const st = currentSet();
  const ids = setLiveIds(st, S && S.scenes);
  if (!st || !ids.length) return say('pick a set with some scenes in it first', true);
  if (setIsRunning(S.chase, st, S.scenes)) {
    post('api/chase', { enabled: false }).then(pullState);
    say(`stopped "${st.name}"`);
    return;
  }
  post('api/chase', setPlayBody(st, S.scenes, +$('#setHold').value, +$('#setFade').value)).then(pullState);
  const gone = st.sceneIds.length - ids.length;
  say(`playing "${st.name}" — ${ids.length} scenes${gone ? ` (${gone} deleted, skipped)` : ''}`);
});

const setTimingOut = () => {
  $('#setHoldOut').textContent = (+$('#setHold').value / 1000).toFixed(2).replace(/0$/, '') + 's';
  $('#setFadeOut').textContent = (+$('#setFade').value / 1000).toFixed(2).replace(/0$/, '') + 's';
};
for (const id of ['#setHold', '#setFade']) {
  $(id).addEventListener('input', () => {
    setTimingOut();
    // Live, so the timing can be dialled in while the set is already running.
    if (S && S.chase.enabled) post('api/chase', { holdMs: +$('#setHold').value, fadeMs: +$('#setFade').value });
  });
}
setTimingOut();

// ---- speed: one tempo, under a finger --------------------------------------
// Deliberately writes the ONE bpm every effect and every LFO already reads, rather than
// introducing a second clock. recallScene keeps the live bpm, so changing scenes never
// changes the speed and this fader stays the room's tempo across the whole set.
const clampBpm = (bpm) => Math.max(20, Math.min(300, Math.round(bpm)));
// Half / double read the number on the fader, not the last poll: two quick taps on x2 then
// compound (60 -> 120 -> 240) instead of posting the same value twice.
const tempoStep = (shown, factor) => clampBpm((+shown || 120) * factor);
// Trailing throttle: at most one POST per `ms`, always ending on the last value, so a drag
// is a handful of requests and the final position is never lost.
function makeTrailing(fn, ms, nowFn, timerFn) {
  let last = -Infinity, timer = null, pending;
  const fire = () => { timer = null; last = nowFn(); fn(pending); };
  return (v) => {
    pending = v;
    if (timer) return;
    const wait = last + ms - nowFn();
    if (wait <= 0) fire(); else timer = timerFn(fire, wait);
  };
}
const postTempo = makeTrailing((v) => post('api/fx', { bpm: v }), 80, Date.now, setTimeout);
function setTempo(bpm) {
  const v = clampBpm(bpm);
  $('#tSpeed').value = v;
  $('#tSpeedOut').textContent = v;
  $('#tBpm').textContent = v;   // the header answers the finger at once, not on the next poll
  postTempo(v);
}
$('#tSpeed').addEventListener('input', () => setTempo(+$('#tSpeed').value));
$('#tHalf').addEventListener('click', () => setTempo(tempoStep($('#tSpeed').value, 0.5)));
$('#tDouble').addEventListener('click', () => setTempo(tempoStep($('#tSpeed').value, 2)));
$('#setNow').addEventListener('click', () => {
  spOpen = !spOpen;
  if (!spOpen) spEdit = false;
  buildTouchStrip();
});
$('#setEdit').addEventListener('click', () => {
  if (spOpen && spEdit) { spOpen = false; spEdit = false; }
  else { spOpen = true; spEdit = true; }
  buildTouchStrip();
});
$('#setPick').addEventListener('change', () => {
  liveSet.setId = $('#setPick').value || null;
  liveSet.pos = -1;
  saveLiveSetPos();
  buildTouchStrip();
});

// the ordered list: tap a name to jump; in edit mode the same rows reorder and remove
$('#setList').addEventListener('click', (e) => {
  const st = currentSet();
  const t = e.target.closest('button');
  if (!t || !st) return;
  const ids = st.sceneIds;
  if (t.dataset.jump != null) {
    goSetStep(+t.dataset.jump);
    if (!spEdit) { spOpen = false; buildTouchStrip(); }
    return;
  }
  if (t.dataset.up != null) {
    const i = +t.dataset.up;
    [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
    if (liveSet.pos === i) liveSet.pos--; else if (liveSet.pos === i - 1) liveSet.pos++;
  } else if (t.dataset.dn != null) {
    const i = +t.dataset.dn;
    [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]];
    if (liveSet.pos === i) liveSet.pos++; else if (liveSet.pos === i + 1) liveSet.pos--;
  } else if (t.dataset.rm != null) {
    const i = +t.dataset.rm;
    ids.splice(i, 1);
    if (liveSet.pos >= i) liveSet.pos--;
  } else return;
  saveLiveSetPos();
  saveSets(getSets());
});

$('#sbAddCur').addEventListener('click', () => {
  const st = currentSet();
  if (!st) { say('make or pick a set first — press New set'); return; }
  const sc = S && S.scenes.find((x) => x.id === (activeScene || S.activeScene));
  if (!sc) { say('no scene is active — fire the look you want to add, then press this'); return; }
  st.sceneIds.push(sc.id);
  saveSets(getSets());
  say(`added "${sc.name}" to "${st.name}" (step ${st.sceneIds.length})`);
});
$('#sbNew').addEventListener('click', () => {
  const name = prompt('Name the set:', 'Set ' + (getSets().length + 1));
  if (name == null) return;
  const sets = getSets();
  const st = { id: newSetId(), name: name.trim().slice(0, 40) || 'Set', sceneIds: [] };
  sets.push(st);
  liveSet.setId = st.id; liveSet.pos = -1; saveLiveSetPos();
  spOpen = true; spEdit = true;
  saveSets(sets);
});
$('#sbRen').addEventListener('click', () => {
  const st = currentSet();
  if (!st) { say('pick a set to rename'); return; }
  const name = prompt('Rename the set:', st.name);
  if (name == null || !name.trim()) return;
  st.name = name.trim().slice(0, 40);
  saveSets(getSets());
});
$('#sbDel').addEventListener('click', async () => {
  const st = currentSet();
  if (!st) { say('pick a set to delete'); return; }
  if (!(await window.deskAsk.ask(`Delete the set "${st.name}"? The scenes themselves are untouched.`, 'Delete set'))) return;
  const sets = getSets().filter((s) => s.id !== st.id);
  liveSet.setId = null; liveSet.pos = -1; saveLiveSetPos();
  saveSets(sets);
});

// ---- the strip's other tabs -----------------------------------------------------
let tFxDepthTimer = null;
$('#tFxDepth').addEventListener('input', () => {
  $('#tFxDepthOut').textContent = Math.round(+$('#tFxDepth').value / 255 * 100) + '%';
  clearTimeout(tFxDepthTimer);
  tFxDepthTimer = setTimeout(() => post('api/fx', { depth: +$('#tFxDepth').value }), 40);
});
$('#tFxDepth').addEventListener('change', () => post('api/fx', { depth: +$('#tFxDepth').value }).then(pullState));
$('#tFxPads').addEventListener('click', (e) => {
  const b = e.target.closest('.fxpad');
  if (!b || !S) return;
  postRigFx(b.dataset.fx);
});
$('#tTap').addEventListener('click', () => $('#tapBtn').click());   // one tap-tempo brain
// Off means off: every light's own effect goes too (see postRigFx).
$('#tFxOff').addEventListener('click', () => post('api/fx', { mode: 'none', all: true }).then(pullState));

$('#tMicBtn').addEventListener('click', async () => {
  if (mic.timer) stopMic(); else await startMic();
  if (S) buildTouchStrip();
});
$('#tAudReact').addEventListener('click', () => {
  if (!S || !S.audioCfg) return;
  postAudioCfg({ enabled: !S.audioCfg.enabled });
  buildTouchStrip();
});
$('#tAudBeats').addEventListener('click', () => {
  if (!S || !S.audioCfg) return;
  postAudioCfg({ useBeats: S.audioCfg.useBeats === false });
  buildTouchStrip();
});
$('#tAudMode').addEventListener('change', (e) => { if (S) postAudioCfg({ mode: e.target.value }); });
$('#tAudAmount').addEventListener('input', (e) => {
  $('#tAudAmountOut').textContent = Math.round(+e.target.value / 255 * 100) + '%';
  if (S) postAudioCfg({ amount: +e.target.value }, true);
});

$('#tLfoOff').addEventListener('click', allLfosOff);
$('#tChaseStop').addEventListener('click', () => post('api/chase', { enabled: false }).then(pullState));
$('#tReleaseHeld').addEventListener('click', () => {
  if (!S) return;
  const unis = [...new Set(Object.keys(S.raw).map((k) => +k.split(':')[0]))];
  if (!unis.length) return;
  for (const k of Object.keys(S.raw)) if (heldBy(k) === 'owner') delete S.raw[k];
  say(`released held channels on universe${unis.length === 1 ? '' : 's'} ${unis.map((u) => u + 1).join(', ')}`);
  Promise.all(unis.map((u) => post('api/raw', { clear: true, universe: u })))
    .then((replies) => offerReleaseOthers(replies, unis)).then(pullState);
});

function buildTouchStrip() {
  if (!S) return;
  // FX pads — the same server-published mode list as the Control rail
  const pads = $('#tFxPads');
  const modes = S.fxModes || ['none'];
  if (pads.dataset.sig !== modes.join(',')) {
    pads.dataset.sig = modes.join(',');
    pads.innerHTML = modes.map((m) =>
      `<button class="fxpad${m === 'none' ? ' off' : ''}" data-fx="${m}">${fxLabel(m)}</button>`).join('');
  }
  const live = fxRunning() ? S.fx.mode : 'none';
  $$('.fxpad', pads).forEach((b) => b.classList.toggle('is-active', b.dataset.fx === live));
  if (document.activeElement !== $('#tFxDepth')) $('#tFxDepth').value = S.fx.depth;
  $('#tFxDepthOut').textContent = Math.round(S.fx.depth / 255 * 100) + '%';
  $('#tBpm').textContent = S.fx.bpm;
  // The speed fader follows the tempo whoever set it — TAP, a MIDI knob, another browser —
  // but never while it is the thing under the finger, or it fights the drag.
  if (document.activeElement !== $('#tSpeed')) {
    $('#tSpeed').value = S.fx.bpm;
    $('#tSpeedOut').textContent = S.fx.bpm;
  }
  // Play doubles as Stop, so it has to say which it currently is.
  const st = currentSet();
  const running = setIsRunning(S.chase, st, S.scenes);
  $('#setPlay').textContent = running ? '■ Stop' : '▶ Play';
  $('#setPlay').classList.toggle('on', running);
  if (document.activeElement !== $('#setHold')) $('#setHold').value = S.chase.holdMs;
  if (document.activeElement !== $('#setFade')) $('#setFade').value = S.chase.fadeMs;
  setTimingOut();

  // audio — mirrors buildAudio's guards: no config yet renders disabled, not broken
  const cfg = S.audioCfg;
  $('#tMicBtn').classList.toggle('on', !!mic.timer);
  $('#tMicBtn').textContent = mic.timer ? 'Mic on' : 'Mic';
  ['tAudReact', 'tAudMode', 'tAudBeats', 'tAudAmount'].forEach((id) => { $('#' + id).disabled = !cfg; });
  $('#tAudReact').classList.toggle('on', !!(cfg && cfg.enabled));
  $('#tAudBeats').classList.toggle('on', !cfg || cfg.useBeats !== false);
  if (cfg) {
    if (document.activeElement !== $('#tAudMode')) $('#tAudMode').value = cfg.mode || 'level';
    if (document.activeElement !== $('#tAudAmount')) $('#tAudAmount').value = cfg.amount ?? 255;
  }
  $('#tAudAmountOut').textContent = Math.round(+$('#tAudAmount').value / 255 * 100) + '%';

  buildTouchLayers();

  // master tab switches — disabled when there is nothing to stop
  $('#tChaseStop').disabled = !S.chase.enabled;
  $('#tLfoOff').disabled = !(Array.isArray(S.lfos) && S.lfos.some((l) => l.enabled));
  const held = Object.keys(S.raw).length;
  $('#tReleaseHeld').disabled = !held;
  $('#tReleaseHeld').textContent = held ? `Release ${held} held` : 'Release held';

  buildSetPanel();
}

function buildSetPanel() {
  const sets = getSets();
  const pick = $('#setPick');
  const pickSig = sets.map((s) => s.id + s.name + s.sceneIds.length).join('|') + '#' + liveSet.setId;
  if (pick.dataset.sig !== pickSig) {
    pick.dataset.sig = pickSig;
    pick.innerHTML = (sets.length ? '' : '<option value="">no sets yet — press Edit</option>')
      + sets.map((s) => `<option value="${esc(s.id)}"${s.id === liveSet.setId ? ' selected' : ''}>${esc(s.name)} (${s.sceneIds.length})</option>`).join('');
  }
  const st = currentSet();
  const n = st ? st.sceneIds.length : 0;
  const pos = st ? clamp(liveSet.pos, -1, n - 1) : -1;
  const nameOf = (id) => { const sc = S.scenes.find((x) => x.id === id); return sc ? sc.name : 'missing scene'; };
  $('#setProg').textContent = st && n ? `${pos + 1}/${n}` : '';
  $('#setNowName').textContent = st
    ? (pos >= 0 ? nameOf(st.sceneIds[pos]) : (n ? 'press Next to start' : 'empty set'))
    : 'pick or build a set';
  const nxt = st && pos + 1 < n ? nameOf(st.sceneIds[pos + 1]) : '';
  $('#setNextName').textContent = nxt ? `next: ${nxt}` : (st && n && pos + 1 >= n ? 'end of set' : '');
  $('#setPrev').disabled = !st || pos <= 0;
  $('#setNext').disabled = !st || pos + 1 >= n;
  $('#setEdit').classList.toggle('accent', spEdit);
  $('#setLocalNote').hidden = serverHasSets();

  $('#setListWrap').hidden = !spOpen;
  $('#setPlayerMain').hidden = spOpen;
  $('#sbTools').hidden = !spOpen || !spEdit;
  if (!spOpen) return;
  const list = $('#setList');
  const listSig = (st ? st.id + '#' + st.sceneIds.map((id) => id + nameOf(id)).join(',') : 'none')
    + '#' + pos + '#' + spEdit;
  if (list.dataset.sig === listSig) return;
  list.dataset.sig = listSig;
  list.innerHTML = st
    ? st.sceneIds.map((id, i) => {
      const sc = S.scenes.find((x) => x.id === id);
      return `<div class="strow${i === pos ? ' cur' : ''}${sc ? '' : ' missing'}">
        <button class="n" data-jump="${i}">${i + 1}. ${sc ? esc(sc.name) : 'missing scene'}</button>
        ${spEdit ? `<button class="sq" data-up="${i}" title="Move earlier"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="sq" data-dn="${i}" title="Move later"${i === st.sceneIds.length - 1 ? ' disabled' : ''}>↓</button>
        <button class="sq danger" data-rm="${i}" title="Remove this step">✕</button>` : ''}
      </div>`;
    }).join('') || '<p class="muted" style="padding:10px">Empty — fire a look, then "+ add current scene".</p>'
    : '<p class="muted" style="padding:10px">No set selected — press New set.</p>';
}

wireLimits();
/* =============== INPUT: a console driving the desk (dmxin.js) =============== */
// Polled on its own, once a second, only while Setup is the page and the tab is up: the
// ages and rates are the whole point of this panel and the 1.5 s state poll is too slow
// and too heavy for them. The pill in the top bar reads the slow poll's summary instead.
let IN = null;
async function pullInput() {
  if (document.hidden || page !== 'setup') return;
  try { IN = await (await fetch('api/input')).json(); paintInput(); } catch (e) { /* the slow poll reports it */ }
}
async function postInput(patch) {
  const r = await post('api/input', patch);
  if (r && !r.error) { IN = r; paintInput(); } else say('input: ' + ((r && r.error) || 'not saved'), true);
}
const ageWords = (ms) => ms == null ? 'never' : ms < 1500 ? 'now' : ms < 60000 ? Math.round(ms / 1000) + 's ago' : Math.round(ms / 60000) + 'm ago';

function paintInput() {
  if (!IN || !IN.config) return;
  const c = IN.config;
  const sum = IN.summary || { text: 'Input off' };
  $('#inSummary').textContent = sum.text;
  const lamp = $('#inLamp');
  lamp.className = 'inlamp' + (!sum.enabled ? '' : sum.level === 'error' ? ' error' : sum.live ? ' live' : ' warn');
  const btn = $('#inEnable');
  btn.textContent = c.enabled ? 'Input is ON' : 'Input is OFF';
  btn.classList.toggle('on', c.enabled);
  $('#inArtnet').checked = c.artnet;
  $('#inSacn').checked = c.sacn;
  $('#inLoss').value = c.loss;
  $('#inRelease').hidden = !(IN.lines || []).some((l) => l.state === 'held');
  if (document.activeElement !== $('#inName')) $('#inName').value = c.name;
  // Interfaces: loopback is where a console on THIS machine (onPC) arrives; the LAN is
  // where the console's network is. Without --lan only loopback can be ticked.
  const ifSig = JSON.stringify([IN.interfaces, c.interfaces, IN.lanAllowed]);
  if ($('#inIfaces').dataset.sig !== ifSig) {
    $('#inIfaces').dataset.sig = ifSig;
    $('#inIfaces').innerHTML = IN.interfaces.map((i) => {
      const blocked = !IN.lanAllowed && !i.internal;
      return `<label title="${blocked ? 'LAN devices are not allowed on this start — di up --lan' : esc(i.address + '/' + i.netmask)}">`
        + `<input type="checkbox" data-in-iface="${esc(i.address)}"${c.interfaces.includes(i.address) ? ' checked' : ''}${blocked ? ' disabled' : ''}> `
        + `${esc(i.iface)} <span class="mono">${esc(i.address)}</span></label>`;
    }).join('');
  }
  const lines = IN.lines || [];
  $('#inLines').innerHTML = lines.length ? lines.map((l) => {
    const stateText = l.state === 'live' ? 'receiving'
      : l.state === 'held' ? 'no signal — holding the last look'
      : l.state === 'lost' ? `no signal since ${new Date(Date.now() - l.ageMs).toLocaleTimeString()}`
      : 'waiting — nothing yet';
    const src = l.sources.length ? `<div class="insrc hd"><span>source</span><span>address</span><span>prio</span><span>fps</span><span class="wide">age</span><span class="wide">late</span></div>`
      + l.sources.map((s) => `<div class="insrc"><span class="${s.lost ? 'gone' : s.winning ? 'win' : ''}" title="${esc(s.key)}">${s.winning ? '▸ ' : ''}${esc(s.name || s.ip)} <span class="muted">${s.protocol === 'sacn' ? 'sACN' : 'Art-Net'}</span></span>`
        + `<span>${esc(s.ip)}</span><span>${s.priority}</span><span>${s.lost ? (s.lostWhy === 'terminated' ? 'ended' : 'lost') : s.fps}</span>`
        + `<span class="wide">${ageWords(s.ageMs)}</span><span class="wide" title="packets dropped as out of sequence">${s.outOfSequence}</span></div>`).join('')
      : '';
    const ex = l.exceeded ? `<div class="err">Too many sources: ${esc(l.exceeded.name)} is being ignored (Art-Net merges two, sACN eight).</div>` : '';
    return `<div class="inline-uni"><div class="head">
      <b>Universe ${l.universe + 1}</b><span class="muted mono">Art-Net ${l.artnet} · sACN ${l.sacn}</span>
      <label class="muted" title="Between two or more sources at the same priority">sources
        <select data-in-merge="${l.universe}"><option value="htp"${l.merge === 'htp' ? ' selected' : ''}>HTP</option><option value="ltp"${l.merge === 'ltp' ? ' selected' : ''}>LTP</option></select></label>
      <label class="muted" title="What the console does to the desk's own playback on this universe">with the desk
        <select data-in-desk="${l.universe}"><option value="follow"${l.desk === 'follow' ? ' selected' : ''}>follow the console</option><option value="htp"${l.desk === 'htp' ? ' selected' : ''}>HTP with the desk</option></select></label>
      <span class="state ${l.state}">${stateText}</span>
      <button class="sq small" data-in-drop="${l.universe}" title="Stop listening to this universe">✕</button>
    </div>${src}${ex}</div>`;
  }).join('') : '<div class="muted">No universe yet — type the desk universe the console sends and press Listen.</div>';
  $('#inUnlistened').textContent = (IN.unlistened || []).length
    ? 'Also arriving, not listened to: ' + IN.unlistened.map((u) => `Universe ${u.universe + 1} from ${u.name || u.from} (${u.protocol === 'sacn' ? 'sACN' : 'Art-Net'})`).join(', ')
    : '';
  const problems = [...(IN.problems || [])];
  for (const w of IN.listening || []) if (w.error) problems.push(`${w.protocol} ${w.address}:${w.port} — ${w.error}`);
  $('#inProblems').textContent = problems.join(' · ');
  const art = (IN.listening || []).filter((w) => w.protocol === 'artnet');
  const sac = (IN.listening || []).find((w) => w.protocol === 'sacn');
  const st = IN.stats || {};
  $('#inWire').innerHTML = !c.enabled ? 'Not listening. Nothing is bound until Input is ON.'
    : [
      art.length ? 'Art-Net: ' + art.map((w) => `${esc(w.address)}:${w.port}${w.ok ? '' : ' (not bound)'}`).join(', ') : c.artnet ? 'Art-Net: no interface ticked' : '',
      sac ? `sACN: *:${sac.port}${sac.ok ? '' : ' (not bound)'}, groups ${sac.groups.length ? esc(sac.groups.join(', ')) : 'none'}${sac.groupErrors && sac.groupErrors.length ? ' — could not join ' + esc(sac.groupErrors.join(', ')) : ''}` : '',
      `packets ${st.accepted || 0} taken · ${st.outOfSequence || 0} out of sequence · ${st.refused || 0} malformed · ${IN.foreign || 0} from outside the chosen networks · ${st.self || 0} our own`,
      IN.polls && IN.polls.last ? `ArtPoll from ${esc(IN.polls.last.ip)} ${ageWords(IN.polls.last.ageMs)} — ${IN.polls.repliesSent} replies sent` : (c.artnet ? 'No ArtPoll heard yet' : ''),
    ].filter(Boolean).join('<br>');
}

$('#inEnable').addEventListener('click', () => {
  if (!IN) return;
  const on = !IN.config.enabled;
  // Switching on with nothing chosen would listen on nothing: take loopback, which can
  // hear a console on this same machine and nothing else, as the safe first answer.
  const patch = { enabled: on };
  if (on && !IN.config.interfaces.length) patch.interfaces = IN.interfaces.filter((i) => i.internal).map((i) => i.address);
  postInput(patch);
});
$('#inArtnet').addEventListener('change', (e) => postInput({ artnet: e.target.checked }));
$('#inSacn').addEventListener('change', (e) => postInput({ sacn: e.target.checked }));
$('#inLoss').addEventListener('change', (e) => postInput({ loss: e.target.value }));
$('#inName').addEventListener('change', (e) => postInput({ name: e.target.value }));
$('#inRelease').addEventListener('click', async () => { await post('api/input/release', {}); pullInput(); });
$('#inIfaces').addEventListener('change', (e) => {
  const box = e.target.closest('[data-in-iface]');
  if (!box || !IN) return;
  const set = new Set(IN.config.interfaces);
  if (box.checked) set.add(box.dataset.inIface); else set.delete(box.dataset.inIface);
  postInput({ interfaces: [...set] });
});
function inLinesWith(fn) { return IN.config.universes.map((l) => ({ ...l })).map(fn).filter(Boolean); }
$('#inAdd').addEventListener('click', () => {
  if (!IN) return;
  const n = Math.round(+$('#inAddUni').value);
  if (!(n >= 1 && n <= 32768)) { say('a universe is 1 … 32768', true); return; }
  if (IN.config.universes.some((l) => l.universe === n - 1)) { say(`already listening to Universe ${n}`); return; }
  postInput({ universes: [...IN.config.universes, { universe: n - 1, merge: 'htp', desk: 'follow' }] });
  $('#inAddUni').value = '';
});
$('#inLines').addEventListener('change', (e) => {
  const m = e.target.closest('[data-in-merge]');
  const d = e.target.closest('[data-in-desk]');
  if (!IN || (!m && !d)) return;
  const u = +(m || d).dataset[m ? 'inMerge' : 'inDesk'];
  postInput({ universes: inLinesWith((l) => (l.universe === u ? { ...l, [m ? 'merge' : 'desk']: e.target.value } : l)) });
});
$('#inLines').addEventListener('click', (e) => {
  const x = e.target.closest('[data-in-drop]');
  if (!x || !IN) return;
  const u = +x.dataset.inDrop;
  postInput({ universes: inLinesWith((l) => (l.universe === u ? null : l)) });
});
$('#inPill').addEventListener('click', () => {
  location.hash = 'setup'; showPage('setup');
  $('#inDetails').open = true; pullInput();
});
$('#inDetails').addEventListener('toggle', () => { if ($('#inDetails').open) pullInput(); });

/* =============== THIS NODE: a hardware node's own settings (caps.node) =============== */
// Shown only when the state says caps.node: true. Every control calls the node's own console
// route as its README documents it: POST with X-Vizzz-Console: 1, numbers in the query, a
// form body for wifi/set and node/set. Facts come from GET status on the same one-second
// tick as the Input panel (Setup only, tab visible); there is no timer of its own.
// api-contract.json `node_routes` lists every path here; lint:api-contract holds it.
const ND = { st: null, manifest: null, peers: null, nets: null, scanPending: false, tick: 0, manifestAsked: false };
async function nodeGet(path) {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(path + ' answered ' + r.status);
  return r.json();
}
async function nodePost(path, args, form) {
  touchedAt = Date.now();
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(args || {})) if (v !== undefined && v !== null) q.set(k, String(v));
  const init = { method: 'POST', headers: { 'X-Vizzz-Console': '1' } };
  let url = path;
  if (form) { init.headers['content-type'] = 'application/x-www-form-urlencoded'; init.body = q.toString(); }
  else if ([...q.keys()].length) url += '?' + q.toString();
  try {
    const r = await fetch(url, init);
    if (r.ok) return { ok: true };
    const text = await r.text();
    let why = text;
    try { const j = JSON.parse(text); why = j.error + (j.arg ? ' (' + j.arg + (j.min != null ? ' ' + j.min + '-' + j.max : '') + ')' : ''); } catch (e) { /* plain text */ }
    return { error: why || 'answered ' + r.status };
  } catch (e) { return { error: String(e) }; }
}
// Every press says what happened; a refusal says the node's own reason.
async function nodeDo(path, what, args, form) {
  const r = await nodePost(path, args, form);
  if (r.error) say(what + ': ' + r.error, true); else say(what);
  pullNode(true);
  return r;
}
// Anything that restarts the node, erases it, or narrows where light goes asks through the desk's one
// helper (deskAsk, ui/ask.js), the same bar as every other destructive step.
async function nodeAsk(message, okLabel, fire) {
  if (await window.deskAsk.ask(message, okLabel)) fire();
}
$$('#ndDetails .sq').forEach((b) => { b.dataset.label = b.textContent; });

async function pullNode(force) {
  if (!cap('node') || document.hidden || page !== 'setup') return;
  const open = $('#ndDetails').open;
  try { ND.st = await nodeGet('status'); } catch (e) { ND.st = null; }
  if (open && (force || ND.tick % 5 === 0)) { try { ND.peers = await nodeGet('peers'); } catch (e) { /* the table keeps its last answer */ } }
  if (open && !ND.manifestAsked) { ND.manifestAsked = true; try { ND.manifest = await nodeGet('node/manifest'); } catch (e) { ND.manifestAsked = false; } }
  if (ND.scanPending) pullScan();
  ND.tick++;
  paintNode();
}
async function pullScan() {
  try {
    const j = await nodeGet('wifi/scan');
    ND.scanPending = !!j.scanning;
    ND.nets = j.networks || [];
    $('#ndScanNote').textContent = ND.scanPending ? 'scanning…' : ND.nets.length + ' found';
  } catch (e) { ND.scanPending = false; $('#ndScanNote').textContent = 'scan failed: ' + e.message; }
  paintNets();
}
function paintNets() {
  const nets = ND.nets || [];
  $('#ndNets').innerHTML = nets.map((n) => `<button class="ndrow" data-nd-ssid="${esc(n.ssid)}"><span class="grow">${esc(n.ssid)}</span><span class="muted">${n.enc ? 'password' : 'open'}</span><span class="muted">${n.rssi} dBm</span></button>`).join('');
}
const nd = (v, unit) => (v === null || v === undefined ? 'not reported' : v + (unit || ''));
function setIfIdle(el, v) { if (document.activeElement !== el && v !== null && v !== undefined) el.value = v; }
function paintNode() {
  const D = window.deskCaps;
  const f = ND.st ? D.nodeFacts(ND.st, ND.manifest) : null;
  $('#ndSummary').textContent = f ? D.nodeSummary(f) : 'not reached: no answer from status';
  $('#ndLamp').className = 'inlamp' + (!f ? ' error' : f.live.artnet || f.live.sacn || f.live.usb ? ' live' : '');
  if (!f) return;
  $('#ndAddr').innerHTML = [
    `access point <b>${esc(f.apIp || 'off')}</b>${f.apName ? ' · ' + esc(f.apName) : ''}${f.apClients !== null ? ' · ' + f.apClients + ' connected' : ''}`,
    f.staOn ? `Wi-Fi <b>${esc(f.staIp || '')}</b> on ${esc(f.staSsid || '?')}${f.staRssi !== null ? ' · ' + f.staRssi + ' dBm' : ''}`
      : `Wi-Fi ${esc(f.wl)}${f.staSsid ? ' (' + esc(f.staSsid) + ')' : ''}`,
  ].join('<br>');
  setIfIdle($('#ndNetMode'), f.netMode);
  setIfIdle($('#ndMode'), f.sourceMode);
  if (f.fallback !== null) $('#ndFallback').checked = f.fallback;
  const lamp = (name, on) => `<span><i class="inlamp${on ? ' live' : ''}"></i>${name} ${on === null ? 'not reported' : on ? 'live' : 'quiet'}</span>`;
  $('#ndLive').innerHTML = lamp('Art-Net', f.live.artnet) + lamp('sACN', f.live.sacn) + lamp('USB', f.live.usb);
  setIfIdle($('#ndArtNet'), f.art.net); setIfIdle($('#ndArtSub'), f.art.subnet); setIfIdle($('#ndArtUni'), f.art.uni);
  $('#ndArtNote').textContent = f.art.uni15 === null ? '' : `port-address ${f.art.uni15} · sACN universe ${f.art.uni15 + 1} · Art-Net out ${f.artOut ? 'on' : 'off'} → ${f.artOutTarget || 'broadcast'}`;
  const peers = (ND.peers && ND.peers.peers) || [];
  const sel = $('#ndPeerTarget');
  const want = f.artOutTarget && f.artOutTarget !== 'broadcast' ? f.artOutTarget : '';
  const sig = JSON.stringify([peers.map((p) => p.ip + p.name), want]);
  if (sel.dataset.sig !== sig && document.activeElement !== sel) {
    sel.dataset.sig = sig;
    const ips = new Set(peers.map((p) => p.ip));
    sel.innerHTML = '<option value="">every node (broadcast)</option>'
      + peers.map((p) => `<option value="${esc(p.ip)}">only ${esc(p.name || p.ip)} · ${esc(p.ip)}</option>`).join('')
      + (want && !ips.has(want) ? `<option value="${esc(want)}">only ${esc(want)}</option>` : '');
    sel.value = want;
  }
  const burn = $('#ndBurn');
  burn.dataset.label = f.burnSafe ? 'Burn-safe is ON' : 'Burn-safe is OFF';
  burn.textContent = burn.dataset.label;
  burn.classList.toggle('on', !!f.burnSafe);
  $('#ndBurnNums').textContent = `ceiling ${nd(f.ceiling)} of 255 · slew ${nd(f.slew)} per frame`;
  $('#ndPeerCount').textContent = ND.peers ? peers.length + (peers.length === 1 ? ' peer' : ' peers') : (f.peerCount !== null ? f.peerCount + ' peers' : '');
  $('#ndPeers').innerHTML = peers.map((p) => `<div class="ndrow"><span class="grow">${esc(p.name || '?')}</span><span>${esc(p.ip)}</span><span class="muted">univ ${esc(p.uni)}</span><span class="muted">${ageWords(p.age)}</span></div>`).join('');
  setIfIdle($('#ndName'), f.name); setIfIdle($('#ndApSsid'), f.apName);
  const kb = (b) => (b === null ? 'not reported' : Math.round(b / 1024) + ' KB');
  $('#ndHealth').innerHTML = `firmware ${esc(nd(f.fw))}<br>free memory ${kb(f.heapFree)} · largest block ${kb(f.heapMaxBlock)}<br>uptime ${f.uptimeS === null ? 'not reported by this node' : ageWords(f.uptimeS * 1000).replace(' ago', '')}`;
}

$('#ndDetails').addEventListener('toggle', () => { if ($('#ndDetails').open) pullNode(true); });
$('#ndNetModeSet').addEventListener('click', (e) => {
  const m = +$('#ndNetMode').value;
  nodeAsk('Restart the node as ' + window.deskCaps.NET_MODES[m] + '? It drops off the network for a moment.', 'Restart', () => nodeDo('netmode/set', 'Wi-Fi mode set: the node restarts', { m }));
});
$('#ndScan').addEventListener('click', () => { ND.scanPending = true; $('#ndScanNote').textContent = 'scanning…'; pullScan(); });
$('#ndNets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-nd-ssid]');
  if (!b) return;
  $('#ndSsid').value = b.dataset.ndSsid; $('#ndPass').focus();
});
$('#ndJoin').addEventListener('click', async () => {
  const ssid = $('#ndSsid').value;
  const pass = $('#ndPass').value;
  if (!ssid) { say('Join: type or pick a network name', true); return; }
  if (pass && (pass.length < 8 || pass.length > 63)) { say('Join: a Wi-Fi password is 8 to 63 characters, or empty for an open network', true); return; }
  const r = await nodeDo('wifi/set', 'Joining ' + ssid + ': the address shows here when it is joined', { ssid, pass }, true);
  if (!r.error) $('#ndPass').value = '';
});
$('#ndForget').addEventListener('click', (e) => nodeAsk('Forget the saved Wi-Fi network? The node will need it set again.', 'Forget', () => nodeDo('wifi/forget', 'Saved Wi-Fi network forgotten')));
$('#ndMode').addEventListener('change', (e) => nodeDo('mode/set', 'Source: ' + window.deskCaps.SOURCE_MODES[+e.target.value], { m: +e.target.value }));
$('#ndFallback').addEventListener('change', (e) => nodeDo('mode/fallback', 'Fallback to web ' + (e.target.checked ? 'on' : 'off'), { en: e.target.checked ? 1 : 0 }));
$('#ndArtSet').addEventListener('click', () => {
  const v = (id, hi) => { const n = Math.round(+$(id).value); return n >= 0 && n <= hi ? n : null; };
  const net = v('#ndArtNet', 127); const subnet = v('#ndArtSub', 15); const uni = v('#ndArtUni', 15);
  if (net === null || subnet === null || uni === null) { say('Art-Net: net 0-127, subnet 0-15, universe 0-15', true); return; }
  nodeDo('artnet/set', `Art-Net port-address ${net}:${subnet}:${uni}`, { net, subnet, uni });
});
$('#ndPeerSet').addEventListener('click', (e) => {
  const ip = $('#ndPeerTarget').value;
  if (!ip) { nodeDo('artout/peer', 'Art-Net out: every node (broadcast)', { ip: '' }); return; }
  nodeAsk('Send Art-Net only to ' + ip + '? Every other node stops receiving it.', 'Send only there', () => nodeDo('artout/peer', 'Art-Net out: only ' + ip, { ip }));
});
$('#ndBurn').addEventListener('click', () => {
  const f = ND.st ? window.deskCaps.nodeFacts(ND.st) : null;
  const on = !(f && f.burnSafe);
  nodeDo('safety/set', 'Burn-safe ' + (on ? 'on' : 'off'), { burn: on ? 1 : 0 });
});
$('#ndPanic').addEventListener('click', () => nodeDo('panic', 'Panic: master 0, black, FX and cues off, web only'));
$('#ndDiscover').addEventListener('click', async () => {
  await nodePost('announce');
  try { ND.peers = await nodeGet('peers'); } catch (e) { say('Discover: ' + e.message, true); }
  paintNode();
});
$('#ndNameSet').addEventListener('click', () => {
  const name = $('#ndName').value.trim();
  const apSsid = $('#ndApSsid').value.trim();
  const apPass = $('#ndApPass').value;
  if (!name || !apSsid) { say('Name and access point need a name each', true); return; }
  if (apPass && (apPass.length < 8 || apPass.length > 63)) { say('An access point password is 8 to 63 characters', true); return; }
  const args = { name, ap_ssid: apSsid };
  if (apPass) args.ap_pass = apPass;
  nodeDo('node/set', 'Saved: ' + name, args, true).then((r) => { if (!r.error) $('#ndApPass').value = ''; });
});
$('#ndReboot').addEventListener('click', () => nodeAsk('Restart the node now? This page reconnects when it is back.', 'Restart', () => nodeDo('reboot', 'Restarting: this page reconnects when the node is back')));
$('#ndFactory').addEventListener('click', () => nodeAsk('Erase every setting on this node and restart it? This cannot be undone.', 'Erase everything', () => nodeDo('factory-reset', 'Factory reset: every setting erased, the node restarts')));

setInterval(() => { pullInput(); pullNode(); }, 1000);

showPage(location.hash.slice(1));
// The slow poll reschedules itself after each answer instead of firing on a fixed
// interval: on a slow wifi the interval stacked requests behind each other, and the
// backlog tripped the "server offline" banner while the desk was fine. A hidden tab
// does not poll at all — it was pulling the whole library every 1.5s for nobody.
(function loopState() {
  const next = () => setTimeout(loopState, 1500);
  if (document.hidden) { next(); return; }
  Promise.resolve(pullState()).then(next, next);
})();
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullState(); });
dmxFeed.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) dmxFeed.pause(); else dmxFeed.resume(); });

/* =============== the cue list the desk plays (cuerun.js) =============== */
// Any page may drive it; the desk alone keeps the time. This strip is one more driver:
// GO, back, stop and the loop switch go to the same routes the cards page uses.
// No desk scenes (a show of looks and cues): the Scenes and Chase panes are empty with three
// primary buttons, so they give way to one muted line. A bare desk with nothing at all keeps
// them: that is where the first scene is saved. (MOXIR UI audit, 2026-10-01)
function paintControlScenes() {
  if (!S || !Array.isArray(S.scenes)) return;
  const none = !S.scenes.length && (looksOf().length > 0 || !!(CUES && CUES.n));
  $('#ctlScenes').hidden = none;
  $('#ctlChase').hidden = none;
  // The scene detail beside them stays: the top row is a fixed grid with its splitters as
  // items, and hiding one pane shifted every later pane into the wrong column (Layers and
  // Master drew blank — seen 2026-10-01).
  $('#ctlNoScenes').hidden = !none;
}
function paintCues() {
  midiPaintLights();
  paintControlScenes();
  paintTouchCues();
  const strip = $('#cueStrip');
  strip.hidden = !CUES || !CUES.n;
  if (strip.hidden) return;
  // The same NOW the Touch bar reads (touchHeadline, from the desk's state.now): this strip
  // said "nothing fired" beside a look lit by hand. The clock only while the list runs.
  const clock = CUES.running ? ' · ' + (CUES.nextInMs != null ? 'next in ' + Math.ceil(CUES.nextInMs / 1000) + ' s' : 'waits for GO') : '';
  const missing = CUES.missing && CUES.missing.length ? ' · ' + CUES.missing.length + ' not on the desk' : '';
  $('#cueWhere').textContent = touchHeadline() + clock + missing;
  // A switch, not an action: styled as the Touch bar's Loop (.toggle), never GO's fill.
  $('#cueLoop').setAttribute('aria-pressed', CUES.loop ? 'true' : 'false');
  $('#cueLoop').classList.toggle('on', !!CUES.loop);
  $('#cueLoop').title = 'Loop ' + (CUES.loop ? 'on' : 'off') + ' — after the last cue, cue 1 again';
  $('#cueStop').disabled = !CUES.running;
  $('#cueBack').disabled = CUES.index <= 0;
}
async function pullCues() {
  if (document.hidden) return;
  try { CUES = (await (await fetch('api/cues')).json()).cues; paintCues(); } catch (e) { /* the slow poll reports it */ }
}
async function cueAct(route, body) {
  const r = await post(route, body);
  if (r && r.cues) { CUES = r.cues; paintCues(); }
  return r;
}
$('#cueGo').addEventListener('click', () => cueAct('api/cues/go', {}));
$('#cueBack').addEventListener('click', () => cueAct('api/cues/back', {}));
$('#cueStop').addEventListener('click', () => cueAct('api/cues/stop', {}));
$('#cueLoop').addEventListener('click', () => cueAct('api/cues/loop', { loop: !(CUES && CUES.loop) }));
pullCues();
setInterval(pullCues, 1000);

/* =============== the desk's right-click menu: what each place offers =============== */
// contextmenu.js is the component; this is the list for each place. Every item calls an action
// the desk already has (a route, or the button of the scene popover) — nothing new on the server.

// A scene row / tile: the same actions the scene popover has, one click away. The popover
// itself still opens for the ones that need a key press or a typed value.
function sceneMenu(el, e) {
  const sc = S && S.scenes.find((x) => x.id === el.dataset.id);
  if (!sc) return null;
  const via = (btn) => () => { openBindPop(sc.name, e.clientX, e.clientY, sc.id); if (btn) $(btn).click(); };
  const key = hotkeyOf(sc.name);
  const mb = midiBindOf(sc.id);
  const inChase = S.chase.sceneIds.includes(sc.id);
  const items = [
    { label: 'Recall', action: () => { activeScene = sc.id; recallScene(sc.id); } },
    { sep: true },
    { label: 'Bind key…', action: via('#miBind') },
  ];
  if (key) items.push({ label: 'Remove key', hint: hotkeyLabel(key), action: via('#bindRemove') });
  if (cap('midi')) {
    items.push({ label: 'Bind MIDI pad…', action: via('#miMidi') });
    if (mb) items.push({ label: 'Remove MIDI pad', hint: String(mb.num), action: via('#miMidiRemove') });
  }
  items.push(
    { sep: true },
    { label: 'Rename…', action: via('#miRename') },
    { label: 'Fade…', action: via('#miFade') },
    { label: 'Overwrite with current look', action: via('#miRestage') },
    { label: inChase ? 'Remove from chase' : 'Add to chase', action: via('#miChase') },
    { sep: true },
    { label: sceneSel.size > 1 && sceneSel.has(sc.id) ? `Delete ${sceneSel.size} scenes` : 'Delete scene', danger: true, action: via('#miDelete') },
  );
  return items;
}
window.deskMenu.register('.bankrow[data-id]', sceneMenu);
window.deskMenu.register('#touchGrid .tbtn[data-id]', sceneMenu);

// Trim copied from one light, pasted onto others (kept on the page, not on the desk).
let trimClip = null;
const setLimits = (ids, limits) => {
  post('api/fixtures/limits', { ids, limits });
  for (const f of S.fixtures) if (ids.includes(f.id)) Object.assign(f.limits, limits);
};
async function identifyIds(ids) {
  const r = await post('api/fixtures/identify', { ids, seconds: 10 });
  if (r && r.error) return say(r.error, true);
  say(`${ids.length === 1 ? (fxById(ids[0]) || {}).name || 'it' : ids.length + ' lights'} flashing for ten seconds — go and look at the rig`);
}
function selectAll() { S.fixtures.forEach((f) => sel.add(f.id)); paintSelection(); }

function fixtureMenu(f) {
  const ids = [...sel];
  const n = ids.length;
  const sfx = n > 1 ? ` (${n})` : '';
  const first = selectedFixtures()[0];
  const lim = (first && first.limits) || {};
  return [
    { head: true, label: menuTarget() },
    { label: 'Aim this light', action: () => window.deskAimPanel.focus(f.id) },
    { label: 'Identify' + sfx, action: () => identifyIds(ids) },
    { sep: true },
    { label: 'Select line (universe ' + (f.universe + 1) + ')', action: () => { sel.clear(); S.fixtures.filter((x) => x.universe === f.universe).forEach((x) => sel.add(x.id)); paintSelection(); } },
    { label: 'Select all', action: selectAll },
    { label: 'Clear selection', action: () => { sel.clear(); paintSelection(); } },
    { sep: true },
    { label: 'Trim pan/tilt to 0' + sfx, action: guarded('Set pan/tilt trim to 0', 'Trim to 0', () => setLimits(ids, { panTrim: 0, tiltTrim: 0 })) },
    { label: 'Invert pan' + sfx, hint: lim.invertPan ? 'on' : '', action: guarded('Toggle invert pan', 'Invert', () => setLimits(ids, { invertPan: !lim.invertPan })) },
    { label: 'Invert tilt' + sfx, hint: lim.invertTilt ? 'on' : '', action: guarded('Toggle invert tilt', 'Invert', () => setLimits(ids, { invertTilt: !lim.invertTilt })) },
    { label: 'Copy trims', action: () => { trimClip = { panTrim: lim.panTrim | 0, tiltTrim: lim.tiltTrim | 0 }; say(`trims copied: pan ${trimClip.panTrim}, tilt ${trimClip.tiltTrim}`); } },
    { label: 'Paste trims' + sfx, disabled: !trimClip, action: guarded('Paste trims', 'Paste', () => { setLimits(ids, { ...trimClip }); say(`trims pasted onto ${n} light${n === 1 ? '' : 's'}`); }) },
  ];
}
// the pointer's own light joins the selection if it was not in it (a right-click on a light of a
// wider selection keeps the selection, so the menu acts on all of them)
// Only a hand-made selection of 2+ (not the whole rig, which is the desk's default) is kept.
function selectForMenu(id) {
  const kept = sel.has(id) && sel.size >= 2 && sel.size < S.fixtures.length;
  if (!kept) { sel.clear(); sel.add(id); paintSelection(); }
}
const menuTarget = () => sel.size === 1 ? ((fxById([...sel][0]) || {}).name || '1 light') : `${sel.size} lights`;
// More than one light: ask first, naming the count (the desk's ask bar, never a blocking box).
const guarded = (what, ok, fn) => () => {
  const n = sel.size;
  if (n < 2) return fn();
  window.deskAsk.ask(`${what} on ${n} lights?`, ok).then((y) => { if (y) fn(); });
};

// Setup stage plan (the minimap): a light, or empty plan.
window.deskMenu.register('.fx-node[data-id]', (el) => {
  const f = S && fxById(el.dataset.id);
  if (!f) return null;
  selectForMenu(f.id);
  return fixtureMenu(f);
});
window.deskMenu.register('.stage-inner', () => S && [
  { label: 'Select all', action: selectAll },
  { label: 'Clear selection', action: () => { sel.clear(); paintSelection(); } },
]);

// Patch grid on Setup: a patched cell. Readdress is the drag in the grid (the guarded route has
// no typed form on the page), so it is not repeated here.
window.deskMenu.register('.gc[data-id]', (el) => {
  const f = S && fxById(el.dataset.id);
  if (!f) return null;
  selectForMenu(f.id);
  const n = sel.size;
  return [
    { head: true, label: menuTarget() },
    { label: 'Identify' + (n > 1 ? ` (${n})` : ''), action: () => identifyIds([...sel]) },
    { label: 'Select', action: () => { sel.clear(); sel.add(f.id); paintSelection(); } },
    { sep: true },
    { label: 'Unpatch' + (n > 1 ? ` (${n})` : '') + '…', danger: true, action: unpatchSelection },
  ];
});

// Setup's Aim panel (aimpanel.js) works on the desk's own state and routes.
window.deskAimPanel.init({ S: () => S, sel: () => sel, fxById, post, say, paintSelection, pullState });
