'use strict';
// Local Art-Net light controller: HTTP UI on localhost, DMX out over UDP.

// How far a fixture can be dragged from the room. The room itself is 0..1 — what
// looks.js's spatial fan and the old fx.js radar/x/y modes read as "the venue" — but the
// stage is a canvas, not a fixed floor plan: a rig with a truss run or a followspot
// position off to one side needs somewhere past the walls to put it. 1000 is not
// infinite, it is "never hit the edge arranging a real rig" while keeping a fixture's
// position a plain finite number on the wire and in the show file.
const WORLD = 1000;

const zlib = require('zlib');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ArtNet, broadcastPlan, localAddresses } = require('./artnet');
const { decideIdentify } = require('./identify');
const { readTestMove, pressTestMove, stopTestMove, testMoveLive } = require('./testmove');
const { FINE_NAMES, fineRoleIn, roleKind } = require('./roles');
const { Enttec, listPorts, describePort, PORT_NAME, DEFAULT_PORT } = require('./enttec');
const {
  Engine, PROFILES, makeFixture, DEFAULT_LIMITS, roleKinds, ROLE_DEFAULTS,
  addProfile, removeProfile, customProfiles, findProfile,
  AUDIO_MODES, sanitizeAudioCfg,
} = require('./engine');
const { FX_MODES, FX_SPATIAL, DEFAULT_FX, sanitizeFxPatch, fxActive, beatGrid, BEATS_PER_BAR } = require('./fx');
const { sanitizeFollow } = require('./cues');
const { sanitizeColorFx, COLORFX_MODES } = require('./colorfx');
const { defaultLive, applyLivePatch, publicLive, resetLook } = require('./live');
// The group faders a scene picked by hand puts back to full (her ask 11-28): beams and the LED. The bulbs fader stays
// where she left it, and so do the pan/tilt offsets.
const SCENE_FULL_SUBS = ['beams', 'led'];
const { sanitizeObjects, OBJECT_KINDS, MAX_OBJECTS } = require('./ui/objcore');
const { sanitizeMarkers, MAX_MARKERS } = require('./markers');
// Video pixel-mapping (from the studio desk): where the picture sits, and its live colours.
const { sanitizeVideo, attachPixels, pixelStatus, videoRoutes } = require('./pixelmap');
const { sanitizeLfos, LFO_WAVES, isGenericChannels } = require('./lfo');
const { STYLES: FAN_STYLES, fanValues } = require('./fan');
const { rigPatch, rigList } = require('./rigpatch');
const library = require('./library');
const { SACN, cidFor } = require('./sacn');
const { busStatus } = require('./outputStatus');
const { backupShowFile } = require('./showBackup');
const { attachShowfile } = require('./showfile');
const { DmxInput } = require('./dmxin-net');
const { sanitizeInputConfig, artNetFromDesk, sacnFromDesk, cidString, inputLevels } = require('./dmxin');
const {
  sanitizeLook, sanitizeLooks, sanitizeLayer, sanitizeLayers,
  KINDS: LOOK_KINDS, MERGES: LAYER_MERGES, SCOPES: LOOK_SCOPES, SPATIAL: LOOK_SPATIAL, kindAllows, onAirOf,
} = require('./looks');
const { sanitizePadOrder, placeLook, warmBrightness, brightnessOrder, lookBrightness, describePadOrder } = require('./padOrder');
const { createCueRunner, sanitizeCues } = require('./cuerun');
const strips = require('./pixelstrip');
const { createDmxStream } = require('./dmxstream');
const holds = require('./holds');
const { createCamera } = require('./camera');

// The desk as a module. `createDesk` builds one lighting desk — state, engine, the 40 Hz
// output loop, the HTTP routes and the interface files — and hands back `handle`, which
// answers a request for a path relative to wherever the desk is mounted. `standalone.js`
// puts it on a port of its own (the club desk); di.iiii mounts it at /light.
function createDesk(opts = {}) {
  const DATA = opts.dataDir || path.join(__dirname, 'data');
  const PUBLIC = opts.uiDir || path.join(__dirname, 'ui');
  // ONE SHOW LOADED AT A TIME, the way a console loads a show file. Inside di.iiii a
  // space owns its own show (`opts.spaces.dir(id)` says where it lives, beside the
  // space's scene, so it travels in the space's .diiii); this machine's own show stays
  // at <dataDir>/show.json, where it has always been. `show` names the one loaded now.
  // Standing alone (the club desk) there are no spaces, and the desk is exactly the
  // one-file desk it always was.
  const spaces = opts.spaces && typeof opts.spaces.dir === 'function' && typeof opts.spaces.find === 'function'
    ? opts.spaces : null;
  const MACHINE_SHOW = path.join(DATA, 'show.json');
  // Which show was loaded, so a restart comes back to it: a rig left transmitting a
  // space's show must not wake up transmitting a different one.
  const LOADED = path.join(DATA, 'desk.json');
  let show = { space: null, label: null, dir: DATA };
  const showFile = () => path.join(show.dir, 'show.json');
  // The fixture catalogue, cached beside the machine's show so it survives a night with
  // no wifi. It is a cache of the public library, not part of any show.
  const LIBRARY_DIR = path.join(DATA, 'library');
  // Offline renders everything and transmits nothing — tests, and a desk with no rig.
  const offline = !!opts.offline;
  const bindPort = opts.bindPort == null ? null : Number(opts.bindPort);
  const outputEnabledDefault = opts.outputEnabledDefault !== false;
  const lanAllowed = opts.lanAllowed !== false;
  // The host's own account of its bind ({ lan, addresses }), asked per status read.
  // Null when nobody told the desk — the interface then trusts the interface list.
  const listen = typeof opts.listen === 'function' ? opts.listen : null;
  // WHOSE HAND A SCENE RECALL IS (2026-10-31, the scene link). The host may give `sceneOrigin(req)`: it says whether the
  // request is one the lasers would also obey ('page' = di's own page, 'token' = a request with the local token) or null.
  // The answer rides with the scene event (engine.onScene) so a listener that moves something guarded — the laser's live
  // look — can refuse a recall that only the light desk would have accepted. Without it every recall is nobody's (null).
  const sceneOrigin = typeof opts.sceneOrigin === 'function' ? opts.sceneOrigin : null;
  const originOf = (req) => {
    try { const o = sceneOrigin ? sceneOrigin(req) : null; return typeof o === 'string' && o ? o : null; } catch (e) { return null; }
  };
  const log = opts.log || console.log;
  // True when this desk found no show to load. It stays true only until the first write,
  // and it is what stops an empty desk from silently replacing a real one. Set again by
  // every load, because every loaded show is its own file with its own answer.
  let bootedWithNothing = false;

  const DEFAULT_STATE = {
    master: 255,
    blackout: false,
    fixtures: [],
    // Pixel strips (pixelstrip.js): a line of N pixels patched as one lamp over several universes.
    strips: [],
    groups: [],
    raw: {},
    // Who holds each manual channel, keyed like raw (holds.js).
    rawOwners: {},
    scenes: [],
    activeScene: null,
    chase: { enabled: false, sceneIds: [], holdMs: 2000, fadeMs: 800,
      // 'clock' steps every holdMs, as it always did. 'beat' steps on the tempo grid,
      // every `beats` beats — the desk running on the music instead of beside it.
      sync: 'clock', beats: 4 },
    midi: { maps: [] },
    // Which look sits on which APC40 pad: look ids (null = empty slot), or null for desk order (padOrder.js). Never reorders `looks`.
    padOrder: null,
    // Group faders (2026-11-27, the XONE:K2): [{id, name, fixtureIds, level, pan, tilt}], on top of every scene.
    submasters: [],
    // The content model: looks are lists of steps, layers are looks under a finger.
    // Both empty means the desk renders exactly as it did before they existed.
    looks: [],
    layers: [],
    // driver picks which wire the frames leave on: 'artnet' over UDP, or 'enttec' for a
    // DMX USB PRO on a serial port. They are mutually exclusive because the widget owns
    // its port outright and Art-Net gear does not exist on the same cable.
    // `manual` is the devices added by hand as {ip, name}. Discovery cannot be the only way
    // into the device list: plenty of Art-Net gear never answers an ArtPoll, and a show
    // network has no DHCP or internet — the address is known in advance and typed in.
    // The house light controller is a wifi access point: it deals out 192.168.4.x and sits
    // on .1 itself, which is where its Art-Net has to go. It is seeded here rather than
    // waiting to be typed because it is the one address that is always the same — a show
    // with no defaults asks you to remember an IP in the dark. Remove it and it stays gone.
    output: { driver: 'artnet', serialPort: DEFAULT_PORT, mode: 'broadcast', targets: [], enabled: true,
      // false: broadcast skips every network that carries a LaserCube (broadcastPlan, artnet.js).
      // true: every network, as before the laser link was kept clean.
      broadcastAll: false,
      // true: the old strobe cap (3 flashes a second: api/raw strobe channel <= DMX 14, 3 rises a second, fx strobe slice, APC40 knob
      // 1-3 Hz). Off by default since the owner's word N7618 (2026-11-27: no limits).
      strobeLimit: false,
      // sACN's priority, 0..200. Two senders on one universe stop being a coin toss:
      // the higher number wins and the receiver ignores the other, which is the thing
      // Art-Net cannot express at all.
      priority: 100,
      manual: [{ ip: '192.168.4.1', name: 'Light controller' }], port: 6454, refreshHz: 40,
      // MORE THAN ONE DEVICE AT ONCE. `driver` above is the desk's main output and is
      // untouched; each entry here is another device sending alongside it, with its own
      // driver, its own destination and its own list of universes. That is what a rig on
      // two universes actually looks like when the venue has one Art-Net node and you
      // brought a USB widget — or two widgets, one per universe, because a widget is one
      // DMX line and always will be. Empty `universes` means "everything this desk has".
      extra: [],
      // DMX INPUT — a console driving this desk (dmxin.js). Machine-level like the rest of
      // `output`: which network a console is on belongs to this machine, never to a
      // space's show. OFF by default; sanitizeInputConfig says what each field is.
      input: sanitizeInputConfig({}) },
    // The effects engine. The defaults live in fx.js next to the maths that reads them, so
    // there is one answer to "what is depth when nobody has set it" rather than two.
    fx: { ...DEFAULT_FX },
    // Low-frequency oscillators: modulation riding on the scene in the render path. The
    // list is replaced whole by POST /api/lfos and captured/recalled with scenes.
    lfos: [],
    // Audio-reactive configuration persists; the live audio LEVELS do not — they arrive
    // many times a second and are attached to `state` as a non-enumerable property below,
    // which is what keeps them out of every JSON.stringify(state) forever.
    audioCfg: { enabled: false, mode: 'level', amount: 255, release: 300, useBeats: true },
    customProfiles: [],
    // Stage objects (line, radar, ring, spot) that light the fixtures they pass over; stage
    // labels (names on the stage, no DMX); the live colour effect. From the studio desk.
    objects: [],
    markers: [],
    colorFx: sanitizeColorFx(null, null),
    // The video layer's setting (pixelmap.js): off, and placed over the rig the first time a
    // source starts. Its live colours are never part of a show.
    video: sanitizeVideo(null, null),
    // Live sets: named, ordered scene playlists for running a planned show from the Touch
    // page. They reference scenes by id and tolerate dead references — the player shows a
    // missing step rather than silently renumbering the operator's set list mid-show.
    sets: [],
    // Scene containers (called banks in code; Daslight-style, from the studio desk): named,
    // coloured lists of scenes filled by hand. A scene can sit in any number of them, and a
    // container tolerates ids of scenes since deleted (the interface skips them).
    banks: [],
    // Colour palettes and favourites for the attribute editor's Color tab. The named
    // palettes she picks FROM are built into the interface; only what she makes herself
    // lives here, so the show file stays about the show. From the studio desk.
    colors: { favorites: [], palettes: [] },
    // A project's cue list, played by the desk (cuerun.js): the list, where it is, and
    // whether it runs and loops — saved with the show, so a restart carries on.
    cues: sanitizeCues(null),
  };

  function sanitizeSets(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 50).map((s) => ({
      id: typeof s?.id === 'string' && s.id ? s.id.slice(0, 40) : 'set' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: String(s?.name || 'Set').slice(0, 40),
      sceneIds: (Array.isArray(s?.sceneIds) ? s.sceneIds : [])
        .filter((id) => typeof id === 'string' && id).slice(0, 1000),
    }));
  }

  // Every entry has to read as lettering on the near-black ground: #7a1fd6 was 2.7:1 there
  // (layout audit, 2026-09-05) and became #9a5cff, 4.9:1. Existing containers keep whatever
  // they were given — the interface lifts any colour toward white before using it as ink.
  const BANK_COLORS = ['#f5c518', '#f0902f', '#f04ab0', '#a05fd6', '#9a5cff', '#2f9fe0', '#35d2dd', '#2fd93a', '#e0524a'];
  function sanitizeBanks(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 24).map((b, i) => ({
      id: typeof b?.id === 'string' && b.id ? b.id.slice(0, 40) : 'bank' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: String(b?.name || ('Bank ' + (i + 1))).slice(0, 40),
      color: sanitizeHex(b?.color) || BANK_COLORS[i % BANK_COLORS.length],
      sceneIds: [...new Set((Array.isArray(b?.sceneIds) ? b.sceneIds : []).filter((id) => typeof id === 'string' && id))].slice(0, 1000),
      // Optional chase timing for "▶ Chase" on this container (2026-09-19): a smooth wave
      // wants fade = hold, a strobe sequence wants hard cuts. Absent = use the chase's own.
      ...(Number.isFinite(+b?.holdMs) && b.holdMs != null ? { holdMs: Math.max(50, Math.min(600000, +b.holdMs | 0)) } : {}),
      ...(Number.isFinite(+b?.fadeMs) && b.fadeMs != null ? { fadeMs: Math.max(0, Math.min(60000, +b.fadeMs | 0)) } : {}),
    }));
  }

  // Hex only, and always the same shape: '#rrggbb' lowercase. The colour row is rendered
  // straight into a style attribute, so anything that is not a hex triple never gets stored.
  function sanitizeHex(v) {
    if (typeof v !== 'string') return null;
    const m = v.trim().toLowerCase().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/);
    if (!m) return null;
    const h = m[1];
    return '#' + (h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h);
  }

  function sanitizeColors(c) {
    const hexes = (list, cap) => (Array.isArray(list) ? list : [])
      .map(sanitizeHex).filter(Boolean).slice(0, cap);
    return {
      favorites: hexes(c?.favorites, 64),
      palettes: (Array.isArray(c?.palettes) ? c.palettes : []).slice(0, 50).map((p) => ({
        id: typeof p?.id === 'string' && p.id ? p.id.slice(0, 40) : 'pal' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: String(p?.name || 'Palette').slice(0, 40),
        colors: hexes(p?.colors, 32),
      })).filter((p) => p.colors.length),
    };
  }

  // AUDIO_MODES and sanitizeAudioCfg live in engine.js now — recallScene applies the same
  // clamps this file's routes do, and there must be exactly one copy of them.

  // The volatile half of audio-reactive: fed by POST /api/audio, read by the render loop,
  // never written to disk. Non-enumerable so save()'s JSON.stringify cannot see it.
  function attachAudio(s) {
    delete s.audio;   // in case a hand-edited show.json carried one in
    Object.defineProperty(s, 'audio', {
      value: { level: 0, low: 0, mid: 0, high: 0, beatAt: 0, bpm: null, lastAt: 0 },
      enumerable: false, writable: true, configurable: true,
    });
    // Identify is the same shape of thing: fixtureId -> the millisecond it stops
    // flashing. A saved show that came back with lamps flashing would be a haunting.
    delete s.identify;
    Object.defineProperty(s, 'identify', {
      value: {}, enumerable: false, writable: true, configurable: true,
    });
    // A test move too (testmove.js): fixtureId -> { axis, from, until, prev? }, a swing that ends by itself.
    delete s.testMove;
    Object.defineProperty(s, 'testMove', {
      value: {}, enumerable: false, writable: true, configurable: true,
    });
    // The video's live colours ride the same way (pixelmap.js): never in show.json, never in a
    // scene, gone the moment the page stops sending them.
    return attachPixels(s);
  }

  // Address validation lives in one place because a rejected address has to be rejected the
  // same way everywhere: 2.0.0.10 is a perfectly ordinary Art-Net address and 300.1.1.1 is
  // not an address at all, and the difference must not depend on which route you came in by.
  const IPV4 = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
  // A port name in this platform's spelling: COMn on Windows, a /dev path elsewhere.
  const portName = (p) => (process.platform === 'win32' ? String(p).trim().toUpperCase() : String(p).trim());

  function validIp(v) {
    if (typeof v !== 'string') return null;
    const ip = v.trim();
    if (!IPV4.test(ip)) return null;
    return ip.split('.').every((o) => Number(o) <= 255) ? ip : null;
  }

  function normaliseManual(list) {
    const out = [];
    for (const entry of Array.isArray(list) ? list : []) {
      const ip = validIp(typeof entry === 'string' ? entry : entry && entry.ip);
      if (!ip || out.some((m) => m.ip === ip)) continue;
      const name = entry && typeof entry.name === 'string' ? entry.name.trim().slice(0, 40) : '';
      out.push({ ip, name });
    }
    return out;
  }

  // A scene as stored. Anything that is not one is dropped at load, because a malformed
  // entry did not fail at boot — it threw inside the chase tick, from a timer, and took
  // the process with it.
  function sanitizeScene(s) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) return null;
    const fixtures = (Array.isArray(s.fixtures) ? s.fixtures : [])
      .filter((sf) => sf && typeof sf === 'object' && sf.id != null)
      .map((sf) => ({ id: String(sf.id), on: sf.on !== false, values: sanitizeValues(sf.values),
        ...(sf.fx && FX_MODES.includes(sf.fx.mode) ? { fx: { mode: sf.fx.mode } } : {}) }));
    const out = {
      ...s,
      id: s.id.slice(0, 40),
      name: String(s.name || 'Scene').slice(0, 60),
      fadeMs: Number.isFinite(+s.fadeMs) ? Math.max(0, Math.min(60000, Math.round(+s.fadeMs))) : 1000,
      fixtures,
      raw: sanitizeRaw(s.raw),
    };
    if (s.fx && typeof s.fx === 'object') out.fx = withoutExcludeIfAbsent(sanitizeFxPatch({ ...DEFAULT_FX }, s.fx), s.fx);
    else delete out.fx;
    if (s.lfos != null) { const l = sanitizeLfos(s.lfos); if (l) out.lfos = l; else delete out.lfos; }
    if (s.audioCfg && typeof s.audioCfg === 'object') out.audioCfg = sanitizeAudioCfg(s.audioCfg);
    else delete out.audioCfg;
    // Follow times, the colour effect and stage objects, each through its own validator.
    delete out.followMs; delete out.followId;
    Object.assign(out, sanitizeFollow(s));
    if (s.colorFx && typeof s.colorFx === 'object') out.colorFx = sanitizeColorFx(null, s.colorFx); else delete out.colorFx;
    if (s.objects != null) { const ob = sanitizeObjects(s.objects); if (ob) out.objects = ob; else delete out.objects; }
    return out;
  }

  // The fields a scene is made of, for routes that take scenes from outside.
  const SCENE_FIELDS = ['id', 'name', 'fixtures', 'raw', 'fx', 'lfos', 'audioCfg', 'followMs', 'followId', 'colorFx', 'objects'];

  // sanitizeFxPatch fills a missing exclude from its `current` — for a stored scene that is
  // DEFAULT_FX, i.e. []. Absent stays absent, so recall can tell "no opinion" from "none".
  function withoutExcludeIfAbsent(fx, given) {
    if (!Array.isArray(given && given.exclude)) delete fx.exclude;
    return fx;
  }

  // The show file, or the newest complete copy of it. Order: the file itself; a finished
  // temp file whose rename was interrupted; the previous save. A truncated file is never
  // the reason for an empty desk while a complete one is sitting next to it.
  function readShow(dir = show.dir) {
    const main = path.join(dir, 'show.json');
    let firstError = null;
    for (const file of [main, main + '.tmp', path.join(dir, 'show.prev.json')]) {
      if (!fs.existsSync(file)) continue;
      try {
        const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (file !== main) log('  show.json was unreadable; loaded ' + path.basename(file) + ' instead');
        return disk;
      } catch (e) { if (!firstError) firstError = e; }
    }
    if (firstError) throw firstError;
    const e = new Error('no show file'); e.code = 'ENOENT'; throw e;
  }

  // THE RIG STAYS WITH THE MACHINE. `output` — which wire the light leaves on (Art-Net,
  // sACN, a USB widget and its port), where it is sent, whether it is on at all — is a
  // fact about this machine and the cables plugged into it, not about the show. A
  // space's show never carries it, and loading one never changes it: a file opened from
  // someone else's laptop must not start sending light at the addresses of their venue.
  function normaliseOutput(given) {
    const out = { ...DEFAULT_STATE.output, ...(given || {}) };
    // The wire switch. A show file from before it existed takes the desk's default:
    // ON standing alone (the club desk must come back transmitting after a restart),
    // OFF inside di.iiii (a dev server must never broadcast on a studio network).
    out.enabled = given && given.enabled != null ? !!given.enabled : outputEnabledDefault;
    out.manual = normaliseManual(out.manual);
    out.input = sanitizeInputConfig(given && given.input);
    // Every extra device goes back through the same clamps the route uses, so a show
    // file edited by hand cannot smuggle in a send the live route would have refused.
    out.extra = (Array.isArray(given && given.extra) ? given.extra : [])
      .slice(0, 16).map((raw) => sanitizeSend(raw, raw)).filter(Boolean);
    return out;
  }

  // `keepOutput`: the live rig, carried across a change of show. Absent only at boot,
  // when the machine's own show is what says how this machine is wired.
  function loadState({ keepOutput = null } = {}) {
    bootedWithNothing = false;
    try {
      const disk = readShow();
      const s = { ...DEFAULT_STATE, ...disk };
      s.chase = { ...DEFAULT_STATE.chase, ...(disk.chase || {}) };
      // A show file saved with the chase armed but no steps is a landmine: the first scene
      // added to the list would start a chase instantly. An empty chase is never armed.
      if (!Array.isArray(s.chase.sceneIds)) s.chase.sceneIds = [];
      if (s.chase.sceneIds.length === 0) s.chase.enabled = false;
      s.output = keepOutput || normaliseOutput(disk.output);
      s.fx = { ...DEFAULT_STATE.fx, ...(disk.fx || {}) };
      s.fx.exclude = Array.isArray(s.fx.exclude)
        ? s.fx.exclude.filter((p) => typeof p === 'string' && p).slice(0, 20)
        : [];
      s.lfos = sanitizeLfos(disk.lfos) || [];
      s.audioCfg = sanitizeAudioCfg({ ...DEFAULT_STATE.audioCfg, ...(disk.audioCfg || {}) });
      s.sets = sanitizeSets(disk.sets);
      s.banks = sanitizeBanks(disk.banks);
      s.colors = sanitizeColors(disk.colors);
      s.midi = sanitizeMidi(disk.midi) || { maps: [] };
      s.submasters = sanitizeSubmasters(disk.submasters);
      s.looks = sanitizeLooks(disk.looks) || [];
      s.padOrder = sanitizePadOrder(disk.padOrder, s.looks);
      if (s.padOrder) warmBrightness(s.looks);   // a few looks at a time, so a later looks/add scores only the new look
      s.layers = sanitizeLayers(disk.layers) || [];
      s.cues = sanitizeCues(disk.cues);
      s.strips = strips.sanitizeStrips(disk.strips);
      s.objects = sanitizeObjects(disk.objects) || [];
      s.markers = sanitizeMarkers(disk.markers) || [];
      s.colorFx = sanitizeColorFx(null, disk.colorFx);
      s.video = sanitizeVideo(null, disk.video);   // where the picture sits; the pixels never persist

      // Custom profiles MUST be registered before the fixtures are built. makeFixture falls
      // back to `rgb` for a profile it does not know, so loading them in the other order
      // would silently turn every custom fixture into a 3-channel RGB one — the patch would
      // come back from disk quietly wrong, which is the worst way to lose a rig.
      for (const p of disk.customProfiles || []) {
        try { addProfile(p.name, p.channels, { cat: p.cat, replace: true, defaults: p.defaults, labels: p.labels }); }
        catch (e) { log('  skipped custom fixture "' + p.name + '": ' + e.message); }
      }
      s.customProfiles = customProfiles();

      s.fixtures = (Array.isArray(disk.fixtures) ? disk.fixtures : [])
        .filter((f) => f && typeof f === 'object').map(makeFixture);
      s.groups = (Array.isArray(disk.groups) ? disk.groups : [])
        .filter((g) => g && typeof g === 'object' && typeof g.id === 'string' && Array.isArray(g.ids))
        .map((g) => ({ id: g.id, name: String(g.name || 'Group').slice(0, 24), ids: g.ids.filter((id) => typeof id === 'string') }));
      s.scenes = (Array.isArray(disk.scenes) ? disk.scenes : []).map(sanitizeScene).filter(Boolean);
      s.raw = sanitizeRaw(disk.raw);
      s.rawOwners = holds.sanitizeRawOwners(disk.rawOwners, s.raw);
      s.master = Number.isFinite(+disk.master) ? Math.max(0, Math.min(255, Math.round(+disk.master))) : 255;
      s.blackout = !!disk.blackout;
      return s;
    } catch (e) {
      // Nothing was loaded. Remembered, because an empty desk that then SAVES would
      // write its emptiness over whatever appears at that path afterwards.
      bootedWithNothing = true;
      const file = showFile();
      if (fs.existsSync(file)) {
        const aside = file.replace(/.json$/, '-broken-' + Date.now() + '.json');
        try { fs.copyFileSync(file, aside); } catch (e2) {}
        log('COULD NOT LOAD ' + file + ': ' + e.message);
        log('Starting with an EMPTY desk; your show is preserved at ' + aside);
      }
      const fresh = JSON.parse(JSON.stringify(DEFAULT_STATE));
      fresh.output.enabled = outputEnabledDefault;
      if (keepOutput) fresh.output = keepOutput;
      return fresh;
    }
  }

  // Both are `let`: loading another show replaces the state whole, and the engine is
  // pointed at it. Everything below reads them at the moment it runs.
  let state = attachAudio(loadState());
  const engine = new Engine(state);
  // The K2 live layer (live.js) as engine.k2 (engine.live is the DMX output buffer): on the engine, not in `state`, because the whole state is the show file and a held
  // flash or a muted group must never come back after a restart. It outlives a show switch, like the master would.
  engine.k2 = defaultLive();
  const artnet = new ArtNet({
    port: state.output.port,
    plan: () => bcPlan(),
    // Tests bind an ephemeral local port so they never contend for 6454 with a running desk.
    bindPort,
    // ARTNET_OFFLINE=1 keeps a test run off the wire entirely.
    offline: offline,
  });

  // ---- DMX input ------------------------------------------------------------
  // The desk as a receiver (dmxin.js / dmxin-net.js). Built with the desk, listening only
  // once switched on in Setup → Input, only on the interfaces chosen there.
  const OWN_CID = cidString(cidFor('di.iiii lighting desk'));
  const LOCAL_IPS = () => require('./dmxin-net').inputInterfaces().map((i) => i.address);
  const input = new DmxInput({
    offline: opts.inputOffline != null ? !!opts.inputOffline : offline,
    log,
    artnetPort: opts.inputArtnetPort || undefined,
    sacnPort: opts.inputSacnPort || undefined,
    // Our own Art-Net output heard back (a broadcast reaches our own listener): the same
    // bytes we sent on that Port-Address in the last second, from one of our addresses.
    isSelfArtNet: (ip, pa, data) => {
      const sent = artnet.lastSent.get(pa);
      return !!(sent && Date.now() - sent.at < 1000 && LOCAL_IPS().includes(ip) && sent.data.equals(data));
    },
    selfCids: () => [OWN_CID],
  });
  input.configure(state.output.input, { lanAllowed });
  engine.input = {
    universes: () => input.merger.config.enabled ? input.merger.config.universes.map((l) => l.universe) : [],
    frame: (u) => input.merger.frame(u, Date.now()),
  };
  // NO LOOPS: a universe the console feeds us over a protocol is never sent back out on
  // that same protocol — our re-broadcast would reach the console's own nodes as a second
  // source and come back to us as one. It still goes out of any OTHER wire (a DMX USB
  // PRO, or the other protocol), which is how a console's universe reaches this rig.
  function echoBlocked(protocol, universe) {
    const cfg = input.merger.config;
    return !!(cfg.enabled && cfg[protocol] && input.merger.lines.has(universe));
  }

  // The serial widget is only opened while it is the selected driver: holding COM3 open
  // would lock TouchDesigner, Daslight or ENTTEC EMU out of it for no reason whenever the
  // desk happens to be running on Art-Net.
  let enttec = null;
  function enttecDriver() {
    if (state.output.driver !== 'enttec') { if (enttec) { enttec.close(); enttec = null; } return null; }
    if (enttec && enttec.port !== state.output.serialPort) { enttec.close(); enttec = null; }
    if (!enttec) {
      enttec = new Enttec({
        port: state.output.serialPort,
        maxHz: state.output.refreshHz,
        offline: offline,
      });
    }
    return enttec;
  }
  enttecDriver();

  // sACN, built on first use like the serial widget, and closed when the driver moves
  // away from it: a socket nobody is sending on has no business being open.
  let sacn = null;
  function sacnDriver() {
    if (state.output.driver !== 'sacn') { if (sacn) { sacn.close(); sacn = null; } return null; }
    const targets = state.output.mode === 'unicast' ? state.output.targets : [];
    const priority = state.output.priority;
    if (sacn && (sacn.priority !== priority || sacn.targets.join() !== targets.join())) { sacn.close(); sacn = null; }
    if (!sacn) sacn = new SACN({ offline, targets, priority, sourceName: 'di.iiii lighting desk' });
    return sacn;
  }

  // ---- the tempo grid, and landing on it ------------------------------------
  // Changes waiting for the next beat or bar. They are held so that shutting the desk
  // down cannot leave a timer that fires into a closed process, and so a blackout can
  // cancel everything queued — a panic key that leaves a strobe still due to land in
  // 400ms is not a panic key.
  const pending = [];
  function quantiseWait(mode) {
    if (mode !== 'beat' && mode !== 'bar') return 0;
    const g = beatGrid(state.fx, Date.now());
    const wait = mode === 'bar' ? g.nextBarMs : g.nextBeatMs;
    // Within a frame of the boundary IS the boundary: waiting 8ms to be exact would
    // arrive on the same 25ms frame anyway, and a "queued" answer for something that
    // happens immediately reads as a bug.
    return wait < 30 ? 0 : Math.round(wait);
  }
  function cancelPending() {
    while (pending.length) clearTimeout(pending.pop());
  }

  // Put a look on a layer. The route body and the quantised timer both come through here,
  // so a change that waited for the beat is the same change as one that did not.
  function fireLook(look, body) {
    const layerId = typeof body.layerId === 'string' && body.layerId ? body.layerId : CUE_LAYER;
    let layer = state.layers.find((l) => l.id === layerId);
    if (!layer) {
      layer = sanitizeLayer({
        id: layerId,
        name: layerId === CUE_LAYER ? 'Cues' : layerId,
        priority: state.layers.reduce((n, l) => Math.max(n, l.priority), 0) + 1,
      });
      state.layers.push(layer);
    }
    // What a room following the desk crossfades by (GET /api/dmx): when this look was
    // put here, over how long, and what it replaced. Not part of a layer's saved shape
    // (sanitizeLayer drops them): a fade in progress does not survive a restart.
    const before = layer.lookId;
    layer.fromLookId = before && before !== look.id ? before : (before === look.id ? layer.fromLookId || null : null);
    // The beat the replaced look keeps through the crossfade: its own firedAt (lookMotion.js motionFrame blends the two
    // looks' level motion over fadeMs, the old on its beat, the new on this one). In memory only, like fromLookId.
    layer.fromFiredAt = before && before !== look.id ? (Number.isFinite(layer.firedAt) ? layer.firedAt : null) : (before === look.id ? layer.fromFiredAt || null : null);
    layer.fadeMs = body.fadeMs != null && Number.isFinite(+body.fadeMs) ? Math.max(0, Math.min(60000, Math.round(+body.fadeMs))) : 0;
    layer.firedAt = Date.now();
    layer.lookId = look.id;
    // Who put it here, kept in memory only (sanitizeLayer drops it): nowOnDesk() reads it.
    // firedFor pins the claim to this look, so a layer later pointed elsewhere by hand never
    // inherits a stale "cue". (MOXIR UI audit, 2026-10-01)
    layer.firedBy = body.by === 'cue' ? 'cue' : 'manual';
    layer.firedFor = look.id;
    layer.on = true;
    // The cue layer is the show's playback, and a cue says what each lamp it names IS:
    // intensity LTP, as a console's cue list (ETC Eos: cue lists LTP by default, subs
    // HTP). Under HTP a look's dimmer 0 lost to the fixture's own stored value — a new
    // patch holds 255 — so a lamp a cue put out stayed lit (MOXIR 2026-09-29, the X PARs
    // in "Red room"). Set on every fire, so a cue layer saved as HTP by an older desk is
    // corrected too. A layer raised by hand (any other id) keeps its own merge.
    if (layerId === CUE_LAYER) layer.merge = 'ltp';
    layer.level = body.level != null && Number.isFinite(+body.level)
      ? Math.max(0, Math.min(1, +body.level)) : 1;
    save(); pushFrame();
    return layer;
  }

  // THE CUE RUNNER (cuerun.js): the one clock a project's cue list plays by.
  const cueRunner = createCueRunner({
    cues: () => state.cues || (state.cues = sanitizeCues(null)),
    setCues: (c) => { state.cues = c; },
    fire: (cue) => {
      const look = state.looks.find((l) => l.id === cue.lookId);
      if (!look) return false;
      fireLook(look, { layerId: CUE_LAYER, fadeMs: cue.fade * 1000, by: 'cue' });
      return true;
    },
    save: () => save(),
    log: (line) => log(line),
  });
  // Set once a show load has resumed the cue list, so boot does not resume it twice.
  let resumed = false;

  // ONE NOW FOR THE DESK: what is on the cue layer and who put it there. A page used to
  // work this out from the cue list alone and said "Nothing fired" while a look fired by
  // hand was lit. source is 'cue' when the cue runner fired the look now on the layer,
  // 'manual' for anything else; `cue` is where the list stands (null with no list), so a
  // hand-fired look can still say where GO resumes. null when nothing is on.
  // (MOXIR UI audit, 2026-10-01)
  // WHICH LOOK IS ON AIR, from every source (looks.js onAirOf): the one fact a controller's pads
  // light by. `rev` moves when the look, its layer or the blackout changes. Small on purpose:
  // GET /api/onair is polled by the armed tab several times a second.
  let onAirSig = '', onAirRev = 0;
  function onAirNow() {
    const a = onAirOf(state) || { lookId: '', layerId: '' };
    const blackout = !!state.blackout;
    const sig = a.lookId + '|' + a.layerId + '|' + (blackout ? 1 : 0);
    if (sig !== onAirSig) { onAirSig = sig; onAirRev++; }
    return { lookId: a.lookId, layerId: a.layerId, blackout, rev: onAirRev };
  }
  function nowOnDesk() {
    const layer = state.layers.find((l) => l.id === CUE_LAYER);
    if (!layer || !layer.on || !(layer.level > 0) || !layer.lookId) return null;
    const look = state.looks.find((l) => l.id === layer.lookId);
    const brief = cueRunner.brief();
    // After a restart the in-memory claim is gone; the list's own place still tells.
    const placed = brief && brief.index >= 0 && (state.cues.list[brief.index] || {}).lookId === layer.lookId;
    const byCue = layer.firedFor === layer.lookId ? layer.firedBy === 'cue' : !!placed;
    return {
      lookId: layer.lookId,
      name: look ? look.name : layer.lookId,
      source: byCue ? 'cue' : 'manual',
      cue: brief ? { index: brief.index, n: brief.n, running: brief.running, loop: brief.loop } : null,
    };
  }

  // ---- more than one device at once -----------------------------------------
  // Each extra send owns a driver instance of its own, keyed by the send's id. They are
  // built on first use and closed the moment their send is removed, changed onto another
  // device, or switched off — a serial port held open by a send nobody is using is a port
  // the next program cannot have.
  const extraDrivers = new Map();

  function sanitizeSend(raw, existing) {
    if (!raw || typeof raw !== 'object') return null;
    const prev = existing || {};
    const driver = ['artnet', 'sacn', 'enttec'].includes(raw.driver) ? raw.driver : (prev.driver || 'artnet');
    const serialPort = raw.serialPort && PORT_NAME.test(String(raw.serialPort).trim())
      ? portName(raw.serialPort) : (prev.serialPort || DEFAULT_PORT);
    return {
      id: String(prev.id || raw.id || ('snd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6))).slice(0, 24),
      name: String(raw.name != null ? raw.name : (prev.name || '')).slice(0, 40),
      driver,
      // Which universes go out of THIS device. Empty is every universe the desk has —
      // right for a second Art-Net node mirroring the rig, wrong for a widget, which
      // carries one DMX line and should be told which one.
      universes: Array.isArray(raw.universes)
        ? [...new Set(raw.universes.map((u) => u | 0).filter((u) => u >= 0 && u <= 32767))].slice(0, 64).sort((a, b) => a - b)
        : (Array.isArray(prev.universes) ? prev.universes : []),
      targets: Array.isArray(raw.targets) ? raw.targets.map(validIp).filter(Boolean).slice(0, 8)
        : (Array.isArray(prev.targets) ? prev.targets : []),
      serialPort,
      priority: raw.priority != null ? Math.max(0, Math.min(200, raw.priority | 0)) : (prev.priority != null ? prev.priority : 100),
      enabled: raw.enabled != null ? !!raw.enabled : (prev.enabled !== false),
    };
  }

  // The driver for one extra send, built or rebuilt when what it points at changes.
  function extraDriver(send) {
    const held = extraDrivers.get(send.id);
    const sig = [send.driver, send.serialPort, send.targets.join(), send.priority, send.universes.join()].join('|');
    if (held && held.sig !== sig) { held.drv.close(); extraDrivers.delete(send.id); }
    const again = extraDrivers.get(send.id);
    if (again) return again.drv;
    let drv = null;
    // A widget carries ONE line: the universe it was told to (sendExtras sends that one). Built without it, the
    // widget kept its default 0 and refused every other universe as unreachable — a U2 widget sent nothing (MOXIR 2026-10-17).
    if (send.driver === 'enttec') drv = new Enttec({ port: send.serialPort, maxHz: state.output.refreshHz, offline, universe: send.universes.length ? send.universes[0] : 0 });
    else if (send.driver === 'sacn') drv = new SACN({ offline, targets: send.targets, priority: send.priority, sourceName: 'di.iiii lighting desk' });
    // Art-Net needs no instance: one socket carries every destination, so an extra
    // Art-Net send is a list of addresses to also send each frame to, nothing more.
    if (drv) extraDrivers.set(send.id, { sig, drv });
    return drv;
  }

  function closeExtra(id) {
    const held = extraDrivers.get(id);
    if (held) { held.drv.close(); extraDrivers.delete(id); }
  }

  // Anything holding a device for a send that is gone or switched off lets it go.
  function pruneExtra() {
    const live = new Set(allExtras().filter((s) => s.enabled).map((s) => s.id));
    for (const id of [...extraDrivers.keys()]) if (!live.has(id)) closeExtra(id);
  }

  // The show file is written whole, to a temp file, then renamed over the old one, with
  // the previous good copy kept beside it. It used to be truncated in place: a crash or a
  // power cut mid-write left half a file, and the next boot was an EMPTY desk on the wrong
  // driver, mid-gig. Now every state the file can be in is a complete show.
  //
  // Writes coalesce for 400ms after the FIRST change, not the last — a fader drag that
  // posts every 100ms used to restart the timer each time and never write at all, and
  // Ctrl+C then threw the whole drag away. Exit flushes whatever is pending.
  let saveTimer = null;
  let dirty = false;
  let asyncOwes = false;  // an async save in flight has cleared `dirty` for edits it has not landed yet
  let showWriteGen = 0;   // bumped by every synchronous save or show change; an async save in flight checks it
  // Whether the show is safely on disk, for the page (status.save). A save runs from a
  // timer: before this, a locked or read-only show file (OneDrive, an antivirus, a full
  // disk) threw out of that timer — inside serverXR nothing catches it, so one failed
  // write took the whole server down — and `dirty` had already been cleared, so the edit
  // was never tried again even where the process survived. Now a failure is caught,
  // kept dirty, retried with backoff, and said out loud.
  const saveStatus = { ok: true, pending: false, lastOkAt: null, lastError: null, failures: 0 };
  const LOCKED = new Set(['EPERM', 'EBUSY', 'EACCES']);
  // The size and time of the last show found on disk after an empty boot and kept aside,
  // so a save that keeps failing does not make a fresh -found- copy on every retry.
  let foundKept = null;

  // One file, written whole: to a temp file, the previous good copy COPIED aside (never
  // renamed — see writeShow), then renamed over the live path, which is atomic.
  // `inPlace`: after a rename has failed several times in a row (some lockers refuse a
  // replace but allow a write), write straight over the file instead — the .prev copy
  // and the temp file still hold the show if that write is interrupted.
  function writeWhole(file, text, inPlace = false) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, text);
    try { fs.copyFileSync(file, file.replace(/\.json$/, '.prev.json')); } catch (e) { /* first save ever */ }
    try { fs.renameSync(tmp, file); }
    catch (e) {
      if (!inPlace || !LOCKED.has(e.code)) throw e;
      fs.writeFileSync(file, text);
      try { fs.unlinkSync(tmp); } catch (e2) { /* it goes with the next save */ }
    }
  }

  // A show as a space keeps it: everything but `output`. A shallow copy of a dozen keys;
  // the non-enumerable live halves (audio levels, identify) were never in it anyway.
  function withoutRig(s) {
    const content = Object.assign({}, s);
    delete content.output;
    return content;
  }

  // The rig as last written into the machine's own show file, so a space's show being
  // saved rewrites that file only when the rig actually changed.
  // The looks are the rest of that bulk (80 looks x 64 steps = 42 MB on the live desk) and cannot
  // be keyed on stateVersion: a fader move calls save() too. So the cache is keyed on the looks
  // themselves: the same array, the same length, every element the very same object, and looksEdits
  // unchanged. Every route that changes a look puts a NEW object in the list (putLook, replace-all,
  // remove, show load all do), so none of them needs to say anything; a change that edits a look
  // object in place MUST call looksEdited(). There is no such place today (audited 2026-11-27).
  let looksEdits = 0;
  // Starts from the clock, so a page holding a rev from before a restart can never match a new one.
  let looksRev = Date.now();
  let looksCache = { arr: null, items: [], edits: -1, entries: [], text: null };
  // One look's JSON text (and its UTF-8 bytes, made when the file is written), kept per look OBJECT: a save serialises
  // only the looks that are new since the last one. Exact because a look is replaced, never changed in place; the one
  // way to change one in place is looksEdited(), which throws every entry away.
  let lookEntries = new WeakMap();
  function looksEdited() { looksEdits++; lookEntries = new WeakMap(); }
  function lookEntry(l) {
    const keyed = l !== null && typeof l === 'object';
    let e = keyed ? lookEntries.get(l) : undefined;
    if (!e) {
      const t = JSON.stringify(l);   // undefined (a function, a symbol) is what JSON.stringify([x]) writes as null
      e = { text: t === undefined ? 'null' : t, buf: null };
      if (keyed) lookEntries.set(l, e);
    }
    return e;
  }
  // The cache is rebuilt (cheaply: per-look entries) whenever the array, its elements or looksEdits differ.
  function looksEntries() {
    const arr = state.looks;
    const c = looksCache;
    let same = c.arr === arr && c.edits === looksEdits && c.items.length === arr.length;
    if (same) for (let i = 0; i < arr.length; i++) if (c.items[i] !== arr[i]) { same = false; break; }
    if (!same) {
      looksCache = { arr, items: arr.slice(), edits: looksEdits, entries: arr.map(lookEntry), text: null };
      looksRev++;
    }
    return looksCache.entries;
  }
  // JSON.stringify(state.looks), byte for byte, joined from the per-look texts (made once per change).
  function looksJson() {
    const entries = looksEntries();
    if (looksCache.text == null) looksCache.text = '[' + entries.map((e) => e.text).join(',') + ']';
    return looksCache.text;
  }
  // Serialises, one per 5 ms timer, every look that has no entry yet (at boot, after a show load or import, after an
  // edit), so the save's own tick never has to stringify more than it can't avoid and a frame never waits for it.
  let warming = false;
  function warmLooks() {
    if (warming) return;
    warming = true;
    const step = () => {
      const arr = state.looks;
      if (Array.isArray(arr)) {
        for (const l of arr) {
          if (l !== null && typeof l === 'object' && !lookEntries.has(l)) { lookEntry(l); return setTimeout(step, 5); }
        }
      }
      warming = false;
    };
    setTimeout(step, 5);   // a timer, not setImmediate: a frame's timer can run between two looks
  }
  const LOOKS_PLACEHOLDER = '\u0000looks\u0000';
  const LOOKS_TOKEN = JSON.stringify(LOOKS_PLACEHOLDER);

  // JSON.stringify(s), byte for byte, with the looks spliced in from the per-look cache instead of walked again: at
  // 43 MB of looks a save stringified them all, on the DMX loop's thread, 0.4 s after every fire.
  // Three pieces, so the async write can send the looks as bytes encoded once per look (not one 40+ MB string
  // flattened and encoded on the loop's thread on every save). `entries` is the looks as they are NOW.
  function stateParts(s) {
    if (!Array.isArray(s.looks)) return { whole: JSON.stringify(s) };
    const entries = looksEntries();
    const text = JSON.stringify(Object.assign({}, s, { looks: LOOKS_PLACEHOLDER }));
    const at = text.indexOf(LOOKS_TOKEN);
    return { head: text.slice(0, at), tail: text.slice(at + LOOKS_TOKEN.length), entries };
  }
  const COMMA = Buffer.from(',');
  const entryBuf = (e) => e.buf || (e.buf = Buffer.from(e.text));

  let machineOutputText = JSON.stringify(state.output);

  // While a space's show is loaded, the rig is still the machine's: a change under OUTPUT
  // goes into the machine's own show file, read fresh and rewritten whole, so the rest of
  // that show — which is not loaded — is kept exactly as it was.
  function writeMachineOutput() {
    const text = JSON.stringify(state.output);
    if (text === machineOutputText) return;
    let disk = {};
    if (fs.existsSync(MACHINE_SHOW)) {
      try { disk = JSON.parse(fs.readFileSync(MACHINE_SHOW, 'utf8')); }
      catch (e) {
        // Never written over: an unreadable machine show is somebody's show.
        log('the output settings were not saved: ' + MACHINE_SHOW + ' could not be read (' + e.message + ')');
        return;
      }
    }
    disk.output = state.output;
    writeWhole(MACHINE_SHOW, JSON.stringify(disk));
    machineOutputText = text;
  }

  function writeShow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    // The rig still owed to the machine's own show file while a space's show is loaded.
    // Kept apart from `dirty`: when the space's show saved and the machine's write then
    // failed, the retry must still write the rig rather than find nothing dirty and stop.
    const machineOwed = !!show.space && JSON.stringify(state.output) !== machineOutputText;
    if (!dirty && !machineOwed) {
      // Nothing unsaved, so an earlier failure has nothing left to lose (a copy that
      // replaced a failing space show, say). lastOkAt stays when it was.
      if (!saveStatus.ok || saveStatus.pending) Object.assign(saveStatus, { ok: true, pending: false, lastError: null, failures: 0 });
      return;
    }
    if (dirty) writeShowFile();
    if (show.space) writeMachineOutput();
    else machineOutputText = JSON.stringify(state.output);
    if (!saveStatus.ok) log('  the show saved again after ' + saveStatus.failures + ' failed attempt(s)');
    Object.assign(saveStatus, { ok: true, pending: false, lastOkAt: Date.now(), lastError: null, failures: 0 });
  }

  // The loaded show's own file. Throws when it cannot be written; both flags below are
  // then left as they were, so the retry does exactly what this attempt meant to.
  // Everything before the bytes go out: the show that appeared under us is kept aside, and the text is made.
  function prepareShowWrite() {
    const file = showFile();
    fs.mkdirSync(show.dir, { recursive: true });
    // A show that appeared after we booted with nothing belongs to somebody else — a
    // second desk on the same folder, a file restored by hand between the boot and now.
    // It is preserved and named rather than overwritten, and said out loud. An empty
    // desk quietly replacing a real one is the worst thing this file could do.
    if (bootedWithNothing && fs.existsSync(file)) {
      const seen = fs.statSync(file);
      const sig = seen.size + ':' + seen.mtimeMs;
      if (sig !== foundKept) {
        const aside = file.replace(/\.json$/, '-found-' + Date.now() + '.json');
        try { fs.copyFileSync(file, aside); }
        catch (e) {
          // Not kept, so not overwritten: this save fails, and is retried and reported.
          const err = new Error('a show appeared at ' + file + ' and could not be kept aside: ' + e.message);
          err.code = e.code;
          throw err;
        }
        foundKept = sig;
        log('A show appeared at ' + file + ' after this desk started empty.');
        log('It has NOT been overwritten blindly — it is kept at ' + aside);
      }
    }
    // Compact, not pretty-printed: at 500+ scenes the indented form cost ~29ms to
    // stringify, over the 25ms frame budget at 40Hz. Compact is ~9ms and a third the size.
    // A space's show is written without the rig (normaliseOutput says why).
    const parts = stateParts(show.space ? withoutRig(state) : state);
    // The looks are captured HERE (parts.entries), with the head and tail they belong to: a later cache rebuild must not mix in.
    const text = () => (parts.whole != null ? parts.whole : parts.head + '[' + parts.entries.map((e) => e.text).join(',') + ']' + parts.tail);
    return { file, text, parts };
  }

  function writeShowFile() {
    const { file, text: makeText } = prepareShowWrite();
    const text = makeText();
    showWriteGen++;
    // The previous copy is COPIED aside, never renamed. Renaming the live file away
    // first left a window — microseconds, but real — in which show.json did not exist at
    // all, and a second desk booting into that window found no show, started empty, and
    // saved its emptiness over the top. That is not hypothetical: it happened on the dev
    // stack when a restart overlapped a save, and only show.prev.json still held the rig.
    // A rename onto the live path is atomic, so show.json now goes straight from the old
    // contents to the new and is never absent.
    writeWhole(file, text, saveStatus.failures >= 3);
    // Only now is the edit safe, and only now has this desk written a show of its own. A
    // write that threw above leaves both as they were: the show stays dirty, and a show
    // that turns up before the retry is still kept aside rather than written over.
    bootedWithNothing = false;
    dirty = false;
    asyncOwes = false;   // this synchronous save has written everything an async save in flight owed
  }

  // The same write for the timer, off the DMX loop's thread: the text is made at once (the looks come from the
  // cache), the 40-55 MB go out through the async fs into a temp file of its OWN (`.async.tmp`: the synchronous saves of
  // close(), a show import/restore or a switch use `.tmp`, and must never truncate a file this write still has open).
  // One save in flight at a time (saveTick waits); show.prev.json works as in writeShowFile.
  // The commit is one synchronous step: the check "is this still the newest write?" and the rename sit in the same
  // tick, so no synchronous save can land between them (a rename queued on the thread pool could not be called back).
  // A show change, adoption or synchronous save while this was in flight bumped showWriteGen: it then drops its own temp
  // file and returns false, and the caller skips the after-save work (rig file, status) that belongs to the newer write.
  async function writeShowFileAsync() {
    const { file, text, parts } = prepareShowWrite();
    const gen = showWriteGen;
    const inPlace = saveStatus.failures >= 3;
    const tmp = file + '.async.tmp';
    const drop = async () => { await fsp.unlink(tmp).catch(() => {}); return false; };   // awaited: the next async save (it waits for this one) must not open its temp file before this unlink has run, or the unlink would remove it   // asyncOwes stays as the newer write left it
    dirty = false;
    asyncOwes = true;
    try {
      const fh = await fsp.open(tmp, 'w');
      try {
        if (parts.entries) {
          await fh.writeFile(parts.head + '[');
          for (let i = 0; i < parts.entries.length; i++) await fh.writeFile(i ? Buffer.concat([COMMA, entryBuf(parts.entries[i])]) : entryBuf(parts.entries[i]));
          await fh.writeFile(']' + parts.tail);
        }
        else await fh.writeFile(parts.whole);
      } finally { await fh.close(); }
      if (gen !== showWriteGen) return drop();
      try { await fsp.copyFile(file, file.replace(/\.json$/, '.prev.json')); } catch (e) { /* first save ever */ }
      if (gen !== showWriteGen) return drop();
      try { fs.renameSync(tmp, file); }
      catch (e) {
        if (!inPlace || !LOCKED.has(e.code)) throw e;
        fs.writeFileSync(file, text());
        try { fs.unlinkSync(tmp); } catch (e2) { /* it goes with the next save */ }
      }
      bootedWithNothing = false;
      asyncOwes = false;
      return true;
    } catch (e) { await fsp.unlink(tmp).catch(() => {}); asyncOwes = false; if (gen === showWriteGen) dirty = true; throw e; }
  }

  // The timer: like saveSoon but the show file goes out asynchronously and a save already in flight makes this one wait.
  let writing = false;
  function saveTick() {
    if (writing) { clearTimeout(saveTimer); saveTimer = setTimeout(saveTick, 25); return; }
    clearTimeout(saveTimer);
    saveTimer = null;
    const machineOwed = !!show.space && JSON.stringify(state.output) !== machineOutputText;
    if (!dirty && !machineOwed) return saveSoon();   // nothing to write: the sync path only settles the status
    const fail = (e) => {
      try { throw e; } catch (err) { failSave(err); }
    };
    let p = Promise.resolve();
    try {
      if (dirty) { writing = true; p = writeShowFileAsync(); }
    } catch (e) { writing = false; return fail(e); }
    p.then((landed) => {
      if (landed === false) return;   // a newer write (close, import, restore, switch) already stands: not this one's to report
      if (show.space) writeMachineOutput(); else machineOutputText = JSON.stringify(state.output);
      if (!saveStatus.ok) log('  the show saved again after ' + saveStatus.failures + ' failed attempt(s)');
      Object.assign(saveStatus, { ok: true, pending: dirty, lastOkAt: Date.now(), lastError: null, failures: 0 });
    }).catch(fail).finally(() => { writing = false; });
  }

  // The timer's way in: never throws. A failure is kept, retried with a growing wait
  // (0.5 s doubling, at most 15 s) and reported; the desk and the DMX loop run on.
  function saveSoon() {
    try { writeShow(); }
    catch (e) { failSave(e); }
  }
  function failSave(e) {
    {
      saveStatus.ok = false;
      saveStatus.pending = true;
      saveStatus.failures++;
      saveStatus.lastError = LOCKED.has(e.code)
        ? 'Could not save the show — the file is locked or read-only (OneDrive or an antivirus?) — still running, retrying'
        : e.code === 'ENOSPC' ? 'Could not save the show — the disk is full — still running, retrying'
        : `Could not save the show (${e.code || e.message}) — still running, retrying`;
      const wait = Math.min(15000, 500 * 2 ** Math.min(5, saveStatus.failures - 1));
      if (saveStatus.failures === 1 || saveStatus.failures % 10 === 0) {
        log('  COULD NOT SAVE ' + showFile() + ' (' + (e.code || '') + ' ' + e.message + ') — still running, retrying in ' + wait + 'ms');
      }
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveTick, wait);
    }
  }
  // The layer an outside caller's cue drives, unless it names another.
  const CUE_LAYER = 'cue';
  let nextLookId = 1;
  let nextLayerId = 1;
  // Add or replace by id, keeping the library's order — an edit must not make a look
  // jump to the end of the list the operator is reading.
  function putLook(look) {
    const at = state.looks.findIndex((l) => l.id === look.id);
    if (at >= 0) state.looks[at] = look;
    else { state.looks.push(look); if (state.padOrder) state.padOrder = placeLook(state.padOrder, state.looks, look); }
  }

  let stateVersion = 0;
  function save() {
    dirty = true;
    saveStatus.pending = true;
    stateVersion++;
    if (!saveTimer) saveTimer = setTimeout(saveTick, 400);
    warmLooks();
  }
  warmLooks();   // the looks the show was loaded with, before the first save needs them

  // ---- the pushed frame (dmxstream.js): every rendered frame to every room listening ----
  const dmxStream = createDmxStream();
  // What GET /api/dmx carries besides the buffers, in the stream's form: `firedAt` on the
  // desk's clock instead of `since`, so the meta only changes when a look does.
  function streamMeta() {
    return {
      master: state.master, blackout: !!state.blackout,
      looks: state.layers.filter((l) => l.on && l.lookId && l.level > 0).map((l) => ({
        lookId: l.lookId, level: l.level, priority: l.priority, layer: l.id,
        fadeMs: Number.isFinite(l.fadeMs) ? l.fadeMs : 0,
        firedAt: Number.isFinite(l.firedAt) ? l.firedAt : null,
        from: l.fromLookId || null,
      })),
      cues: cueRunner.brief(),
    };
  }

  // ---- output loop ----------------------------------------------------------
  let timer = null;
  const stats = { ticks: 0, lastSend: 0 };

  function manualIps() { return state.output.manual.map((m) => m.ip); }

  // The device list the interface shows. A hand-added device is a row whether or not it has
  // ever spoken — it is the one the address was typed for, so it cannot disappear because it
  // keeps quiet. If it does answer, the reply fills its name and last-seen in underneath.
  function nodeList() {
    const byIp = new Map(artnet.nodeList().map((n) => [n.ip, n]));
    const manual = state.output.manual.map((m) => {
      const live = byIp.get(m.ip);
      byIp.delete(m.ip);
      return { ip: m.ip, ageMs: null, ...(live || {}), manual: true, name: m.name };
    });
    return [...manual, ...byIp.values()];
  }

  // The cubes' addresses, read from the file the laser side keeps (<dataDir>/laser/laser.json,
  // laserEngine.js header). Read here and never imported: the desk does not run the engine.
  // Re-read at most every 5 s; a missing or broken file is no cubes.
  let cubeCache = { at: 0, ips: [] };
  function cubeIps() {
    const now = Date.now();
    if (now - cubeCache.at < 5000) return cubeCache.ips;
    let ips = [];
    try {
      const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'laser', 'laser.json'), 'utf8'));
      ips = (Array.isArray(cfg && cfg.cubes) ? cfg.cubes : []).map((c) => c && c.ip).filter((x) => typeof x === 'string');
    } catch (e) { /* no file, no cubes */ }
    cubeCache = { at: now, ips };
    return ips;
  }
  let loggedPlan = '';
  function bcPlan() {
    const plan = broadcastPlan({ cubeIps: cubeIps(), all: !!(state && state.output && state.output.broadcastAll) });
    const sig = plan.excluded.map((e) => e.broadcast).join();
    if (sig !== loggedPlan) {
      loggedPlan = sig;
      if (plan.excluded.length) log(`[light] Art-Net broadcast skips ${plan.excluded.map((e) => `${e.broadcast} (${e.iface}, laser network)`).join(', ')}; sending to ${plan.use.join(', ')}`);
    }
    return plan;
  }

  function targetsFor() {
    if (state.output.mode === 'unicast' && state.output.targets.length) return state.output.targets;
    return bcPlan().use;
  }

  // Which universes carry anything: the patched fixtures and the manual holds. Every one
  // of them goes out as a FULL 512-slot frame. Frames used to be trimmed to the highest
  // used channel (a 518-byte frame takes ~21ms of a 25ms tick at 250k baud, and the club
  // rig ended at 216) — until a studio rig ending at channel 25 sent 26-slot frames, which
  // are legal DMX, and its RGB lights ignored them completely while the desk showed the
  // right values (2026-09-24). Measured on an ENTTEC DMX USB PRO with full frames: 34
  // frames/s, 4.5ms average write. See docs/ai/known-fixes.md.
  const FULL_FRAME = 512;
  // The channels the strips take in one universe, shaped like a fixture so the patch checks can name them.
  function stripOccupants(universe) {
    const out = [];
    for (const st of state.strips) {
      const p = strips.planStrip(st);
      if (!p.ok) continue;
      for (const r of strips.claimedRanges(p.plan)) {
        if (r.universe === universe) out.push({ from: r.from, to: r.to, as: { id: st.id, index: 'strip', profile: st.name, address: r.from } });
      }
    }
    return out;
  }

  // A strip that names its own receiver (artnet|sacn + IPv4) is one more send beside the desk's: its universes, that
  // address. It rides the same extra-device machinery, so one route exists, not two. Built each frame from the strips.
  function stripSends() {
    const out = [];
    for (const st of state.strips) {
      if (!st.output || !st.output.driver || !st.on) continue;
      const p = strips.planStrip(st);
      if (!p.ok) continue;
      out.push({ id: 'strip:' + st.id, driver: st.output.driver, targets: [st.output.host], universes: p.plan.universes, serialPort: null, priority: state.output.priority != null ? state.output.priority : 100, enabled: true });
    }
    return out;
  }
  const allExtras = () => (state.output.extra || []).concat(stripSends());
  // Universes that only a strip with its own receiver uses: they do not also go out of the desk's main output.
  function ownRoute() {
    const own = new Set();
    for (const send of stripSends()) for (const u of send.universes) own.add(u);
    for (const f of state.fixtures) own.delete(f.universe);
    for (const k of Object.keys(state.raw)) own.delete(Number(k.split(':')[0]));
    for (const st of state.strips) if (!st.output || !st.output.driver) { const p = strips.planStrip(st); if (p.ok) for (const u of p.plan.universes) own.delete(u); }
    return own;
  }

  function footprints() {
    const out = new Map();
    const bump = (u, ch) => { if (ch > (out.get(u) || 0)) out.set(u, ch); };
    for (const f of state.fixtures) {
      const w = (PROFILES[f.profile] || PROFILES.rgb).channels.length;
      bump(f.universe, Math.min(512, f.address + w - 1));
    }
    for (const k of Object.keys(state.raw)) {
      const [u, ch] = k.split(':').map(Number);
      bump(u, ch);
    }
    for (const [u] of out) out.set(u, FULL_FRAME);
    return out;
  }

  // One frame out NOW. Every mutating route calls this instead of leaving the change to
  // wait out the remainder of the 25ms tick — the reply to the client means "already on
  // the wire", not "queued for the next tick". The interval keeps running regardless; it
  // is what carries fades, FX and the continuous refresh.
  function pushFrame() {
    const frames = engine.tick();
    stats.ticks++;
    // The room sees every frame, output on or off: a visualiser is the point of output OFF.
    dmxStream.frame(frames, streamMeta);
    // Output off: the engine still renders (the stage view is live, scenes still work),
    // nothing leaves the machine and the serial port is left alone for other programs.
    if (!state.output.enabled) {
      if (enttec) { enttec.close(); enttec = null; }
      if (sacn) { sacn.close(); sacn = null; }
      // The wire switch is the wire switch: it stops every device, not only the main one.
      for (const id of [...extraDrivers.keys()]) closeExtra(id);
      return;
    }
    const fp = footprints();
    const stream = sacnDriver();
    if (stream) {
      // sACN carries a whole universe or nothing: the packet fixes 512 slots, so there
      // is no footprint to trim and no empty-desk special case — the universe goes out,
      // zeros and all, which is what stops a node's own timeout firing and its fixtures
      // falling into their built-in programs.
      const own = ownRoute();
      for (const [universe, buf] of frames) if (!own.has(universe) && !echoBlocked('sacn', universe)) stream.send(universe, buf);
      if (!frames.size) stream.send(0, Buffer.alloc(512));
      sendExtras(frames, fp);
      stats.lastSend = Date.now();
      return;
    }
    const wire = enttecDriver();
    if (wire) {
      // The unreachable warning is rebuilt from the PATCH every frame, not accumulated.
      // The driver's set only ever grew, and the engine deliberately keeps draining zeros
      // for a universe that lost its last fixture (so blackout can still reach an Art-Net
      // node holding a frame) — together those latched "universe 2 is patched" forever,
      // surviving the unpatch that made it untrue. Only the server knows the patch, so
      // only the server can say it honestly: a universe is worth warning about while a
      // fixture actually lives there.
      wire.unreachable.clear();
      const patched = new Set(state.fixtures.map((f) => f.universe));
      for (const [universe, buf] of frames) {
        if (universe === wire.universe || patched.has(universe)) {
          wire.send(universe, buf.subarray(0, fp.get(universe) || FULL_FRAME));
        }
      }
      // An empty desk still refreshes: fixtures time out into their built-in programs when
      // frames stop, and "no fixtures patched" must not mean "no signal".
      if (!frames.has(wire.universe)) wire.send(wire.universe, Buffer.alloc(FULL_FRAME));
    } else {
      const targets = targetsFor();
      const own = ownRoute();
      for (const [universe, buf] of frames) {
        if (own.has(universe) || echoBlocked('artnet', universe)) continue;
        for (const t of targets) artnet.send(t, universe, buf.subarray(0, fp.get(universe) || FULL_FRAME));
      }
    }
    sendExtras(frames, fp);
    stats.lastSend = Date.now();
  }

  // The same frame, out of every other device that has been added. Each send picks the
  // universes it was told to carry — empty means all of them, which is right for a second
  // node mirroring the rig and wrong for a widget, which is one DMX line.
  function sendExtras(frames, fp) {
    const list = allExtras();
    if (!list.length) { if (extraDrivers.size) pruneExtra(); return; }
    pruneExtra();
    for (const send of list) {
      if (!send.enabled) continue;
      const wanted = send.universes.length ? new Set(send.universes) : null;
      if (send.driver === 'artnet') {
        if (!send.targets.length) continue;   // an Art-Net send with nowhere to go is not a send
        for (const [universe, buf] of frames) {
          if (wanted && !wanted.has(universe)) continue;
          if (echoBlocked('artnet', universe)) continue;
          for (const t of send.targets) artnet.send(t, universe, buf.subarray(0, fp.get(universe) || FULL_FRAME));
        }
        continue;
      }
      const drv = extraDriver(send);
      if (!drv) continue;
      if (send.driver === 'sacn') {
        for (const [universe, buf] of frames) {
          if (wanted && !wanted.has(universe)) continue;
          if (echoBlocked('sacn', universe)) continue;
          drv.send(universe, buf);
        }
        continue;
      }
      // A widget carries ONE line. Told which universe, it sends that one and keeps
      // refreshing it even when nothing is patched there yet — a rig that stops receiving
      // frames falls into its built-in programs, and "not patched yet" must not do that.
      const only = send.universes.length ? send.universes[0] : 0;
      const buf = frames.get(only);
      drv.unreachable.clear();
      drv.send(only, buf ? buf.subarray(0, fp.get(only) || FULL_FRAME) : Buffer.alloc(FULL_FRAME));
    }
  }

  function startLoop() {
    clearInterval(timer);
    const hz = Math.max(1, Math.min(44, state.output.refreshHz || 40));
    timer = setInterval(pushFrame, Math.round(1000 / hz));
  }
  startLoop();

  // Poll the configured unicast targets by name as well as broadcasting: if you have typed
  // the node's address in, that is the one address worth asking directly.
  const pollTimer = setInterval(() => {
    artnet.pruneNodes();
    // No point broadcasting discovery on a network that is not carrying the show.
    if (state.output.enabled && state.output.driver !== 'enttec') artnet.poll([...state.output.targets, ...manualIps()]);
  }, 10000);
  const firstPoll = setTimeout(() => { if (state.output.enabled && state.output.driver !== 'enttec') artnet.poll([...state.output.targets, ...manualIps()]); }, 800);

  // ---- http -----------------------------------------------------------------
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
  };

  // Browsers request /favicon.ico no matter what the markup links. Answer quietly rather
  // than logging a 404 on every page load.
  const FAVICON_204 = '/favicon.ico';

  // Big replies are gzipped when the client accepts it. /api/state carries the whole
  // library — 1.9 MB raw, 45 KB gzipped, polled every 1.5 s by every open tab; on venue
  // wifi the raw version was 10 Mbit/s per phone, and phones fell off the desk.
  const GZIP_MIN = 4096;
  function json(res, body, code, req) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
    const accepts = req && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (!accepts || text.length < GZIP_MIN) {
      res.writeHead(code || 200, headers);
      return res.end(text);
    }
    zlib.gzip(text, { level: 1 }, (err, gz) => {
      if (err) { res.writeHead(code || 200, headers); return res.end(text); }
      res.writeHead(code || 200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' });
      res.end(gz);
    });
  }

  // 16MB: a full 500-scene library POSTed to /api/scenes/replace is ~5MB. The old 1MB
  // cap reset the socket mid-upload, which read as a dead server rather than a refusal.
  const BODY_MAX = 16 * 1024 * 1024;

  function readBody(req) {
    return new Promise((resolve, reject) => {
      // Chunks are joined as bytes, then decoded once. Decoding each chunk on its own
      // split multi-byte characters at socket boundaries: a library push turned `›` and
      // `·` in scene names into U+FFFD, silently, and the corruption reached show.json.
      const chunks = [];
      let size = 0;
      let done = false;
      req.on('data', (c) => {
        if (done) return;
        size += c.length;
        if (size > BODY_MAX) {
          done = true;
          const e = new Error(`request body over ${BODY_MAX >> 20} MB`);
          e.status = 413;
          reject(e);
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        if (done) return;
        done = true;
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? JSON.parse(text) : {});
        } catch (e) { reject(e); }
      });
      req.on('error', (e) => { if (!done) { done = true; reject(e); } });
    });
  }

  // Fixture values as stored: a known role name, an integer 0..255. Anything else was
  // reaching the render as NaN and putting that channel at 0 on the wire in silence.
  function sanitizeValues(values) {
    const out = {};
    if (!values || typeof values !== 'object') return out;
    for (const [k, v] of Object.entries(values)) {
      if (typeof k !== 'string' || !k || k.length > 24) continue;
      const n = +v;
      if (!Number.isFinite(n)) continue;
      out[k] = Math.max(0, Math.min(255, Math.round(n)));
    }
    return out;
  }

  // Manual holds as stored: `universe:channel` keys with a real universe and a channel in
  // 1..512, values 0..255. A garbage key used to become a 512-channel universe that was
  // rendered and transmitted every tick for the rest of the run.
  function sanitizeRaw(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [k, v] of Object.entries(raw)) {
      const m = /^(\d{1,5}):(\d{1,3})$/.exec(k);
      if (!m) continue;
      const u = +m[1];
      const ch = +m[2];
      if (u > 32767 || ch < 1 || ch > 512) continue;
      const n = +v;
      if (!Number.isFinite(n)) continue;
      out[`${u}:${ch}`] = Math.max(0, Math.min(255, Math.round(n)));
    }
    return out;
  }

  function sanitizeLimits(l) {
    const out = {};
    for (const k of ['dimMin', 'dimMax', 'panMin', 'panMax', 'tiltMin', 'tiltMax']) {
      if (l[k] != null) out[k] = Math.max(0, Math.min(255, l[k] | 0));
    }
    for (const k of ['invertPan', 'invertTilt', 'swapPT']) {
      if (l[k] != null) out[k] = !!l[k];
    }
    // Trims keep two decimals (0.01 of a step): a light with a fine pan/tilt channel can use
    // them; the limits route rounds them to whole steps for a light without one.
    for (const k of ['panTrim', 'tiltTrim']) {
      if (l[k] != null && Number.isFinite(+l[k])) out[k] = Math.max(-255, Math.min(255, Math.round(+l[k] * 100) / 100));
    }
    return out;
  }

  // A trim as one light can use it: whole steps on an axis with no fine channel to carry the rest.
  function limitsFor(f, lim) {
    const channels = (PROFILES[f.profile] || PROFILES.rgb).channels;
    const out = { ...lim };
    for (const axis of ['pan', 'tilt']) {
      const k = axis + 'Trim';
      if (out[k] != null && !fineRoleIn(channels, axis)) out[k] = Math.round(out[k]);
    }
    return out;
  }

  // One manual channel override. Out-of-range channels are dropped rather than stored:
  // render ignores them anyway, and letting them accumulate would quietly bloat show.json
  // with keys that can never do anything.
  // `owner` is the caller's tag (holds.js): a value takes the channel for it, a release
  // lets go only of a channel it holds. Returns the holder a release was refused for.
  // THE ROOM'S FLASH RULE FOR THE api/raw HOLDS (PR #1397 round 4, R3-I1; WCAG 2.3.1): no more than 3 flashes a second.
  // SINCE 2026-11-27 (owner N7618, "i dont want any limits") THIS RULE IS A DESK SETTING, OFF BY DEFAULT: output.strobeLimit
  // (POST api/output {strobeLimit:true}). Off = no cap on raw strobe, no rise limit; on = everything below, as it was.
  // SCOPE (R4-I1): ONLY api/raw (the APC40 hits and any raw client). NOT capped here, on purpose (the owner answered N7618, 2026-11-27:
  // no limits at all, so with the setting off nothing is capped): api/fixture values, scene recall, cue GO, looks/fire.
  // The page caps its own strobe, but any client can POST api/raw, so the desk holds the line itself, two ways:
  //  1. a raw write to a `strobe`-role channel is capped like the page's capStrobeDmx: DMX 4-103 (the 1-20 Hz band of the
  //     BAR1240PIX57) is written as at most 14 (= 2.92 Hz), a value past the band as 0 (open), 0-3 stay open;
  //  2. a fixture takes at most RAW_RISES_PER_S rising edges a second on its light channels through api/raw (a value
  //     crossing up through 128); the next one inside the same second is refused as 'rate' and the channel stays as it was.
  const RAW_STROBE_LO = 4, RAW_STROBE_HI = 103, RAW_STROBE_CAP = 14;
  const RAW_RISES_PER_S = 3;
  const RAW_RISE_GAP_MS = 334;
  const FLASH_LEASE_MS = 3000;       // a software-strobe hit lives this long after its last api/fx call
  const riseLog = new Map();          // 'universe:address' -> [ms of recent rising edges]
  function rawFixtureAt(universe, ch) {
    const u = Math.max(0, Math.min(32767, universe | 0));
    for (const f of state.fixtures) {
      if ((f.universe | 0) !== u) continue;
      const p = PROFILES[f.profile];
      const i = ch - (f.address | 0);
      if (p && i >= 0 && i < p.channels.length) return { f, role: p.channels[i] };
    }
    return null;
  }
  function capRawStrobe(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0) return 0;
    if (!state.output.strobeLimit) return Math.min(255, n);   // N7618: no cap, the lamp's own strobe channel decides
    if (n < RAW_STROBE_LO) return n;
    if (n > RAW_STROBE_HI) return 0;
    return Math.min(n, RAW_STROBE_CAP);
  }
  // The channels of one request that would go over the rise limit. A fixture counts once per request (a hit raises its
  // dimmer and colours together = one flash).
  function rawRiseRefusals(list, now) {
    const refuse = new Set();
    const seen = new Map();            // fixture key -> allowed (true) / refused (false) for this request
    list.forEach((c, idx) => {
      const ch = c ? c.channel | 0 : 0;
      if (ch < 1 || ch > 512 || c.value == null || c.value < 128) return;
      const hit = rawFixtureAt(c.universe, ch);
      if (!hit) return;
      const kind = roleKind(hit.role);
      if (kind !== 'level' && kind !== 'emitter') return;
      const prev = state.raw[Math.max(0, Math.min(32767, c.universe | 0)) + ':' + ch];
      if (prev != null && prev >= 128) return;                   // already up: not a new flash
      const fk = (hit.f.universe | 0) + ':' + (hit.f.address | 0);
      if (!seen.has(fk)) {
        const log = (riseLog.get(fk) || []).filter((t) => now - t < 1000);
        // at most 3 in any second AND spaced (>= 334 ms apart), so the flashes read as a 3 Hz strobe, not a burst (R4-L5)
        const ok = log.length < RAW_RISES_PER_S && (!log.length || now - log[log.length - 1] >= RAW_RISE_GAP_MS);
        if (ok) log.push(now);
        riseLog.set(fk, log);
        seen.set(fk, ok);
      }
      if (!seen.get(fk)) refuse.add(idx);
    });
    return refuse;
  }
  function setRaw(universe, channel, value, owner, all) {
    const ch = channel | 0;
    if (ch < 1 || ch > 512) return null;
    const key = Math.max(0, Math.min(32767, universe | 0)) + ':' + ch;
    if (value == null || value < 0) {
      const r = holds.release(state, key, owner, all);
      return r === 'released' || r === 'free' ? null : r;
    }
    let v = Math.max(0, Math.min(255, value | 0));
    const hit = rawFixtureAt(universe, ch);
    if (hit && hit.role === 'strobe') v = capRawStrobe(v);
    holds.hold(state, key, v, owner);
    return null;
  }

  function snapshot() {
    const out = {};
    for (const [u, buf] of engine.toBuffers()) out[u] = Array.from(buf);
    return out;
  }

  // The scenes are the bulk of /api/state and change only through routes, every one of
  // which calls save(). Their JSON is built once per change and spliced in as text, so a
  // poll costs the small part — fixtures, status, the dmx snapshot — not 15 ms of
  // stringifying 600 scenes per tab per poll on the thread that runs the DMX loop.
  let sceneJsonCache = { version: -1, text: '[]' };
  const SCENES_PLACEHOLDER = '\u0000scenes\u0000';
  const SCENES_TOKEN = JSON.stringify(SCENES_PLACEHOLDER);
  function scenesJson() {
    if (sceneJsonCache.version === stateVersion) return sceneJsonCache.text;
    const patched = new Set(state.fixtures.map((f) => f.id));
    const text = JSON.stringify(state.scenes.map((s) => {
      const live = s.fixtures.filter((sf) => patched.has(sf.id)).length;
      return Object.assign({}, s, { live, missing: s.fixtures.length - live });
    }));
    sceneJsonCache = { version: stateVersion, text };
    return text;
  }
  // GET /api/state. `have` is the looksRev a page already holds: when it is still current the reply
  // leaves looks out (and does not stringify them); looksRev is always in the reply.
  function publicStateJson(have) {
    const text = looksJson();
    const skip = have != null && have !== '' && Number(have) === looksRev;
    const parts = Object.assign(publicState(false), { scenes: SCENES_PLACEHOLDER, looks: LOOKS_PLACEHOLDER, looksRev });
    if (skip) delete parts.looks;
    let body = JSON.stringify(parts);
    body = body.replace(SCENES_TOKEN, () => scenesJson());
    if (!skip) body = body.replace(LOOKS_TOKEN, () => text);
    return body;
  }

  // One answer per route (outputStatus.js): ok | unreachable | off, with the reason in words, for the
  // main output and every extra device. The page shows it; nothing sends into a dead route in silence.
  function outputBus() {
    const o = state.output;
    const main = o.driver === 'enttec' ? { serial: enttec ? enttec.status() : null, serialPort: o.serialPort }
      : o.driver === 'sacn' ? { ready: offline || !!(sacn && sacn.ready), lastError: sacn && sacn.lastError, lastErrorAt: sacn && sacn.lastErrorAt, targets: o.targets }
      : { ready: offline || !!artnet.ready, lastError: artnet.lastError, lastErrorAt: artnet.lastErrorAt, targets: o.mode === 'unicast' ? o.targets : [], networks: o.mode === 'unicast' ? [] : bcPlan().use, excluded: o.mode === 'unicast' ? [] : bcPlan().excluded };
    const routes = [{ id: 'main', name: 'Output', driver: o.driver, enabled: !!o.enabled, ...main }];
    for (const s of allExtras()) {
      const held = extraDrivers.get(s.id);
      const d = held ? held.drv : null;
      const st = d && d.status ? d.status() : null;
      routes.push({
        id: s.id, name: s.name || s.id, driver: s.driver, enabled: !!s.enabled, targets: s.targets, serialPort: s.serialPort,
        ...(s.driver === 'enttec' ? { serial: st } : s.driver === 'sacn' ? { ready: offline || !!(d && d.ready), lastError: d && d.lastError, lastErrorAt: d && d.lastErrorAt }
          : { ready: offline || !!artnet.ready, lastError: artnet.lastError, lastErrorAt: artnet.lastErrorAt })
      });
    }
    return busStatus(routes, nodeList());
  }

  function summary() {
    const active = state.activeScene ? state.scenes.find((s) => s.id === state.activeScene) : null;
    const ser = enttec ? enttec.status() : null;
    return {
      master: state.master,
      blackout: state.blackout,
      activeScene: state.activeScene,
      activeSceneName: active ? active.name : null,
      fading: !!engine.fade,
      fx: { mode: state.fx.mode, bpm: state.fx.bpm, depth: state.fx.depth, enabled: !!state.fx.enabled },
      chase: { enabled: !!state.chase.enabled, index: engine.chase.index, count: state.chase.sceneIds.length },
      fixtures: state.fixtures.length,
      strips: state.strips.length,
      scenes: state.scenes.length,
      looks: state.looks.length,
      layers: state.layers.map((l) => ({ id: l.id, name: l.name, on: l.on, level: l.level, lookId: l.lookId })),
      cues: cueRunner.brief(),
      universes: engine.universes(),
      // Which fixtures are flashing to be found, right now. The page paints them so the
      // operator can tell the desk is doing what they asked while they look at the rig.
      identifying: Object.entries(state.identify || {}).filter(([, t]) => t > Date.now()).map(([id]) => id),
      output: {
        driver: state.output.driver,
        enabled: !!state.output.enabled,
        connected: state.output.driver === 'enttec' ? !!(ser && ser.connected)
          : state.output.driver === 'sacn' ? !!(sacn && sacn.ready) : !!artnet.ready,
        packetsSent: enttec ? enttec.packetsSent : sacn ? sacn.packetsSent : artnet.packetsSent,
        lastError: enttec ? enttec.lastError : sacn ? sacn.lastError : artnet.lastError,
        lanAllowed,
        bus: outputBus(),
        // Art-Net nodes that answered a poll in the last minute: a rig is plugged in and listening.
        // The install's automatic update reads it (scripts/di/autoupdate.mjs deskLit) and waits
        // while the desk lights a rig, so an update never darkens a room in use (2026-12-07, N8808).
        // Another di desk with Input on answers polls too ("… di.iiii lighting desk (visualiser)", dmxin-net.js): not a rig.
        answering: artnet.nodeList().filter((n) => n.ageMs != null && n.ageMs < 60000 && !/di\.iiii lighting desk/.test(n.longName || '')).length,
      },
      input: inputSummary(),
    };
  }

  // One line anybody can read: what the input is doing, or why it is not.
  function inputSummary() {
    const cfg = input.merger.config;
    if (!cfg.enabled) return { enabled: false, text: 'Input off' };
    const st = input.status();
    const live = st.lines.filter((l) => l.state === 'live');
    const held = st.lines.filter((l) => l.state === 'held');
    const names = [...new Set(live.flatMap((l) => l.sources.filter((s) => s.winning).map((s) => s.name || s.ip)))];
    const broken = st.listening.filter((l) => !l.ok && l.error);
    let text;
    let level = 'ok';
    if (!st.listening.length) { text = 'Input on, but listening on nothing — choose an interface'; level = 'warn'; }
    else if (broken.length) { text = 'Input cannot listen: ' + broken.map((b) => `${b.address}:${b.port} ${b.error}`).join('; '); level = 'error'; }
    else if (live.length) text = 'Following ' + names.join(', ') + ` on ${live.length} of ${st.lines.length} universe${st.lines.length === 1 ? '' : 's'}`;
    else {
      const last = Math.max(0, ...st.lines.map((l) => l.lastAt || 0));
      text = held.length ? 'No signal — holding the last look since ' + new Date(last).toLocaleTimeString()
        : last ? 'No signal since ' + new Date(last).toLocaleTimeString() + ' — the desk has the rig'
          : 'Listening — no signal yet';
      level = 'warn';
    }
    if (!cfg.universes.length) { text = 'Input on, but no universe chosen to listen to'; level = 'warn'; }
    if (st.unlistened.length) text += ' · also arriving, not listened to: ' + st.unlistened.map((u) => 'Universe ' + (u.universe + 1)).join(', ');
    return { enabled: true, text, level, live: live.length, universes: cfg.universes.length };
  }

  // Group faders: [{id, name, fixtureIds, level 0..255, pan/tilt -255..255}], at most 16. A missing number is the
  // neutral one (full, no offset), never 0: a fader that came back from disk at 0 would be a group gone dark.
  function sanitizeSubmasters(list) {
    if (!Array.isArray(list)) return [];
    const num = (v, lo, hi, d) => (v != null && v !== '' && Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);
    const out = [];
    const seen = new Set();
    for (const s of list.slice(0, 16)) {
      if (!s || typeof s !== 'object') continue;
      const id = String(s.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const ids = (Array.isArray(s.fixtureIds) ? s.fixtureIds : []).filter((x) => typeof x === 'string' && x && x.length <= 64);
      out.push({
        id, name: String(s.name || id).slice(0, 40), fixtureIds: [...new Set(ids)].slice(0, 512),
        level: num(s.level, 0, 255, 255), pan: num(s.pan, -255, 255, 0), tilt: num(s.tilt, -255, 255, 0),
      });
    }
    return out;
  }

  // {maps: [...]} of flat objects — strings, finite numbers, booleans — nothing nested,
  // nothing long. The MIDI page owns the meaning of the fields; the server keeps them.
  function sanitizeMidi(midi) {
    if (!midi || typeof midi !== 'object' || !Array.isArray(midi.maps)) return null;
    if (midi.maps.length > 400) return null;
    const maps = [];
    for (const m of midi.maps) {
      if (!m || typeof m !== 'object') return null;
      const out = {};
      for (const [k, v] of Object.entries(m)) {
        if (typeof k !== 'string' || k.length > 32) return null;
        if (typeof v === 'string') { if (v.length > 120) return null; out[k] = v; }
        else if (typeof v === 'number') { if (!Number.isFinite(v)) return null; out[k] = v; }
        else if (typeof v === 'boolean' || v === null) out[k] = v;
        else return null;
      }
      maps.push(out);
    }
    return { maps };
  }

  function publicState(withScenes = true) {
    const patched = new Set(state.fixtures.map((f) => f.id));
    return Object.assign({}, state, {
      now: nowOnDesk(),
      onAir: onAirNow(),
      live: publicLive(engine.k2, Date.now()),
      // Who holds each manual channel (holds.js), filled in for a show that predates tags.
      rawOwners: holds.sanitizeRawOwners(state.rawOwners, state.raw),
      // How much of each scene still exists. Recall skips fixtures that have been unpatched,
      // so a scene saved against a rig that has since been repatched recalls silently and
      // does nothing at all — which reads as a broken button. The counts let the interface
      // say so instead. Pruning the dead entries would be worse: it would quietly rewrite
      // looks she saved, and they come back if the fixtures are ever restored.
      scenes: !withScenes ? [] : state.scenes.map((s) => {
        const live = s.fixtures.filter((sf) => patched.has(sf.id)).length;
        return Object.assign({}, s, { live, missing: s.fixtures.length - live });
      }),
      // `custom` tells the interface which ones can be edited or deleted; the built-ins
      // cannot be, so the library can hide those controls rather than offering them and
      // then refusing.
      // The strips with their plan (which universes, which channels) so the page can draw them from the live DMX it already holds.
      strips: state.strips.map(strips.describe),
      profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) =>
        [k, { label: v.label, channels: v.channels, cat: v.cat, custom: !!v.custom, labels: v.labels }])),
      // What each channel role IS, so the interface can ask rather than keep its own copy.
      roleKinds: roleKinds(),
      // The fine partner names of pan and tilt (roles.js), so the page offers fractional trims
      // exactly where the renderer has a fine byte to put them in.
      fineNames: FINE_NAMES,
      // Profiles patched on fixtures whose channels are ALL generic (c1, c2, ...): pure
      // mode-switch banks with no dimmer or emitter, which blackout deliberately cannot
      // touch (scaling a mode switch changes the mode). Empty on the current rig — the
      // laser grew a real dimmer channel — but published so the UI can warn the moment
      // such a profile is ever patched again.
      blackoutBlind: [...new Set(state.fixtures
        .filter((f) => isGenericChannels((PROFILES[f.profile] || PROFILES.rgb).channels))
        .map((f) => f.profile))],
      // Same rule for the effects: the pads are built from this list, so an effect added to
      // fx.js appears on the page without anyone remembering to add it twice.
      fxModes: FX_MODES,
      bankColors: BANK_COLORS,
      fxSpatial: FX_SPATIAL,
      fanStyles: FAN_STYLES,
      lfoWaves: LFO_WAVES,
      audioModes: AUDIO_MODES,
      // Live audio input is non-enumerable on `state` (so it never persists); the page
      // still gets a snapshot. `fresh` is the same 1.5s staleness gate the engine applies.
      audio: {
        fresh: (Date.now() - (state.audio.lastAt || 0)) < 1500,
        level: state.audio.level, low: state.audio.low,
        mid: state.audio.mid, high: state.audio.high,
        bpm: state.audio.bpm,
      },
      cue: engine.cues.status(),          // the running follow sequence: step, total, time left
      videoLive: pixelStatus(state),      // is a page sending video pixels right now, how many lights, how fast
      colorFxModes: COLORFX_MODES,
      objectKinds: OBJECT_KINDS,
      // The desk's clock, for the stage view's object/video animation and the follow countdown
      // (a phone's clock can be seconds out). Not `now`: that is what is on the desk (nowOnDesk).
      serverNow: Date.now(),
      status: {
        // Whether the show is safely on disk (see saveSoon): the page says "not saved —
        // retrying" while ok is false.
        save: { ...saveStatus },
        // Which fixtures are flashing to be found. Live-only, like the audio levels
        // above it — the page paints the row so the desk visibly agrees with what the
        // operator asked for while they are turned round looking at the rig.
        identifying: Object.entries(state.identify || {}).filter(([, t]) => t > Date.now()).map(([id]) => id),
        // Which lights are swinging for a test move, and on which axis: { id: 'pan' | 'tilt' }.
        testMoving: ((now) => Object.fromEntries(Object.entries(state.testMove || {})
          .filter(([, e]) => testMoveLive(e, now)).map(([id, e]) => [id, e.until > now ? e.axis : e.prev.axis])))(Date.now()),
        nodes: nodeList(),
        interfaces: localAddresses(),
        broadcast: bcPlan().use,
        broadcastExcluded: bcPlan().excluded,
        // Whichever driver is live owns the counters the interface shows, so a frozen rig
        // reads as a frozen count on the page rather than an Art-Net count ticking happily
        // up while nothing leaves the serial port.
        driver: state.output.driver,
        sacn: sacn ? sacn.status() : null,
        outputEnabled: !!state.output.enabled,
        bus: outputBus(),
        lanAllowed,
        listen: listen ? listen() : null,
        serial: enttec ? enttec.status() : null,
        input: Object.assign(input.status(), { summary: inputSummary(), lanAllowed }),
        // Every other device, and whether it is actually connected. A second widget that
        // will not open has to be visible as a dead line here, not as a dark half of the
        // rig nobody can explain.
        extra: (state.output.extra || []).map((s) => {
          const held = extraDrivers.get(s.id);
          const st = held && held.drv.status ? held.drv.status() : null;
          return {
            id: s.id, name: s.name, driver: s.driver, enabled: s.enabled,
            universes: s.universes, targets: s.targets, serialPort: s.serialPort, priority: s.priority,
            connected: s.driver === 'artnet' ? !!s.targets.length : !!(st && (st.connected || st.ready)),
            packetsSent: st ? st.packetsSent : null,
            lastError: st ? st.lastError : null,
          };
        }),
        serialPorts: listPorts(),
        packetsSent: enttec ? enttec.packetsSent : sacn ? sacn.packetsSent : artnet.packetsSent,
        lastError: enttec ? enttec.lastError : sacn ? sacn.lastError : artnet.lastError,
        universes: engine.universes(),
        fading: !!engine.fade,
        chaseIndex: engine.chase.index,
      },
      dmx: snapshot(),
      show: showInfo(),
    });
  }

  // The camera page: a v4l2 camera named in <data dir>/camera.json, opened only while a page
  // asks for frames (camera.js). Machine-level, so it is not part of any show.
  const camera = opts.camera || createCamera({ dataDir: DATA, log });

  const routes = {

    // The camera routes have the SAME access rule as the desk's own read routes (GET /api/state, /api/cues):
    // none of their own. Who may reach the desk is decided where it is mounted (serverXR requireLocalRuntime,
    // loopback or DI_ALLOW_LAN_DEVICES, through the proxy chain), so a phone that reaches the desk through the
    // gateway reaches the camera too. The laser guard (ownPageRefusal) is not used: a camera is not a laser.
    'GET /api/camera': (req, res) => json(res, camera.status()),
    'POST /api/camera/config': (req, res, body) => json(res, camera.configure(body)),
    // One JPEG, the newest. The page asks about twice a second at most while it is open (a viewer
    // asking faster gets 429, camera.js viewerFps); asking is what keeps the camera open, and a
    // camera nobody asks of is let go after ~10 s. A frame older than staleMs is a 503 "stalled"
    // with its age; the headers carry the frame's age and number so a page counts only new frames.
    'GET /api/camera/frame': async (req, res) => {
      const f = await camera.frame(req.ip || (req.socket && req.socket.remoteAddress))   // the real client: behind the gateway every socket is 127.0.0.1;
      if (f.error) {
        const status = f.code === 'unconfigured' ? 404 : f.code === 'rate' ? 429 : 503;
        const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
        if (f.code === 'rate') headers['retry-after'] = String(Math.max(1, Math.ceil((f.retryMs || 500) / 1000)));
        res.writeHead(status, headers);
        return res.end(JSON.stringify({ error: f.error, code: f.code, ageMs: f.ageMs, retryMs: f.retryMs }));
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'content-length': f.buf.length, 'x-frame-age': String(Date.now() - f.at), 'x-frame-seq': String(f.seq) });
      return res.end(f.buf);
    },

    'GET /api/onair': (req, res) => json(res, onAirNow(), 200, req),

    'GET /api/state': (req, res) => json(res, publicStateJson(new URL(req.url, 'http://localhost').searchParams.get('looksRev')), 200, req),

    // Which show this desk is running, where its file is, and whether the one offer a
    // new space's empty show gets applies. Answered whichever show a page asked for.
    'GET /api/show': (req, res) => json(res, showInfo()),

    // Load a show: {space: '<id>'} for that space's, {space: null} for this machine's
    // own. A page opened for a space sends nothing and gets its own. With output ON
    // this changes the room, so it is refused unless the caller says {live: true} —
    // the button the operator pressed, never a page opening by itself.
    'POST /api/show/open': async (req, res, body) => {
      const want = body && body.space !== undefined ? body.space : req.showKey;
      let next;
      if (want === null || want === undefined || want === '') next = { space: null, label: null, dir: DATA };
      else {
        if (typeof want !== 'string' || !SPACE_ID.test(want)) return json(res, { error: `"${String(want).slice(0, 60)}" is not the name of a space` }, 400);
        if (!spaces) return json(res, { error: 'This desk keeps one show of its own; it has no spaces.' }, 404);
        const found = await spaces.find(want);
        if (!found) return json(res, { error: `There is no space called "${want}" on this di.iiii.` }, 404);
        next = { space: want, label: String(found.label || want).slice(0, 80), dir: spaces.dir(want) };
      }
      if (next.space === show.space) {
        if (next.label && next.label !== show.label) { show.label = next.label; rememberLoaded(); }
        return json(res, { ok: true, show: showInfo() });
      }
      if (state.output.enabled && !(body && body.live === true)) {
        return json(res, {
          error: 'Output is on: loading another show changes the lights in the room.',
          code: 'live', show: showInfo(),
        }, 409);
      }
      switchShow(next);
      json(res, { ok: true, show: showInfo() });
    },

    // THE ONE MIGRATION, and it is a copy. A space whose show was never saved can take
    // this machine's own show as its starting point. The machine's file is read, never
    // moved or changed; the space gets a file of its own, without the rig (which stays
    // the machine's). Nothing does this by itself — a person presses the button. Undo:
    // delete the space's show file (docs/architecture/LIGHTING_SHOW_PORTABILITY.md).
    'POST /api/show/copy-machine': (req, res, body) => {
      if (!show.space) return json(res, { error: "This desk is running this machine's own show; there is no space to copy it to." }, 400);
      const target = body && body.space ? body.space : req.showKey;
      if (target && target !== show.space) {
        return json(res, { error: `This desk is running ${who()}, not ${target}'s.`, code: 'other-show', show: showInfo() }, 409);
      }
      if (fs.existsSync(showFile()) || !isEmptyShow(state)) {
        return json(res, { error: `${show.label || show.space} already has a light show of its own. Nothing was copied.` }, 409);
      }
      let disk;
      try { disk = readShow(DATA); } catch (e) { return json(res, { error: 'This machine has no show of its own to copy.' }, 404); }
      // Whatever the empty space show had pending is dropped: the copy is its first save.
      clearTimeout(saveTimer); saveTimer = null; dirty = false; showWriteGen++; asyncOwes = false;
      writeWhole(showFile(), JSON.stringify(withoutRig(disk)));
      switchShow({ ...show });   // and loaded back from the file just written
      log('  copied this machine\'s show to ' + showFile() + ' (' + MACHINE_SHOW + ' is unchanged)');
      json(res, {
        ok: true, show: showInfo(), from: MACHINE_SHOW, to: showFile(),
        copied: { fixtures: state.fixtures.length, scenes: state.scenes.length, looks: state.looks.length },
      });
    },

    // The cheap read: a few hundred bytes for anything that polls fast — the graph's
    // DMX Out node, a phone strip, an AI director. /api/state is the whole library.
    'GET /api/summary': (req, res) => json(res, summary()),
    // The show clock, as small as it can be, because a follower asks every
    // second (src/perform/useShowClock.js): tempo and WHERE the beat is
    // (epoch, this machine's ms), and this machine's time at the moment of the
    // reply, so the follower can take its own clock's offset from it
    // (Cristian's method; src/perform/showClock.js). Master and blackout ride
    // along for the Master window, which would otherwise poll a second route.
    'GET /api/clock': (req, res) => {
      const g = beatGrid(state.fx, Date.now());
      json(res, {
        up: true,
        bpm: g.bpm,
        epoch: g.epoch,
        beatsPerBar: BEATS_PER_BAR,
        master: state.master,
        blackout: !!state.blackout,
        show: show.space || null,
        now: Date.now(),
      });
    },

    // Scene names and health only — what a picker needs, ~50 bytes a scene.
    'GET /api/scenes/summary': (req, res) => {
      const patched = new Set(state.fixtures.map((f) => f.id));
      json(res, { scenes: state.scenes.map((s) => {
        const live = s.fixtures.filter((sf) => patched.has(sf.id)).length;
        return { id: s.id, name: s.name, fadeMs: s.fadeMs, live, missing: s.fixtures.length - live };
      }) });
    },

    // The content library. A look is a list of steps: one step is a scene or a palette,
    // two or more are a chase or a wave, and a value may point at another look.
    'GET /api/looks': (req, res) => json(res, { looks: state.looks, kinds: LOOK_KINDS, scopes: LOOK_SCOPES, spatial: LOOK_SPATIAL }, 200, req),
    'POST /api/looks': (req, res, body) => {
      const looks = sanitizeLooks(body.looks);
      if (!looks) return json(res, { error: 'looks must be a list, each with an id and at least one step' }, 400);
      const had = new Set(state.looks.map((l) => l.id));
      state.looks = looks;
      state.padOrder = sanitizePadOrder(state.padOrder, looks);   // ids that vanished leave an empty slot, nothing moves
      if (state.padOrder && looks.some((l) => !had.has(l.id))) {
        const sc = looks.map(lookBrightness);   // once: the looks are heavy
        looks.forEach((l, i) => { if (!had.has(l.id)) state.padOrder = placeLook(state.padOrder, looks, l, sc); });
      }
      // No pushFrame: replacing the library is a data change. A layer pointing at a look
      // that just vanished simply stops contributing on the next tick, which is the
      // honest behaviour — nothing snaps and nothing is quietly held.
      save(); json(res, { ok: true, count: looks.length });
    },

    // The fixture library. Patching by name instead of by channel order: the catalogue
    // is fetched when asked for and cached beside the show, so a venue with no internet
    // still has whatever it imported before. See library.js.
    'GET /api/library': async (req, res) => {
      const { value, from, warning } = await library.manufacturers(LIBRARY_DIR);
      const list = Object.entries(value).map(([key, m]) => ({ key, name: m.name, fixtures: m.fixtureCount || 0 }))
        .filter((m) => m.fixtures > 0)
        .sort((a, b) => a.name.localeCompare(b.name));
      json(res, { manufacturers: list, from, warning }, 200, req);
    },
    'GET /api/library/manufacturer': async (req, res) => {
      const key = new URL(req.url, 'http://localhost').searchParams.get('key') || '';
      const { value, from, warning } = await library.manufacturer(LIBRARY_DIR, key);
      json(res, { name: value.name, key: value.key, fixtures: value.fixtures || [], from, warning }, 200, req);
    },
    // What a fixture would become before anyone commits to it: its modes, and the roles
    // each mode maps onto. A patch is hard to undo; looking first is cheap.
    'GET /api/library/fixture': async (req, res) => {
      const params = new URL(req.url, 'http://localhost').searchParams;
      const { value, from, warning } = await library.fixture(LIBRARY_DIR, params.get('manufacturer') || '', params.get('key') || '');
      json(res, { ...library.describe(value), from, warning }, 200, req);
    },
    'POST /api/library/import': async (req, res, body) => {
      const { value } = await library.fixture(LIBRARY_DIR, body.manufacturer, body.key);
      const profile = library.toProfile(value, Math.max(0, Math.round(+body.mode || 0)), {
        taken: (name) => !!PROFILES[name],
      });
      const name = addProfile(profile.name, profile.channels, { cat: profile.cat, defaults: profile.defaults });
      state.customProfiles = customProfiles();
      save();
      json(res, { ok: true, name, profile: PROFILES[name], source: profile.source });
    },

    // Fan: one gesture, N related values across the selection, in the order the
    // interface sent them. The output is plain static values on the fixtures — nothing
    // keeps running afterwards — so it records into a look like anything else.
    'POST /api/fan': (req, res, body) => {
      const role = typeof body.role === 'string' ? body.role : '';
      if (!role) return json(res, { error: 'name the attribute to fan' }, 400);
      const ids = Array.isArray(body.fixtures) && body.fixtures.length ? body.fixtures : state.fixtures.map((f) => f.id);
      // Selection ORDER is the whole input: a fan across the rig left to right and the
      // same fan in patch order are different looks, and the caller decides which.
      const chosen = ids.map((id) => state.fixtures.find((f) => f.id === id)).filter(Boolean);
      if (!chosen.length) return json(res, { error: 'no such fixtures' }, 404);
      const style = FAN_STYLES.includes(body.style) ? body.style : 'line';
      const from = Math.max(0, Math.min(255, Math.round(+body.from || 0)));
      const to = Math.max(0, Math.min(255, Math.round(body.to == null ? 255 : +body.to)));
      const values = fanValues(chosen.length, from, to, {
        style,
        groups: Math.max(2, Math.min(64, Math.round(+body.groups || 2))),
        seed: Math.max(0, Math.min(32767, Math.round(+body.seed || 1))),
      });
      chosen.forEach((f, i) => {
        // Only a role the fixture actually has: fanning tilt across a rig that is half
        // washes must move the heads and leave the washes alone, not invent a channel.
        const profile = PROFILES[f.profile] || PROFILES.rgb;
        if (profile.channels.includes(role)) f.values[role] = values[i];
      });
      state.activeScene = null;
      engine.cancelFade(); save(); pushFrame();
      json(res, { ok: true, style, values, fixtures: chosen.length });
    },

    // Record: the stage as it stands right now becomes a look. This is the verb every
    // desk in the audit has and calls Record or Store — with `kind` it stores only that
    // lane, which is how a colour palette gets made without touching the heads.
    'POST /api/looks/capture': (req, res, body) => {
      const kind = LOOK_KINDS.includes(body.kind) ? body.kind : 'all';
      const chosen = Array.isArray(body.fixtures) && body.fixtures.length
        ? state.fixtures.filter((f) => body.fixtures.includes(f.id))
        : state.fixtures;
      if (!chosen.length) return json(res, { error: 'nothing patched to record' }, 400);
      // Recorded through the mask, not merely rendered through it. A colour palette
      // that quietly held pan and tilt would be a palette that lies about itself, and
      // recalling it later would swing the heads for a reason nobody could see.
      const values = {};
      for (const f of chosen) {
        const cell = {};
        for (const [role, v] of Object.entries(f.values)) if (kindAllows(kind, role)) cell[role] = v;
        if (Object.keys(cell).length) values[f.id] = cell;
      }
      const look = sanitizeLook({
        id: body.id || `lk${Date.now().toString(36)}${(nextLookId++).toString(36)}`,
        name: body.name || `Look ${state.looks.length + 1}`,
        kind,
        fixtures: chosen.map((f) => f.id),
        steps: [{ values }],
      });
      if (!look) return json(res, { error: 'nothing in that lane to record' }, 400);
      putLook(look);
      save(); json(res, { ok: true, look });
    },

    // One look at a time. The replace-whole route is for a tool pushing a library; a
    // person editing one look must not have to send the other five hundred, and two
    // people on two phones must not overwrite each other.
    'POST /api/looks/add': (req, res, body) => {
      const look = sanitizeLook(body.look);
      if (!look) return json(res, { error: 'a look needs an id and at least one step' }, 400);
      putLook(look);
      save(); json(res, { ok: true, look });
    },
    'POST /api/looks/remove': (req, res, body) => {
      const before = state.looks.length;
      state.looks = state.looks.filter((l) => l.id !== body.id);
      if (state.looks.length === before) return json(res, { error: 'no such look' }, 404);
      // A layer left pointing at nothing is emptied rather than deleted: the operator
      // put that layer there, and its fader keeps its place in the stack.
      state.padOrder = sanitizePadOrder(state.padOrder, state.looks);   // its pad goes empty, the others stay
      let emptied = 0;
      for (const layer of state.layers) if (layer.lookId === body.id) { layer.lookId = null; emptied++; }
      save(); pushFrame(); json(res, { ok: true, emptied });
    },

    // Fire a look from outside the desk — a map cue, a graph node, a phone. A look is
    // content, not a state, so firing it means putting it ON something: one dedicated
    // layer that outside callers drive, created on first use and visible in the stack
    // like any other. Fire look A then look B and the layer holds B, which is the
    // one-clip-per-layer rule the whole interface already reads by.
    // QUANTISED FIRING. A finger lands where it lands; the music does not. `quantize:
    // 'beat'` or `'bar'` holds the change until the next boundary of the desk's tempo
    // grid, which is the difference between a light change that is in the track and one
    // that is merely near it. The reply says when it will land, so the interface can show
    // the wait rather than looking like it ignored the press. 'off' (the default) is
    // immediate, exactly as before.
    'POST /api/looks/fire': (req, res, body) => {
      const look = state.looks.find((l) => l.id === body.id);
      if (!look) return json(res, { error: 'no such look' }, 404);
      // `autoplayOff: true`: the press also turns play-in-order off (the owner's rule, cuerun.js 2026-10-09), in this one
      // call: a pad used to send api/cues/autoplay first, a second request that waited its turn behind the pad queue.
      // Only when it is on, so a press that leaves it off saves nothing extra.
      if (body.autoplayOff === true && (cueRunner.brief() || {}).autoplay) cueRunner.setAutoplay(false);
      const wait = quantiseWait(body.quantize);
      if (wait > 0) {
        const at = Date.now() + wait;
        pending.push(setTimeout(() => { fireLook(look, body); }, wait));
        return json(res, { ok: true, look: { id: look.id, name: look.name }, quantized: body.quantize, at, inMs: wait });
      }
      json(res, { ok: true, look: { id: look.id, name: look.name }, layer: fireLook(look, body) });
    },

    // What an outside caller may fire, in one list: the looks and the scenes, each
    // saying which it is. A picker should not have to know the desk's history to offer
    // both, and a cue that names one must be able to tell them apart.
    'GET /api/fireable': (req, res) => {
      const patched = new Set(state.fixtures.map((f) => f.id));
      json(res, {
        looks: state.looks.map((l) => ({ id: l.id, name: l.name, kind: l.kind, steps: l.steps.length })),
        scenes: state.scenes.map((s) => {
          const live = s.fixtures.filter((sf) => patched.has(sf.id)).length;
          return { id: s.id, name: s.name, fadeMs: s.fadeMs, live, missing: s.fixtures.length - live };
        }),
      }, 200, req);
    },

    // The stack. Bottom to top by priority; each layer contributes what its mask allows.
    'GET /api/layers': (req, res) => json(res, { layers: state.layers, merges: LAYER_MERGES }, 200, req),
    'POST /api/layers/add': (req, res, body) => {
      if (state.layers.length >= 64) return json(res, { error: 'that is as many layers as the stack holds' }, 400);
      const top = state.layers.reduce((n, l) => Math.max(n, l.priority), 0);
      const layer = sanitizeLayer({
        id: `ly${Date.now().toString(36)}${(nextLayerId++).toString(36)}`,
        name: body.name || `Layer ${state.layers.length + 1}`,
        lookId: body.lookId || null,
        // A new layer arrives at the top of the stack and OFF the rig: nothing an
        // operator adds mid-show may change the room before they touch its fader.
        level: body.level != null ? body.level : 0,
        priority: top + 1,
        mask: body.mask,
        merge: body.merge,
      });
      state.layers.push(layer);
      save(); json(res, { ok: true, layer });
    },
    'POST /api/layers/remove': (req, res, body) => {
      const before = state.layers.length;
      state.layers = state.layers.filter((l) => l.id !== body.id);
      if (state.layers.length === before) return json(res, { error: 'no such layer' }, 404);
      save(); pushFrame(); json(res, { ok: true });
    },
    'POST /api/layers': (req, res, body) => {
      const layers = sanitizeLayers(body.layers);
      if (!layers) return json(res, { error: 'layers must be a list, each with an id' }, 400);
      state.layers = layers;
      save(); pushFrame(); json(res, { ok: true, layers: state.layers });
    },
    // One layer, by id — the fader move. Kept apart from the replace-whole route because
    // a fader is dragged: it must not carry the rest of the stack up the wire on every
    // frame, and two people on two phones must not overwrite each other's layers.
    'POST /api/layer': (req, res, body) => {
      const layer = state.layers.find((l) => l.id === body.id);
      if (!layer) return json(res, { error: 'no such layer' }, 404);
      if (body.level != null && Number.isFinite(+body.level)) layer.level = Math.max(0, Math.min(1, +body.level));
      if (body.on != null) layer.on = !!body.on;
      if (body.lookId !== undefined) layer.lookId = typeof body.lookId === 'string' && body.lookId ? body.lookId.slice(0, 40) : null;
      if (body.rate != null && Number.isFinite(+body.rate)) layer.rate = Math.max(0.01, Math.min(64, +body.rate));
      if (body.headScale != null && Number.isFinite(+body.headScale)) {
        const hs = Math.max(0, Math.min(1, +body.headScale));
        if (hs < 1) layer.headScale = hs; else delete layer.headScale;
      }
      if (body.name != null) layer.name = String(body.name).slice(0, 60);
      if (LAYER_MERGES.includes(body.merge)) layer.merge = body.merge;
      if (LOOK_KINDS.includes(body.mask)) layer.mask = body.mask;
      if (body.priority != null && Number.isFinite(+body.priority)) layer.priority = Math.max(0, Math.min(999, Math.round(+body.priority)));
      save(); pushFrame(); json(res, { ok: true, layer });
    },

    // MIDI mappings live with the show, not in one browser's storage: every surface on
    // the desk sees the same controller layout. Replace-whole, like sets and LFOs.
    // Group faders. {submasters:[...]} replaces the list (the K2 preset builds it from the patch); {id, level?, pan?,
    // tilt?} moves one, which is what a fader or an endless knob sends 25 times a second. Neither touches a fixture,
    // a scene or the active scene: this is the layer on top, like the master.
    'POST /api/submasters': (req, res, body) => {
      if (!Array.isArray(body.submasters)) return json(res, { error: 'submasters must be a list' }, 400);
      state.submasters = sanitizeSubmasters(body.submasters);
      save(); pushFrame(); json(res, { ok: true, submasters: state.submasters });
    },
    'POST /api/submaster': (req, res, body) => {
      const s = (state.submasters || []).find((x) => x.id === body.id);
      if (!s) return json(res, { error: 'no such group fader' }, 404);
      const next = { ...s };
      // Only a real number moves a fader: a bad value used to fall back to the default (255 = full UP), with a 200.
      for (const k of ['level', 'pan', 'tilt']) {
        if (body[k] == null) continue;
        if (typeof body[k] !== 'number' || !Number.isFinite(body[k])) return json(res, { error: `${k} must be a number` }, 400);
        next[k] = body[k];
      }
      const clean = sanitizeSubmasters([next])[0];
      s.level = clean.level; s.pan = clean.pan; s.tilt = clean.tilt;
      save(); pushFrame(); json(res, { ok: true, submaster: s });
    },

    // The K2 live layer: {target: room|strobe|bulbs|beams|led, ...fields} (live.js applyLivePatch). Not saved, no
    // scene dropped: it sits on top of whatever plays. Held buttons send {strobe|flash|hold} again every second while
    // down and let go by themselves 2.5 s after the last one, so a closed tab cannot leave a strobe running.
    'POST /api/live': (req, res, body) => {
      const r = applyLivePatch(engine.k2, body, Date.now());
      if (r.error) return json(res, { error: r.error }, 400);
      pushFrame(); json(res, { ok: true, live: publicLive(engine.k2, Date.now()) });
    },

    'GET /api/midi': (req, res) => json(res, { midi: state.midi }),
    'POST /api/midi': (req, res, body) => {
      const midi = sanitizeMidi(body.midi);
      if (!midi) return json(res, { error: 'midi must be {maps: [...]} with at most 400 entries of plain fields' }, 400);
      state.midi = midi;
      save(); json(res, { ok: true, midi: state.midi });
    },

    // The APC40 pad order (padOrder.js). {mode:'brightness'} sorts the looks dark to bright into 8 columns,
    // {order:[ids]} sets it by hand, {clear:true} goes back to desk order. `looks` itself is never reordered.
    'GET /api/midi/padorder': (req, res) => json(res, { padOrder: state.padOrder, pads: describePadOrder(state.looks, state.padOrder, !!state.padOrder) }),   // no scoring while the order is off
    'POST /api/midi/padorder': (req, res, body) => {
      if (body && body.clear === true) state.padOrder = null;
      else if (body && body.mode === 'brightness') {
        state.padOrder = sanitizePadOrder(brightnessOrder(state.looks, state.looks.map(lookBrightness)), state.looks);
      } else if (body && Array.isArray(body.order)) {
        state.padOrder = sanitizePadOrder(body.order, state.looks);
      } else return json(res, { error: "send {mode:'brightness'}, {order:[look ids]} or {clear:true}" }, 400);
      save(); json(res, { ok: true, padOrder: state.padOrder, pads: describePadOrder(state.looks, state.padOrder) });
    },

    // Just the live DMX buffers — polled fast so the stage view animates smoothly.
    // The looks that are ON, riding with the DMX at the mirror's own rate, so a room can
    // follow a look fired from anywhere (a cue, this desk, a phone) within a frame or two
    // (src/rigMirror/useLightingMirror.js, RIG_BUILD.md §11.4). Ids, levels and order only.
    // The same frame PUSHED at the desk's rate (dmxstream.js): Server-Sent Events,
    // key frame then deltas, `?u=0,5` for only those universes (desk numbering).
    'GET /api/dmx/stream': (req, res) => {
      dmxStream.subscribe(req, res, new URL(req.url, 'http://localhost').searchParams);
      pushFrame();
    },

    'GET /api/dmx': (req, res) => json(res, {
      dmx: snapshot(), master: state.master, blackout: state.blackout,
      // fadeMs / since / from: the crossfade a following room draws (the look replaced
      // `since` ms ago, over `fadeMs`); `cues`: where the desk's cue list is.
      looks: state.layers.filter((l) => l.on && l.lookId && l.level > 0).map((l) => ({
        lookId: l.lookId, level: l.level, priority: l.priority, layer: l.id,
        fadeMs: Number.isFinite(l.fadeMs) ? l.fadeMs : 0,
        since: Number.isFinite(l.firedAt) ? Math.max(0, Date.now() - l.firedAt) : null,
        from: l.fromLookId || null,
      })),
      cues: cueRunner.brief(),
      // The desk's clock: the stage view animates objects on it (ui/objcore.js).
      serverNow: Date.now(),
    }),

    // THE CUE LIST the desk plays (cuerun.js). Any page may drive it; the desk alone
    // keeps the time, so two pages never fire a cue twice and none needs to stay open.
    'GET /api/cues': (req, res) => json(res, { cues: cueRunner.full() }),
    'POST /api/cues/load': (req, res, body) => {
      if (!Array.isArray(body.list)) return json(res, { error: 'list must be a list of cues' }, 400);
      json(res, { ...cueRunner.load(body), cues: cueRunner.full() });
    },
    'POST /api/cues/go': (req, res, body) => {
      const r = cueRunner.go(body.index != null ? Number(body.index) : undefined);
      json(res, { ...r, cues: cueRunner.full() }, r.error ? 400 : 200);
    },
    'POST /api/cues/back': (req, res) => {
      const r = cueRunner.back();
      json(res, { ...r, cues: cueRunner.full() }, r.error ? 400 : 200);
    },
    'POST /api/cues/stop': (req, res) => json(res, { ...cueRunner.stop(), cues: cueRunner.full() }),
    'POST /api/cues/autoplay': (req, res, body) => json(res, { ...cueRunner.setAutoplay(body.autoplay === true), cues: cueRunner.full() }),
    'POST /api/cues/loop': (req, res, body) => json(res, { ...cueRunner.setLoop(body.loop === true), cues: cueRunner.full() }),

    // Follow times: {id, followMs|null, followId|null} sets or clears a scene's follow.
    'POST /api/scenes/follow': (req, res, body) => {
      const sc = state.scenes.find((s) => s.id === (body && body.id));
      if (!sc) return json(res, { error: 'no such scene' }, 404);
      // Refuse first: a request that is turned down leaves the stored follow as it was.
      if (body.followMs != null) {
        if (body.followId && !state.scenes.some((s) => s.id === body.followId)) {
          return json(res, { error: 'the scene to follow on to does not exist' }, 400);
        }
        if (body.followId === sc.id && !(+body.followMs > 0)) {
          return json(res, { error: 'a scene that follows on to itself needs a wait above 0' }, 400);
        }
      }
      delete sc.followMs; delete sc.followId;
      if (body.followMs != null) Object.assign(sc, sanitizeFollow({ followMs: body.followMs, followId: body.followId }));
      save();
      json(res, { ok: true, scene: sc, next: engine.cues.nextOf(sc), chain: sc.followMs != null ? engine.cues.chainFrom(sc.id) : null });
    },
    // {action: 'go'|'stop'} on a running follow sequence.
    'POST /api/cue': (req, res, body) => {
      const action = body && body.action;
      if (action === 'go') { const ok = engine.cues.go(); pushFrame(); return json(res, { ok, cue: engine.cues.status() }); }
      if (action === 'stop') { const ok = engine.cues.stop('stopped'); return json(res, { ok, cue: engine.cues.status() }); }
      json(res, { error: 'action must be go or stop' }, 400);
    },
    // The live colour effect, merged over the current one like /api/fx.
    'POST /api/colorfx': (req, res, body) => {
      state.colorFx = sanitizeColorFx(state.colorFx, body);
      state.activeScene = null;
      save(); pushFrame(); json(res, { ok: true, colorFx: state.colorFx });
    },
    // Stage objects, replaced whole (at most MAX_OBJECTS).
    'POST /api/objects': (req, res, body) => {
      const objects = sanitizeObjects(body && body.objects);
      if (!objects) return json(res, { error: 'objects must be an array' }, 400);
      if (body.objects.length > MAX_OBJECTS) return json(res, { error: `at most ${MAX_OBJECTS} objects on the stage` }, 400);
      state.objects = objects;
      state.activeScene = null;
      save(); pushFrame(); json(res, { ok: true, objects: state.objects });
    },
    // Stage labels, replaced whole. No DMX, so no frame to push — only the show to save.
    'POST /api/markers': (req, res, body) => {
      const markers = sanitizeMarkers(body && body.markers);
      if (!markers) return json(res, { error: 'markers must be an array' }, 400);
      if (body.markers.length > MAX_MARKERS) return json(res, { error: `at most ${MAX_MARKERS} labels on the stage` }, 400);
      state.markers = markers;
      save(); json(res, { ok: true, markers: state.markers });
    },
    // The video layer (pixelmap.js): POST /api/video (where the picture sits, persists) and
    // POST /api/pixels (the live colours, ~30 a second, never saved).
    ...videoRoutes({ getState: () => state, save, pushFrame, json }),
    // The Show file (showfile.js): export, import, snapshots. `state` is read through, and a
    // replaced show goes through replaceShow below. Left OUT of SHOW_ROUTES on purpose: a page
    // opened for one space must never snapshot or import into another show.
    ...attachShowfile({
      getState: () => state, getShow: () => show, sanitizeScene, sanitizeBanks, replaceShow,
      deskName: 'di.iiii light desk', looksJson: () => (Array.isArray(state.looks) ? looksJson() : null),
    }).routes(json),

    'POST /api/master': (req, res, body) => {
      if (body.master != null && Number.isFinite(+body.master)) state.master = Math.max(0, Math.min(255, Math.round(+body.master)));
      if (body.blackout != null) {
        state.blackout = !!body.blackout;
        // A panic key that leaves a strobe still due to land in 400ms is not a panic key.
        // Nor one that lets the cue list fire the next look 12 s later.
        if (state.blackout) { cancelPending(); cueRunner.stop(); }
      }
      engine.cancelFade(); save(); pushFrame(); json(res, { ok: true });
    },

    'POST /api/fixture': (req, res, body) => {
      const f = state.fixtures.find((x) => x.id === body.id);
      if (!f) return json(res, { error: 'no such fixture' }, 404);
      // Moving a fixture on the stage view or renaming it is housekeeping: it changes no
      // channel, so it must not cancel a fade or make the desk forget the active scene —
      // a stage tidy mid-show snapped 21 crossfades and blanked the scene bank's highlight.
      const look = body.values != null || body.on != null || body.address != null
        || body.universe != null || body.profile != null || body.limits != null;
      if (body.values) Object.assign(f.values, sanitizeValues(body.values));
      if (body.on != null) f.on = !!body.on;
      if (body.name != null) f.name = String(body.name).slice(0, 40);
      if (body.address != null) f.address = Math.max(1, Math.min(512, body.address | 0));
      if (body.universe != null) f.universe = Math.max(0, Math.min(32767, body.universe | 0));
      if (body.profile && PROFILES[body.profile]) f.profile = body.profile;
      if (body.index != null) f.index = Math.max(1, body.index | 0);
      // The stage world is -1..2: the visible rect at zoom 1 plus a full screen of space
      // on every side. Clamped at all only so a broken client cannot fling a fixture to
      // coordinates the Fit button would then zoom into oblivion trying to frame.
      if (body.x != null) f.x = Math.max(-WORLD, Math.min(WORLD, +body.x));
      if (body.y != null) f.y = Math.max(-WORLD, Math.min(WORLD, +body.y));
      if (body.limits) Object.assign(f.limits, limitsFor(f, sanitizeLimits(body.limits)));
      if (look) { state.activeScene = null; engine.cancelFade(); pushFrame(); }
      save(); json(res, { ok: true, fixture: f });
    },

    // Build a fixture type: {name, channels:[role, ...], cat?, replace?}. Channels are in
    // the order the fixture expects them — that order is the whole definition.
    'POST /api/profiles/add': (req, res, body) => {
      const users = state.fixtures.filter((f) => f.profile === (body.name || '').trim());
      const replacing = !!body.replace && users.length > 0;

      // Reshaping a profile changes the patch width of every fixture using it, which can
      // push them into their neighbours or off the end of the universe. Check before, not
      // after: a rig that silently overlaps is far harder to notice than a refused edit.
      if (replacing) {
        const width = Array.isArray(body.channels) ? body.channels.length : 0;
        const others = state.fixtures.filter((f) => f.profile !== body.name.trim());
        const taken = new Map();
        for (const f of others) {
          const w = (PROFILES[f.profile] || PROFILES.rgb).channels.length;
          for (let c = f.address; c < f.address + w && c <= 512; c++) taken.set(f.universe + ':' + c, f);
        }
        for (const f of users) {
          if (f.address + width - 1 > 512) {
            return json(res, { error: `${f.index}.${f.name} at ${f.address} would run off the end at ${width} channels` }, 409);
          }
          for (let c = f.address; c < f.address + width; c++) {
            const hit = taken.get(f.universe + ':' + c);
            if (hit) {
              return json(res, { error: `${f.index}.${f.name} would grow into ${hit.index}.${hit.name} at channel ${c}` }, 409);
            }
          }
        }
      }

      let name;
      try {
        name = addProfile(body.name, body.channels, { cat: body.cat, replace: !!body.replace, defaults: body.defaults, labels: body.labels });
      } catch (e) {
        return json(res, { error: e.message }, 400);
      }
      state.customProfiles = customProfiles();
      // Fixtures already patched on this profile keep their address but change width. A
      // channel the reshaped profile adds gets the profile's own resting value, the way a
      // fresh patch would — otherwise a new shutter channel came up at the generic 0, which
      // on these heads is closed, and six correctly patched beams went dark.
      const own = PROFILES[name].defaults || {};
      for (const f of users) {
        for (const role of PROFILES[name].channels) {
          if (f.values[role] == null) f.values[role] = own[role] != null ? own[role] : (ROLE_DEFAULTS[role] || 0);
        }
      }
      engine.cancelFade(); save();
      json(res, { ok: true, name, profile: PROFILES[name], inUse: users.length });
    },

    'POST /api/profiles/remove': (req, res, body) => {
      // Built-in first: it is the more fundamental refusal. Reporting "still patched" for a
      // built-in would send someone off to unpatch a rig and then fail them anyway.
      const key = findProfile(body.name);
      if (!key) return json(res, { error: `"${body.name}" does not exist` }, 400);
      if (PROFILES[key].builtin) {
        return json(res, { error: `"${key}" is a built-in fixture and cannot be deleted` }, 400);
      }
      const users = state.fixtures.filter((f) => f.profile === key);
      if (users.length) {
        return json(res, {
          error: `${users.length} fixture${users.length === 1 ? ' is' : 's are'} still patched as "${key}" — unpatch ${users.length === 1 ? 'it' : 'them'} first`,
          inUse: users.map((f) => ({ id: f.id, index: f.index, name: f.name, address: f.address })),
        }, 409);
      }
      removeProfile(key);
      state.customProfiles = customProfiles();
      save(); json(res, { ok: true });
    },

    // A room's rig, patched here: {project, lamps:[{key, name, code, type, mode, footprint,
    // channels?, universe?, address?, index?, group?, move?}], group?, prune?}. The desk
    // allocates with its own nextFreeAddress; the answer is what the room writes back.
    // Rules in rigpatch.js (and docs/architecture/RIG_BUILD.md §4 in di.iiii).
    'POST /api/rig/patch': (req, res, body) => {
      const out = rigPatch({ state, engine, PROFILES, addProfile, findProfile, makeFixture, customProfiles }, body || {});
      if (out.status === 200) {
        state.activeScene = null;
        engine.cancelFade(); save();
      }
      json(res, out.body, out.status);
    },
    'GET /api/rig': (req, res) => {
      const project = new URL(req.url, 'http://desk').searchParams.get('project') || '';
      json(res, { fixtures: rigList({ state, PROFILES }, project) });
    },

    // ---- pixel strips (pixelstrip.js) ----------------------------------------------------------
    'GET /api/strips': (req, res) => json(res, { strips: state.strips.map(strips.describe), type: strips.PIXEL_STRIP_TYPE }),

    'POST /api/strips/add': (req, res, body) => {
      if (state.strips.length >= 64) return json(res, { error: 'a show holds at most 64 strips' }, 400);
      const made = strips.makeStrip(body || {});
      if (!made.ok) return json(res, { error: made.error }, 400);
      const clash = strips.findConflict(made.plan, { fixtures: state.fixtures, widthOf: (f) => (PROFILES[f.profile] || PROFILES.rgb).channels.length, strips: state.strips });
      if (clash && !(body && body.force)) return json(res, { error: clash }, 409);
      state.strips.push(made.strip);
      save(); pushFrame();
      json(res, { ok: true, strip: strips.describe(made.strip) });
    },

    'POST /api/strips/update': (req, res, body) => {
      const cur = state.strips.find((x) => x.id === (body && body.id));
      if (!cur) return json(res, { error: 'no such strip: ' + (body && body.id) }, 404);
      const patch = { ...body };
      delete patch.id;
      const made = strips.makeStrip({ ...patch, id: cur.id }, cur);
      if (!made.ok) return json(res, { error: made.error }, 400);
      const clash = strips.findConflict(made.plan, { fixtures: state.fixtures, widthOf: (f) => (PROFILES[f.profile] || PROFILES.rgb).channels.length, strips: state.strips, ignoreId: cur.id });
      if (clash && !body.force) return json(res, { error: clash }, 409);
      state.strips[state.strips.indexOf(cur)] = made.strip;
      save(); pushFrame();
      json(res, { ok: true, strip: strips.describe(made.strip) });
    },

    'POST /api/strips/remove': (req, res, body) => {
      const cur = state.strips.find((x) => x.id === (body && body.id));
      if (!cur) return json(res, { error: 'no such strip: ' + (body && body.id) }, 404);
      state.strips = state.strips.filter((x) => x !== cur);
      engine.dropStripFrame(cur.id);
      engine.cancelFade(); save(); pushFrame();
      json(res, { ok: true });
    },

    // A live frame for one strip: `pixels` as [[r,g,b(,w)], ...] or `data` as base64 of r,g,b,w per pixel.
    // Fewer pixels than the strip leaves the rest dark; more are refused.
    'POST /api/strips/pixels': (req, res, body) => {
      const cur = state.strips.find((x) => x.id === (body && body.id));
      if (!cur) return json(res, { error: 'no such strip: ' + (body && body.id) }, 404);
      let data;
      if (typeof body.data === 'string') {
        const raw = Buffer.from(body.data, 'base64');
        const per = body.channels === 4 ? 4 : 3;
        if (raw.length % per) return json(res, { error: `data holds ${raw.length} bytes, not a whole number of ${per}-channel pixels` }, 400);
        const n = raw.length / per;
        if (n > cur.pixels) return json(res, { error: `${n} pixels sent to a strip of ${cur.pixels}` }, 400);
        data = new Uint8Array(cur.pixels * 4);
        for (let i = 0; i < n; i++) for (let c = 0; c < per; c++) data[i * 4 + c] = raw[i * per + c];
      } else if (Array.isArray(body.pixels)) {
        if (body.pixels.length > cur.pixels) return json(res, { error: `${body.pixels.length} pixels sent to a strip of ${cur.pixels}` }, 400);
        data = new Uint8Array(cur.pixels * 4);
        body.pixels.forEach((px, i) => { for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round(+(Array.isArray(px) ? px[c] : 0) || 0))); });
      } else {
        return json(res, { error: 'send pixels as a list of [r,g,b] or data as base64' }, 400);
      }
      engine.setStripFrame(cur.id, data);
      json(res, { ok: true, pixels: cur.pixels });
    },

    'POST /api/fixtures/add': (req, res, body) => {
      const count = Math.max(1, Math.min(128, body.count || 1));
      const profile = PROFILES[body.profile] ? body.profile : 'rgb';
      const width = PROFILES[profile].channels.length;
      const universe = Math.max(0, body.universe | 0);
      let addr = body.address ? Math.max(1, Math.min(512, body.address | 0)) : engine.nextFreeAddress(universe, width);
      // An address typed from a channel plot must be checked the way a dragged one is.
      // Patching ON TOP of a patched fixture used to succeed silently: both kept receiving
      // DMX every frame, the patch grid drew only the newer one, and the older fixture
      // simply disappeared from the desk while still lighting the room. Deliberate stacking
      // is legitimate — it mirrors two units — so `force: true` still allows it, exactly as
      // the readdress route does. This is only the accident that could not be seen.
      if (body.address && !body.force) {
        const occupied = new Map();
        for (const f of state.fixtures) {
          if (f.universe !== universe) continue;
          const w = (PROFILES[f.profile] || PROFILES.rgb).channels.length;
          for (let c = f.address; c < f.address + w && c <= 512; c++) occupied.set(c, f);
        }
        for (const hit of stripOccupants(universe)) for (let c = hit.from; c <= hit.to; c++) occupied.set(c, hit.as);
        for (let i = 0; i < count; i++) {
          const start = addr + i * width;
          if (start + width - 1 > 512) break;
          for (let c = start; c < start + width; c++) {
            const hit = occupied.get(c);
            if (hit) {
              return json(res, {
                error: `channel ${c} is taken by ${hit.index}.${hit.profile} — patch somewhere else, or send force to stack them deliberately`,
                conflict: { channel: c, universe, by: { id: hit.id, index: hit.index, profile: hit.profile } },
              }, 409);
            }
          }
        }
      }
      let index = body.index != null ? Math.max(1, body.index | 0) : engine.nextIndex();
      const row = state.fixtures.length;
      const added = [];
      for (let i = 0; i < count; i++) {
        if (addr == null || addr + width - 1 > 512) break;
        const f = makeFixture({
          name: body.name || profile,
          profile, address: addr, universe, index,
          // lay new fixtures out left to right, wrapping every 12
          x: 0.06 + ((row + i) % 12) * 0.075,
          y: 0.28 + Math.floor((row + i) / 12) * 0.16,
        });
        state.fixtures.push(f); added.push(f);
        addr += width; index++;
      }
      save(); json(res, { ok: true, added });
    },

    // Re-address patched fixtures — what dragging one across the patch grid does. Takes
    // {id, universe, address} for one, or {moves:[{id, universe, address}, ...]} for a whole
    // selection dragged together.
    //
    // Atomic on purpose: if any fixture would land on another, nothing moves at all and the
    // blockers are named. A half-landed selection is worse than a refused one — you would
    // have to work out which of them made it before you could undo anything. `force: true`
    // stacks them anyway, because two fixtures sharing an address is legitimate (it mirrors
    // them); it just has to be deliberate rather than the result of a slipped drag.
    'POST /api/fixtures/readdress': (req, res, body) => {
      const moves = Array.isArray(body.moves) ? body.moves
        : (body.id != null ? [{ id: body.id, universe: body.universe, address: body.address }] : []);
      if (!moves.length) return json(res, { error: 'nothing to move' }, 400);

      const widthOf = (f) => (PROFILES[f.profile] || PROFILES.rgb).channels.length;
      const moving = new Set(moves.map((m) => m.id));
      const planned = [];
      for (const m of moves) {
        const f = state.fixtures.find((x) => x.id === m.id);
        if (!f) return json(res, { error: 'no such fixture: ' + m.id }, 404);
        const universe = m.universe != null ? Math.max(0, Math.min(32767, m.universe | 0)) : f.universe;
        const address = Math.max(1, Math.min(512, (m.address != null ? m.address : f.address) | 0));
        const width = widthOf(f);
        if (address + width - 1 > 512) {
          return json(res, {
            error: `${f.index}.${f.profile} needs ${width} channels and runs off the end at ${address}`,
          }, 409);
        }
        planned.push({ f, universe, address, width });
      }

      if (!body.force) {
        // Occupancy of everything that is NOT moving, so a fixture never blocks itself when
        // it shifts by less than its own width.
        const occupied = new Map();
        for (const f of state.fixtures) {
          if (moving.has(f.id)) continue;
          for (let c = f.address; c < f.address + widthOf(f) && c <= 512; c++) occupied.set(f.universe + ':' + c, f);
        }
        for (const st of state.strips) {
          const p = strips.planStrip(st);
          if (!p.ok) continue;
          for (const r of strips.claimedRanges(p.plan)) {
            for (let c = r.from; c <= r.to; c++) occupied.set(r.universe + ':' + c, { id: st.id, index: 'strip', profile: st.name, address: r.from });
          }
        }
        const claimed = new Map();
        const blockers = new Map();
        for (const p of planned) {
          for (let c = p.address; c < p.address + p.width; c++) {
            const key = p.universe + ':' + c;
            const hit = occupied.get(key) || claimed.get(key);
            if (hit && hit !== p.f && !blockers.has(hit.id)) {
              blockers.set(hit.id, { channel: c, universe: p.universe, moved: p.f.id, by: hit });
            }
            claimed.set(key, p.f);
          }
        }
        if (blockers.size) {
          const list = [...blockers.values()];
          const first = list[0];
          return json(res, {
            error: `channel ${first.channel} is taken by ${first.by.index}.${first.by.profile}`,
            conflicts: list.map((c) => ({
              channel: c.channel, universe: c.universe, moved: c.moved,
              blockedBy: { id: c.by.id, index: c.by.index, profile: c.by.profile, address: c.by.address },
            })),
          }, 409);
        }
      }

      for (const p of planned) { p.f.universe = p.universe; p.f.address = p.address; }
      state.activeScene = null;
      engine.cancelFade(); save();
      json(res, { ok: true, moved: planned.map((p) => ({ id: p.f.id, universe: p.universe, address: p.address })) });
    },

    // Drag fixtures around the stage view: [{id, x, y}, ...]
    'POST /api/fixtures/move': (req, res, body) => {
      for (const m of body.moves || []) {
        const f = state.fixtures.find((x) => x.id === m.id);
        if (!f) continue;
        f.x = Math.max(-WORLD, Math.min(WORLD, +m.x));
        f.y = Math.max(-WORLD, Math.min(WORLD, +m.y));
      }
      save(); json(res, { ok: true });
    },

    // IDENTIFY — flash these fixtures white so they can be found in the room. Takes
    // {ids:[...], seconds} or {off:true}. It is not saved and it changes no value: the
    // engine computes the flash while the timer runs and the rig is exactly as it was
    // afterwards, which is what lets it be used in the middle of a running look.
    'POST /api/fixtures/identify': (req, res, body) => {
      if (body.off) { state.identify = {}; return json(res, { ok: true, identifying: [] }); }
      const ids = (Array.isArray(body.ids) ? body.ids : [])
        .filter((id) => state.fixtures.some((f) => f.id === id));
      if (!ids.length) return json(res, { error: 'select a fixture to find' }, 400);
      const seconds = Math.max(1, Math.min(120, +body.seconds || 10));
      const until = Date.now() + seconds * 1000;
      const next = {};
      // Expired entries are dropped rather than accumulating: the map is only ever as
      // big as what is flashing right now.
      for (const [id, t] of Object.entries(state.identify || {})) if (t > Date.now()) next[id] = t;
      for (const id of ids) next[id] = until;
      state.identify = next;
      json(res, { ok: true, identifying: Object.keys(next), until });
    },

    // TEST MOVE — swing one axis of these lights a little way and back (testmove.js), so the
    // operator sees which way each head turns before ticking Invert or Swap. Takes
    // {ids:[...], axis:'pan'|'tilt', seconds} or {off:true}. Live only, like Identify: nothing
    // is saved and no value changes. `moving` is the lights that have that axis; a light
    // without one is not an error (a mixed selection still moves its heads), it is just left out.
    'POST /api/fixtures/testmove': (req, res, body) => {
      // {off:true} stops every light; {off:true, ids:[...]} only those, and the others swing on. A stop
      // lets the swing in progress finish (at most 2 s) so the head never jumps; it is home after that.
      if (body.off) {
        const now = Date.now();
        const ask = Array.isArray(body.ids) && body.ids.length ? body.ids : null;
        const next = {};
        for (const [id, e] of Object.entries(state.testMove || {})) {
          if (!ask || ask.includes(id)) { const st = stopTestMove(e, now); if (st) next[id] = st; } else next[id] = e;
        }
        state.testMove = next;
        return json(res, { ok: true, moving: [] });
      }
      const lights = (Array.isArray(body.ids) ? body.ids : [])
        .map((id) => state.fixtures.find((f) => f.id === id)).filter(Boolean);
      if (!lights.length) return json(res, { error: 'select a light to move' }, 400);
      const press = readTestMove(body);
      if (press.error) return json(res, { error: press.error }, 400);
      const now = Date.now();
      const next = {};
      for (const [id, e] of Object.entries(state.testMove || {})) if (testMoveLive(e, now)) next[id] = e;
      const moving = lights.filter((f) => (PROFILES[f.profile] || PROFILES.rgb).channels.includes(press.axis));
      // A re-press keeps the swing going from where it is; the other axis finishes its swing (testmove.js).
      for (const f of moving) next[f.id] = pressTestMove(next[f.id], press, now);
      state.testMove = next;
      json(res, { ok: true, moving: moving.map((f) => f.id), until: Math.max(now + press.ms, ...moving.map((f) => next[f.id].until)) });
    },

    'POST /api/fixtures/limits': (req, res, body) => {
      const lim = sanitizeLimits(body.limits || {});
      for (const id of body.ids || []) {
        const f = state.fixtures.find((x) => x.id === id);
        if (f) Object.assign(f.limits, limitsFor(f, lim));
      }
      engine.cancelFade(); save(); json(res, { ok: true });
    },

    'POST /api/groups/add': (req, res, body) => {
      const ids = (body.ids || []).filter((id) => state.fixtures.some((f) => f.id === id));
      if (!ids.length) return json(res, { error: 'select some fixtures first' }, 400);
      const g = { id: `gp${Date.now().toString(36)}`, name: String(body.name || 'Group').slice(0, 24), ids };
      state.groups.push(g); save(); json(res, { ok: true, group: g });
    },

    'POST /api/groups/remove': (req, res, body) => {
      state.groups = state.groups.filter((g) => g.id !== body.id);
      save(); json(res, { ok: true });
    },

    // Takes {id} or {ids:[...]}. Deleting from the patch grid unpatches a whole selection at
    // once, and one request per fixture would be a burst of round trips racing the debounced
    // save — the last one wins and the rest are lost work.
    'POST /api/fixtures/remove': (req, res, body) => {
      const ids = new Set(Array.isArray(body.ids) ? body.ids : (body.id != null ? [body.id] : []));
      if (!ids.size) return json(res, { error: 'nothing to remove' }, 400);
      const before = state.fixtures.length;
      state.fixtures = state.fixtures.filter((f) => !ids.has(f.id));

      // A group that still lists a deleted fixture keeps a phantom member: it selects
      // nothing, and the group's count lies about what it holds. Prune the dead ids, and
      // drop any group left with none — the same rule /api/groups/add applies at creation.
      for (const g of state.groups) g.ids = g.ids.filter((id) => !ids.has(id));
      const emptied = state.groups.filter((g) => g.ids.length === 0).map((g) => g.id);
      state.groups = state.groups.filter((g) => g.ids.length > 0);

      engine.cancelFade(); save();
      json(res, { ok: true, removed: before - state.fixtures.length, groupsRemoved: emptied });
    },

    'POST /api/fixtures/all': (req, res, body) => {
      const values = body.values ? sanitizeValues(body.values) : null;
      for (const f of state.fixtures) {
        if (values) Object.assign(f.values, values);
        if (body.on != null) f.on = !!body.on;
      }
      state.activeScene = null;
      engine.cancelFade(); save(); pushFrame(); json(res, { ok: true });
    },

    // {channel, value} sets one. {channels:[{universe, channel, value}, ...]} sets many in
    // one request — a fader panel drags across a dozen channels at a time, and one request
    // each would be a burst of round trips racing the 400ms debounced save. A null or
    // negative value releases the channel back to whatever the fixtures are rendering.
    //
    // Every hold is OWNED (holds.js): `owner` names the caller (a session or client id; none
    // = "owner", the desk's own interface). A release — a negative value or {clear:true} —
    // lets go of the caller's own channels only; somebody else's stay held and the reply
    // says whose (`kept`, `refused`). {clear:true, all:true} is the explicit release-all.
    // Old callers that name no owner are "owner": they hold as before, and their clear still
    // empties the desk of "owner" holds — but no longer of a tagged caller's.
    'POST /api/raw': (req, res, body) => {
      const owner = holds.holdOwner(body.owner);
      if (!owner) return json(res, { error: 'owner must be 1-40 letters, digits or . _ : @ -' }, 400);
      const all = body.all === true;
      const out = { ok: true };
      if (body.clear) {
        // {clear:true} releases the caller's manual channels; {clear:true, universe:N} just
        // that universe's. "Reset all" on a fader page means the universe in front of you —
        // wiping held channels on universes you cannot see would be a nasty surprise on a big rig.
        const r = holds.releaseHolds(state, { owner, all, universe: body.universe != null ? body.universe : null });
        out.released = r.released;
        if (Object.keys(r.kept).length) out.kept = r.kept;
      } else {
        const refused = {};
        const one = (u, ch, v) => { const by = setRaw(u, ch, v, owner, all); if (by) refused[by] = (refused[by] || 0) + 1; };
        const list = Array.isArray(body.channels) ? body.channels : (body.channel ? [{ universe: body.universe, channel: body.channel, value: body.value }] : []);
        const tooFast = state.output.strobeLimit ? rawRiseRefusals(list, Date.now()) : new Set();   // the 3 a second rule only with the switch on
        list.forEach((c, idx) => {
          if (tooFast.has(idx)) { refused.rate = (refused.rate || 0) + 1; return; }
          one(c && c.universe, c && c.channel, c && c.value);
        });
        if (Object.keys(refused).length) out.refused = refused;
      }
      engine.cancelFade(); save(); pushFrame();
      json(res, Object.assign(out, { raw: state.raw, rawOwners: state.rawOwners, holders: holds.holdsByOwner(state) }));
    },

    // Who holds what, without the rest of the state: every held channel with its value and
    // its holder, and the count per holder.
    'GET /api/raw': (req, res) => json(res, {
      holds: Object.keys(state.raw).map((key) => ({ key, value: state.raw[key], owner: holds.ownerOf(state, key) })),
      holders: holds.holdsByOwner(state),
    }, 200, req),

    'POST /api/scenes/save': (req, res, body) => {
      const scene = engine.captureScene(body.name);
      if (body.fadeMs != null) scene.fadeMs = Math.max(0, body.fadeMs | 0);
      state.scenes.push(scene); save(); json(res, { ok: true, scene });
    },

    // Also accepts optional {fx}, {lfos}, {audioCfg} to edit those parts of a saved scene
    // directly — validated by the SAME helpers their live routes use (sanitizeFxPatch,
    // sanitizeLfos, sanitizeAudioCfg), so a scene cannot hold a value the live route would
    // refuse. Only the parts present in the body are replaced: the UI can change a scene's
    // effect without restaging it, and without touching the live desk at all.
    'POST /api/scenes/update': (req, res, body) => {
      const i = state.scenes.findIndex((s) => s.id === body.id);
      if (i === -1) return json(res, { error: 'no such scene' }, 404);
      // Validate the refusable part BEFORE mutating anything, so a rejected body never
      // half-applies its restage or rename first.
      let lfos = null;
      if (body.lfos !== undefined) {
        lfos = sanitizeLfos(body.lfos);
        if (!lfos) return json(res, { error: 'lfos must be an array' }, 400);
      }
      if (body.restage) {
        const captured = engine.captureScene(state.scenes[i].name);
        captured.id = state.scenes[i].id;
        captured.fadeMs = state.scenes[i].fadeMs;
        Object.assign(captured, sanitizeFollow(state.scenes[i]));   // an overwrite keeps its follow
        state.scenes[i] = captured;
      }
      const scene = state.scenes[i];
      if (body.name != null) scene.name = String(body.name).slice(0, 40);
      if (body.fadeMs != null) scene.fadeMs = Math.max(0, body.fadeMs | 0);
      if (body.fx && typeof body.fx === 'object') scene.fx = sanitizeFxPatch(scene.fx, body.fx);
      if (lfos) scene.lfos = lfos;
      if (body.audioCfg && typeof body.audioCfg === 'object') {
        scene.audioCfg = sanitizeAudioCfg({ ...(scene.audioCfg || {}), ...body.audioCfg });
      }
      save(); json(res, { ok: true, scene });
    },

    // Favourite colours and saved palettes. Replace-whole PER KEY like /api/sets: the Color
    // tab posts favourites and palettes separately, so sending one must not wipe the other.
    'POST /api/colors': (req, res, body) => {
      state.colors = sanitizeColors({
        favorites: body.favorites != null ? body.favorites : state.colors.favorites,
        palettes: body.palettes != null ? body.palettes : state.colors.palettes,
      });
      save(); json(res, { ok: true, colors: state.colors });
    },

    // Scene containers: replace-whole, like /api/sets. The interface edits its copy (add,
    // remove, rename, recolour, reorder) and posts the list; the server only decides what a
    // container may contain. BANK_COLORS is published on /api/state so the two never disagree.
    'POST /api/banks': (req, res, body) => {
      if (!Array.isArray(body.banks)) return json(res, { error: 'banks must be an array' }, 400);
      state.banks = sanitizeBanks(body.banks);
      save(); json(res, { ok: true, banks: state.banks });
    },

    // Live sets: replaced whole, like /api/lfos. Dead scene ids are kept on purpose — the
    // player marks them missing instead of silently shortening the operator's set.
    'POST /api/sets': (req, res, body) => {
      if (!Array.isArray(body.sets)) return json(res, { error: 'sets must be an array' }, 400);
      state.sets = sanitizeSets(body.sets);
      save(); json(res, { ok: true, sets: state.sets });
    },

    // Replace the whole scene library in one call — a regenerated library lands on the
    // running desk with zero downtime instead of a stop-edit-restart. Values are clamped
    // and the fx/lfos/audioCfg parts go through the same validators as their live routes.
    'POST /api/scenes/replace': (req, res, body) => {
      if (!Array.isArray(body.scenes)) return json(res, { error: 'scenes must be an array' }, 400);
      if (body.scenes.length > 2000) return json(res, { error: 'too many scenes' }, 400);
      const clean = [];
      for (const s of body.scenes) {
        if (!s || typeof s.id !== 'string' || !Array.isArray(s.fixtures)) {
          return json(res, { error: 'every scene needs an id and a fixtures array' }, 400);
        }
        if (s.lfos != null && !sanitizeLfos(s.lfos)) return json(res, { error: `scene "${s.name}": bad lfos` }, 400);
        // Through the same validator as a show loaded from disk, so everything a scene can
        // carry survives an edit made by replacing the library — follow times, the colour
        // effect, stage objects, each fixture's own effect — and nothing else rides in.
        // (A scene naming no exclude list keeps it absent there too: see withoutExcludeIfAbsent.)
        const given = { fadeMs: Math.max(0, Math.min(60000, s.fadeMs | 0)) };
        for (const k of SCENE_FIELDS) if (s[k] !== undefined) given[k] = s[k];
        const scene = sanitizeScene(given);
        if (!scene) return json(res, { error: 'every scene needs an id and a fixtures array' }, 400);
        clean.push(scene);
      }
      state.scenes = clean;
      const keep = new Set(clean.map((s) => s.id));
      state.chase.sceneIds = state.chase.sceneIds.filter((id) => keep.has(id));
      // Replacing the library can empty the chase; an empty chase is never left armed.
      if (state.chase.sceneIds.length === 0 && state.chase.enabled) {
        state.chase.enabled = false;
        engine.chase.running = false;
      }
      if (state.activeScene && !keep.has(state.activeScene)) state.activeScene = null;
      save(); json(res, { ok: true, count: clean.length });
    },

    // {id} removes one; {ids:[...]} removes a selection in one call.
    'POST /api/scenes/remove': (req, res, body) => {
      const gone = new Set(Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string') : [body.id]);
      state.scenes = state.scenes.filter((s) => !gone.has(s.id));
      state.chase.sceneIds = state.chase.sceneIds.filter((id) => !gone.has(id));
      // Removing the last step disarms the chase outright — see POST /api/chase.
      if (state.chase.sceneIds.length === 0 && state.chase.enabled) {
        state.chase.enabled = false;
        engine.chase.running = false;
      }
      save(); json(res, { ok: true });
    },

    'POST /api/scenes/recall': (req, res, body) => {
      // A scene picked by hand: the K2 look lets go, the beams and LED faders go back to full (saved with the show).
      const handRecall = () => {
        resetLook(engine.k2);
        for (const s of state.submasters || []) if (SCENE_FULL_SUBS.includes(s.id)) s.level = 255;
      };
      const scene = state.scenes.find((s) => s.id === body.id);
      // Same grid as a look: hold the recall until the next beat or bar when asked to.
      const wait = scene ? quantiseWait(body.quantize) : 0;
      // The hand recalling it: the scene's holds replace that hand's own (holds.js).
      const recallOwner = holds.holdOwner(body.owner);
      if (!recallOwner) return json(res, { error: 'owner must be 1-40 letters, digits or . _ : @ -' }, 400);
      // Whose hand this is, read NOW from the request: a recall that waits for its beat keeps the answer it had when it was asked.
      const origin = originOf(req);
      if (wait > 0) {
        const at = Date.now() + wait;
        pending.push(setTimeout(() => {
          if (state.chase.enabled) { state.chase.enabled = false; engine.chase.running = false; }
          if (engine.recallScene(scene, body.fadeMs, recallOwner, { origin })) { handRecall(); engine.cues.onManualRecall(scene, body.fadeMs); }
          save(); pushFrame();
        }, wait));
        return json(res, { ok: true, quantized: body.quantize, at, inMs: wait });
      }
      // A manual recall takes the rig over: a running chase is PAUSED first, or its next
      // hold would snap the operator's choice back within seconds. The chase engine itself
      // never comes through here — tickChase calls engine.recallScene directly — so this
      // only ever fires on a person pressing a scene button.
      let chasePaused = false;
      if (scene && state.chase.enabled) {
        state.chase.enabled = false;
        engine.chase.running = false;
        chasePaused = true;
      }
      // Before/after comparison so the reply can say what the recall actually did — the UI
      // toasts it, because a scene silently stopping a strobe or releasing held faders is
      // otherwise invisible until something looks wrong.
      const fxWasOn = fxActive(state.fx);
      const rawBefore = Object.keys(state.raw);
      const ok = engine.recallScene(scene, body.fadeMs, recallOwner, { origin });
      // A scene picked by hand starts from the scene's own look: the K2's colours, mutes and effects let go (live.js
      // resetLook). A chase or follow step never comes through here, so those keep what the K2 is doing.
      if (ok) handRecall();
      const out = { ok };
      // A scene with a follow starts its sequence; any other scene ends a running one.
      const cue = ok ? engine.cues.onManualRecall(scene, body.fadeMs) : null;
      if (cue) out.cue = cue;
      if (chasePaused) out.chasePaused = true;
      if (ok) {
        const fxIsOn = fxActive(state.fx);
        if (!fxWasOn && fxIsOn) out.fxStarted = state.fx.mode;
        if (fxWasOn && !fxIsOn) out.fxStopped = true;
        const released = rawBefore.filter((k) => !(k in state.raw)).length;
        if (released > 0) out.releasedHolds = released;
      }
      save(); pushFrame(); json(res, out);
    },

    'POST /api/chase': (req, res, body) => {
      const wasEmpty = state.chase.sceneIds.length === 0;
      const wasOn = !!state.chase.enabled;
      Object.assign(state.chase, {
        enabled: body.enabled != null ? !!body.enabled : state.chase.enabled,
        sceneIds: Array.isArray(body.sceneIds)
          ? body.sceneIds.filter((id) => typeof id === 'string' && state.scenes.some((s) => s.id === id))
          : state.chase.sceneIds,
        holdMs: body.holdMs != null ? Math.max(50, body.holdMs | 0) : state.chase.holdMs,
        fadeMs: body.fadeMs != null ? Math.max(0, body.fadeMs | 0) : state.chase.fadeMs,
        sync: body.sync === 'beat' || body.sync === 'clock' ? body.sync : (state.chase.sync || 'clock'),
        beats: body.beats != null ? Math.max(0.25, Math.min(64, +body.beats || 1)) : (state.chase.beats || 4),
      });
      // A chase with no steps can never be armed: `enabled` left true on an empty list is a
      // landmine — the first "include in chase" later would start a fast chase instantly.
      // For the same reason, adding the first step to an EMPTY list never starts the chase
      // by itself: unless this very request said enabled:true, the transition from empty
      // disarms it and running again is an explicit re-enable.
      if (state.chase.sceneIds.length === 0) state.chase.enabled = false;
      else if (wasEmpty && state.chase.enabled && body.enabled !== true) state.chase.enabled = false;
      if (!state.chase.enabled) engine.chase.running = false;
      // Whose hand the chase's steps are (the scene link reads it): the request that turned the chase on. Any other
      // request that touches a chase already running and is not a hand the lasers obey takes the answer away.
      if (!state.chase.enabled) engine.chaseOrigin = null;
      else if (!wasOn || body.enabled === true) engine.chaseOrigin = originOf(req);
      else if (!originOf(req)) engine.chaseOrigin = null;
      save(); json(res, { ok: true, chase: state.chase });
    },

    // The effects engine: mode, tempo, depth and whether it is running. One route for all
    // four because they are one control — setting a mode against a depth left at 4% from
    // last time is exactly how an effect looks broken when it is working perfectly.
    'POST /api/fx': (req, res, body) => {
      // Per-fixture effect: {mode, ids:[...]} gives just those fixtures their own mode and
      // leaves the rig-wide effect alone ('none' holds them still while the rest run;
      // 'rig' hands them back to the rig-wide effect).
      // {clearFlash:true}: every software-strobe lease lets go (ARM sends it: nothing a closed tab left behind survives).
      if (body.clearFlash === true) {
        let n = 0;
        for (const f of state.fixtures) if (f.fx && f.fx.flash) { delete f.fx; n++; }
        if (n) { save(); pushFrame(); }
        return json(res, { ok: true, cleared: n, fx: state.fx });
      }
      if (Array.isArray(body.ids)) {
        if (body.mode !== 'rig' && !FX_MODES.includes(body.mode)) {
          return json(res, { error: `"${body.mode}" is not an effect` }, 400);
        }
        const ids = new Set(body.ids);
        const hit = state.fixtures.filter((f) => ids.has(f.id));
        if (!hit.length) return json(res, { error: 'none of those fixtures is patched' }, 400);
        for (const f of hit) {
          if (body.mode === 'rig') delete f.fx;
          // flash:true (strobe only) = a leased hit: it flashes a dark lamp too and expires FLASH_LEASE_MS after the last
          // call, so the page re-sends it while the pad is held and a dropped page cannot leave it on.
          else if (body.flash === true && body.mode === 'strobe') f.fx = { mode: 'strobe', flash: true, until: Date.now() + FLASH_LEASE_MS };
          else f.fx = { mode: body.mode };
        }
        state.activeScene = null;
        save(); pushFrame(); return json(res, { ok: true, fx: state.fx, fixtures: hit.length });
      }
      // {all:true}: the effect is for every fixture, so any fixture's own effect gives way.
      if (body.all) for (const f of state.fixtures) delete f.fx;
      // The clamps live in fx.js (sanitizeFxPatch), shared with scene editing — one answer
      // to what a valid fx config is, whichever route it arrives by.
      state.fx = sanitizeFxPatch(state.fx, body);
      // Choosing a mode arms it and choosing "none" disarms it, unless the caller said
      // otherwise: a pad that sets a mode and leaves the engine switched off is a button
      // that visibly does nothing.
      if (body.mode != null && body.enabled == null) state.fx.enabled = state.fx.mode !== 'none';
      save(); pushFrame(); json(res, { ok: true, fx: state.fx });
    },

    // The LFO list, replaced whole. Per-LFO validation lives in lfo.js next to the maths
    // that reads the fields, so a value that gets in is a value the oscillator can run.
    'POST /api/lfos': (req, res, body) => {
      const lfos = sanitizeLfos(body && body.lfos);
      if (!lfos) return json(res, { error: 'lfos must be an array' }, 400);
      state.lfos = lfos;
      save(); pushFrame(); json(res, { ok: true, lfos: state.lfos });
    },

    // Live audio levels, arriving many times a second. Deliberately CHEAP: no save (the
    // levels are volatile by design) and no pushFrame (the 40Hz loop reads them on its
    // next tick anyway — pushing here would double the frame rate under load).
    'POST /api/audio': (req, res, body) => {
      const a = state.audio;
      const now = Date.now();
      const c01 = (v, old) => (Number.isFinite(+v) ? Math.max(0, Math.min(1, +v)) : old);
      a.level = c01(body.level, a.level);
      a.low = c01(body.low, a.low);
      a.mid = c01(body.mid, a.mid);
      a.high = c01(body.high, a.high);
      if (body.beat) a.beatAt = now;
      if (body.bpm !== undefined) {
        a.bpm = Number.isFinite(+body.bpm) ? Math.max(20, Math.min(300, +body.bpm)) : null;
      }
      a.lastAt = now;
      json(res, { ok: true });
    },

    // How the audio drives the rig — this half persists.
    'POST /api/audiocfg': (req, res, body) => {
      state.audioCfg = sanitizeAudioCfg({ ...state.audioCfg, ...(body || {}) });
      save(); pushFrame(); json(res, { ok: true, audioCfg: state.audioCfg });
    },

    // Which widget is on the port, and does it open — answerable without moving a light.
    'POST /api/serial/identify': async (req, res, body) => {
      const port = body && body.port && PORT_NAME.test(String(body.port).trim()) ? portName(body.port) : state.output.serialPort;
      // A port the live output holds is never opened for a probe: say so instead.
      if (state.output.driver === 'enttec' && enttec && enttec.port === port) {
        const d = describePort(port);
        const held = decideIdentify({ port, device: d, held: true });
        return json(res, { ok: true, port, held: true, protocol: null, label: held.label, looksLikeEnttec: false, ports: listPorts(), device: d });
      }
      const probe = new Enttec({ port, offline: offline });
      let result;
      try { result = await probe.identify(); } finally { probe.close(); }
      json(res, { ok: !!result.ok, port, ...result, ports: listPorts(), device: describePort(port) });
    },

    // DMX input: its whole status (sources, ages, rates, what is listening where), and its
    // settings. The settings are machine-level and saved with the rig (see `output`).
    'GET /api/input': (req, res) => json(res, Object.assign(input.status(), { summary: inputSummary(), lanAllowed })),
    'POST /api/input': async (req, res, body) => {
      const cur = state.output.input;
      const next = { ...cur };
      for (const k of ['enabled', 'artnet', 'sacn', 'interfaces', 'universes', 'loss', 'name']) if (body[k] !== undefined) next[k] = body[k];
      state.output.input = sanitizeInputConfig(next);
      // Answered after the sockets have bound (or failed): the reply says what is true.
      await input.configure(state.output.input, { lanAllowed });
      save(); pushFrame();
      json(res, Object.assign(input.status(), { summary: inputSummary(), lanAllowed }));
    },
    // A held look (loss = hold) let go of: the desk has the rig again until signal returns.
    // One universe's input levels for a reader outside the desk (the Nodes editor's DMX In,
    // 2026-10-21): ?universe=<desk universe, 0 = U1>. Read-only; it never switches input on.
    'GET /api/input/levels': (req, res) => {
      const u = Number(new URL(req.url, 'http://localhost').searchParams.get('universe'));
      json(res, Object.assign(inputLevels(input.merger, u, Date.now()), { lanAllowed }));
    },
    'POST /api/input/release': (req, res) => { input.merger.release(); pushFrame(); json(res, { ok: true }); },

    'POST /api/output': (req, res, body) => {
      const before = JSON.stringify(state.output);
      const was = state.output.driver;
      if (body.mode) state.output.mode = body.mode === 'unicast' ? 'unicast' : 'broadcast';
      if (Array.isArray(body.targets)) state.output.targets = body.targets.map(validIp).filter(Boolean);
      if (body.refreshHz != null) state.output.refreshHz = Math.max(1, Math.min(44, body.refreshHz | 0));
      if (body.driver) state.output.driver = ['enttec', 'sacn', 'artnet'].includes(body.driver) ? body.driver : 'artnet';
      if (body.priority != null) state.output.priority = Math.max(0, Math.min(200, body.priority | 0));
      if (body.enabled != null) state.output.enabled = !!body.enabled;
      if (body.broadcastAll != null) state.output.broadcastAll = !!body.broadcastAll;
      if (body.strobeLimit != null) state.output.strobeLimit = !!body.strobeLimit;   // the old 3 flashes a second cap; off by default (N7618)
      if (body.serialPort && PORT_NAME.test(String(body.serialPort).trim())) state.output.serialPort = portName(body.serialPort);
      // Rebuild the driver before answering, so the reply carries the real outcome of the
      // switch. Selecting a port that will not open has to say so here — finding out by
      // noticing the rig is dark is how this project loses an evening.
      const wire = enttecDriver();
      // Values equal to the current ones change nothing: no save, no restart of the send loop.
      if (JSON.stringify(state.output) !== before) {
        // One line per real driver change, so a flip nobody meant is in the journal.
        if (state.output.driver !== was) log('output driver ' + was + ' -> ' + state.output.driver);
        startLoop(); save();
      }
      json(res, {
        ok: true,
        output: state.output,
        serial: wire ? wire.status() : null,
        error: wire && !wire.connected ? wire.lastError : null,
      });
    },

    // Add or change a device sending alongside the main output. {id} updates the one with
    // that id; without an id a new send is added. A rig on two universes with one node and
    // one widget is two lines in this list, and this is the only way to say so.
    'POST /api/output/send': (req, res, body) => {
      const list = state.output.extra || (state.output.extra = []);
      const existing = body && body.id ? list.find((s) => s.id === body.id) : null;
      if (body && body.id && !existing) return json(res, { error: 'no such output' }, 404);
      const send = sanitizeSend(body, existing);
      if (!send) return json(res, { error: 'nothing to add' }, 400);
      if (existing) Object.assign(existing, send);
      else {
        if (list.length >= 16) return json(res, { error: 'sixteen devices is as many as this desk drives' }, 400);
        list.push(send);
      }
      // A serial port cannot be opened twice: the second desk, or the second send, gets
      // "resource busy" and a line that never lights. Say so here rather than at showtime.
      const ports = new Map();
      for (const s of list) {
        if (s.driver !== 'enttec' || !s.enabled) continue;
        if (ports.has(s.serialPort) || (state.output.driver === 'enttec' && s.serialPort === state.output.serialPort)) {
          return json(res, { error: `${s.serialPort} is already driving another output — one program, one port` }, 409);
        }
        ports.set(s.serialPort, s.id);
      }
      closeExtra(send.id);   // rebuild against whatever it now points at
      pruneExtra(); save();
      json(res, { ok: true, send: existing || send, extra: list });
    },

    'POST /api/output/send/remove': (req, res, body) => {
      const id = body && body.id;
      state.output.extra = (state.output.extra || []).filter((s) => s.id !== id);
      closeExtra(id); save();
      json(res, { ok: true, extra: state.output.extra });
    },

    // Add a device by typing its address. This is the path that works on a show network:
    // no internet, no discovery service, nothing to browse — the node is at the address
    // printed on it, and saying so is enough to make it selectable as a unicast target.
    'POST /api/nodes/add': (req, res, body) => {
      const ip = validIp(body && body.address);
      if (!ip) throw new Error('that is not an IP address — four numbers 0-255, like 2.0.0.10');
      const name = body && typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
      const existing = state.output.manual.find((m) => m.ip === ip);
      // Adding an address already in the list renames it rather than refusing: the second
      // add is how you correct a name, and a duplicate row would be two of the same device.
      if (existing) existing.name = name || existing.name;
      else state.output.manual.push({ ip, name });
      save();
      // Ask it who it is straight away, so a device that DOES answer shows its name in the
      // list within the second rather than at the next 10s sweep.
      if (state.output.driver !== 'enttec') artnet.poll([ip]);
      // Typing an address means 'send the show there' — that is the whole reason the address
      // is being typed. Broadcast only reaches the desk's own subnet, and Art-Net gear
      // routinely ships on 2.x.x.x where the broadcast cannot follow, so adding a device and
      // leaving the output pointed somewhere else would add a row that does nothing. Pass
      // send:false to only list it.
      const send = !body || body.send !== false;
      if (send) {
        state.output.mode = 'unicast';
        if (!state.output.targets.includes(ip)) state.output.targets.push(ip);
        save();
      }
      json(res, { ok: true, sending: send, output: state.output, manual: state.output.manual, nodes: nodeList() });
    },

    // Removing a device also stops the show being sent to it. Leaving the address behind in
    // `targets` would keep unicasting at a device that is no longer listed anywhere — the
    // desk would be talking to something the interface says is not part of the rig.
    'POST /api/nodes/remove': (req, res, body) => {
      const ip = validIp(body && body.address);
      state.output.manual = state.output.manual.filter((m) => m.ip !== ip);
      state.output.targets = state.output.targets.filter((t) => t !== ip);
      save();
      json(res, { ok: true, manual: state.output.manual, targets: state.output.targets, nodes: nodeList() });
    },

    // Optional {address} chases one specific node. Worth having when the node is on a
    // foreign subnet and cannot hear the broadcast — the reply still finds its way back,
    // so a direct poll answers "is it reachable at all" when the broadcast says nothing.
    'POST /api/discover': (req, res, body) => {
      const extra = [];
      if (body && typeof body.address === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(body.address.trim())) {
        extra.push(body.address.trim());
      }
      artnet.poll([...state.output.targets, ...extra]);
      json(res, { ok: true, polled: artnet.pollTargets([...state.output.targets, ...extra]) });
    },
  };

  // ---- which show is loaded -------------------------------------------------
  // A space's id as di.iiii makes them (spaceStore's SLUG_REGEX). Anything else is not
  // a space, and never becomes a path on disk.
  const SPACE_ID = /^[a-z0-9-]{3,48}$/;
  // The routes a page opened for one space may use while another show is loaded: the
  // ones that say which show is loaded, and the ones that change it.
  const SHOW_ROUTES = new Set(['GET /api/camera', 'POST /api/camera/config', 'GET /api/camera/frame', 'GET /api/show', 'POST /api/show/open', 'POST /api/show/copy-machine']);

  const who = () => (show.space ? `${show.label || show.space}'s show` : "this machine's own show");

  function isEmptyShow(s) {
    return !s.fixtures.length && !s.scenes.length && !s.looks.length && !s.groups.length
      && !s.sets.length && !(s.midi && Array.isArray(s.midi.maps) && s.midi.maps.length);
  }

  // What this machine's own show holds, read from disk (it is not the one loaded) and
  // remembered by size and time, because the page asks on every poll.
  let machineSeen = { key: '', counts: null };
  function machineCounts() {
    let st;
    try { st = fs.statSync(MACHINE_SHOW); } catch (e) { return null; }
    const key = st.size + ':' + st.mtimeMs;
    if (machineSeen.key === key) return machineSeen.counts;
    let counts = null;
    try {
      const disk = readShow(DATA);
      const n = (k) => (Array.isArray(disk[k]) ? disk[k].length : 0);
      counts = { fixtures: n('fixtures'), scenes: n('scenes'), looks: n('looks') };
      if (!counts.fixtures && !counts.scenes && !counts.looks) counts = null;
    } catch (e) { counts = null; }
    machineSeen = { key, counts };
    return counts;
  }

  function showInfo() {
    const saved = fs.existsSync(showFile());
    return {
      space: show.space,
      label: show.label,
      file: showFile(),
      saved,
      live: !!state.output.enabled,
      // The offer, and only while it can be taken: this space has no show of its own
      // yet, and this machine's own show has something in it.
      machine: show.space && !saved && isEmptyShow(state) ? machineCounts() : null,
    };
  }

  function rememberLoaded() {
    try {
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(LOADED + '.tmp', JSON.stringify({ space: show.space, label: show.label }));
      fs.renameSync(LOADED + '.tmp', LOADED);
    } catch (e) { log('could not remember which show is loaded: ' + e.message); }
  }

  // Load another show in place of this one. The one being left is saved whole first;
  // the rig carries over untouched; the profile registry is emptied of the old show's
  // own fixture types and filled with the new one's (each show carries its own).
  const backupShow = (reason) => backupShowFile(showFile(), reason);

  function switchShow(next) {
    // The show being left is saved first, through the same path as every other save: a
    // failure is reported (status.save) and retried. The switch is then refused — loading
    // the next show replaces `state`, and the edits that could not be written would go
    // with it.
    if (asyncOwes) dirty = true;   // an async save in flight cleared dirty and the gen bump below will drop it: save again, synchronously (import/restore/adopt clear asyncOwes: they wrote the file themselves)
    saveSoon();
    if (!saveStatus.ok) {
      const e = new Error('The show that is loaded could not be saved (' + saveStatus.lastError + '), so nothing was switched and none of it is lost. Try again once it has saved.');
      e.status = 409;
      throw e;
    }
    try { backupShow('before-switch'); } catch (e) { log('could not back up the show before leaving it: ' + e.message); }
    cancelPending();
    cueRunner.close();
    const rig = state.output;
    for (const p of customProfiles()) removeProfile(p.name);
    show = next;
    showWriteGen++;   // an async save still in flight belongs to the show just left
    state = attachAudio(loadState({ keepOutput: rig }));
    engine.state = state;
    input.configure(state.output.input, { lanAllowed });
    engine.cancelFade();
    engine.chase = { running: false, index: 0, nextAt: 0 };
    engine.chaseOrigin = null;
    // A follow sequence belongs to the show it was started in. A space copied from this
    // machine's show has the very same scene ids, so left running it would step on through
    // the other show's scenes.
    engine.cues.stop('another show was loaded');
    stateVersion++;
    rememberLoaded();
    log('  loaded ' + who() + ' — ' + showFile());
    pushFrame();
    cueRunner.resume();
    resumed = true;
  }

  // Replace the loaded show with `disk` (a whole show as plain data) through the way a show
  // is loaded: written as the show's own file (a space's without the rig, like every save),
  // then read back by switchShow -> loadState, which sanitises every field, registers custom
  // profiles before fixtures, keeps the machine's output, cancels fades/chase/cues and bumps
  // stateVersion. A file can therefore never carry the rig, input or network settings in:
  // loadState is given the live rig. `keepChase`: carry the running chase across.
  function replaceShow(disk, { keepChase = false } = {}) {
    const rigNow = state.output;
    const text = show.space ? JSON.stringify(withoutRig(disk)) : JSON.stringify({ ...disk, output: rigNow });
    const chase = { ...engine.chase };
    const origin = engine.chaseOrigin;
    clearTimeout(saveTimer); saveTimer = null; dirty = false; showWriteGen++; asyncOwes = false;
    try {
      fs.mkdirSync(show.dir, { recursive: true });
      writeWhole(showFile(), text);
      switchShow({ ...show });
    } catch (e) {
      // Nothing was loaded: what is on the desk is still unsaved as far as the file goes.
      save();
      throw e;
    }
    if (keepChase) { engine.chase = chase; engine.chaseOrigin = origin; }
  }

  async function handle(req, res, pathname) {
    const url = new URL(req.url, 'http://localhost');
    if (pathname == null) pathname = url.pathname;
    if (pathname === '') pathname = '/';
    // A page opened for one space lives at space/<id>/, so every relative address it
    // uses (api/state, app.js) says which show it is for without anyone adding it.
    // Under it is the desk exactly as always, answering on that space's behalf.
    req.showKey = null;
    const keyed = /^\/space\/([^/]*)(\/.*)?$/.exec(pathname);
    if (keyed) {
      if (!SPACE_ID.test(keyed[1])) return json(res, { error: 'not the name of a space' }, 404);
      // space/<id> → space/<id>/ : relative addresses only resolve under a directory.
      if (!keyed[2]) { res.writeHead(302, { location: keyed[1] + '/' + url.search }); return res.end(); }
      req.showKey = keyed[1];
      pathname = keyed[2];
    }
    if (pathname === FAVICON_204) { res.writeHead(204); return res.end(); }
    const key = req.method + ' ' + pathname;
    if (routes[key]) {
      // Asked for one space's show while another is loaded: said, never answered with
      // the wrong show — a write meant for one show must not land in another.
      if (req.showKey && req.showKey !== show.space && !SHOW_ROUTES.has(key)) {
        return json(res, {
          error: `This desk is running ${who()}, not ${req.showKey}'s.`,
          code: 'other-show', show: showInfo(),
        }, 409);
      }
      try {
        // Under Express the JSON body has already been parsed (and the stream drained);
        // standing alone the desk reads it itself.
        const body = req.method !== 'POST' ? null : (req.body && typeof req.body === 'object' ? req.body : await readBody(req));
        // Awaited, not merely returned: a route that reaches the network (the fixture
      // library) rejects asynchronously, and an un-awaited rejection left the caller
      // holding an open socket for ever while the desk logged to a console nobody reads.
      return await routes[key](req, res, body);
      } catch (e) {
        json(res, { error: e.message }, e.status || 400);
        // An oversize upload is not drained: the socket goes once the refusal is out.
        if (e.status === 413) res.on('finish', () => req.destroy());
        return undefined;
      }
    }
    if (pathname.indexOf('/api/') === 0) return json(res, { error: 'not found' }, 404);

    // A malformed escape in the path (`/%`) threw here, outside every catch, and one
    // request from anyone on the wifi ended the process and the show with it.
    let rel;
    try { rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1)); }
    catch (e) { res.writeHead(400); return res.end('bad path'); }
    const file = path.join(PUBLIC, rel);
    if (file !== PUBLIC && file.indexOf(PUBLIC + path.sep) !== 0) { res.writeHead(403); return res.end('forbidden'); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  }

  function close() {
    camera.close();   // the caller that must wait for the camera to be let go uses closeCamera()
    dmxStream.close();
    clearInterval(timer);
    clearInterval(pollTimer);
    clearTimeout(firstPoll);
    // Anything waiting for the next beat is dropped rather than left to fire into a
    // process that has gone, and every extra device is let go of like the main two.
    cancelPending();
    cueRunner.close();
    if (writing) dirty = true;   // an async save in flight may not finish before the process ends: write it again, synchronously
    try { writeShow(); } catch (e) { log('could not save the show on close: ' + e.message); }
    artnet.close();
    input.close();
    if (enttec) enttec.close();
    if (sacn) sacn.close();
    for (const id of [...extraDrivers.keys()]) closeExtra(id);
  }

  // A restart comes back to the show it left. Only a space whose show is still on disk
  // is loaded again; a space deleted since leaves this machine's own show in place.
  (function comeBack() {
    if (!spaces) return;
    let kept = null;
    try { kept = JSON.parse(fs.readFileSync(LOADED, 'utf8')); } catch (e) { return; }
    const id = kept && kept.space;
    if (typeof id !== 'string' || !SPACE_ID.test(id)) return;
    const dir = spaces.dir(id);
    if (!['show.json', 'show.json.tmp', 'show.prev.json'].some((f) => fs.existsSync(path.join(dir, f)))) {
      log('  ' + id + "'s show is not on disk any more; this machine's own show is loaded");
      return;
    }
    switchShow({ space: id, label: typeof kept.label === 'string' && kept.label ? kept.label.slice(0, 80) : id, dir });
  })();
  // The machine's own show, loaded at boot, carries on its cue list too.
  if (!resumed) cueRunner.resume();

  // `state` and the show file are read through, because loading another show replaces
  // them: a caller holding the desk (the rig's blackout mirror) must reach the live one.
  return {
    handle, close, engine, writeShow, summary, input,
    // For a caller that edits a look object in place: the cached looks JSON is rebuilt on the next poll.
    looksEdited,
    // Let the camera go and wait until its ffmpeg has ended (shutdown waits on this).
    closeCamera: () => camera.close(),
    // The cue runner itself, for a caller in this process that drives the list on a
    // person's behalf (the show page, routes/showRoutes.js) — the same go/load the
    // /api/cues routes call, so there is still ONE clock.
    cueRunner,
    hasLook: (id) => state.looks.some((l) => l.id === id),
    // SCENE EVENT (2026-10-31): `fn({ id, name })` when a scene becomes active, however it was recalled (engine.onScene).
    // `scenes()` is the library as { id, name }, read through to the show that is loaded now.
    onScene: (fn) => engine.onScene(fn),
    scenes: () => state.scenes.map((s) => ({ id: s.id, name: s.name })),
    // A show.json was written for this space from outside (a proposal applied): read it
    // again, dropping any pending save so the old copy is not written over it. False
    // when this desk is running something else.
    adoptShowFile: (id) => {
      if (show.space !== id) return false;
      clearTimeout(saveTimer); saveTimer = null; dirty = false; showWriteGen++; asyncOwes = false;
      switchShow({ ...show });
      return true;
    },
    get state() { return state; },
    get showFile() { return showFile(); },
    get show() { return showInfo(); },
  };
}

module.exports = { createDesk };
