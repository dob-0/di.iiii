'use strict';
const { FINE_NAMES } = require('./roles');
// MOVE TRACK - a look's motor paths in 16 bits, so a slow move glides.
//
// Why: a step of a look holds whole numbers 0..255 and the blend between two steps is rounded to a whole number again. On
// a moving head one whole pan or tilt number is 1 to 2 degrees, so a slow move goes in jumps that the eye sees. The heads
// have a fine channel for the part in between; steps cannot use it (coarse and fine would blend apart, as a saw).
//
// What a look says:   moves: { measure?, tracks: [{ id, role: 'pan' | 'tilt', fine, v: [0..65535, ...] }] }
//   id       the desk's fixture id. The lamp has to be one the look runs on.
//   role     the axis; `fine` is the name its fine channel has in the profile (panFine or pan_fine, tiltFine or tilt_fine).
//   v        16-bit positions at equal distances in time through one loop; the last one joins the first. Between two of them
//            the desk plays a straight line, and every frame it writes both bytes. A jump is two neighbours far apart.
//   measure  beats for one loop; absent = the look's own measure.
// A track replaces the pan / tilt of the steps for that lamp and touches nothing else: colours, levels, zoom and dots are
// the steps'. It runs on the look's clock (bpm, layer speed, beat anchor) and ignores `phase`: a path belongs to one lamp.
// The steps keep their own pan and tilt, so a desk without this file drops `moves` and plays the look as it always did,
// and a look without `moves` never reaches this file.
//
// Pure: no clock is read here, `p` (0..1 through the loop) comes from looks.js stepPosition.

const MOVE_LIMITS = Object.freeze({ tracks: 512, samples: 1024, measureMin: 0.01, measureMax: 64 });
const TOP = 65535;

/** The moves of a look as they are stored, or null. A track with one bad number is dropped whole: the steps still move that lamp. */
function sanitizeMoves(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.tracks)) return null;
  const tracks = [];
  const seen = new Set();
  for (const t of value.tracks.slice(0, MOVE_LIMITS.tracks)) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || t.id.length > 40) continue;
    const names = Object.prototype.hasOwnProperty.call(FINE_NAMES, t.role) ? FINE_NAMES[t.role] : null;
    if (!names || !names.includes(t.fine)) continue;
    const key = t.role + ':' + t.id;
    if (seen.has(key) || !Array.isArray(t.v) || !t.v.length || t.v.length > MOVE_LIMITS.samples) continue;
    if (!t.v.every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    seen.add(key);
    tracks.push({ id: t.id, role: t.role, fine: t.fine, v: t.v.map((x) => Math.max(0, Math.min(TOP, Math.round(x)))) });
  }
  if (!tracks.length) return null;
  const m = value.measure;
  const measure = typeof m === 'number' && Number.isFinite(m) && m > 0 ? Math.max(MOVE_LIMITS.measureMin, Math.min(MOVE_LIMITS.measureMax, m)) : null;
  return { ...(measure == null ? {} : { measure }), tracks };
}

/** The 16-bit position of a track at `p` (0..1 through its loop), a whole number 0..65535. */
function trackAt(v, p) {
  const n = v.length;
  if (n === 1) return v[0];
  const x = (p - Math.floor(p)) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const a = v[i];
  return Math.round(a + (v[(i + 1) % n] - a) * (x - i));
}

/**
 * Puts the tracks into the cells of a look (fixture id -> { role: value }): the coarse and the fine byte of every tracked
 * axis. `runsOn(id)` says whether the look runs on that lamp. Returns the cells it was given.
 */
function applyMoves(moves, p, cells, runsOn) {
  for (const t of moves.tracks) {
    if (!runsOn(t.id)) continue;
    let cell = cells.get(t.id);
    if (!cell) cells.set(t.id, (cell = {}));
    const at = trackAt(t.v, p);
    cell[t.role] = at >> 8;
    cell[t.fine] = at & 255;
  }
  return cells;
}

/** Which axes of which lamps a look tracks: fixture id -> { pan?: fine name, tilt?: fine name }. */
function trackedAxes(moves) {
  const out = new Map();
  for (const t of moves.tracks) {
    const axes = out.get(t.id);
    if (axes) axes[t.role] = t.fine; else out.set(t.id, { [t.role]: t.fine });
  }
  return out;
}

/** A layer's fader on one tracked axis: a crossfade of the two POSITIONS (coarse and fine as one number), as [coarse, fine]. */
function fadePosition(underCoarse, underFine, coarse, fine, level) {
  const from = underCoarse * 256 + underFine;
  const at = Math.max(0, Math.min(TOP, Math.round(from + (coarse * 256 + fine - from) * level)));
  return [at >> 8, at & 255];
}

module.exports = { MOVE_LIMITS, sanitizeMoves, trackAt, applyMoves, trackedAxes, fadePosition };
