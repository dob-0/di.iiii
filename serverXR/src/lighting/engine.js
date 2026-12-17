'use strict';
// Fixture library, DMX rendering, fades and chase playback.

const { FX_MODES, fxActive, fxOrder, fxLevel, fxBounds, beatGrid } = require('./fx');
const { lfoApply, isGenericChannels } = require('./lfo');
const { layerValues, kindAllows } = require('./looks');
const { headsFrame, headsPose } = require('./headMotion');
const { motionFrame } = require('./lookMotion');
const { recallHolds } = require('./holds');
const { planStrip, claimedRanges, renderStrip } = require('./pixelstrip');

// Ported from the studio desk (2026-09-24): scenes that run on by themselves, colour
// effects, and stage objects. objcore.js lives in ui/ because the page draws objects with
// the very same geometry the engine lights them with.
const { CueRunner } = require('./cues');
const { colorFxFrame, colorFxVal, sanitizeColorFx } = require('./colorfx');
const { objectsFrame, objectsLevelAt, sanitizeObjects, restartOnce } = require('./ui/objcore');
// Video pixel-mapping (from the studio desk): a light under the picture takes its colour.
const { pixelVal } = require('./pixelmap');
const { liveFrame } = require('./live');

// Roles that step, never fade (snapMask).
const STEP_ROLES = new Set(['color', 'gobo', 'prism', 'rotation', 'frost', 'strobe', 'control', 'aux1', 'aux2']);

// Generic profile library, named the way desks like Daslight name them:
// the letters are the channel order.
// Every profile here is a channel ORDER, not a particular product: pick the one whose
// order matches your fixture's DMX chart. Colour-engine orderings really are this
// standard across manufacturers, which is what makes generics work. Gobo, prism and
// macro orderings are not — they differ per product — so there are deliberately no
// generic spot/beam profiles to patch by mistake. Add yours from its chart instead.
const PROFILES = {
  dimmer:     { cat: '_GENERIC', channels: ['dimmer'] },
  ds:         { cat: '_GENERIC', channels: ['dimmer', 'strobe'] },
  // Dimmer, strobe, strobe speed, then colour — a very common par layout. The speed
  // channel uses the generic `speed` role, which is what the manuals call it and what
  // the attribute editor already labels correctly next to Strobe.
  dsspdrgb:   { cat: '_GENERIC', channels: ['dimmer', 'strobe', 'speed', 'r', 'g', 'b'] },
  drgb:       { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b'] },
  drgbl:      { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'lime'] },
  drgbs:      { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'strobe'] },
  drgbuv:     { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'uv'] },
  drgbw:      { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'w'] },
  drgbwa:     { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'w', 'a'] },
  drgbws:     { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'w', 'strobe'] },
  drgbwuv:    { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'w', 'uv'] },
  drgbawuv:   { cat: '_GENERIC', channels: ['dimmer', 'r', 'g', 'b', 'a', 'w', 'uv'] },
  rgb:        { cat: '_GENERIC', channels: ['r', 'g', 'b'] },
  rgba:       { cat: '_GENERIC', channels: ['r', 'g', 'b', 'a'] },
  rgbaw:      { cat: '_GENERIC', channels: ['r', 'g', 'b', 'a', 'w'] },
  rgbawuv:    { cat: '_GENERIC', channels: ['r', 'g', 'b', 'a', 'w', 'uv'] },
  rgbd:       { cat: '_GENERIC', channels: ['r', 'g', 'b', 'dimmer'] },
  rgbds:      { cat: '_GENERIC', channels: ['r', 'g', 'b', 'dimmer', 'strobe'] },
  rgbl:       { cat: '_GENERIC', channels: ['r', 'g', 'b', 'lime'] },
  rgbs:       { cat: '_GENERIC', channels: ['r', 'g', 'b', 'strobe'] },
  rgbuv:      { cat: '_GENERIC', channels: ['r', 'g', 'b', 'uv'] },
  rgbw:       { cat: '_GENERIC', channels: ['r', 'g', 'b', 'w'] },
  rgbwa:      { cat: '_GENERIC', channels: ['r', 'g', 'b', 'w', 'a'] },
  rgbwd:      { cat: '_GENERIC', channels: ['r', 'g', 'b', 'w', 'dimmer'] },
  rgbws:      { cat: '_GENERIC', channels: ['r', 'g', 'b', 'w', 'strobe'] },
  rgbwuv:     { cat: '_GENERIC', channels: ['r', 'g', 'b', 'w', 'uv'] },
  rgby:       { cat: '_GENERIC', channels: ['r', 'g', 'b', 'y'] },
  wwcw:       { cat: '_GENERIC', channels: ['warm', 'cool'] },
  dwwcw:      { cat: '_GENERIC', channels: ['dimmer', 'warm', 'cool'] },
  dwwcws:     { cat: '_GENERIC', channels: ['dimmer', 'warm', 'cool', 'strobe'] },
  pt:         { cat: '_MOVING',  channels: ['pan', 'tilt'] },
  ptrgb:      { cat: '_MOVING',  channels: ['pan', 'tilt', 'r', 'g', 'b'] },
  ptdrgb:     { cat: '_MOVING',  channels: ['pan', 'tilt', 'dimmer', 'r', 'g', 'b'] },
  ptdrgbw:    { cat: '_MOVING',  channels: ['pan', 'tilt', 'dimmer', 'r', 'g', 'b', 'w'] },
  ptdrgbws:   { cat: '_MOVING',  channels: ['pan', 'tilt', 'dimmer', 'r', 'g', 'b', 'w', 'strobe'] },
  // 16-bit pan/tilt. Each fine channel follows its coarse one — that ordering is standard.
  pptt:       { cat: '_MOVING',  channels: ['pan', 'panFine', 'tilt', 'tiltFine'] },
  ppttdrgb:   { cat: '_MOVING',  channels: ['pan', 'panFine', 'tilt', 'tiltFine', 'dimmer', 'r', 'g', 'b'] },
  ppttdrgbw:  { cat: '_MOVING',  channels: ['pan', 'panFine', 'tilt', 'tiltFine', 'dimmer', 'r', 'g', 'b', 'w'] },
  ppttdrgbws: { cat: '_MOVING',  channels: ['pan', 'panFine', 'tilt', 'tiltFine', 'dimmer', 'r', 'g', 'b', 'w', 'strobe'] },
};
const labelFor = (name, channels) =>
  `${name} (${channels.length} Channel${channels.length === 1 ? '' : 's'})`;

for (const [name, p] of Object.entries(PROFILES)) {
  p.label = labelFor(name, p.channels);
  p.builtin = true;      // cannot be edited or deleted; custom profiles can
}

// ---- custom profiles --------------------------------------------------------
// Fixtures you build yourself, by choosing channels in order. They live in the same
// registry as the built-ins, so render, patching and the attribute editor treat them
// identically — a custom profile is not a second class of thing.
//
// Names are compared case-insensitively against everything already registered: two
// profiles differing only in case would be indistinguishable in the library and one
// would silently shadow the other in the patch.
const PROFILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/;

function validateProfile(name, channels) {
  if (typeof name !== 'string' || !PROFILE_NAME_RE.test(name.trim())) {
    return 'a name of 1–24 characters, letters and numbers to start';
  }
  if (!Array.isArray(channels) || channels.length < 1) return 'at least one channel';
  if (channels.length > 512) return 'no more than 512 channels';
  for (const role of channels) {
    // Roles are keys in every fixture's values and are written into the page's markup;
    // the same alphabet as profile names, no spaces, so neither place can be surprised.
    if (typeof role !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/.test(role)) {
      return 'every channel needs a name of 1–24 letters, numbers, _ or -';
    }
  }
  // A fixture's values are keyed by role, so the same role twice is one value driving two
  // channels: move one and the other moves with it, for no reason anybody could see from
  // the patch. Real charts with two of a thing (two prisms, two focus channels) are
  // exactly where this bites, so it has to be refused rather than accepted and rendered
  // wrong. The spare aux roles exist to give those channels separate identities.
  const seen = new Set();
  for (const role of channels) {
    const key = role.trim().toLowerCase();
    if (seen.has(key)) {
      return `each channel to be a different role — "${role.trim()}" is used twice, and both `
        + 'would move together. Use aux1…aux8 for channels that have no specific role';
    }
    seen.add(key);
  }
  return null;
}

function findProfile(name) {
  const want = String(name).trim().toLowerCase();
  return Object.keys(PROFILES).find((k) => k.toLowerCase() === want) || null;
}

// Returns the registered name, or throws with a message meant to be shown to a person.
function addProfile(name, channels, { cat = '_CUSTOM', replace = false, defaults = null, labels = null } = {}) {
  const problem = validateProfile(name, channels);
  if (problem) throw new Error(`a fixture needs ${problem}`);
  const clean = name.trim();
  const existing = findProfile(clean);
  if (existing && PROFILES[existing].builtin) {
    throw new Error(`"${existing}" is a built-in fixture and cannot be replaced`);
  }
  if (existing && !replace) throw new Error(`"${existing}" already exists`);
  const key = existing || clean;
  // Only defaults for roles the profile actually has, and only real 0-255 values —
  // a default for a channel that is not there would sit in show.json forever doing nothing.
  const defs = {};
  const roles = new Set(channels.map((r) => String(r).trim()));
  for (const [role, v] of Object.entries(defaults || {})) {
    if (roles.has(role) && Number.isFinite(+v)) defs[role] = Math.max(0, Math.min(255, +v | 0));
  }
  // Per-channel display names, so a fixture built from its manual reads like the manual.
  // Without these a laser's chart arrives as aux1..aux12 — the roles carry the right
  // VALUES but tell the operator nothing, and "Aux 5" is not a thing on any chart.
  // Same alphabet rule as everything else that reaches the markup, and only for roles
  // this profile actually has.
  const labs = {};
  for (const [role, text] of Object.entries(labels || {})) {
    if (!roles.has(role) || typeof text !== 'string') continue;
    const t = text.trim().slice(0, 24);
    if (t) labs[role] = t;
  }
  PROFILES[key] = {
    cat, channels: channels.map((r) => String(r).trim()),
    label: labelFor(key, channels), custom: true,
    defaults: Object.keys(defs).length ? defs : undefined,
    labels: Object.keys(labs).length ? labs : undefined,
  };
  return key;
}

function removeProfile(name) {
  const key = findProfile(name);
  if (!key) return false;
  if (PROFILES[key].builtin) return false;
  delete PROFILES[key];
  return true;
}

function customProfiles() {
  return Object.entries(PROFILES)
    .filter(([, p]) => p.custom)
    .map(([name, p]) => ({ name, channels: p.channels, cat: p.cat, defaults: p.defaults, labels: p.labels }));
}

const {
  ROLE_DEFAULTS, LIGHT_ROLES, LEVEL_ROLES, POSITION_ROLES, FINE_ROLES, roleKind, roleKinds, fineRoleIn,
} = require('./roles');
const { testMoveSteps } = require('./testmove');

const DEFAULT_LIMITS = {
  dimMin: 0, dimMax: 255,
  panMin: 0, panMax: 255, tiltMin: 0, tiltMax: 255,
  invertPan: false, invertTilt: false, swapPT: false,
  // Home trim, in DMX steps of the fixture's own pan/tilt channel (-255..255): one head that sits
  // off from its identical neighbours is brought in line without touching any scene. Added after
  // invert and the min/max mapping, then clamped to the limits, never wrapped. Where the channel
  // has a fine partner (roles.js FINE_NAMES) the trim may be a fraction of a step, down to 0.01;
  // the part under a whole step goes to the fine byte. Without one it is whole steps.
  panTrim: 0, tiltTrim: 0,
};

let nextId = 1;
let nextSceneId = 1;
function makeFixture(f = {}) {
  const profile = PROFILES[f.profile] ? f.profile : 'rgb';
  const values = {};
  // A profile may override the generic default for a role it uses. This exists for one
  // real reason: on a lot of moving heads the shutter sits on the `strobe` channel and 0
  // means CLOSED, so a head patched with the generic default comes up dark no matter how
  // far its dimmer is pushed — and a dark fixture with a correct patch looks like a dead
  // fixture. The chart says what the safe resting value is; this is where it goes.
  const own = PROFILES[profile].defaults || {};
  for (const role of PROFILES[profile].channels) {
    values[role] = own[role] != null ? own[role] : ROLE_DEFAULTS[role];
  }
  // The dimmer comes up full so a patched lamp is visibly alive — UNLESS the chart says otherwise: a DMX laser's output
  // rests at 0 (its profile default), and forcing 255 here left a 40 W laser at full on every re-patch (MOXIR 2026-10-17).
  values.dimmer = f.values && f.values.dimmer != null ? f.values.dimmer : (own.dimmer != null ? own.dimmer : 255);
  return {
    id: f.id || `fx${Date.now().toString(36)}${nextId++}`,
    index: f.index || 1,
    name: f.name || profile,
    universe: Number.isInteger(f.universe) ? f.universe : 0,
    address: Math.min(512, Math.max(1, Math.round(+f.address) || 1)),
    profile,
    on: f.on !== false,
    x: f.x != null ? f.x : 0.1,
    y: f.y != null ? f.y : 0.5,
    values: { ...values, ...(f.values || {}) },
    limits: { ...DEFAULT_LIMITS, ...(f.limits || {}) },
    // Set only on a fixture auto-patched from a room ("<project>:<entity>",
    // rigpatch.js); absent on every fixture patched by hand, so a show saved before it
    // existed reads back byte for byte.
    ...(typeof f.rigKey === 'string' && f.rigKey && f.rigKey.length <= 300 ? { rigKey: f.rigKey } : {}),
    // A fixture's own effect, beating the rig-wide one for it alone (see render).
    // A flash lease (api/fx flash:true) is live only: a saved or reloaded show never comes back strobing.
    ...(f.fx && !f.fx.flash && FX_MODES.includes(f.fx.mode) ? { fx: { mode: f.fx.mode } } : {}),
  };
}

function clamp8(v) { return Math.max(0, Math.min(255, Math.round(v))); }
// Where a profile keeps its dimmer's fine byte, under either name it goes by (see the level role in render), or -1.
function dimmerFineIndex(channels) {
  const a = channels.indexOf('dimmerFine');
  return a >= 0 ? a : channels.indexOf('dimmer_fine');
}

// Group faders -> fixtureId -> { lvl 0..1, pan, tilt }. A fixture in two groups gets both: levels multiply, offsets
// add. Null for none, so a desk without group faders renders exactly as before they existed.
function subFrame(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const m = new Map();
  for (const s of list) {
    if (!s || !Array.isArray(s.fixtureIds)) continue;
    const lvl = Number.isFinite(s.level) ? Math.max(0, Math.min(255, s.level)) / 255 : 1;
    const pan = Number.isFinite(s.pan) ? s.pan : 0;
    const tilt = Number.isFinite(s.tilt) ? s.tilt : 0;
    for (const id of s.fixtureIds) {
      const cur = m.get(id) || { lvl: 1, pan: 0, tilt: 0 };
      cur.lvl *= lvl; cur.pan += pan; cur.tilt += tilt;
      m.set(id, cur);
    }
  }
  return m.size ? m : null;
}
function mapRange(v, lo, hi) { return lo + (hi - lo) * (v / 255); }

// ---- audio-reactive config --------------------------------------------------
// The one set of clamps for an audioCfg, shared by POST /api/audiocfg, scene recall and
// editing a saved scene — it lives here (not server.js) because recallScene applies it,
// and there must be exactly one answer to "what is a valid audio setup".
const AUDIO_MODES = ['level', 'bass', 'beat-pump', 'bands'];
function sanitizeAudioCfg(cfg) {
  const c = cfg || {};
  const num = (v, lo, hi, dflt) => {
    const n = +v;
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : dflt;
  };
  return {
    enabled: !!c.enabled,
    mode: AUDIO_MODES.includes(c.mode) ? c.mode : 'level',
    amount: num(c.amount, 0, 255, 255),
    release: num(c.release, 50, 2000, 300),
    // Trust mic-detected beats? Off, 'beat-pump' pumps on a steady metronome from the
    // FX clock instead — for when the desk mic is too far from the PA to hear beats
    // reliably. Defaults ON, so every existing config keeps its behaviour.
    useBeats: c.useBeats == null ? true : !!c.useBeats,
  };
}

class Engine {
  constructor(state) {
    this.state = state;
    this.live = new Map();      // universe -> Float64Array(512), what is on the wire
    this.idle = new Map();      // universe -> ticks spent transmitting zeros with nothing patched
    this.fade = null;
    this.chase = { running: false, index: 0, nextAt: 0 };
    this.cues = new CueRunner(this);   // follow times, ticked beside the chase
    // Audio envelope: attack-instant, release-decay. Lives on the engine, not the state,
    // because it is derived motion — nothing about it belongs in show.json.
    this.audioEnv = { level: 0, low: 0, mid: 0, high: 0, last: 0 };
    // The latest live frame of each pixel strip (id -> { data: r,g,b,w per pixel, at }).
    // Derived motion like the audio envelope: never saved, and stale after the strip's frameTtlMs.
    this.stripFrames = new Map();
    // Who is told when a scene becomes active (onScene). Derived, never saved.
    this.sceneListeners = new Set();
    // Whose hand started the running chase ('page' | 'token' | null, see sceneOrigin in desk.js). Not saved: a chase
    // that comes back from the show file on a restart was started by nobody in this process, so it has none.
    this.chaseOrigin = null;
  }

  // SCENE EVENT (2026-10-31): recallScene below is the ONE place a scene becomes active — a click, a key, a MIDI note,
  // a quantised recall that waited for its beat and every step of the chase all end here — so this is the one place to
  // listen. `fn({ id, name, origin })` runs right after the scene is on; a listener that throws never breaks a recall.
  // `origin` says whose hand the recall came from ('page' = di's own page, 'token' = a request with the local token,
  // null = anyone else, or nobody who said); a listener that lets the scene move something guarded must read it.
  // Returns the function that stops listening.
  onScene(fn) {
    if (typeof fn !== 'function') return () => {};
    this.sceneListeners.add(fn);
    return () => { this.sceneListeners.delete(fn); };
  }

  announceScene(scene, meta) {
    const origin = meta && typeof meta.origin === 'string' && meta.origin ? meta.origin : null;
    for (const fn of [...this.sceneListeners]) {
      try { fn({ id: scene.id, name: scene.name, origin }); } catch (e) { /* a listener never breaks a recall */ }
    }
  }

  setStripFrame(id, data, at = Date.now()) { this.stripFrames.set(id, { data, at }); }
  dropStripFrame(id) { this.stripFrames.delete(id); }

  universes() {
    const set = new Set();
    for (const f of this.state.fixtures) if (Number.isInteger(f.universe)) set.add(f.universe);
    for (const key of Object.keys(this.state.raw)) {
      const u = Number(key.split(':')[0]);
      if (Number.isInteger(u) && u >= 0) set.add(u);
    }
    for (const st of this.state.strips || []) {
      const p = planStrip(st);
      if (p.ok) for (const u of p.plan.universes) set.add(u);
    }
    if (set.size === 0) set.add(0);
    return [...set].sort((a, b) => a - b);
  }

  buffer(map, universe) {
    if (!map.has(universe)) map.set(universe, new Float64Array(512));
    return map.get(universe);
  }

  // Render the declarative state into DMX values (0..255, pre-fade).
  // `now` is a parameter rather than a call to Date.now() in here so an FX frame can be
  // rendered at an exact millisecond in a test.
  render(state = this.state, now = Date.now()) {
    const out = new Map();
    for (const u of this.universes()) this.buffer(out, u);
    const master = state.blackout ? 0 : (state.master ?? 255) / 255;
    // GROUP FADERS (submasters, 2026-11-27, Emily's XONE:K2): fixtureId -> { lvl, pan, tilt }, null when there are
    // none. The level is one more multiplier at exactly the point the master is applied, so the scene, its LFOs
    // and its effects keep running under a pulled fader and come back as written when it goes up. pan/tilt are
    // offsets on the REST position (where head motion also sits), so a fan keeps its shape while the row moves.
    const subs = subFrame(state.submasters);
    // The K2 live layer (live.js): held on the engine, never in the show. Null when the controller is doing nothing.
    const live = liveFrame(this.k2, state, now);
    // FX are one more multiplier on the fixture's level, applied at exactly the point the
    // master is applied — so a fixture with a real dimmer channel gets the effect on that
    // channel and nowhere else, instead of being scaled on its colours as well. Blackout
    // needs no special case: it has already made `master` zero, and zero wins.
    // Profiles the effects are told to leave alone: their fixtures render at a flat 255
    // FX/audio multiplier. The master still applies — exclusion is from the EFFECTS, not
    // from the grand fader.
    const excluded = new Set(Array.isArray(state.fx && state.fx.exclude) ? state.fx.exclude : []);
    // Per-fixture effects (studio desk, 2026-09-18: "when I choose only one, only that one").
    // A fixture may carry its own `fx: {mode}`, which beats the rig-wide mode for it alone;
    // {mode:'none'} holds it still while the rest run. Fixtures running the same mode are
    // one group with its own lane order and its own stage bounds, so a chase given to three
    // pars travels across those three instead of skipping lanes that belong to others.
    // Tempo, depth and Follow stay rig-wide. With no fixture carrying its own mode this is
    // exactly one group of every fixture — the rig-wide effect as it always was.
    const globalOn = fxActive(state.fx);
    // A FLASH effect (api/fx {flash:true}: the controller's software strobe hit) is a lease: `until` is its server-side expiry,
    // renewed by the page's heartbeat. Past it the fixture is simply back on the rig (PR #1397 round 4, R3-I2): a closed tab,
    // a reload or a pulled cable cannot leave a lamp strobing.
    const flashOn = (f) => !!(f.fx && f.fx.flash && f.fx.mode === 'strobe' && Number(f.fx.until) > Date.now());
    const ownFx = (f) => (f.fx && FX_MODES.includes(f.fx.mode) && (!f.fx.flash || flashOn(f)) ? f.fx.mode : null);
    const anyOwn = state.fixtures.some(ownFx);
    const effMode = (f) => ownFx(f) || (globalOn ? state.fx.mode : 'none');
    const fxGroups = new Map();
    if (globalOn || anyOwn) {
      const lists = new Map();
      for (const f of state.fixtures) {
        const m = effMode(f);
        if (m === 'none') continue;
        // An excluded profile sits out the rig-wide effect, but one given its own effect
        // was chosen by hand and runs it.
        if (anyOwn && !ownFx(f) && excluded.has(f.profile)) continue;
        if (!lists.has(m)) lists.set(m, []);
        lists.get(m).push(f);
      }
      for (const [m, list] of lists) {
        fxGroups.set(m, {
          fx: { ...state.fx, mode: m, enabled: true, strobeLimit: !!(state.output && state.output.strobeLimit) },
          order: fxOrder(list), n: list.length,
          // Spatial sweeps run across the fixtures the effect actually moves, not the -1..2
          // stage world: a compact rig otherwise lands in one chase lane and flashes in
          // unison. fxBounds also finds the rig's columns/rows so Follow steps evenly.
          bounds: fxBounds(list.filter((f) => ownFx(f) || !excluded.has(f.profile))),
        });
      }
    }
    // LFO modulation is computed against the scene values and read through `val` below —
    // fixture.values itself is never written, so the saved look survives every oscillation.
    const lfoMap = lfoApply(state.lfos, state.fixtures, state.fx && state.fx.bpm, now,
      (f) => (PROFILES[f.profile] || PROFILES.rgb).channels);
    // The layer stack, composited into fixtureId -> { role: value }. Null when no layer
    // is running, and then every line below reads exactly as it did before layers
    // existed: the fixtures' own values are the look. A desk with an empty stack cannot
    // tell this file is here, which is the property that let it land on a live rig.
    // The tempo the operator tapped drives the stack too, not only the FX engine —
    // one clock, so Tap retimes every running look at the same moment.
    const stack = layerValues(state, state.fixtures, now, state.fx && state.fx.bpm, state.fx && state.fx.epoch);
    // HEAD MOTION (headMotion.js): the live layers' looks that move their heads. Offsets sit on the REST pan/tilt read
    // below through `val`, so a layer, an LFO or the stored value is still where the head rests. Null when nobody moves.
    const heads = headsFrame(state, now, kindAllows);
    // LOOK MOTION (lookMotion.js): the live layers' looks that move their LEVELS (a breathe, a chase, a strobe...). One
    // multiplier per fixture, 0..255, applied below where the master and the global FX are. Null when no look moves.
    const motion = motionFrame(state, now, kindAllows);
    const audioOn = this.audioActive(state, now);
    if (audioOn) this.audioTick(state, now);
    // Stage objects: one pose per object per frame, then a mask per light; colour effects:
    // who they run on and their order along Follow. Each is null when off, and then
    // nothing below changes at all.
    const objFrame = objectsFrame(state.objects, state.fx && state.fx.bpm, now);
    const cfxFrame = colorFxFrame(state, now, excluded, ownFx, (f) => PROFILES[f.profile] || PROFILES.rgb);
    // IDENTIFY — "which lamp in this room is fixture 7?". It beats the stack, the LFOs
    // and the FX, because the entire point is that it is unmistakable across a dark
    // room; it still rides the master and blackout, so the panic key still reaches it.
    // Nothing is written to the fixture: the flash is computed here and forgotten, so
    // whatever look was running is exactly where it was when the timer runs out.
    const ident = (fixtureId) => {
      const until = state.identify ? state.identify[fixtureId] : null;
      if (!until || until < now) return null;
      return Math.floor(now / 250) % 2 === 0 ? 1 : 0;   // two flashes a second
    };
    // Channels belonging to all-generic-channel fixtures (lasers): a raw hold on one of
    // these must NOT be master-scaled below — 64 scaled to 32 switches the laser's mode.
    let genericCells = null;

    for (const f of state.fixtures) {
      const profile = PROFILES[f.profile] || PROFILES.rgb;
      const lim = f.limits || DEFAULT_LIMITS;
      const buf = this.buffer(out, f.universe);
      const hasDimmerCh = profile.channels.includes('dimmer');
      const generic = isGenericChannels(profile.channels);
      // No FX and no audio ever scale an excluded profile, and never a generic-only one:
      // a laser's channels are mode switches, and scaling a mode switch changes the mode.
      const noScale = generic || excluded.has(f.profile);
      const fxGroup = fxGroups.size ? fxGroups.get(effMode(f)) : null;
      const noFx = generic || (excluded.has(f.profile) && !ownFx(f));
      const lv = lfoMap ? lfoMap.get(f.id) : null;
      const sv = stack ? stack.get(f.id) : null;
      // The K2 live layer for this light (live.js), or null. `mk` is how much of the scene's movement is let through:
      // 1 = as saved, 0 = standing still at the scene's own values.
      const L = live ? live.get(f.id) : null;
      const mk = L ? L.motion : 1;
      // What this fixture is being told, in order of who has the last word: the layer
      // stack, then an LFO, then the fixture's own stored value. The stack sits on top
      // because a layer IS the thing an operator raised a fader on.
      const flashing = flashOn(f);
      const baseVal = (role) => {
        // A flash is a hit of light, not a multiplier of what is there: a dark look has nothing to flash, so the hit
        // drives the lamp's dimmer and light channels to full for the on-phase of the strobe below (R3-I3).
        if (flashing && (role === 'dimmer' || roleKind(role) === 'emitter')) return 255;
        if (sv && sv[role] != null) return sv[role];
        if (lv && lv[role] != null) {
          if (mk >= 1) return lv[role];
          const rest = f.values[role] ?? ROLE_DEFAULTS[role] ?? 0;
          return rest + (lv[role] - rest) * mk;
        }
        return f.values[role];
      };
      // A light under the video takes its pixel colour, blended over the look by the video's
      // mix (pixelmap.js), BEFORE master/blackout/limits/FX below — so those still reach it.
      // Then a colour effect recolours whatever the stack, the LFOs, the stored look or the
      // video left there. Order: look → video → colour FX → brightness FX / objects / audio →
      // master, blackout.
      const sceneVal = colorFxVal(cfxFrame, f, pixelVal(state, f, profile, excluded, now, baseVal));
      // The K2 has the last word on the channels it names (a colour, a zoom, a flash), above colour FX and video,
      // and the ring LEDs can take the beam's own colour. Every other channel is the scene's.
      const val = !L ? sceneVal : function liveVal(role) {
        if (L.values && L.values[role] != null) return L.values[role];
        if (L.ringColour) { const m = /^ring([RGB])\d$/.exec(role); if (m) return liveVal(m[1].toLowerCase()); }
        return sceneVal(role);
      };
      const headPT = heads && heads.has(f.id) ? headsPose(heads.get(f.id), profile.channels, val) : null;
      // A test move (testmove.js): a short swing of one desk-side axis, live only, like the flash.
      // Fine bytes of 16-bit pan/tilt are written after the channel loop, over the pass-through.
      let fineWrites = null;
      const flash = ident(f.id);
      const level = flash != null ? flash * 255 : (f.on === false ? 0 : (val('dimmer') ?? 255));
      const dim = mapRange(level, lim.dimMin, lim.dimMax) / 255;
      const sub = subs ? subs.get(f.id) : null;
      let lvl = sub ? master * sub.lvl : master;
      // Every moving multiplier below is let through by `mk` (K2 motion depth): 1 - mk * (1 - m).
      const soften = (m) => (mk >= 1 ? m : 1 - mk * (1 - m));
      if (L && L.solo) {
        // The K2 owns this light (a held flash, the strobe): the master and blackout still reach it; the group fader,
        // the effects and the scene's motion do not.
        lvl = master * L.gate;
      } else {
      // The look's own motion first (lookMotion.js), then the desk's global FX on top, as before; a generic-channel or an
      // excluded profile sits out both. Two STROBES never stack on one lamp: a look that strobes is the one flashing
      // source for its lamps and the global strobe sits out for them, so no lamp flashes faster than fx.js's cap.
      const lm = motion && !noScale ? motion.get(f.id) : null;
      if (lm) lvl *= soften(lm.level / 255);
      if (fxGroup && !noFx && !(lm && lm.strobe && fxGroup.fx.mode === 'strobe')) {
        lvl *= soften(fxLevel(flashing ? { ...fxGroup.fx, depth: 255 } : fxGroup.fx, f, fxGroup.order.get(f.id) ?? 0, fxGroup.n, now, fxGroup.bounds) / 255);
      }
      if (audioOn && !noScale) lvl *= soften(this.audioMult(state, f, profile, now) / 255);
      // Objects mask the look like an effect does, with the same exemptions, plus a light
      // held still with its own effect 'none'. Identify beats them, as it beats everything.
      if (objFrame && !noScale && ownFx(f) !== 'none' && flash == null) lvl *= soften(objectsLevelAt(objFrame, +f.x || 0, +f.y || 0) / 255);
      if (L) lvl *= L.gate;
      }

      profile.channels.forEach((role, i) => {
        const ch = f.address - 1 + i;
        if (ch < 0 || ch > 511) return;
        if (generic) {
          if (!genericCells) genericCells = new Set();
          genericCells.add(f.universe + ':' + (ch + 1));
        }
        let v;
        const kind = roleKind(role);
        if (kind === 'level') {
          v = dim * 255 * lvl;
          // A 16-bit dimmer: its fine byte is part of the SAME level, so coarse + fine/256 is scaled as ONE number by the
          // master, blackout, group faders, effects and the K2 gate. Profiles name that byte two ways — `dimmerFine` (the
          // role list) and `dimmer_fine` (older patches) — real shows use each; both are
          // handled here; passed through, a blackout left coarse 0 + fine N, a faint glow (owner N7671: 119 channels lit).
          // Written after the loop (fineWrites), over whatever the fine channel's own pass writes.
          const dfi = role === 'dimmer' ? dimmerFineIndex(profile.channels) : -1;
          if (dfi >= 0 && f.address - 1 + dfi <= 511) {
            // A dark coarse (a look at dimmer 0, a lamp switched off) keeps its fine byte dark too, as #1422 had it:
            // a stored fine byte under a 0 dimmer is a glow, not a level (review r1 MUST 1).
            const fineIn = flash != null || level < 0.5 ? 0 : clamp8(+(val(profile.channels[dfi]) ?? 0) || 0);
            const exact = Math.max(0, Math.min(255 + 255 / 256, (dim * 255 + (fineIn / 256) * (lim.dimMax - lim.dimMin) / 255) * lvl));
            v = Math.floor(exact);
            (fineWrites || (fineWrites = [])).push([f.address - 1 + dfi, Math.min(255, Math.floor((exact - v) * 256))]);
          }
        } else if (kind === 'position') {
          // The old engine's value FIRST, exactly (pre-fine-trim): Swap -> desk value -> Invert -> the
          // min/max mapping -> a WHOLE trim (truncated toward 0) clamped to the limits. A show that
          // uses only whole trims gets these bytes and nothing else, on any head. Only what the old
          // engine could not carry (a fraction of a trim, a test swing) is added after, below.
          // On a 16-bit head the fine byte travels with its coarse (lead's call 2026-11-27, once #1381 made
          // head-motion looks write fine bytes): Swap takes the source axis's fine value along, and Invert
          // mirrors coarse + fine as ONE position, 255 - (coarse + fine/256), around the same middle as the
          // 8-bit mirror. A fine value of 0 (a look that writes none) gives exactly the old bytes.
          const src = lim.swapPT ? (role === 'pan' ? 'tilt' : 'pan') : role;
          let raw = (headPT && headPT[src] != null) ? headPT[src] : (val(src) ?? 128);
          // A group fader's offset is in the desk's own pan/tilt, before invert, like every value the desk shows.
          const off = sub ? (src === 'pan' ? sub.pan : src === 'tilt' ? sub.tilt : 0) : 0;
          if (off) raw = Math.max(0, Math.min(255, raw + off));
          const inv = role === 'pan' ? lim.invertPan : lim.invertTilt;
          const fineRole = fineRoleIn(profile.channels, role);
          const fineCh = fineRole ? f.address - 1 + profile.channels.indexOf(fineRole) : -1;
          const has16 = fineCh >= 0 && fineCh <= 511;
          const fineSrc = has16 ? fineRoleIn(profile.channels, src) : null;
          let fine = fineSrc ? clamp8(+((headPT && headPT[fineSrc] != null) ? headPT[fineSrc] : (val(fineSrc) ?? ROLE_DEFAULTS[fineSrc] ?? 0)) || 0) : 0;
          if (inv) {
            raw = 255 - raw;
            if (fine) {
              if (raw - fine / 256 <= 0) { raw = 0; fine = 0; } else { raw = Math.max(0, raw - 1); fine = 256 - fine; }
            }
          }
          const lo = role === 'pan' ? lim.panMin : lim.tiltMin, hi = role === 'pan' ? lim.panMax : lim.tiltMax;
          v = mapRange(raw, lo, hi);
          const trimIn = role === 'pan' ? lim.panTrim : lim.tiltTrim;
          const whole = trimIn | 0;
          if (whole) v = Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), v + whole));
          let extra = (+trimIn || 0) - whole;
          const steps = testMoveSteps(state.testMove && state.testMove[f.id], now, src);
          if (steps) extra += steps * (inv ? -1 : 1) * (hi - lo) / 255;
          if (extra && Number.isFinite(extra) && Number.isFinite(+v)) {
            const loN = Math.max(0, Math.min(255, +lo || 0)), hiN = Math.max(0, Math.min(255, +hi || 0));
            if (has16) {
              // 16-bit: the fraction goes to the fine byte, on top of the old coarse and the fine value
              // that travels with it (the pass-through, or the swapped / mirrored one above).
              const base = clamp8(v) * 256 + fine;
              // The ends are the OLD end bytes (end coarse + that fine), so past a range end the
              // fraction can never step back while the trim grows (255/0 stays 255/0, not 255/253 then 255/0).
              const p = Math.max(Math.min(loN, hiN) * 256 + fine, Math.min(Math.max(loN, hiN) * 256 + fine, base + Math.round(extra * 256)));
              v = p >> 8;
              (fineWrites || (fineWrites = [])).push([fineCh, p & 255]);
            } else {
              // 8-bit: whole steps only, so the fraction is rounded by the final clamp8.
              v = Math.max(Math.min(loN, hiN), Math.min(Math.max(loN, hiN), v + extra));
            }
          } else if (has16 && (inv || lim.swapPT)) {
            // No fraction, no swing: the fine channel gets the fine value that travels with this coarse,
            // over its own pass-through (the same byte when the look writes no fine value).
            (fineWrites || (fineWrites = [])).push([fineCh, fine]);
          }
        } else if (kind === 'emitter') {
          // Master and FX ride the dimmer channel when the fixture has one, so neither may
          // be applied to the colour channels as well — that would scale the lamp twice.
          // Identify forces white: a par sitting on deep blue at zero would otherwise
          // flash its dimmer against a colour that emits almost nothing, which is not a
          // lamp you can find. UV and lime stay out of it — they are not white light.
          const held = (role === 'uv' || role === 'lime') ? 0 : 255;
          let base = flash != null ? held * flash : (val(role) ?? ROLE_DEFAULTS[role] ?? 0);
          // K2 "colour -> white": the colour channels move toward full, so the colour washes out to white.
          if (L && L.white > 0 && flash == null && (role === 'r' || role === 'g' || role === 'b' || role === 'w')) base += (255 - base) * L.white;
          v = base * (hasDimmerCh ? 1 : lvl * dim);
        } else if (kind === 'fine' && role.endsWith('Fine') && roleKind(role.slice(0, -4)) === 'level') {
          // The fine byte of a dimmer (the Cameos' dimmerFine) goes dark with its lamp. Passed through, a stored 255
          // left the beams glowing at 255/65535 through blackout, a K2 mute and the dark half of every strobe.
          const base = role.slice(0, -4);
          const coarse = base === 'dimmer' ? dim * 255 * lvl : (flash != null ? 255 : (val(base) ?? 255)) * dim * lvl;
          v = coarse < 0.5 ? 0 : (val(role) ?? 0);
        } else {
          v = (headPT && headPT[role] != null) ? headPT[role] : (val(role) ?? ROLE_DEFAULTS[role] ?? 0);   // control and fine pass through
        }
        buf[ch] = clamp8(v);
      });
      if (fineWrites) for (const [ch, b] of fineWrites) buf[ch] = b;
    }

    // PIXEL STRIPS (pixelstrip.js): each one writes its own universes, scaled by the master and
    // by blackout like a lamp. A strip that cannot be planned writes nothing.
    for (const st of state.strips || []) {
      const p = planStrip(st);
      if (!p.ok) continue;
      renderStrip(st, p.plan, (u) => this.buffer(out, u), { now, frame: this.stripFrames.get(st.id) || null, scale: master });
    }
    // Raw channel overrides sit on top of the fixtures, and ride the master and blackout
    // like everything else. They used to bypass both, so a shutter could be parked through
    // a blackout — but once manual channels became a control surface of their own (the
    // Fader page), a panic button that could not reach them was the greater danger.
    // Patched moving heads still hold pan/tilt through a blackout: that is the position
    // rule above, on the fixture path, and it is untouched by this.
    for (const [key, value] of Object.entries(state.raw)) {
      const [u, ch] = key.split(':').map(Number);
      if (!Number.isInteger(u) || u < 0 || !(ch >= 1 && ch <= 512) || !Number.isFinite(value)) continue;
      const buf = this.buffer(out, u);
      // A raw hold on a channel belonging to an all-generic-channel fixture (a laser)
      // passes through UNSCALED: those values are mode selectors, and master-scaling one
      // would switch the laser's program instead of dimming anything.
      const scale = genericCells && genericCells.has(key) ? 1 : master;
      buf[ch - 1] = clamp8(value * scale);
    }
    return out;
  }

  // ---- audio-reactive -------------------------------------------------------
  // Live only while the meter keeps feeding: stale input (>1.5s) means the multiplier is
  // 255 exactly and the rig belongs to the scene again.
  audioActive(state, now) {
    const cfg = state.audioCfg;
    const a = state.audio;
    return !!(cfg && cfg.enabled && a && (now - (a.lastAt || 0)) < 1500);
  }

  // Attack-instant / release-decay envelopes over the four inputs, advanced once per
  // rendered frame — following the raw waveform directly would flicker the rig.
  audioTick(state, now) {
    const a = state.audio || {};
    const cfg = state.audioCfg || {};
    const env = this.audioEnv;
    const dt = Math.max(0, Math.min(250, now - (env.last || now)));
    env.last = now;
    const rel = Math.max(50, Math.min(2000, +cfg.release || 300));
    for (const k of ['level', 'low', 'mid', 'high']) {
      const input = Math.max(0, Math.min(1, +a[k] || 0));
      env[k] = Math.max(input, Math.max(0, (env[k] || 0) - dt / rel));
    }
  }

  // 0..255 multiplier for one fixture, same contract as fxLevel: 255 means untouched.
  audioMult(state, f, profile, now) {
    const cfg = state.audioCfg || {};
    let amount = +cfg.amount;
    if (!Number.isFinite(amount)) amount = 255;
    amount = Math.max(0, Math.min(255, amount));
    const mix = (env01) => Math.floor(255 - amount + amount * Math.max(0, Math.min(1, env01)));
    switch (cfg.mode) {
      case 'bass':
        return mix(this.audioEnv.low);
      case 'beat-pump': {
        // The techno pump, audio-triggered: full hit on each reported beat, quadratic
        // decay over one beat of the FX clock — the same curve as the 'pump' FX.
        // With useBeats off the mic's beats are not trusted at all: the pump runs as a
        // steady metronome on the FX clock instead, hitting at every beat boundary.
        // Freshness still gates it either way (audioMult is only reached while the mic
        // streams), so a dead mic never leaves a metronome throbbing on its own.
        const bpm = Math.max(20, Math.min(300, ((state.fx && state.fx.bpm) | 0) || 120));
        const beatMs = 60000 / bpm;
        let p;
        if (cfg.useBeats === false) {
          p = (now % beatMs) / beatMs;
        } else {
          const a = state.audio || {};
          p = a.beatAt ? Math.min(1, Math.max(0, (now - a.beatAt) / beatMs)) : 1;
        }
        return mix((1 - p) * (1 - p));
      }
      case 'bands': {
        // Washes only — a static lamp head-on. A wash here is a fixture with light to
        // scale (a dimmer or emitters) and no pan/tilt; moving heads and generic-channel
        // fixtures sit this one out entirely.
        const ch = profile.channels;
        const wash = !ch.includes('pan') && !ch.includes('tilt')
          && ch.some((r) => r === 'dimmer' || roleKind(r) === 'emitter');
        if (!wash) return 255;
        const x = f.x != null ? +f.x : 0.5;
        const band = x < 0.33 ? 'low' : x < 0.66 ? 'mid' : 'high';
        return mix(this.audioEnv[band]);
      }
      case 'level':
      default:
        return mix(this.audioEnv.level);
    }
  }

  snapshotLive() {
    const copy = new Map();
    for (const [u, buf] of this.live) copy.set(u, Float64Array.from(buf));
    return copy;
  }

  startFade(ms) {
    // A fade time that is not a number was the whole rig going dark: t became NaN, the
    // fade never ended, and every channel was written NaN — clamped to 0 — for ever.
    const n = +ms;
    if (!Number.isFinite(n) || n <= 0) { this.fade = null; return; }
    this.fade = { from: this.snapshotLive(), start: Date.now(), ms: Math.min(60000, n), snap: this.snapMask() };
  }

  // Channels that STEP rather than fade (a colour or gobo wheel, a prism, a shutter or function
  // channel): sliding one through a crossfade shows every slot in between — a beam going
  // red → light blue passed through the halves and other colours for the whole fade (MOXIR,
  // 2026-10-17). They take the new value at the start of the fade, as a console's LTP channels do.
  snapMask(state = this.state) {
    const mask = new Map();
    for (const f of (state && state.fixtures) || []) {
      const p = PROFILES[f.profile];
      if (!p || !Array.isArray(p.channels)) continue;
      const u = f.universe | 0;
      if (!mask.has(u)) mask.set(u, new Uint8Array(512));
      p.channels.forEach((role, i) => {
        const ch = (f.address | 0) - 1 + i;
        if (STEP_ROLES.has(role) && ch >= 0 && ch < 512) mask.get(u)[ch] = 1;
      });
    }
    return mask;
  }

  cancelFade() { this.fade = null; }

  tick() {
    // An expired flash lease lets go for good (R3-I2): the saved show never keeps a strobe nobody is holding.
    const nowMs = Date.now();
    for (const f of this.state.fixtures) if (f.fx && f.fx.flash && !(Number(f.fx.until) > nowMs)) delete f.fx;
    this.tickChase();
    this.cues.tick();   // a running follow sequence steps on here (cues.js)
    const target = this.render();
    // A universe that has lost its last fixture has to keep transmitting zeros. Dropping it
    // from the output would leave the node holding its last frame — those lamps stay lit and
    // blackout cannot reach them, because nothing renders for that universe any more.
    for (const u of this.live.keys()) {
      if (target.has(u)) { this.idle.delete(u); continue; }
      // …but not for ever. Once a node has seen two seconds of zeros it is dark and will
      // stay dark; a universe that nothing patches or holds any more is then dropped, so
      // a stray universe number typed once does not cost a 512-channel frame a tick for
      // the rest of the show.
      const n = (this.idle.get(u) || 0) + 1;
      if (n > 80) { this.live.delete(u); this.idle.delete(u); continue; }
      this.idle.set(u, n);
      target.set(u, new Float64Array(512));
    }
    if (this.fade) {
      const t = (Date.now() - this.fade.start) / this.fade.ms;
      if (!(t < 1)) this.fade = null;
      else {
        for (const [u, tgt] of target) {
          const from = this.fade.from.get(u) || new Float64Array(512);
          const cur = this.buffer(this.live, u);
          const snap = this.fade.snap && this.fade.snap.get(u);
          for (let i = 0; i < 512; i++) cur[i] = snap && snap[i] ? tgt[i] : from[i] + (tgt[i] - from[i]) * t;
        }
        return this.toBuffers();
      }
    }
    for (const [u, tgt] of target) this.buffer(this.live, u).set(tgt);
    return this.toBuffers();
  }

  toBuffers() {
    const out = new Map();
    for (const [u, f] of this.live) {
      const b = Buffer.alloc(512);
      for (let i = 0; i < 512; i++) b[i] = clamp8(f[i]);
      out.set(u, b);
    }
    this.applyInput(out);
    return out;
  }

  // DMX INPUT (dmxin.js): a console's universe laid over the desk's own frame, AFTER the
  // desk's fades, master and FX — the console has its own. Per universe, 'follow' means
  // the console's frame replaces the desk's while there is signal, and 'htp' takes the
  // higher of the two slot by slot. With no signal (and loss = release) the input says
  // nothing and the desk's own frame stands: the desk is the fallback. The desk's
  // BLACKOUT still wins over input — while it is on, input is not applied at all, and the
  // desk's blacked-out frame (moving heads holding position) is what goes out.
  // `this.input` is set by desk.js: { universes(): number[], frame(u): {data, desk}|null }.
  applyInput(out) {
    const input = this.input;
    if (!input || this.state.blackout) return;
    for (const u of input.universes()) {
      const fr = input.frame(u);
      if (!fr) continue;
      let b = out.get(u);
      if (!b) { b = Buffer.alloc(512); out.set(u, b); }
      if (fr.desk === 'htp') {
        for (let i = 0; i < 512; i++) if (fr.data[i] > b[i]) b[i] = fr.data[i];
      } else {
        b.set(fr.data);
      }
    }
  }

  // ---- patching -----------------------------------------------------------
  nextIndex() {
    return this.state.fixtures.reduce((m, f) => Math.max(m, f.index || 0), 0) + 1;
  }

  // Lowest address in the universe with room for `width` free channels.
  nextFreeAddress(universe, width) {
    const used = new Uint8Array(513);
    for (const f of this.state.fixtures) {
      if (f.universe !== universe) continue;
      const w = (PROFILES[f.profile] || PROFILES.rgb).channels.length;
      for (let c = f.address; c < f.address + w && c <= 512; c++) used[c] = 1;
    }
    // A pixel strip's channels are taken too: a lamp must never land on a strip.
    for (const st of this.state.strips || []) {
      const p = planStrip(st);
      if (!p.ok) continue;
      for (const r of claimedRanges(p.plan)) {
        if (r.universe !== universe) continue;
        for (let c = r.from; c <= r.to; c++) used[c] = 1;
      }
    }
    for (let a = 1; a + width - 1 <= 512; a++) {
      let free = true;
      for (let c = a; c < a + width; c++) if (used[c]) { free = false; break; }
      if (free) return a;
    }
    return null;
  }

  // ---- scenes -------------------------------------------------------------
  captureScene(name) {
    return {
      // Time alone collided: two saves in one millisecond (a double-tap, a test on a fast
      // loopback) got one id, so delete removed both and recall reached only the first.
      id: `sc${Date.now().toString(36)}${(nextSceneId++).toString(36)}`,
      name: name || `Scene ${this.state.scenes.length + 1}`,
      fadeMs: 1000,
      fixtures: this.state.fixtures.map((f) => ({ id: f.id, on: f.on, values: { ...f.values },
        ...(f.fx && !f.fx.flash ? { fx: { mode: f.fx.mode } } : {}) })),
      raw: { ...this.state.raw },
      // Deep enough copies that editing the live fx/LFOs later can never reach back into
      // a scene that was captured before the edit.
      fx: { ...this.state.fx, exclude: [...((this.state.fx && this.state.fx.exclude) || [])] },
      // LFOs only when one is actually running. A scene saved with every LFO off used to
      // store that list anyway, and recall REPLACES the live list — so pressing any such
      // scene deleted an LFO added later (studio desk, 2026-09-19: a red LFO vanished on
      // every scene press and every chase step). Without the field, recall leaves the
      // running LFOs alone, which is what a look that never had motion should do.
      ...((this.state.lfos || []).some((l) => l && l.enabled)
        ? { lfos: JSON.parse(JSON.stringify(this.state.lfos)) } : {}),
      // The audio-reactive setup is part of the look too. Guarded rather than spread
      // unconditionally: a bare state with no audioCfg must not stamp `{}` on the scene,
      // because recall treats any audioCfg object as "replace the live setup".
      audioCfg: this.state.audioCfg ? { ...this.state.audioCfg } : undefined,
      // Stage objects only when there are some (the LFO rule: a scene saved with none must
      // not wipe objects placed after it); the colour effect is part of the look.
      ...((this.state.objects || []).length ? { objects: JSON.parse(JSON.stringify(this.state.objects)) } : {}),
      ...(this.state.colorFx ? { colorFx: { ...this.state.colorFx } } : {}),
    };
  }

  // `owner` is the hand recalling it (holds.js): the scene's holds replace that hand's own
  // and nobody else's. The chase and the interface recall as "owner".
  // `meta.origin` rides along to the scene event (onScene): whose hand this recall is.
  recallScene(scene, fadeMs, owner, meta) {
    if (!scene) return false;
    this.startFade(fadeMs != null ? fadeMs : scene.fadeMs);
    for (const sf of scene.fixtures) {
      const f = this.state.fixtures.find((x) => x.id === sf.id);
      if (f) {
        f.on = sf.on !== false; Object.assign(f.values, sf.values);
        // Per-fixture effects ride with the look; a scene that knows the fx and gives this
        // fixture none hands it back to the rig-wide effect.
        if (sf.fx && FX_MODES.includes(sf.fx.mode)) f.fx = { mode: sf.fx.mode };
        else if (scene.fx) delete f.fx;
      }
    }
    recallHolds(this.state, scene.raw, owner);
    // A scene that knows its FX brings it along; an old scene without one leaves the
    // running effect alone, so recalling it never yanks a live effect out from under the rig.
    // The TEMPO is the one field a scene never brings: bpm belongs to the operator (Tap /
    // the BPM field) and has to survive every recall, or a beat-matched rig drifts off the
    // music each time a look changes. Scenes carry mode/depth/spatial/exclude/enabled.
    if (scene.fx) {
      if (!this.state.fx) this.state.fx = {};
      const liveBpm = this.state.fx.bpm;
      // Where the beat IS (epoch, set by Tap / Resync / a clock link) is tempo too: every
      // saved scene carries epoch 0, and taking it back would move beat one off the music
      // on every recall (2026-12-17, the studio's one-clock link to the screen engine).
      const liveEpoch = this.state.fx.epoch;
      const liveExclude = Array.isArray(this.state.fx.exclude) ? this.state.fx.exclude.slice() : [];
      Object.assign(this.state.fx, scene.fx);
      if (liveBpm != null) this.state.fx.bpm = liveBpm;
      if (liveEpoch != null) this.state.fx.epoch = liveEpoch;
      // The exclude list protects fixtures (the beams) from every effect. A scene that
      // carries one sets it; a scene saved without one leaves the live list alone rather
      // than silently clearing it — an fx with no list used to recall as "exclude nothing".
      this.state.fx.exclude = Array.isArray(scene.fx.exclude) ? scene.fx.exclude.slice() : liveExclude;
    }
    // Same rule for the LFOs: a scene that captured them replaces the whole list, a scene
    // from before LFOs existed leaves the running ones alone.
    if (Array.isArray(scene.lfos)) this.state.lfos = JSON.parse(JSON.stringify(scene.lfos));
    // And again for the audio setup: replaced whole through the same clamps the live
    // route applies, so a hand-edited show.json cannot recall an invalid config; a scene
    // without one leaves the current setting alone.
    if (scene.audioCfg) this.state.audioCfg = sanitizeAudioCfg(scene.audioCfg);
    // Objects: a scene that carries them replaces the list; one without leaves them running.
    // A run-once object in the scene starts from the top on the recall (objcore.js restartOnce).
    if (Array.isArray(scene.objects)) this.state.objects = restartOnce(sanitizeObjects(scene.objects) || [], Date.now());
    if (scene.colorFx) this.state.colorFx = sanitizeColorFx(this.state.colorFx, scene.colorFx);
    this.state.activeScene = scene.id;
    this.announceScene(scene, meta);
    return true;
  }

  tickChase() {
    const c = this.state.chase;
    if (!c.enabled || c.sceneIds.length === 0) { this.chase.running = false; return; }
    const now = Date.now();
    if (!this.chase.running) { this.chase.running = true; this.chase.index = -1; this.chase.nextAt = now; }
    if (now < this.chase.nextAt) return;
    this.chase.index = (this.chase.index + 1) % c.sceneIds.length;
    const scene = this.state.scenes.find((s) => s.id === c.sceneIds[this.chase.index]);
    // A chase step is a sequence a request started: it carries that request's origin, never one of its own.
    if (scene) this.recallScene(scene, c.fadeMs, undefined, { origin: this.chaseOrigin });
    // On the music, or on a wall clock. `sync: 'beat'` steps every `c.beats` beats of the
    // desk's tempo grid and lands on the grid rather than a hold time after the last step,
    // so a chase cannot drift out of the track over a five-minute record the way a
    // millisecond hold always eventually does. 'clock' is the old behaviour, unchanged.
    if (c.sync === 'beat') {
      const g = beatGrid(this.state.fx, now);
      const every = Math.max(1, c.beats || 1) * g.beatMs;
      const since = now - g.epoch;
      // The next multiple of `every` after now — the boundary, not now plus a duration.
      this.chase.nextAt = g.epoch + (Math.floor(since / every) + 1) * every;
    } else {
      this.chase.nextAt = now + Math.max(50, c.holdMs);
    }
  }
}

module.exports = {
  Engine, PROFILES, makeFixture, DEFAULT_LIMITS,
  ROLE_DEFAULTS, LIGHT_ROLES, roleKind, roleKinds,
  addProfile, removeProfile, customProfiles, validateProfile, findProfile,
  AUDIO_MODES, sanitizeAudioCfg,
};
