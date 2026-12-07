'use strict';
// THE K2 LIVE LAYER (2026-11-27, Emily's XONE:K2 layout): what the controller is doing to the room right now, on top of
// whatever scene plays. Held on the engine, never in the show: a restart comes back to the scenes, like a console
// powered up. The groups are the desk's group faders (state.submasters): bulbs, beams, led, strobe.
//
// The engine asks liveFrame() once per frame for fixtureId -> what to do to that light:
//   values      channel values that replace the scene's (a colour, a zoom, a whole flash)
//   solo        the K2 owns this light outright (a flash, the strobe): no group fader, no effect, no motion
//   gate        0..1 on the level: a mute, a 3-a-second strobe gate
//   motion      0..1 on everything that moves: 0 = the scene stands still, 1 = as saved
//   white       0..1 toward white on the colour channels
//   ringColour  the ring LEDs take the beam's own colour

const HOLD_MS = 2500;        // a hold the page stopped refreshing (tab closed mid-press) lets go by itself
const GROUPS = ['bulbs', 'beams', 'led'];
const STROBE_HOLDS = ['white', 'soft', 'colour'];
// The bulbs/beams/LED strobe never goes past the room's rule: 3 flashes a second, a third of each period lit.
const GATE_PERIOD = 1000 / 3;
const GATE_ON = GATE_PERIOD / 3;
// The colour turn (red -> pink -> violet -> blue -> cyan and back), one way in 16 beats, spread across the lights.
const TURN_BEATS = 16;
// The held WHITE flash is a chase, one light (one column of bulbs) at a time, left -> right -> left, never a dark
// room: the next light comes on as the last goes off. Step length in beats; never shorter than FLASH_MIN_MS, so no
// single light flashes past 3 a second at any tempo.
const FLASH_STEP = { bulbs: 0.5, beams: 0.25, led: 0.5 };
// A light is lit at most every 2nd step (the ping-pong's middle columns), so the floor is half the 3-a-second gate period:
// 100 ms let a held flash run 4-5 a second at 120-180 BPM, past the movers' strobe cap (review of #1431).
const FLASH_MIN_MS = GATE_PERIOD / 2;
// How bright the white flash is (her ask 11-28: the bulbs' white low, 80; 150 was still too bright). Beams and LED stay full.
const FLASH_DIMMER = { bulbs: 80, beams: 255, led: 255 };
// The Thunder Wash's held WHITE strobes (her ask 11-28: both too bright at 150/128): full 80, soft 40, the colour hold stays full.
const HOLD_DIMMER = { white: 80, soft: 40, colour: 255 };
// Groups whose held strobe runs one light at a time (her ask: the beams). Still 3 flashes a second in the room.
const STROBE_RUN = new Set(['beams']);
// The bulbs' effect knob (her ask 2026-11-27): shine, ping-pong, breath, once. Over the scene's own colours.
const GROUP_FX = ['shine', 'pingpong', 'breath', 'once'];
const SHINE_BEATS = 1, PINGPONG_BEATS = 4, BREATH_BEATS = 8, ONCE_STAGGER = 0.5, ONCE_DIP = 1;

function defaultGroup() {
  return { colour: null, white: 0, motion: 1, zoom: null, ring: 0, mute: false, fx: null, fxAt: 0,
    strobeUntil: 0, strobeAt: 0, flashUntil: 0, flashAt: 0 };
}
// A scene recall by hand puts the K2's LOOK back to neutral, so a colour or a mute set on one scene never follows
// her into the next (her words: "you don't need to save it for every scene"). The group faders and the Thunder Wash
// column stay: they are faders and an instrument, not part of the look. Held buttons stay held and let go by
// themselves. `seq` tells the page to forget its own copy.
function resetLook(live) {
  if (!live) return;
  for (const id of GROUPS) Object.assign(live.groups[id], { colour: null, white: 0, motion: 1, zoom: null, ring: 0, mute: false, fx: null, fxAt: 0 });
  Object.assign(live.room, { motion: 1, strobe: 0, turn: false });
  live.seq = (live.seq | 0) + 1;
}
function defaultLive() {
  return {
    seq: 0,
    room: { motion: 1, strobe: 0, turn: false },
    groups: { bulbs: defaultGroup(), beams: defaultGroup(), led: defaultGroup() },
    strobe: { level: 0, speed: 120, colour: [255, 255, 255], white: 0, flash: 128, hold: null, holdUntil: 0 },
  };
}

const unit = (v) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(0, Math.min(1, +v)) : null);
const byte = (v) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(0, Math.min(255, Math.round(+v))) : null);
const rgb = (v) => (Array.isArray(v) && v.length === 3 && v.every((c) => byte(c) != null) ? v.map(byte) : null);

// One flat patch per call: {target: 'room'|'strobe'|'bulbs'|'beams'|'led', ...fields}. Unknown fields are ignored;
// a bad value for a known field is an error, so the page hears about it instead of the room doing nothing.
function applyLivePatch(live, body, now) {
  if (!body || typeof body !== 'object') return { error: 'body must be an object' };
  const t = body.target;
  const bad = (k) => ({ error: `bad ${k} for ${t}` });
  if (t === 'room') {
    const r = live.room;
    if (body.motion != null) { const v = unit(body.motion); if (v == null) return bad('motion'); r.motion = v; }
    if (body.strobe != null) { const v = unit(body.strobe); if (v == null) return bad('strobe'); r.strobe = v; }
    if (body.turn != null) r.turn = !!body.turn;
    return { ok: true };
  }
  if (t === 'strobe') {
    const s = live.strobe;
    for (const k of ['level', 'speed', 'white', 'flash']) {
      if (body[k] != null) { const v = byte(body[k]); if (v == null) return bad(k); s[k] = v; }
    }
    if (body.colour != null) { const v = rgb(body.colour); if (!v) return bad('colour'); s.colour = v; }
    if ('hold' in body) {
      if (body.hold === null || body.hold === false) { s.hold = null; s.holdUntil = 0; }
      else if (STROBE_HOLDS.includes(body.hold)) { s.hold = body.hold; s.holdUntil = now + HOLD_MS; }
      else return bad('hold');
    }
    return { ok: true };
  }
  if (GROUPS.includes(t)) {
    const g = live.groups[t];
    if ('colour' in body) { if (body.colour === null) g.colour = null; else { const v = rgb(body.colour); if (!v) return bad('colour'); g.colour = v; } }
    if ('zoom' in body) { if (body.zoom === null) g.zoom = null; else { const v = byte(body.zoom); if (v == null) return bad('zoom'); g.zoom = v; } }
    for (const k of ['white', 'motion']) {
      if (body[k] != null) { const v = unit(body[k]); if (v == null) return bad(k); g[k] = v; }
    }
    if (body.ring != null) { const v = byte(body.ring); if (v == null) return bad('ring'); g.ring = v; }
    if (body.mute != null) g.mute = !!body.mute;
    if ('fx' in body) {
      const v = body.fx === null || body.fx === false || body.fx === 'none' ? null : body.fx;
      if (v !== null && !GROUP_FX.includes(v)) return bad('fx');
      // A new effect starts from its top (breath full, ping-pong on the left); 'once' plays again every time it is sent.
      if (v !== g.fx || v === 'once') g.fxAt = now;
      g.fx = v;
    }
    // A press (not the 1 s refresh of a held button) starts the chase from the left.
    if (body.strobe != null) { if (body.strobe && !(g.strobeUntil > now)) g.strobeAt = now; g.strobeUntil = body.strobe ? now + HOLD_MS : 0; }
    if (body.flash != null) { if (body.flash && !(g.flashUntil > now)) g.flashAt = now; g.flashUntil = body.flash ? now + HOLD_MS : 0; }
    return { ok: true };
  }
  return { error: 'target must be room, strobe, bulbs, beams or led' };
}

// What the page and the state poll see: holds as plain on/off, never the expiry clock.
function publicLive(live, now) {
  const g = {};
  for (const id of GROUPS) {
    const x = live.groups[id];
    g[id] = { colour: x.colour, white: x.white, motion: x.motion, zoom: x.zoom, ring: x.ring, mute: x.mute, fx: x.fx || null,
      strobe: x.strobeUntil > now, flash: x.flashUntil > now };
  }
  const s = live.strobe;
  return { seq: live.seq | 0, room: { ...live.room }, groups: g,
    strobe: { level: s.level, speed: s.speed, colour: s.colour, white: s.white, flash: s.flash, hold: s.holdUntil > now ? s.hold : null } };
}

// Hue on the green-free arc: p 0 = red (0deg), backwards through magenta and blue to p 1 = cyan (190deg).
function turnColour(p) {
  const h = ((360 - 170 * p) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

// A group's lights in stage order, left to right. Lights standing in one column (the bulbs' front and back row) are
// one step of a chase.
function columnsOf(ids, state) {
  const byId = new Map((state.fixtures || []).map((f) => [f.id, f]));
  const pts = ids.map((id) => { const f = byId.get(id) || {}; return { id, x: +f.x || 0, y: +f.y || 0 }; })
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const cols = [];
  for (const p of pts) {
    const last = cols[cols.length - 1];
    if (last && Math.abs(p.x - last.x) < 0.06) last.ids.push(p.id); else cols.push({ x: p.x, ids: [p.id] });
  }
  return cols.map((c) => c.ids);
}
// Step i of a left -> right -> left run over n places.
function pingpong(i, n) {
  if (n <= 1) return 0;
  const L = 2 * n - 2, k = ((i % L) + L) % L;
  return k < n ? k : L - k;
}
// 0..1, the same for the same (a, b): which bulb glints in which slot.
function hash01(a, b) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const sin2 = (x) => { const s = Math.sin(Math.PI * x); return s * s; };
// The group effect for column k of n (light j of the group), t beats since it was picked: [level 0..1, white 0..1].
// All of them are soft: nothing here turns a light hard on and off.
function groupFx(fx, k, n, j, t, now, beatMs) {
  const pos = n > 1 ? k / (n - 1) : 0;
  if (fx === 'shine') {
    // Glints: now and then a bulb swells to full and washes toward white, each on its own clock, at most one a slot.
    const u = now / Math.max(400, beatMs * SHINE_BEATS) + j * 0.37;
    const s = Math.floor(u);
    const g = hash01(j + 1, s) < 0.3 ? sin2(u - s) : 0;
    return [0.4 + 0.6 * g, 0.6 * g];
  }
  if (fx === 'pingpong') {
    // One soft bar of light runs left -> right -> left, a round trip in PINGPONG_BEATS.
    const q = (t / PINGPONG_BEATS) % 1;
    const x = q < 0.5 ? 2 * q : 2 - 2 * q;
    const d = Math.abs(pos - x) * Math.max(1, n - 1);
    return [0.06 + 0.94 * Math.max(0, Math.min(1, 1 - d / 1.1)), 0];
  }
  if (fx === 'breath') return [0.05 + 0.95 * (1 - sin2(t / BREATH_BEATS)), 0];
  if (fx === 'once') {
    // One dark wave runs through once, left to right, and the bulbs stay as the scene.
    const local = (t - k * ONCE_STAGGER) / ONCE_DIP;
    return [local > 0 && local < 1 ? 1 - 0.95 * sin2(local) : 1, 0];
  }
  return [1, 0];
}

function liveFrame(live, state, now) {
  if (!live) return null;
  const subs = Array.isArray(state.submasters) ? state.submasters : [];
  const idsOf = (gid) => (subs.find((s) => s.id === gid) || {}).fixtureIds || [];
  const out = new Map();
  const at = (id) => {
    let e = out.get(id);
    if (!e) { e = { values: null, solo: false, gate: 1, motion: 1, white: 0, ringColour: false }; out.set(id, e); }
    return e;
  };
  const put = (e, vals) => { e.values = Object.assign(e.values || {}, vals); };
  const gateLit = (now % GATE_PERIOD) < GATE_ON;
  const R = live.room;
  // A colour from the K2. The WLED strip (profile "WLED …") plays its effect from THREE colours (r/g/b, aux5-7,
  // aux8-10) through a palette, so colour 1 alone left a gradient scene in its old colours (her "I change colours,
  // no change for LEDs", 11-28): it gets the colour on all three.
  const profileOf = new Map((state.fixtures || []).map((f) => [f.id, String(f.profile || '')]));
  const colourVals = (id, [r, g, b]) => (/^WLED/i.test(profileOf.get(id) || '')
    ? { r, g, b, w: 0, aux5: r, aux6: g, aux7: b, aux8: r, aux9: g, aux10: b } : { r, g, b, w: 0 });

  // The whole room: motion depth on every light, the colour strobe on bulbs + beams + LED.
  if (R.motion < 1) for (const f of state.fixtures || []) at(f.id).motion *= R.motion;
  const roomIds = [...idsOf('bulbs'), ...idsOf('beams'), ...idsOf('led')];
  if (R.strobe > 0 && !gateLit) for (const id of roomIds) at(id).gate *= 1 - R.strobe;
  if (R.turn && roomIds.length) {
    const beats = now * ((state.fx && state.fx.bpm) || 120) / 60000;
    roomIds.forEach((id, k) => {
      const ph = (beats / (2 * TURN_BEATS) + k / roomIds.length) % 1;
      const [r, g, b] = turnColour(ph < 0.5 ? ph * 2 : 2 - ph * 2);
      put(at(id), colourVals(id, [r, g, b]));
    });
  }

  const beatMs = 60000 / ((state.fx && state.fx.bpm) || 120);
  for (const gid of GROUPS) {
    const G = live.groups[gid];
    const ids = idsOf(gid);
    // The LED follows the bulbs' colour knob (it is the bulbs' strip in her rig) unless it was given its own colour.
    const colour = G.colour || (gid === 'led' ? live.groups.bulbs.colour : null);
    const flashing = G.flashUntil > now;
    const strobing = G.strobeUntil > now;
    const touched = colour || G.white > 0 || G.motion < 1 || G.zoom != null || G.ring > 0 || G.mute || G.fx
      || strobing || flashing;
    if (!ids.length || !touched) continue;
    const run = strobing && STROBE_RUN.has(gid);
    const cols = flashing || run || G.fx ? columnsOf(ids, state) : [ids];
    const colOf = new Map();
    cols.forEach((c, k) => { for (const id of c) colOf.set(id, k); });
    const n = cols.length;
    // The column the white chase is on now, and the one the one-by-one strobe lights (-1 = the dark part of a flash).
    const flashCol = flashing ? pingpong(Math.floor((now - G.flashAt) / Math.max(FLASH_MIN_MS, beatMs * (FLASH_STEP[gid] || 0.5))), n) : -1;
    let strobeCol = -1;
    if (run) { const t = now - G.strobeAt; if (t % GATE_PERIOD < GATE_ON) strobeCol = pingpong(Math.floor(t / GATE_PERIOD), n); }
    const fxBeats = (now - G.fxAt) / beatMs;
    ids.forEach((id, j) => {
      const e = at(id);
      const k = colOf.get(id) || 0;
      if (colour && !R.turn) put(e, colourVals(id, colour));
      if (G.zoom != null) put(e, { zoom: G.zoom });
      if (G.ring > 0) { put(e, { dimmer2: G.ring }); e.ringColour = true; }
      e.white = Math.max(e.white, G.white);
      e.motion *= G.motion;
      if (G.mute) e.gate = 0;
      if (strobing && (run ? k !== strobeCol : !gateLit)) e.gate = 0;
      if (G.fx) { const [m, w] = groupFx(G.fx, k, n, j, fxBeats, now, beatMs); e.gate *= m; e.white = Math.max(e.white, w); }
      if (flashing) {
        // A flash is full white, whatever the scene, the mute or the fader says, running one column at a time.
        put(e, { dimmer: FLASH_DIMMER[gid] ?? 255, r: 255, g: 255, b: 255, w: 255, strobe: 0, color: 0 });
        e.solo = true; e.gate = k === flashCol ? 1 : 0; e.white = 0;
      }
    });
  }

  // The Thunder Wash: the strobe fader plays it at its own speed, colour and flash length; a held button plays it
  // white full, white soft or in the colour, whatever the fader says. Fader down and nothing held = the scene's.
  const S = live.strobe;
  const hold = S.holdUntil > now ? S.hold : null;
  if (hold || S.level > 0) {
    const white = hold === 'white' || hold === 'soft';
    const c = white ? [255, 255, 255] : S.colour;
    const vals = {
      dimmer: hold ? HOLD_DIMMER[hold] : S.level,
      strobe: S.speed, aux1: S.flash, r: c[0], g: c[1], b: c[2], w: white ? 255 : S.white,
    };
    for (const id of idsOf('strobe')) { const e = at(id); put(e, vals); e.solo = true; e.gate = 1; }
  }
  return out.size ? out : null;
}

module.exports = { defaultLive, applyLivePatch, publicLive, liveFrame, resetLook, turnColour, columnsOf, pingpong,
  GROUP_FX, FLASH_DIMMER, HOLD_DIMMER, HOLD_MS, GATE_PERIOD, GATE_ON };
