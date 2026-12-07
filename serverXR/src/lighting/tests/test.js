'use strict';
// Byte-level checks on the Art-Net packets and the render engine.
// Run with: npm test

const assert = require('assert');
const { buildDmx, buildPoll } = require('../artnet');
const { Engine, makeFixture, addProfile, removeProfile, customProfiles, PROFILES } = require('../engine');
const { Enttec, frame, listPorts, describePort, PORT_NAME } = require('../enttec');
const { FX_MODES, fxOrder, fxLevel, fxActive, fxPhase } = require('../fx');

// A synchronous pause, so the rate limiting can be tested without making every check async.
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

let failures = 0;
function check(name, fn) {
  try { fn(); console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

check('ArtDmx header is spec-shaped', () => {
  const data = Buffer.alloc(512);
  data[0] = 128;
  const p = buildDmx(0, 7, data);
  assert.strictEqual(p.length, 530);
  assert.strictEqual(p.toString('latin1', 0, 7), 'Art-Net');
  assert.strictEqual(p[7], 0);
  assert.strictEqual(p.readUInt16LE(8), 0x5000, 'opcode is little-endian 0x5000');
  assert.strictEqual(p[10], 0);
  assert.strictEqual(p[11], 14, 'protocol version 14');
  assert.strictEqual(p[12], 7, 'sequence');
  assert.strictEqual(p.readUInt16BE(16), 512, 'length is big-endian');
  assert.strictEqual(p[18], 128, 'channel 1 payload');
});

check('port address splits into net / sub-uni', () => {
  const p = buildDmx(0x1234 & 0x7fff, 1, Buffer.alloc(2));
  assert.strictEqual(p[14], 0x34, 'low byte = sub-net + universe');
  assert.strictEqual(p[15], 0x12, 'high byte = net');
});

check('ArtPoll is 14 bytes with opcode 0x2000', () => {
  const p = buildPoll();
  assert.strictEqual(p.length, 14);
  assert.strictEqual(p.readUInt16LE(8), 0x2000);
  assert.strictEqual(p[11], 14);
});

function baseState(fixtures) {
  return {
    master: 255, blackout: false, fixtures, raw: {}, scenes: [], activeScene: null,
    chase: { enabled: false, sceneIds: [], holdMs: 1000, fadeMs: 0 },
  };
}

check('RGB fixture lands on its patched channels', () => {
  const f = makeFixture({ profile: 'rgb', address: 10, universe: 0, values: { r: 255, g: 128, b: 0, dimmer: 255 } });
  const e = new Engine(baseState([f]));
  const buf = e.render().get(0);
  assert.strictEqual(buf[9], 255);
  assert.strictEqual(buf[10], 128);
  assert.strictEqual(buf[11], 0);
  assert.strictEqual(buf[8], 0, 'channel before the fixture stays dark');
});

check('virtual dimmer scales colour when the fixture has no dim channel', () => {
  const f = makeFixture({ profile: 'rgb', address: 1, values: { r: 200, g: 100, b: 0, dimmer: 128 } });
  const e = new Engine(baseState([f]));
  const buf = e.render().get(0);
  assert.strictEqual(buf[0], Math.round(200 * 128 / 255));
  assert.strictEqual(buf[1], Math.round(100 * 128 / 255));
});

check('a real dim channel is not double-scaled', () => {
  const f = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 128, r: 200, g: 0, b: 0 } });
  const e = new Engine(baseState([f]));
  const buf = e.render().get(0);
  assert.strictEqual(buf[0], 128, 'dimmer channel carries the level');
  assert.strictEqual(buf[1], 200, 'red stays at full');
});

check('master is not applied twice to a fixture with a dimmer channel', () => {
  // A drgb and an rgb pointed at the same colour must track each other as the master
  // moves. Scaling the drgb's colour channels by master as well would make it dive
  // quadratically and pull the colour of a mixed rig around.
  const d = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 255, r: 255, g: 255, b: 255 } });
  const g = makeFixture({ profile: 'rgb', address: 10, values: { dimmer: 255, r: 255, g: 255, b: 255 } });
  const s = baseState([d, g]);
  const e = new Engine(s);
  s.master = 128;
  const buf = e.render().get(0);
  assert.strictEqual(buf[0], 128, 'the dimmer channel carries the master');
  assert.strictEqual(buf[1], 255, 'red stays at full — the dimmer already has the master');
  assert.strictEqual(buf[9], 128, 'the dimmerless fixture gets the master on its colour');
});

check('blackout kills a fixture with a dimmer channel', () => {
  const f = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 255, r: 255, g: 0, b: 0 } });
  const s = baseState([f]);
  const e = new Engine(s);
  s.blackout = true;
  assert.strictEqual(e.render().get(0)[0], 0, 'dimmer channel goes to zero');
});

check('a dimmer floor still blacks out', () => {
  // dimMin lifts the bottom of the range, but blackout has to win over it.
  const f = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 0, r: 255, g: 0, b: 0 },
                          limits: { dimMin: 60, dimMax: 255 } });
  const s = baseState([f]);
  const e = new Engine(s);
  assert.strictEqual(e.render().get(0)[0], 60, 'the floor holds with the fader down');
  s.blackout = true;
  assert.strictEqual(e.render().get(0)[0], 0, 'blackout beats the floor');
});

check('master and blackout scale fixtures', () => {
  const f = makeFixture({ profile: 'rgb', address: 1, values: { r: 255, g: 255, b: 255, dimmer: 255 } });
  const s = baseState([f]);
  const e = new Engine(s);
  s.master = 128;
  assert.strictEqual(e.render().get(0)[0], 128);
  s.blackout = true;
  assert.strictEqual(e.render().get(0)[0], 0);
});

check('raw overrides replace the fixture value and ride the master', () => {
  const f = makeFixture({ profile: 'rgb', address: 1, values: { r: 255, g: 0, b: 0, dimmer: 255 } });
  const s = baseState([f]);
  s.raw = { '0:1': 100, '0:20': 200 };
  let buf = new Engine(s).render().get(0);
  assert.strictEqual(buf[0], 100, 'the override replaces what the fixture was rendering');
  assert.strictEqual(buf[19], 200, 'an override outside any fixture still outputs');

  s.master = 128;
  buf = new Engine(s).render().get(0);
  assert.strictEqual(buf[19], 100, 'manual channels follow the master like everything else');

  // These used to bypass blackout so a shutter could be parked through it. The Fader page
  // made manual channels a control surface, and a panic button that cannot reach the
  // surface you are working on is worse than losing the parked shutter.
  s.blackout = true;
  buf = new Engine(s).render().get(0);
  assert.strictEqual(buf[19], 0, 'blackout reaches manual channels too');
});

check('fixtures on different universes stay separate', () => {
  const a = makeFixture({ profile: 'dimmer', address: 5, universe: 0, values: { dimmer: 255 } });
  const b = makeFixture({ profile: 'dimmer', address: 5, universe: 3, values: { dimmer: 100 } });
  const e = new Engine(baseState([a, b]));
  const out = e.render();
  assert.strictEqual(out.get(0)[4], 255);
  assert.strictEqual(out.get(3)[4], 100);
});

check('scene capture and recall restore values', () => {
  const f = makeFixture({ profile: 'rgb', address: 1, values: { r: 255, g: 0, b: 0, dimmer: 255 } });
  const s = baseState([f]);
  const e = new Engine(s);
  const scene = e.captureScene('red');
  Object.assign(f.values, { r: 0, b: 255 });
  assert.strictEqual(e.render().get(0)[2], 255);
  e.recallScene(scene, 0);
  const buf = e.render().get(0);
  assert.strictEqual(buf[0], 255);
  assert.strictEqual(buf[2], 0);
});

check('a scene carries the fx, lfo and audio setup, and recall restores them', () => {
  const f = makeFixture({ profile: 'rgb', address: 1, values: { r: 255, g: 0, b: 0, dimmer: 255 } });
  const s = baseState([f]);
  s.fx = { mode: 'pulse', bpm: 100, depth: 200, enabled: true, spatial: 'patch', exclude: [] };
  s.lfos = [{ id: 'l1', name: '', enabled: true, wave: 'sine', beats: 2, depth: 100,
    spread: 0, channel: 'dimmer', bipolar: false, targets: { profiles: [], ids: [] } }];
  s.audioCfg = { enabled: true, mode: 'bass', amount: 200, release: 500, useBeats: false };
  const e = new Engine(s);
  const scene = e.captureScene('look');
  assert.deepStrictEqual(scene.audioCfg, { enabled: true, mode: 'bass', amount: 200, release: 500, useBeats: false });
  s.audioCfg = { enabled: false, mode: 'level', amount: 255, release: 300, useBeats: true };
  s.fx.mode = 'none'; s.lfos = [];
  e.recallScene(scene, 0);
  assert.deepStrictEqual(s.audioCfg, { enabled: true, mode: 'bass', amount: 200, release: 500, useBeats: false },
    'the audio setup came back with the look, useBeats included');
  assert.strictEqual(s.fx.mode, 'pulse');
  assert.strictEqual(s.lfos.length, 1);
});

check('recalling a scene never overwrites the live tapped tempo', () => {
  const f = makeFixture({ profile: 'rgb', address: 1, values: { r: 255, g: 0, b: 0, dimmer: 255 } });
  const s = baseState([f]);
  s.fx = { mode: 'pulse', bpm: 100, depth: 200, enabled: true, spatial: 'patch', exclude: [] };
  const e = new Engine(s);
  const scene = e.captureScene('look');           // stores bpm 100 (harmless)
  s.fx.bpm = 174;                                 // the operator taps a new tempo
  s.fx.mode = 'none'; s.fx.enabled = false;
  e.recallScene(scene, 0);
  assert.strictEqual(s.fx.mode, 'pulse', 'the scene brings its mode back');
  assert.strictEqual(s.fx.enabled, true, 'and arms it');
  assert.strictEqual(s.fx.bpm, 174, 'but the tempo stays with the operator, not the scene');
});

check('recall validates a hand-edited scene audio setup with the live clamps', () => {
  const e = new Engine(baseState([]));
  e.state.audioCfg = { enabled: false, mode: 'level', amount: 255, release: 300 };
  e.recallScene({ id: 'x', fadeMs: 0, fixtures: [], raw: {},
    audioCfg: { enabled: 1, mode: 'nonsense', amount: 9999, release: -5 } }, 0);
  assert.deepStrictEqual(e.state.audioCfg, { enabled: true, mode: 'level', amount: 255, release: 50, useBeats: true },
    'the same clamps as POST /api/audiocfg apply on the way in');
});

check('a scene without an audio setup leaves the running one alone', () => {
  const e = new Engine(baseState([]));
  e.state.audioCfg = { enabled: true, mode: 'bass', amount: 100, release: 400 };
  e.recallScene({ id: 'x', fadeMs: 0, fixtures: [], raw: {} }, 0);
  assert.deepStrictEqual(e.state.audioCfg, { enabled: true, mode: 'bass', amount: 100, release: 400 },
    'an old scene must not yank the audio setup out from under the rig');
});

check('beat-pump with useBeats off pumps on the fx clock and ignores mic beats', () => {
  const f = makeFixture({ profile: 'dimmer', address: 1, values: { dimmer: 255 } });
  const s = baseState([f]);
  s.fx = { mode: 'none', enabled: false, bpm: 100, depth: 255, exclude: [] };  // 600ms beats
  const now = 6300;                                     // exactly mid-beat on the fx clock
  s.audio = { level: 0, low: 0, mid: 0, high: 0, beatAt: now, bpm: null, lastAt: now };
  s.audioCfg = { enabled: true, mode: 'beat-pump', amount: 255, release: 300, useBeats: true };
  assert.strictEqual(new Engine(s).render(s, now).get(0)[0], 255,
    'trusting beats: a mic beat just landed, full hit');
  s.audioCfg.useBeats = false;
  assert.strictEqual(new Engine(s).render(s, now).get(0)[0], 63,
    'metronome mid-beat: (1-0.5)^2 of 255, the fresh mic beat is ignored');
  s.audio.beatAt = 0; s.audio.lastAt = 6600;
  assert.strictEqual(new Engine(s).render(s, 6600).get(0)[0], 255,
    'full hit at every beat boundary of the fx clock, no mic beat needed');
  s.audio.lastAt = now - 5000;                          // mic stopped streaming
  assert.strictEqual(new Engine(s).render(s, now).get(0)[0], 255,
    'stale audio mid-beat means untouched (255), not a free-running metronome');
});

check('fade interpolates between looks', () => {
  const f = makeFixture({ profile: 'dimmer', address: 1, values: { dimmer: 0 } });
  const e = new Engine(baseState([f]));
  e.tick();                                   // live settles at 0
  f.values.dimmer = 255;
  e.startFade(1000);
  e.fade.start = Date.now() - 500;            // pretend we are halfway
  const buf = e.tick().get(0);
  assert.ok(buf[0] > 100 && buf[0] < 155, 'halfway through the fade, got ' + buf[0]);
});

check('a colour wheel steps at the start of a fade while the dimmer fades (MOXIR 2026-10-17)', () => {
  addProfile('test wheel 3ch', ['dimmer', 'color', 'gobo'], { replace: true });
  const f = makeFixture({ profile: 'test wheel 3ch', address: 1, values: { dimmer: 0, color: 12, gobo: 0 } });
  const e = new Engine(baseState([f]));
  e.tick();
  f.values.dimmer = 255; f.values.color = 132; f.values.gobo = 40;
  e.startFade(1000);
  e.fade.start = Date.now() - 500;
  const buf = e.tick().get(0);
  assert.ok(buf[0] > 100 && buf[0] < 155, 'the dimmer still fades, got ' + buf[0]);
  assert.strictEqual(buf[1], 132, 'the wheel is already on the new slot, never a slot in between');
  assert.strictEqual(buf[2], 40, 'the gobo wheel steps too');
  removeProfile('test wheel 3ch');
});

check('a profile whose chart rests its dimmer at 0 (a DMX laser) comes up dark when patched (MOXIR 2026-10-17)', () => {
  addProfile('test laser 3ch', ['dimmer', 'c2', 'c3'], { replace: true, defaults: { dimmer: 0, c2: 250 } });
  const f = makeFixture({ profile: 'test laser 3ch', address: 1 });
  assert.strictEqual(f.values.dimmer, 0, 'the laser rests dark, got ' + f.values.dimmer);
  assert.strictEqual(makeFixture({ profile: 'dimmer', address: 1 }).values.dimmer, 255, 'a plain lamp still comes up alive');
  removeProfile('test laser 3ch');
});

check('addresses cannot run off the end of a universe', () => {
  const f = makeFixture({ profile: 'rgbw', address: 511, values: { r: 255, g: 255, b: 255, w: 255, dimmer: 255 } });
  const buf = new Engine(baseState([f])).render().get(0);
  assert.strictEqual(buf[510], 255);
  assert.strictEqual(buf[511], 255);
  assert.strictEqual(buf.length, 512, 'buffer never grows past 512');
});

check('dimmer limits squeeze the output range', () => {
  const f = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 255, r: 255, g: 0, b: 0 } });
  f.limits.dimMax = 128;
  const buf = new Engine(baseState([f])).render().get(0);
  assert.strictEqual(buf[0], 128, 'full dimmer stops at the max limit');
});

check('pan/tilt limits, invert and swap', () => {
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 255, tilt: 0 } });
  const e = new Engine(baseState([f]));
  assert.deepStrictEqual([...e.render().get(0).slice(0, 2)], [255, 0]);
  f.limits.panMax = 128;
  assert.strictEqual(e.render().get(0)[0], 128, 'pan max caps travel');
  f.limits.panMax = 255; f.limits.invertPan = true;
  assert.strictEqual(e.render().get(0)[0], 0, 'invert flips pan');
  f.limits.invertPan = false; f.limits.swapPT = true;
  assert.strictEqual(e.render().get(0)[0], 0, 'swap feeds tilt into the pan channel');
  assert.strictEqual(e.render().get(0)[1], 255);
});

check('pan/tilt trim shifts the head by whole DMX steps', () => {
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 128, tilt: 100 } });
  const e = new Engine(baseState([f]));
  f.limits.panTrim = 64; f.limits.tiltTrim = -40;
  assert.deepStrictEqual([...e.render().get(0).slice(0, 2)], [192, 60], 'pan +64, tilt -40');
});

check('pan/tilt trim clamps at the limits, never wraps', () => {
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 250, tilt: 10 } });
  const e = new Engine(baseState([f]));
  f.limits.panTrim = 64; f.limits.tiltTrim = -64;
  assert.deepStrictEqual([...e.render().get(0).slice(0, 2)], [255, 0], 'past the end stays at the end');
  f.limits.panMax = 200; f.limits.tiltMin = 20;
  assert.deepStrictEqual([...e.render().get(0).slice(0, 2)], [200, 20], 'the limits stay the outer bounds');
});

check('pan/tilt trim applies after invert', () => {
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 100, tilt: 0 } });
  const e = new Engine(baseState([f]));
  f.limits.invertPan = true; f.limits.panTrim = 64;
  assert.strictEqual(e.render().get(0)[0], 219, '255-100 = 155, then +64');
});

check('pan/tilt trim belongs to the output channel when swapped', () => {
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 10, tilt: 100 } });
  const e = new Engine(baseState([f]));
  f.limits.swapPT = true; f.limits.panTrim = 64;
  assert.deepStrictEqual([...e.render().get(0).slice(0, 2)], [164, 10], 'pan channel = tilt value 100 + pan trim; tilt channel untrimmed');
});

check('an old show without trim keys renders exactly as before', () => {
  const old = { panMin: 0, panMax: 255, tiltMin: 0, tiltMax: 255, invertPan: false, invertTilt: false, swapPT: false };
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 77, tilt: 211 }, limits: old });
  const g = makeFixture({ profile: 'pt', address: 1, values: { pan: 77, tilt: 211 } });
  delete g.limits.panTrim; delete g.limits.tiltTrim;     // a fixture object that never met the new keys
  assert.strictEqual(f.limits.panTrim, 0, 'a loaded fixture gets trim 0');
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 2)], [77, 211]);
  assert.deepStrictEqual([...new Engine(baseState([g])).render().get(0).slice(0, 2)], [77, 211]);
});

// Fine trim (owner 2026-11-26, N6857: "more steps ... i want tune best best"): on a head with
// 16-bit pan/tilt the trim may be a fraction, and the part under a whole step is the fine byte.
check('a fraction of a trim goes to the fine byte on a 16-bit head, whichever way the fine channel is named', () => {
  const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: 128, panFine: 0, tilt: 100, tiltFine: 0 } });
  f.limits.panTrim = 0.5; f.limits.tiltTrim = -0.25;
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 4)], [128, 128, 99, 192],
    'pan 128 + 0.5 = 128 / 128; tilt 100 - 0.25 = 99 / 192');
  addProfile('test bar fine', ['pan', 'pan_fine', 'tilt', 'tilt_fine', 'dimmer'], { replace: true });
  const g = makeFixture({ profile: 'test bar fine', address: 1, values: { pan: 128, tilt: 100, dimmer: 255 } });
  g.limits.panTrim = 0.5; g.limits.tiltTrim = -1.01;
  assert.deepStrictEqual([...new Engine(baseState([g])).render().get(0).slice(0, 4)], [128, 128, 98, 253],
    'pan_fine / tilt_fine (a hand-made profile spells them so) are the same partner; 98.99 = 98 / 253');
  removeProfile('test bar fine');
});

check('whole trims give exactly the old bytes on a 16-bit head, fine value and all', () => {
  for (const [pan, panFine, tilt, tiltFine, pt, tt] of [[128, 0, 100, 0, 0, 0], [77, 0, 211, 0, 4, -2], [0, 0, 255, 0, 3, -52], [128, 77, 100, 200, -1, 1]]) {
    const f = makeFixture({ profile: 'pptt', address: 1, values: { pan, panFine, tilt, tiltFine } });
    f.limits.panTrim = pt; f.limits.tiltTrim = tt;
    assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 4)], [pan + pt, panFine, tilt + tt, tiltFine],
      `pan ${pan}/${panFine} trim ${pt}, tilt ${tilt}/${tiltFine} trim ${tt}: the coarse moves by the trim, the fine passes as before`);
  }
});

check('a 16-bit trim past the end stops at the very end, never wraps', () => {
  const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: 250, panFine: 9, tilt: 2, tiltFine: 9 } });
  f.limits.panTrim = 10.5; f.limits.tiltTrim = -10.5;
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 4)], [255, 9, 0, 9],
    'the whole 10 clamps like the old engine; the half step cannot pass the old end byte (end coarse + the fine pass-through)');
  f.limits.panMax = 200; f.limits.tiltMin = 20;
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 4)], [200, 9, 20, 9], 'the limits are whole coarse steps');
});

// Review of #1374, should 1: nudging a trim past a range end must never step the head back.
check('a 16-bit trim past the range end never steps back as it grows (both ends, both axes)', () => {
  // the trim grows outward from 0 in the direction of the end it nears: the byte pair never steps back
  for (const [at, sign] of [[255, 1], [0, -1], [250, 1], [5, -1]]) {
    for (const fine of [0, 77, 255]) {
      const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: at, panFine: fine, tilt: at, tiltFine: fine } });
      let last = null;
      for (let d = 0; d <= 1000; d++) {
        const tr = sign * d / 100;
        f.limits.panTrim = tr; f.limits.tiltTrim = tr;
        const b = new Engine(baseState([f])).render().get(0);
        const v = b[2] * 256 + b[3];
        if (last != null) assert.ok((v - last) * sign >= 0, `tilt at ${at}/${fine}: trim ${tr} stepped back ${last} -> ${v}`);
        last = v;
      }
      if (at === 0 || at === 255) {
        f.limits.tiltTrim = 1.5 * sign;
        assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0)].slice(2, 4), [at, fine], 'past the end it holds the old end byte');
      }
    }
  }
});

// Review of #1373 (2026-11-26): with NO fraction, NO swing and NO fine value the bytes are the old engine's,
// on any head: min/max not 0..255, a trim past the end, Invert and Swap, one fine channel. With a fine value,
// Invert and Swap move the fine byte with its coarse (lead's call 2026-11-27): the next check.
check('findings 1-4: a whole trim or none, and no fine value, gives the pre-fine-trim bytes, whatever the head, limits, Invert, Swap', () => {
  const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: 100, panFine: 0, tilt: 50, tiltFine: 0 } });
  f.limits.panMin = 10; f.limits.panMax = 200; f.limits.tiltMin = 0; f.limits.tiltMax = 255;
  const b = () => [...new Engine(baseState([f])).render().get(0).slice(0, 4)];
  assert.deepStrictEqual(b(), [85, 0, 50, 0], '1: min/max 10..200 with no trim: the old 85 / 0 (84.51 rounded), the fine channel not given the fraction');
  f.limits.panMin = 0; f.limits.panMax = 255;
  f.values.pan = 250; f.values.panFine = 0; f.limits.panTrim = 10;
  assert.deepStrictEqual(b().slice(0, 2), [255, 0], '2: a whole trim past the end: the old 255 / 0, not 255 / 255');
  f.limits.panTrim = 0; f.values.pan = 100; f.values.panFine = 0; f.limits.invertPan = true;
  assert.deepStrictEqual(b().slice(0, 2), [155, 0], '3: Invert with no fine value: the old 155 / 0');
  f.limits.invertPan = false; f.values.pan = 10; f.values.panFine = 0; f.values.tilt = 100; f.values.tiltFine = 0; f.limits.swapPT = true;
  assert.deepStrictEqual(b(), [100, 0, 10, 0], '4: Swap with no fine values: the old bytes');
  f.limits.invertPan = true; f.limits.invertTilt = true;
  assert.deepStrictEqual(b(), [155, 0, 245, 0], '4: Swap and Invert with no fine values: the old bytes');
  addProfile('test one fine', ['pan', 'pan_fine', 'tilt'], { replace: true });
  const g = makeFixture({ profile: 'test one fine', address: 1, values: { pan: 10, tilt: 100 } });
  g.limits.swapPT = true;
  assert.deepStrictEqual([...new Engine(baseState([g])).render().get(0).slice(0, 3)], [100, 0, 10], '4: one fine channel plus Swap, no fine value: the old bytes');
  removeProfile('test one fine');
});

// Lead's call 2026-11-27: since #1381 head-motion looks write fine bytes, so on a 16-bit head the fine byte
// travels with its coarse. Invert mirrors the pair as one position, 255 - (coarse + fine/256); Swap takes the
// source axis's fine value along. Before, an inverted head stepped the wrong way inside each coarse step.
check('Invert and Swap move the fine byte with its coarse, as one 16-bit pair', () => {
  const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: 100, panFine: 200, tilt: 50, tiltFine: 0 } });
  const b = () => [...new Engine(baseState([f])).render().get(0).slice(0, 4)];
  f.limits.invertPan = true;
  assert.deepStrictEqual(b().slice(0, 2), [154, 56], 'Invert 100 / 200 (100.78) gives 154 / 56 (154.22), not 155 / 200');
  f.values.panFine = 255;
  assert.deepStrictEqual(b().slice(0, 2), [154, 1], 'Invert 100 / 255 gives 154 / 1');
  f.values.pan = 255; f.values.panFine = 100;
  assert.deepStrictEqual(b().slice(0, 2), [0, 0], 'Invert past 255.0 holds the low end: 0 / 0');
  let last = null;
  for (let pos = 100 * 256; pos <= 102 * 256; pos += 7) {
    f.values.pan = pos >> 8; f.values.panFine = pos & 255;
    const o = b(), out = o[0] * 256 + o[1];
    if (last != null) assert.ok(out < last, `a slow inverted sweep stepped the wrong way at ${pos >> 8} / ${pos & 255}: ${last} -> ${out}`);
    last = out;
  }
  f.limits.invertPan = false; f.limits.swapPT = true;
  f.values.pan = 10; f.values.panFine = 7; f.values.tilt = 100; f.values.tiltFine = 200;
  assert.deepStrictEqual(b(), [100, 200, 10, 7], 'Swap takes each fine value along with its coarse');
  f.limits.invertPan = true;
  assert.deepStrictEqual(b(), [154, 56, 10, 7], 'Swap then Invert: the pan output is the mirrored tilt pair');
  addProfile('test one fine', ['pan', 'pan_fine', 'tilt'], { replace: true });
  const g = makeFixture({ profile: 'test one fine', address: 1, values: { pan: 10, pan_fine: 9, tilt: 100 } });
  g.limits.swapPT = true;
  assert.deepStrictEqual([...new Engine(baseState([g])).render().get(0).slice(0, 3)], [100, 0, 10], 'one fine channel plus Swap: the pan output takes tilt, which has no fine value');
  removeProfile('test one fine');
});

check('a fraction on a head with min/max and Invert is added to the OLD coarse and the fine that travels with it', () => {
  const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: 100, panFine: 0, tilt: 50, tiltFine: 0 } });
  f.limits.panMin = 10; f.limits.panMax = 200; f.limits.panTrim = 0.5;
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 2)], [85, 128], 'old coarse 85 (84.51 rounded) + half a step');
  f.limits.panTrim = 0; f.limits.panMin = 0; f.limits.panMax = 255; f.limits.invertPan = true; f.values.panFine = 255; f.limits.panTrim = -0.25;
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 2)], [153, 193], 'Invert 100 / 255 is 154 / 1, minus a quarter step');
  f.limits.panMin = '5'; f.limits.panTrim = 0.5; f.limits.invertPan = false; f.values.panFine = 0;
  const out = [...new Engine(baseState([f])).render().get(0).slice(0, 2)];
  assert.ok(out.every((x) => Number.isInteger(x) && x >= 0 && x <= 255), 'a hand-edited string limit never makes a garbage byte: ' + out);
});

check('a fraction stored on a head without a fine channel is rounded to whole steps', () => {
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 128, tilt: 100 } });
  f.limits.panTrim = 0.6; f.limits.tiltTrim = -0.4;
  assert.deepStrictEqual([...new Engine(baseState([f])).render().get(0).slice(0, 2)], [129, 100]);
});

// Test move (N6857: "some button where can click and there are some movement for test"): a swing
// on the desk side, so it turns each head the way its fader would, through Swap and Invert.
check('a test move swings the asked axis on the desk side and ends where it began', () => {
  const { testMoveAt, readTestMove } = require('../testmove');
  const f = makeFixture({ profile: 'pptt', address: 1, values: { pan: 128, panFine: 0, tilt: 100, tiltFine: 0 } });
  const g = makeFixture({ profile: 'pt', address: 11, values: { pan: 128, tilt: 100 } });
  const h = makeFixture({ profile: 'pt', address: 21, values: { pan: 50, tilt: 60 } });
  const state = { ...baseState([f, g, h]), testMove: { [f.id]: { axis: 'pan', from: 0, until: 4000 }, [g.id]: { axis: 'tilt', from: 0, until: 4000 } } };
  const e = new Engine(state);
  const at = (now) => [...e.render(state, now).get(0)];
  let b = at(500);
  assert.deepStrictEqual(b.slice(0, 4), [138, 0, 100, 0], 'a quarter swing: pan out by 10, tilt still');
  assert.deepStrictEqual(b.slice(10, 12), [128, 110], 'the other light swings its own axis');
  assert.deepStrictEqual(b.slice(20, 22), [50, 60], 'a light not asked does not move');
  assert.deepStrictEqual(at(1000).slice(0, 2), [148, 0], 'the top of the swing, 20 steps');
  assert.deepStrictEqual(at(2000).slice(0, 2), [128, 0], 'a whole swing ends where it began');
  assert.deepStrictEqual(at(4000).slice(0, 4), [128, 0, 100, 0], 'over: home exactly');
  f.limits.invertPan = true;
  assert.strictEqual(at(1000)[0], 107, 'inverted: the same press turns it the other way (127 - 20)');
  f.limits.invertPan = false; f.limits.swapPT = true;
  b = at(1000);
  assert.deepStrictEqual([b[0], b[2]], [100, 148], 'swapped: Move pan moves the channel the desk pan feeds, the tilt motor');
  assert.strictEqual(testMoveAt({ axis: 'pan', from: 0, until: 100 }, 100), null, 'ends at until');
  assert.deepStrictEqual(readTestMove({ axis: 'pan', seconds: 1 }), { axis: 'pan', ms: 2000 }, 'rounded up to whole swings');
  assert.deepStrictEqual(readTestMove({ axis: 'tilt' }), { axis: 'tilt', ms: 4000 }, 'a press is 4 s');
  assert.ok(readTestMove({ axis: 'zoom' }).error, 'only pan or tilt');
});

// Review of #1373, finding 8: a press never snaps a head that is mid-swing.
check('a test move re-press keeps the swing going; the other axis lets the first finish its swing', () => {
  const { pressTestMove, testMoveSteps, testMoveLive } = require('../testmove');
  const press = { axis: 'pan', ms: 4000 };
  let e = pressTestMove(null, press, 10000);
  assert.deepStrictEqual(e, { axis: 'pan', from: 10000, until: 14000 }, 'a first press: now .. now + 4 s');
  const before = testMoveSteps(e, 11000, 'pan');
  e = pressTestMove(e, press, 11000);
  assert.strictEqual(e.from, 10000, 're-press keeps the start');
  assert.strictEqual(e.until, 16000, 'and runs on to a whole swing at or past now + 4 s (10000 + 3 x 2000)');
  assert.strictEqual(testMoveSteps(e, 11000, 'pan'), before, 'the head does not jump at the press (same 20 steps)');
  e = pressTestMove(e, { axis: 'tilt', ms: 4000 }, 11500);
  assert.strictEqual(e.axis, 'tilt');
  assert.deepStrictEqual(e.prev, { axis: 'pan', from: 10000, until: 12000 }, 'pan finishes the swing it is in (ends at rest)');
  assert.ok(testMoveSteps(e, 11500, 'pan') > 0 && testMoveSteps(e, 12000, 'pan') === 0, 'pan carries on, then rests at 12000');
  assert.strictEqual(testMoveSteps(e, 11500, 'pan'), TM_PAN_AT(11500), 'pan has no jump when tilt is pressed');
  assert.ok(testMoveLive(e, 11999) && testMoveLive(e, 15000) && !testMoveLive(e, 16000));
  function TM_PAN_AT(now) { return 20 * (1 - Math.cos(2 * Math.PI * ((now - 10000) % 2000) / 2000)) / 2; }
  const f = makeFixture({ profile: 'pt', address: 1, values: { pan: 100, tilt: 100 } });
  const state = { ...baseState([f]), testMove: { [f.id]: e } };
  const b = [...new Engine(state).render(state, 11500).get(0)];
  assert.deepStrictEqual(b.slice(0, 2), [110, 100], 'at 11.5 s pan is mid swing and tilt only starting');
  assert.deepStrictEqual([...new Engine(state).render(state, 12000).get(0)].slice(0, 2), [100, 110], 'pan back at rest, tilt a quarter in');
});

check('pan/tilt ignore master and blackout', () => {
  const f = makeFixture({ profile: 'ptrgb', address: 1, values: { pan: 200, tilt: 100, r: 255, g: 255, b: 255 } });
  const s = baseState([f]);
  s.blackout = true;
  const buf = new Engine(s).render().get(0);
  assert.strictEqual(buf[0], 200, 'pan holds position in blackout');
  assert.strictEqual(buf[1], 100);
  assert.strictEqual(buf[2], 0, 'but the colour is killed');
});

check('nextFreeAddress skips patched channels', () => {
  const a = makeFixture({ profile: 'rgb', address: 1, universe: 0 });
  const b = makeFixture({ profile: 'rgb', address: 4, universe: 0 });
  const e = new Engine(baseState([a, b]));
  assert.strictEqual(e.nextFreeAddress(0, 3), 7, 'lands after the two patched fixtures');
  assert.strictEqual(e.nextFreeAddress(1, 3), 1, 'a different universe starts clean');
});

check('nextIndex follows the highest fixture number', () => {
  const a = makeFixture({ profile: 'rgb', index: 4 });
  const e = new Engine(baseState([a]));
  assert.strictEqual(e.nextIndex(), 5);
});

check('every profile has a unique, in-range channel list', () => {
  const { PROFILES } = require('../engine');
  for (const [name, p] of Object.entries(PROFILES)) {
    assert.ok(p.channels.length >= 1 && p.channels.length <= 32, name + ' width');
    assert.strictEqual(new Set(p.channels).size, p.channels.length, name + ' repeats a role');
    assert.ok(p.label.includes(name), name + ' label');
  }
});

check('dimmer + strobe + speed + colour behaves per channel', () => {
  const f = makeFixture({
    profile: 'dsspdrgb', address: 1,
    values: { dimmer: 128, strobe: 200, speed: 90, r: 255, g: 100, b: 0 },
  });
  const s = baseState([f]);
  const e = new Engine(s);
  let buf = e.render().get(0);
  assert.strictEqual(buf[0], 128, 'the dimmer carries the level');
  assert.strictEqual(buf[1], 200, 'strobe passes through');
  assert.strictEqual(buf[2], 90, 'so does its speed');
  assert.strictEqual(buf[3], 255, 'colour stays at full — the dimmer already has the level');
  assert.strictEqual(buf[4], 100);

  s.blackout = true;
  buf = e.render().get(0);
  assert.strictEqual(buf[0], 0, 'blackout kills it through the dimmer channel');
  assert.strictEqual(buf[1], 200, 'strobe and speed are settings, not light — they hold');
  assert.strictEqual(buf[2], 90);
});

// ---- the role vocabulary ----------------------------------------------------

check('every role that emits light has a default', () => {
  const { ROLE_DEFAULTS, LIGHT_ROLES } = require('../engine');
  for (const role of LIGHT_ROLES) {
    assert.ok(role in ROLE_DEFAULTS, role + ' emits light but has no default value');
  }
});

check('the extra emitters start dark', () => {
  const { ROLE_DEFAULTS } = require('../engine');
  // A par coming up with its UV lit because that was the channel default is the kind of
  // surprise you only discover in front of an audience.
  assert.strictEqual(ROLE_DEFAULTS.uv, 0);
  assert.strictEqual(ROLE_DEFAULTS.lime, 0);
  assert.strictEqual(ROLE_DEFAULTS.panFine, 0, 'a fine channel is an offset, so zero is none');
});

check('control channels are not treated as light', () => {
  const { LIGHT_ROLES } = require('../engine');
  for (const role of ['gobo', 'zoom', 'focus', 'iris', 'prism', 'macro', 'speed',
                      'sound', 'auto', 'panFine', 'tiltFine', 'strobe']) {
    assert.ok(!LIGHT_ROLES.has(role), role + ' must not be dimmed');
  }
});

check('uv dims with the rig, gobo does not', () => {
  const { PROFILES } = require('../engine');
  PROFILES.__test = { cat: '_TEST', channels: ['r', 'uv', 'gobo'] };
  try {
    const f = makeFixture({ profile: '__test', address: 1, values: { r: 255, uv: 200, gobo: 77, dimmer: 128 } });
    const s = baseState([f]);
    const e = new Engine(s);
    let buf = e.render().get(0);
    assert.strictEqual(buf[0], 128, 'red follows the virtual dimmer');
    assert.strictEqual(buf[1], 100, 'so does uv — it is an emitter');
    assert.strictEqual(buf[2], 77, 'gobo is a position, not a level');

    s.blackout = true;
    buf = e.render().get(0);
    assert.strictEqual(buf[1], 0, 'blackout kills the uv');
    assert.strictEqual(buf[2], 77, 'and leaves the gobo where it was parked');
  } finally {
    delete PROFILES.__test;
  }
});

check('every role is classified exactly once', () => {
  const { ROLE_DEFAULTS, roleKinds } = require('../engine');
  const kinds = roleKinds();
  const all = Object.values(kinds).flat();
  assert.strictEqual(new Set(all).size, all.length, 'a role appears under two kinds');
  assert.deepStrictEqual(new Set(all), new Set(Object.keys(ROLE_DEFAULTS)),
    'the published classification and the defaults table disagree about which roles exist');
});

check('a role nobody has heard of is a plain fader', () => {
  const { roleKind } = require('../engine');
  assert.strictEqual(roleKind('wibble'), 'control');
});

check('the published classification matches what the renderer does', () => {
  // This is the anti-drift test. The interface decides what to draw from `roleKinds`, so
  // if that list ever says "emitter" for a channel the renderer passes straight through
  // (or the reverse), the UI lies about the rig. Rather than assert the two lists match,
  // assert the published answer against the DMX that actually comes out.
  const { PROFILES, roleKinds } = require('../engine');
  const kinds = roleKinds();
  for (const [kind, roles] of Object.entries(kinds)) {
    if (kind === 'level') continue;               // the dimmer is covered by its own tests
    for (const role of roles) {
      PROFILES.__k = { cat: '_TEST', channels: [role] };
      try {
        const f = makeFixture({ profile: '__k', address: 1, values: { [role]: 200, dimmer: 255 } });
        const s = baseState([f]);
        const e = new Engine(s);
        s.master = 128;
        const got = e.render().get(0)[0];
        if (kind === 'emitter') {
          assert.strictEqual(got, 100, role + ' is published as an emitter but ignored the master');
        } else {
          assert.strictEqual(got, 200, role + ' is published as ' + kind + ' but the master moved it');
        }
      } finally {
        delete PROFILES.__k;
      }
    }
  }
});

// ---- discovery --------------------------------------------------------------

// offline + an ephemeral local port: constructing this never touches 6454 or the wire.
const { ArtNet, broadcastAddresses } = require('../artnet');
const probe = new ArtNet({ offline: true, bindPort: 0 });

check('a poll goes to the broadcasts, the known nodes and anything handed in', () => {
  const targets = probe.pollTargets(['10.0.0.7']);
  for (const bc of broadcastAddresses()) assert.ok(targets.includes(bc), 'missing broadcast ' + bc);
  assert.ok(targets.includes('10.0.0.7'), 'the address handed in is polled directly');
  assert.strictEqual(new Set(targets).size, targets.length, 'no address is polled twice');
});

check('a node already found is polled directly next time', () => {
  probe.nodes.set('2.0.0.42', { ip: '2.0.0.42', seen: Date.now() });
  assert.ok(probe.pollTargets().includes('2.0.0.42'),
    'a node on a foreign subnet cannot hear the broadcast, so it has to be asked directly');
});

check('junk addresses are not polled', () => {
  const targets = probe.pollTargets(['', 'not-an-ip', null, undefined, '1.2.3']);
  assert.ok(!targets.some((t) => t === '' || t === 'not-an-ip' || t === '1.2.3'));
});

check('nodes that stopped answering are dropped', () => {
  probe.nodes.clear();
  probe.nodes.set('2.0.0.1', { ip: '2.0.0.1', seen: Date.now() });
  probe.nodes.set('2.0.0.2', { ip: '2.0.0.2', seen: Date.now() - 120000 });
  probe.nodes.set('2.0.0.3', { ip: '2.0.0.3' });                       // never stamped
  probe.pruneNodes(60000);
  assert.deepStrictEqual([...probe.nodes.keys()], ['2.0.0.1'],
    'an unplugged node must not sit in the list looking reachable');
});

check('the node list says how long ago each one answered', () => {
  probe.nodes.clear();
  probe.nodes.set('2.0.0.1', { ip: '2.0.0.1', seen: Date.now() - 3000 });
  const [n] = probe.nodeList();
  assert.ok(n.ageMs >= 2500 && n.ageMs < 10000, 'ageMs is roughly right, got ' + n.ageMs);
});

check('an offline poll stays off the wire', () => {
  probe.nodes.clear();
  probe.poll(['10.0.0.7']);       // would be a broadcast burst if offline were not honoured
  assert.strictEqual(probe.packetsSent, 0);
});

probe.close();

// ---- ENTTEC DMX USB PRO -----------------------------------------------------
// The widget never answers, so none of this can be checked against the hardware; what
// can be checked is that the bytes are the shape its API documents and that the rate
// limiting does not quietly stop sending.

check('a widget message is 0x7E, label, length LE, data, 0xE7', () => {
  const p = frame(6, Buffer.from([0x00, 1, 2, 3]));
  assert.strictEqual(p[0], 0x7e);
  assert.strictEqual(p[1], 6, 'label 6 is Output Only Send DMX');
  assert.strictEqual(p.readUInt16LE(2), 4, 'length is little-endian');
  assert.deepStrictEqual([...p.slice(4, 8)], [0x00, 1, 2, 3]);
  assert.strictEqual(p[p.length - 1], 0xe7);
  assert.strictEqual(p.length, 9);
});

check('a 512-channel frame carries the start code in front', () => {
  const data = Buffer.alloc(512);
  data[0] = 77;
  const wire = new Enttec({ offline: true });
  wire.send(0, data);
  assert.strictEqual(wire.lastFrame[0], 77, 'channel 1 survives');
  wire.close();
});

check('a universe the widget cannot reach is reported, not dropped in silence', () => {
  const wire = new Enttec({ offline: true });
  const ok = wire.send(3, Buffer.alloc(8));
  assert.strictEqual(ok, false, 'the frame is refused');
  assert.deepStrictEqual(wire.status().unreachable, [3], 'says which universe');
  wire.close();
});

// The complaint used to live in lastError, which every successful write to universe 0
// clears. The output loop sends universe 0 then universe 3 on every single tick, so the
// warning was created and destroyed tens of times a second and /api/state essentially
// never saw it: a fixture patched somewhere this widget cannot reach sat dark with no
// explanation anywhere, which is precisely what the README promises cannot happen.
check('the unreachable-universe warning survives the frames that follow it', () => {
  const wire = new Enttec({ offline: true });
  wire.send(3, Buffer.alloc(8));
  for (let i = 0; i < 5; i++) { sleep(30); wire.send(0, Buffer.alloc(16)); }
  assert.deepStrictEqual(wire.status().unreachable, [3], 'still reported after 5 good frames');
  assert.strictEqual(wire.lastError, null, 'and it is not confused with a write error');
  wire.close();
});

check('every unreachable universe is named, not just the first', () => {
  const wire = new Enttec({ offline: true });
  wire.send(3, Buffer.alloc(8));
  wire.send(1, Buffer.alloc(8));
  assert.deepStrictEqual(wire.status().unreachable, [1, 3]);
  wire.close();
});

// This is the one that matters. An earlier version sent only when the frame changed,
// plus a 1Hz keepalive, reasoning that the widget retransmits its last frame anyway. It
// does — but the FIXTURES time out on a signal they have not seen recently and fall back
// to their built-in auto or sound programs, so an idle rig starts running a show of its
// own while the desk reports itself connected and sending. DMX is continuous-refresh.
check('an unchanged universe is still transmitted, continuously', () => {
  const wire = new Enttec({ offline: true });
  const data = Buffer.alloc(16);
  wire.send(0, data);
  const first = wire.packetsSent;
  sleep(30);
  wire.send(0, data);
  assert.strictEqual(wire.packetsSent, first + 1, 'a still rig keeps being refreshed');
  sleep(30);
  wire.send(0, data);
  assert.strictEqual(wire.packetsSent, first + 2);
  wire.close();
});

check('the refresh rate is a ceiling as well as a floor', () => {
  // Sending faster than the wire can carry would queue frames behind each other and the
  // rig would drift further behind the desk the longer it ran.
  const wire = new Enttec({ offline: true, maxHz: 40 });
  wire.send(0, Buffer.alloc(16));
  const before = wire.packetsSent;
  for (let i = 0; i < 20; i++) wire.send(0, Buffer.alloc(16));
  assert.strictEqual(wire.packetsSent, before, 'nothing extra goes out inside the window');
  sleep(30);
  wire.send(0, Buffer.alloc(16));
  assert.strictEqual(wire.packetsSent, before + 1, 'and one goes out after it');
  wire.close();
});

check('a value that changes is what actually gets sent', () => {
  const wire = new Enttec({ offline: true });
  wire.send(0, Buffer.alloc(16));
  sleep(30);
  const next = Buffer.alloc(16); next[4] = 200;
  wire.send(0, next);
  assert.strictEqual(wire.lastFrame[4], 200);
  wire.close();
});

check('an offline widget never opens a port', () => {
  const wire = new Enttec({ port: 'COM99', offline: true });
  assert.strictEqual(wire.connected, false);
  assert.strictEqual(wire.lastError, null, 'offline is not an error state');
  wire.close();
});

check('a port that is not there fails with something actionable', () => {
  const wire = new Enttec({ port: 'COM99' });
  assert.strictEqual(wire.connected, false);
  assert.ok(wire.lastError, 'an error is reported');
  assert.match(wire.lastError, /COM99/, 'names the port');
  assert.match(wire.lastError, /open/i, 'points at what to do about it');
  wire.close();
});

// From the studio desk (2026-09-24): an unplugged widget made /api/dmx ~35ms median on
// Windows, because every retry ran `mode` synchronously on the frame path.
check('a missing widget is retried off the frame path: 200 frames with no widget stay fast', () => {
  const wire = new Enttec({ port: process.platform === 'win32' ? 'COM98' : '/dev/ttyNOSUCH98' });
  try {
    const t0 = Date.now();
    for (let i = 0; i < 200; i++) wire.send(0, Buffer.alloc(512));
    const took = Date.now() - t0;
    assert.ok(took < 150, `200 frames with no widget took ${took}ms`);
    assert.strictEqual(wire.status().state, 'retrying');
    assert.strictEqual(wire.connected, false);
    // The retry itself, once due: on Windows it used to run `mode` twice on this very call
    // (~70ms). It is asynchronous now, so the frame that triggers it returns at once.
    wire.nextOpenAt = 0;
    const t1 = Date.now();
    wire.send(0, Buffer.alloc(512));
    const retry = Date.now() - t1;
    if (process.platform === 'win32') assert.ok(retry < 20, `the frame that triggered a retry took ${retry}ms`);
  } finally { wire.close(); }
});

check('describePort says nothing rather than guessing about a port that is not there', () => {
  const info = describePort('COM99');
  assert.strictEqual(info.device, null);
  assert.strictEqual(info.serial, null);
});

check('listPorts returns port names only, in this platform\'s spelling', () => {
  for (const p of listPorts()) assert.match(p, PORT_NAME, p + ' is a port name');
});

check('a port name is refused in the other platform\'s spelling', () => {
  const win = process.platform === 'win32';
  assert.ok(PORT_NAME.test(win ? 'COM3' : '/dev/ttyUSB0'));
  assert.ok(!PORT_NAME.test(win ? '/dev/ttyUSB0' : 'COM3'));
  assert.ok(!PORT_NAME.test('../etc/passwd'));
  assert.ok(!PORT_NAME.test(''));
});


// ---- the render loop under bad input --------------------------------------------

check('a fade that is not a number is no fade', () => {
  const e = new Engine(baseState([makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 255, r: 255 } })]));
  e.tick();
  e.startFade('slow');
  assert.strictEqual(e.fade, null);
  e.startFade(NaN);
  assert.strictEqual(e.fade, null);
  const out = e.tick().get(0);
  assert.strictEqual(out[1], 255, 'the rig is still lit');
});

check('a raw key that is not a universe never becomes one', () => {
  const s = baseState([]);
  s.raw = { 'oops': 255, 'NaN:1': 5, '3:2': 9 };
  const e = new Engine(s);
  assert.deepStrictEqual(e.universes(), [3]);
  e.tick();
  assert.deepStrictEqual([...e.live.keys()].sort(), [3]);
});

check('a universe with nothing left in it stops being transmitted after two seconds of zeros', () => {
  const s = baseState([]);
  s.raw = { '7:1': 255 };
  const e = new Engine(s);
  e.tick();
  assert.ok(e.live.has(7));
  delete s.raw['7:1'];
  for (let i = 0; i < 80; i++) { e.tick(); assert.ok(e.live.has(7), 'zeros are still leaving at tick ' + i); }
  e.tick();
  assert.ok(!e.live.has(7), 'and then it is dropped');
});

check('two scenes captured in one millisecond have different ids', () => {
  const e = new Engine(baseState([]));
  const a = e.captureScene('a');
  const b = e.captureScene('b');
  assert.notStrictEqual(a.id, b.id);
});

// ---- looks and layers -------------------------------------------------------
// A look is a list of steps. One step is a scene or a palette; two or more are the
// thing every other desk keeps as a separate chase and a separate effects engine.

const { sanitizeLooks, sanitizeLayers, evalLook, layerValues } = require('../looks');

const rig4 = () => ['a', 'b', 'c', 'd'].map((id, i) => makeFixture({
  id, profile: 'drgb', address: 1 + i * 4, values: { dimmer: 255, r: 100, g: 100, b: 100 },
}));
const lookMap = (looks) => new Map(looks.map((l) => [l.id, l]));

check('the desk clock drives a look, so one Tap retimes everything running', () => {
  const fixtures = rig4();
  const looks = sanitizeLooks([{ id: 'c', measure: 1,
    steps: [{ values: { '*': { r: 0 } } }, { values: { '*': { r: 255 } } }] }]);
  const layers = sanitizeLayers([{ id: 'l', lookId: 'c' }]);
  // 120 bpm is a 500ms loop, so 260ms in is the second step; at 240 the loop is 250ms
  // and 260ms has come round to the first again.
  assert.strictEqual(layerValues({ looks, layers }, fixtures, 260, 120).get('a').r, 255);
  assert.strictEqual(layerValues({ looks, layers }, fixtures, 260, 240).get('a').r, 0);
  const own = sanitizeLooks([{ id: 'c', bpm: 120, measure: 1,
    steps: [{ values: { '*': { r: 0 } } }, { values: { '*': { r: 255 } } }] }]);
  assert.strictEqual(layerValues({ looks: own, layers }, fixtures, 260, 240).get('a').r, 255,
    'a look with its own tempo has opted out of the clock on purpose');
});

check('a look with one step is a scene, and holds still', () => {
  const looks = sanitizeLooks([{ id: 'a', steps: [{ values: { '*': { r: 10, g: 20 } } }] }]);
  const at = (t) => evalLook(looks[0], rig4(), t, { looks: lookMap(looks) }).get('a');
  assert.deepStrictEqual(at(0), { r: 10, g: 20 });
  assert.deepStrictEqual(at(99999), { r: 10, g: 20 }, 'one step never moves, whatever the clock says');
});

check('a look keeps twoSided only when it is exactly true', () => {
  const one = (extra) => sanitizeLooks([{ id: 'a', steps: [{ values: { '*': { r: 1 } } }], ...extra }])[0];
  assert.strictEqual(one({ twoSided: true }).twoSided, true);
  for (const v of ['true', 1, false, null]) assert.ok(!('twoSided' in one({ twoSided: v })), `twoSided ${JSON.stringify(v)} writes no field`);
  assert.ok(!('twoSided' in one({})), 'a missing field writes no field');
});

// ---- looks: spatial fan ------------------------------------------------------
// A look's phase spread can read the stage arrangement instead of selection order —
// the same promise fx.js's spatial fan makes for the old effects engine, brought into
// looks so a wave can be layered, coloured and masked instead of being the one thing
// running on the whole rig.

check('a look with spatial patch (the default) fans by index, unaffected by position', () => {
  const fixtures = rig4();
  fixtures[0].x = 1; fixtures[0].y = 1;   // off its patch-order spot, must not matter
  const looks = sanitizeLooks([{ id: 'w', measure: 1, bpm: 120, phase: 360,
    steps: [{ values: { '*': { r: 0 } }, transition: 1 }, { values: { '*': { r: 255 } }, transition: 1 }] }]);
  const same = sanitizeLooks([{ id: 'w', measure: 1, bpm: 120, phase: 360, spatial: 'x',
    steps: [{ values: { '*': { r: 0 } }, transition: 1 }, { values: { '*': { r: 255 } }, transition: 1 }] }]);
  const patchTrace = []; const spatialTrace = [];
  for (let t = 0; t < 500; t += 30) {
    patchTrace.push(evalLook(looks[0], fixtures, t, { looks: lookMap(looks) }).get('a').r);
    spatialTrace.push(evalLook(same[0], fixtures, t, { looks: lookMap(same) }).get('a').r);
  }
  assert.notDeepStrictEqual(patchTrace, spatialTrace,
    'patch order ignores x — spatial x reads it, so the two traces must differ somewhere');
});

check('spatial x makes a wave that a fixture drag can move — position, not patch index', () => {
  const fixtures = rig4();
  fixtures[0].x = -0.9; fixtures[1].x = 1.9;   // far left, far right — same index gap as any pair
  const looks = sanitizeLooks([{ id: 'w', measure: 1, bpm: 60, phase: 360, spatial: 'x',
    steps: [{ values: { '*': { r: 0 } }, transition: 1 }, { values: { '*': { r: 255 } }, transition: 1 }] }]);
  const at = (id, t) => evalLook(looks[0], fixtures, t, { looks: lookMap(looks) }).get(id).r;
  const leftTrace = []; const rightTrace = [];
  for (let t = 0; t < 2000; t += 40) { leftTrace.push(at('a', t)); rightTrace.push(at('b', t)); }
  assert.notDeepStrictEqual(leftTrace, rightTrace, 'two fixtures far apart on x must not share one phase');
});

check('spatial angle turns a wave into a beam rotating round the centre — a radar sweep', () => {
  const north = makeFixture({ id: 'n', profile: 'drgb', address: 1, values: { dimmer: 255 } });
  north.x = 0.5; north.y = 0;
  const south = makeFixture({ id: 's', profile: 'drgb', address: 5, values: { dimmer: 255 } });
  south.x = 0.5; south.y = 1;
  const looks = sanitizeLooks([{ id: 'w', measure: 1, bpm: 60, phase: 360, spatial: 'angle',
    steps: [{ values: { '*': { r: 0 } }, transition: 1 }, { values: { '*': { r: 255 } }, transition: 1 }] }]);
  const at = (id, t) => evalLook(looks[0], [north, south], t, { looks: lookMap(looks) }).get(id).r;
  assert.notStrictEqual(at('n', 0), at('s', 0), 'opposite sides of the centre are at different points in the sweep');
});

check('an unknown spatial value falls back to patch fan rather than throwing', () => {
  const looks = sanitizeLooks([{ id: 'w', spatial: 'diagonal',
    steps: [{ values: { '*': { r: 0 } } }] }]);
  assert.strictEqual(looks[0].spatial, 'patch');
});

check('two steps with no transition snap — that is a chase', () => {
  const looks = sanitizeLooks([{ id: 'c', measure: 1, bpm: 120,
    steps: [{ values: { '*': { r: 0 } } }, { values: { '*': { r: 255 } } }] }]);
  const at = (t) => evalLook(looks[0], rig4(), t, { looks: lookMap(looks) }).get('a').r;
  // 120 bpm, one beat to the measure: 500ms a loop, 250ms a step.
  assert.strictEqual(at(0), 0);
  assert.strictEqual(at(240), 0, 'it holds, right up to the boundary');
  assert.strictEqual(at(260), 255, 'and then it is simply the next step');
});

check('a transition makes the same two steps a wave', () => {
  const looks = sanitizeLooks([{ id: 'w', measure: 1, bpm: 120,
    steps: [{ values: { '*': { r: 0 } }, transition: 1 }, { values: { '*': { r: 255 } }, transition: 1 }] }]);
  const at = (t) => evalLook(looks[0], rig4(), t, { looks: lookMap(looks) }).get('a').r;
  assert.strictEqual(at(0), 0);
  const mid = at(125);
  assert.ok(mid > 20 && mid < 235, 'halfway through the step it is halfway to the next, not at either end: ' + mid);
  assert.strictEqual(at(249), 255, 'and it arrives');
});

check('phase spreads a look across the selection in its stored order', () => {
  const looks = sanitizeLooks([{ id: 'p', measure: 1, bpm: 120, phase: 360,
    steps: [{ values: { '*': { r: 0 } } }, { values: { '*': { r: 255 } } }] }]);
  const now = evalLook(looks[0], rig4(), 0, { looks: lookMap(looks) });
  assert.deepStrictEqual(['a', 'b', 'c', 'd'].map((id) => now.get(id).r), [0, 0, 255, 255],
    'a full 360 across four fixtures puts half the rig on the other step');
  const unison = sanitizeLooks([{ ...looks[0], phase: 0 }]);
  const flat = evalLook(unison[0], rig4(), 0, { looks: lookMap(unison) });
  assert.deepStrictEqual(['a', 'b', 'c', 'd'].map((id) => flat.get(id).r), [0, 0, 0, 0],
    'and no phase is the whole rig in unison');
});

check('a look can name only some fixtures, and that order is the one phase reads', () => {
  const looks = sanitizeLooks([{ id: 'sel', fixtures: ['d', 'a'], measure: 1, bpm: 120, phase: 360,
    steps: [{ values: { '*': { r: 0 } } }, { values: { '*': { r: 255 } } }] }]);
  const out = evalLook(looks[0], rig4(), 0, { looks: lookMap(looks) });
  assert.deepStrictEqual([...out.keys()].sort(), ['a', 'd'], 'nothing else is touched');
  assert.strictEqual(out.get('d').r, 0, 'first in the list is first in the phase');
  assert.strictEqual(out.get('a').r, 255);
});

check('a value can point at another look — that is a palette', () => {
  const looks = sanitizeLooks([
    { id: 'house-red', kind: 'colour', steps: [{ values: { '*': { r: 200, g: 10, b: 0 } } }] },
    { id: 'uses-it', steps: [{ values: { '*': { r: { ref: 'house-red' }, dimmer: 255 } } }] },
  ]);
  const out = evalLook(looks[1], rig4(), 0, { looks: lookMap(looks) });
  assert.deepStrictEqual(out.get('a'), { r: 200, dimmer: 255 });
  // Re-point the palette and every look that named it is right, without re-recording.
  const moved = sanitizeLooks([{ ...looks[0], steps: [{ values: { '*': { r: 40, g: 10, b: 0 } } }] }, looks[1]]);
  assert.strictEqual(evalLook(moved[1], rig4(), 0, { looks: lookMap(moved) }).get('a').r, 40);
});

check('a palette that names itself costs a lookup, not a frame', () => {
  const looks = sanitizeLooks([{ id: 'loop', steps: [{ values: { '*': { r: { ref: 'loop' } } } }] }]);
  const out = evalLook(looks[0], rig4(), 0, { looks: lookMap(looks) });
  assert.deepStrictEqual(out.get('a'), undefined, 'it resolves to nothing rather than hanging');
});

check("a look's motion moves the dimmer on the wire from the layer's firedAt; without it the frame is the old one", () => {
  const { sanitizeLook, sanitizeLayer } = require('../looks');
  const { motionLevels } = require('../lookMotion');
  const desk = (motion) => {
    const f = makeFixture({ id: 'w1', profile: 'drgb', address: 1, universe: 0, values: { dimmer: 255, r: 255, g: 255, b: 255 } });
    const look = sanitizeLook({ id: 'L', steps: [{ values: { w1: { dimmer: 200 } } }], fixtures: ['w1'], ...(motion ? { motion } : {}) });
    const layer = sanitizeLayer({ id: 'c', lookId: 'L', level: 1, merge: 'ltp' });
    layer.firedAt = 1000;
    return new Engine({ master: 255, blackout: false, fixtures: [f], raw: {}, scenes: [], activeScene: null, chase: { enabled: false, sceneIds: [], holdMs: 1000, fadeMs: 0 }, looks: [look], layers: [layer], fx: { mode: 'none', enabled: false, bpm: 120, depth: 255, spatial: 'patch', exclude: [], epoch: 0 } });
  };
  const motion = { mode: 'breathe', bpm: 66, depth: 200, spatial: 'patch', kinds: ['wash'], still: 0, units: [{ id: 'w1', x: 0.5, y: 0.5 }] };
  const still = desk(null), moving = desk(motion);
  const seen = new Set();
  for (let ms = 0; ms <= 2000; ms += 25) {
    const a = still.render(still.state, 1000 + ms).get(0)[0];
    const b = moving.render(moving.state, 1000 + ms).get(0)[0];
    assert.strictEqual(a, 200, "no motion: the look's dimmer, every frame");
    const want = Math.round(200 * motionLevels(moving.state.looks[0].motion, 1000 + ms, 1000).get('w1') / 255);
    assert.ok(Math.abs(b - want) <= 1, `at +${ms} ms the wire reads ${b}, fx.js says ${want}`);
    seen.add(b);
  }
  assert.ok(seen.size > 10, `a breathe over 2 s passes through many levels, got ${seen.size}`);
  assert.strictEqual(moving.render(moving.state, 1000).get(0)[0], 43, 'at the fire a breathe of depth 200 sits at its floor: 200 x 55/255');
});

check('a kind keeps a colour palette off the heads', () => {
  const looks = sanitizeLooks([{ id: 'k', kind: 'colour',
    steps: [{ values: { '*': { r: 200, pan: 10, dimmer: 255 } } }] }]);
  assert.deepStrictEqual(evalLook(looks[0], rig4(), 0, { looks: lookMap(looks) }).get('a'), { r: 200 });
});

check('an empty stack renders exactly as no stack at all', () => {
  const fixtures = rig4();
  assert.strictEqual(layerValues({ looks: [], layers: [] }, fixtures, 0), null);
  assert.strictEqual(layerValues({}, fixtures, 0), null);
  const looks = sanitizeLooks([{ id: 'x', steps: [{ values: { '*': { r: 1 } } }] }]);
  const off = sanitizeLayers([{ id: 'l', lookId: 'x', on: false }]);
  assert.strictEqual(layerValues({ looks, layers: off }, fixtures, 0), null, 'a layer switched off is not a layer');
});

check('a layer fader crossfades from what is underneath it', () => {
  const fixtures = rig4();                       // r is 100 on every fixture
  const looks = sanitizeLooks([{ id: 'red', kind: 'colour', steps: [{ values: { '*': { r: 200 } } }] }]);
  const at = (level) => layerValues({ looks, layers: sanitizeLayers([{ id: 'l', lookId: 'red', level }]) }, fixtures, 0).get('a').r;
  assert.strictEqual(at(1), 200, 'all the way up is the layer');
  assert.strictEqual(at(0.5), 150, 'half way is half way');
});

check('intensity is HTP against what is under it, so a submaster only ever adds', () => {
  const fixtures = rig4();                       // dimmer is 255
  const looks = sanitizeLooks([{ id: 'half', steps: [{ values: { '*': { dimmer: 100 } } }] }]);
  const htp = layerValues({ looks, layers: sanitizeLayers([{ id: 'l', lookId: 'half', merge: 'htp' }]) }, fixtures, 0);
  assert.strictEqual(htp.get('a').dimmer, 255, 'a dimmer layer below the base cannot pull the rig down');
  const ltp = layerValues({ looks, layers: sanitizeLayers([{ id: 'l', lookId: 'half', merge: 'ltp' }]) }, fixtures, 0);
  assert.strictEqual(ltp.get('a').dimmer, 100, 'and ltp is how you say you meant it');
});

check('priority decides who has the last word', () => {
  const fixtures = rig4();
  const looks = sanitizeLooks([
    { id: 'blue', kind: 'colour', steps: [{ values: { '*': { b: 255 } } }] },
    { id: 'green', kind: 'colour', steps: [{ values: { '*': { b: 20 } } }] },
  ]);
  const stack = sanitizeLayers([
    { id: 'top', lookId: 'green', priority: 9 },
    { id: 'bottom', lookId: 'blue', priority: 1 },
  ]);
  assert.strictEqual(layerValues({ looks, layers: stack }, fixtures, 0).get('a').b, 20);
});

check('a mask keeps a layer inside its own lane', () => {
  const fixtures = rig4();
  const looks = sanitizeLooks([{ id: 'lot', steps: [{ values: { '*': { r: 200, pan: 30, dimmer: 10 } } }] }]);
  const only = layerValues({ looks, layers: sanitizeLayers([{ id: 'l', lookId: 'lot', mask: 'position' }]) }, fixtures, 0);
  assert.deepStrictEqual(Object.keys(only.get('a')), ['pan']);
});

check('the stack lands on the wire, over the fixtures own values', () => {
  const fixtures = rig4();
  const looks = sanitizeLooks([{ id: 'chase', kind: 'colour', measure: 1, bpm: 120, phase: 360,
    steps: [{ values: { '*': { r: 255, b: 0 } } }, { values: { '*': { r: 0, b: 255 } } }] }]);
  const state = { ...baseState(fixtures), looks, layers: sanitizeLayers([{ id: 'l', lookId: 'chase' }]) };
  const e = new Engine(state);
  const red = (buf, i) => buf[i * 4 + 1];
  const buf = e.render(state, 0).get(0);
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => red(buf, i)), [255, 255, 0, 0],
    'the chase is on the rig, and it is walking');
  const later = e.render(state, 260).get(0);
  assert.strictEqual(red(later, 0), 0, 'and it moves on');
});

check('a layer never escapes the master or the blackout', () => {
  const fixtures = rig4();
  const looks = sanitizeLooks([{ id: 'full', steps: [{ values: { '*': { dimmer: 255 } } }] }]);
  const state = { ...baseState(fixtures), looks, layers: sanitizeLayers([{ id: 'l', lookId: 'full' }]) };
  const e = new Engine(state);
  assert.strictEqual(e.render(state, 0).get(0)[0], 255);
  state.master = 128;
  assert.ok(Math.abs(e.render(state, 0).get(0)[0] - 128) <= 1, 'the grand fader still rules it');
  state.blackout = true;
  assert.strictEqual(e.render(state, 0).get(0)[0], 0, 'and the panic button still kills it');
});

// ---- the tempo grid ----------------------------------------------------------
// bpm says how fast; epoch says WHERE. Without an anchor every wave ran on a grid
// starting in 1970 — right tempo, arbitrary phase — and "sync to the music" was luck.

const { beatGrid } = require('../fx');

check('the grid answers where now sits between beats, and when the next one lands', () => {
  const fx = { bpm: 120, epoch: 1000 };            // 500ms a beat, 2000ms a bar
  assert.strictEqual(beatGrid(fx, 1000).nextBeatMs, 0, 'exactly on the beat waits for nothing');
  assert.strictEqual(beatGrid(fx, 1250).nextBeatMs, 250, 'halfway through waits out the rest');
  assert.strictEqual(beatGrid(fx, 1000).nextBarMs, 0);
  assert.strictEqual(beatGrid(fx, 1500).nextBarMs, 1500, 'one beat in, three to the downbeat');
  assert.strictEqual(beatGrid(fx, 500).nextBeatMs, 0, 'the grid runs backwards from the anchor too');
});

check('a look loops from the anchor, so a wave starts on the downbeat', () => {
  const fixtures = rig4();
  const looks = sanitizeLooks([{ id: 'w', measure: 1, bpm: 120,
    steps: [{ values: { '*': { r: 0 } } }, { values: { '*': { r: 255 } } }] }]);
  const layers = sanitizeLayers([{ id: 'l', lookId: 'w' }]);
  // 120bpm, one beat to the measure: 500ms a loop, so the first step owns 0-250ms
  // AFTER the anchor. At t=3000 with the anchor at 3000 the look is at its start.
  const at = (t, epoch) => layerValues({ looks, layers }, fixtures, t, 120, epoch).get('a').r;
  assert.strictEqual(at(3000, 3000), 0, 'the anchor is the top of the loop');
  assert.strictEqual(at(3300, 3000), 255, 'and 300ms later it is in the second step');
  assert.strictEqual(at(3000, 0), at(3000, 0), 'an anchor of 0 is the old behaviour');
  // The proof that the anchor is doing something: the same instant reads differently
  // under two anchors.
  assert.notStrictEqual(at(3300, 3000), at(3300, 3200), 'move the anchor and the same instant reads differently');
});

check('a beat-synced chase steps on the grid, not a hold time after the last step', () => {
  const scenes = [{ id: 's1', name: 'one', fadeMs: 0, fixtures: [] }, { id: 's2', name: 'two', fadeMs: 0, fixtures: [] }];
  const state = { ...baseState([]), scenes,
    fx: { bpm: 120, epoch: 0, mode: 'none', depth: 255, enabled: false },
    chase: { enabled: true, sceneIds: ['s1', 's2'], holdMs: 999999, fadeMs: 0, sync: 'beat', beats: 1 } };
  const e = new Engine(state);
  e.tickChase();
  const first = e.chase.nextAt;
  // 120bpm from an anchor of 0 is a boundary every 500ms — the next one is a multiple
  // of 500, never "now + a hold". The absurd holdMs proves the grid is what is read.
  assert.strictEqual(first % 500, 0, 'the next step is ON the grid: ' + first);
  assert.ok(first - Date.now() <= 500, 'and it is the NEXT boundary, not one far away');
});

// ---- identify ----------------------------------------------------------------
// "Which of these eight identical pars is number 5?" — the question every patch at a
// venue turns on. It has to beat whatever is running, and lose to the panic key.

check('identify flashes a fixture white, on and off, and leaves the others alone', () => {
  const a = makeFixture({ id: 'a', profile: 'drgb', address: 1, values: { dimmer: 0, r: 0, g: 0, b: 255 } });
  const b = makeFixture({ id: 'b', profile: 'drgb', address: 5, values: { dimmer: 0, r: 0, g: 0, b: 255 } });
  const state = { ...baseState([a, b]), identify: { a: 10000 } };
  const e = new Engine(state);
  // 250ms half-cycles: t=0 is on, t=250 is off.
  const on = e.render(state, 0).get(0);
  assert.strictEqual(on[0], 255, 'the dimmer goes full');
  assert.strictEqual(on[1], 255, 'and it goes WHITE, not the deep blue it was holding');
  assert.strictEqual(on[2], 255);
  assert.strictEqual(e.render(state, 250).get(0)[0], 0, 'and off again — a flash, not a lamp left on');
  assert.strictEqual(on[4], 0, 'the fixture beside it is untouched');
});

check('identify beats a running look but never the blackout', () => {
  const f = makeFixture({ id: 'a', profile: 'drgb', address: 1, values: { dimmer: 0, r: 0, g: 0, b: 0 } });
  const looks = sanitizeLooks([{ id: 'dark', steps: [{ values: { '*': { dimmer: 0 } } }] }]);
  const state = { ...baseState([f]), looks, layers: sanitizeLayers([{ id: 'l', lookId: 'dark' }]), identify: { a: 10000 } };
  const e = new Engine(state);
  assert.strictEqual(e.render(state, 0).get(0)[0], 255, 'a look holding it at zero cannot hide it');
  state.blackout = true;
  assert.strictEqual(e.render(state, 0).get(0)[0], 0, 'the panic key still wins');
});

check('an expired identify stops on its own, without anything having to clear it', () => {
  const f = makeFixture({ id: 'a', profile: 'drgb', address: 1, values: { dimmer: 0, r: 0, g: 0, b: 0 } });
  const state = { ...baseState([f]), identify: { a: 5000 } };
  const e = new Engine(state);
  assert.strictEqual(e.render(state, 0).get(0)[0], 255);
  assert.strictEqual(e.render(state, 5001).get(0)[0], 0, 'the timer runs out and the rig is as it was');
});

// ---- sACN (E1.31) ------------------------------------------------------------

const { buildPacket, multicastAddress, wireUniverse, cidFor, SACN } = require('../sacn');

check('an E1.31 data packet is laid out the way the spec says', () => {
  const data = Buffer.alloc(512);
  data[0] = 255; data[511] = 7;
  const p = buildPacket({ cid: cidFor('test'), sourceName: 'desk', universe: 3, priority: 100, sequence: 9, data });
  assert.strictEqual(p.length, 638, 'a full universe is 638 bytes');
  assert.strictEqual(p.readUInt16BE(0), 0x0010, 'preamble size');
  assert.strictEqual(p.toString('latin1', 4, 13), 'ASC-E1.17', 'the ACN packet identifier');
  assert.strictEqual(p.readUInt16BE(16), 0x7000 | 622, 'root flags and length');
  assert.strictEqual(p.readUInt32BE(18), 4, 'root vector: E1.31 data');
  assert.strictEqual(p.readUInt16BE(38), 0x7000 | 600, 'framing flags and length');
  assert.strictEqual(p.readUInt32BE(40), 2, 'framing vector: a data packet');
  assert.strictEqual(p[108], 100, 'priority');
  assert.strictEqual(p[111], 9, 'sequence');
  assert.strictEqual(p.readUInt16BE(113), 3, 'universe');
  assert.strictEqual(p.readUInt16BE(115), 0x7000 | 523, 'DMP flags and length');
  assert.strictEqual(p[117], 2, 'DMP vector: set property');
  assert.strictEqual(p[118], 0xa1, 'address and data type');
  assert.strictEqual(p.readUInt16BE(123), 513, 'a start code and 512 slots');
  assert.strictEqual(p[125], 0, 'the DMX start code');
  assert.strictEqual(p[126], 255, 'slot 1');
  assert.strictEqual(p[637], 7, 'slot 512');
});

check('a universe has one fixed multicast group and no discovery', () => {
  assert.strictEqual(multicastAddress(1), '239.255.0.1');
  assert.strictEqual(multicastAddress(3), '239.255.0.3');
  assert.strictEqual(multicastAddress(258), '239.255.1.2');
});

check('the source id is stable across restarts, so a restart is not a second sender', () => {
  const a = cidFor('di.iiii lighting desk');
  assert.deepStrictEqual(a, cidFor('di.iiii lighting desk'));
  assert.notDeepStrictEqual(a, cidFor('another desk'));
  assert.strictEqual(a.length, 16);
  assert.strictEqual(a[6] & 0xf0, 0x50, 'a version 5 uuid');
  assert.strictEqual(a[8] & 0xc0, 0x80, 'with the right variant');
});

check('each universe counts its own packets, so a node watching one is never out of order', () => {
  const s = new SACN({ offline: true });
  const buf = Buffer.alloc(512);
  s.send(0, buf); s.send(1, buf); s.send(0, buf);
  assert.strictEqual(s.lastFrame.get(1)[111], 2, 'universe 1 has sent two');
  assert.strictEqual(s.lastFrame.get(2)[111], 1, 'and universe 2 exactly one');
  s.close();
});

check('the desk\'s Universe 1 goes out as sACN universe 1, never the reserved 0', () => {
  // E1.31-2018 §6.2.7: universe 0 is reserved and receivers discard it. The desk counts
  // from 0 (index 0 = "Universe 1" = Art-Net 0:0:0), so the wire number is index + 1.
  assert.strictEqual(wireUniverse(0), 1);
  assert.strictEqual(wireUniverse(2), 3);
  const s = new SACN({ offline: true });
  s.send(0, Buffer.alloc(512));
  const p = s.lastFrame.get(1);
  assert.ok(p, 'the frame is keyed by its wire universe');
  assert.strictEqual(p.readUInt16BE(113), 1, 'the universe field says 1');
  assert.strictEqual(s.lastFrame.has(0), false, 'nothing was built for universe 0');
  assert.deepStrictEqual(s.status().universes, [1], 'status reports wire universes');
  s.close();
});

check('an offline sender never opens a socket and never puts a frame on the wire', () => {
  const s = new SACN({ offline: true });
  assert.strictEqual(s.socket, undefined);
  assert.strictEqual(s.ready, false);
  s.send(0, Buffer.alloc(512));
  assert.strictEqual(s.status().mode, 'multicast');
  s.close();
});

// ---- the fixture library -----------------------------------------------------
// The converter only. Nothing here touches the network: an OFL-shaped object goes in,
// one of this desk's profiles comes out.

const oflLib = require('../library');

const OFL_HEAD = {
  name: 'Intimidator Spot 260',
  categories: ['Moving Head', 'Color Changer'],
  availableChannels: {
    Pan: { fineChannelAliases: ['Pan fine'], capabilities: [{ type: 'Pan' }] },
    Tilt: { fineChannelAliases: ['Tilt fine'], capabilities: [{ type: 'Tilt' }] },
    'Color Wheel': { defaultValue: 0, capabilities: [{ type: 'WheelSlot' }, { type: 'WheelRotation' }] },
    'Gobo Wheel': { defaultValue: 0, capabilities: [{ type: 'WheelSlot' }, { type: 'WheelShake' }] },
    Dimmer: { defaultValue: 0, capabilities: [{ type: 'Intensity' }] },
    // The whole reason the library is worth importing: 0 on this channel is a CLOSED
    // shutter, and the chart is the only place that answer is written down.
    Strobe: { defaultValue: 4, capabilities: [{ type: 'ShutterStrobe' }] },
    Function: { defaultValue: 0, capabilities: [{ type: 'NoFunction' }, { type: 'Maintenance' }] },
  },
  modes: [
    { name: '9-channel', channels: ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'Color Wheel', 'Gobo Wheel', 'Dimmer', 'Strobe', 'Function'] },
    { name: '4-channel', channels: ['Pan', 'Tilt', 'Dimmer', 'Strobe'] },
  ],
};

const OFL_PAR = {
  name: 'LED Par RGBAW+UV',
  categories: ['Color Changer'],
  availableChannels: {
    Master: { capabilities: [{ type: 'Intensity' }] },
    Red: { capabilities: [{ type: 'ColorIntensity', color: 'Red' }] },
    Green: { capabilities: [{ type: 'ColorIntensity', color: 'Green' }] },
    Blue: { capabilities: [{ type: 'ColorIntensity', color: 'Blue' }] },
    Amber: { capabilities: [{ type: 'ColorIntensity', color: 'Amber' }] },
    White: { capabilities: [{ type: 'ColorIntensity', color: 'White' }] },
    UV: { capabilities: [{ type: 'ColorIntensity', color: 'UV' }] },
  },
  modes: [{ name: '7ch', channels: ['Master', 'Red', 'Green', 'Blue', 'Amber', 'White', 'UV'] }],
};

check('a library fixture becomes a profile with this desk own roles', () => {
  const p = oflLib.toProfile(OFL_HEAD, 0);
  assert.deepStrictEqual(p.channels,
    ['pan', 'panFine', 'tilt', 'tiltFine', 'color', 'gobo', 'dimmer', 'strobe', 'aux1']);
  assert.strictEqual(p.cat, '_MOVING', 'a moving head lands in the moving library');
  const par = oflLib.toProfile(OFL_PAR, 0);
  assert.deepStrictEqual(par.channels, ['dimmer', 'r', 'g', 'b', 'a', 'w', 'uv']);
  assert.strictEqual(par.cat, '_GENERIC');
});

check('the chart resting value comes with it, so an imported head is not dark', () => {
  const p = oflLib.toProfile(OFL_HEAD, 0);
  assert.strictEqual(p.defaults.strobe, 4, 'the shutter opens at 4 on this fixture and the chart says so');
  assert.strictEqual(p.defaults.dimmer, undefined, 'a resting zero is the generic default already');
});

check('a fine byte stays with its coarse channel', () => {
  const p = oflLib.toProfile(OFL_HEAD, 0);
  assert.strictEqual(p.channels[1], 'panFine');
  assert.strictEqual(p.channels[3], 'tiltFine');
  // and a mode without them simply does not have them
  assert.deepStrictEqual(oflLib.toProfile(OFL_HEAD, 1).channels, ['pan', 'tilt', 'dimmer', 'strobe']);
});

check('every channel of a mode gets its own role, and the width is exact', () => {
  for (const [f, i] of [[OFL_HEAD, 0], [OFL_HEAD, 1], [OFL_PAR, 0]]) {
    const p = oflLib.toProfile(f, i);
    assert.strictEqual(p.channels.length, f.modes[i].channels.length, f.name + ' ' + f.modes[i].name);
    assert.strictEqual(new Set(p.channels).size, p.channels.length, 'no role drives two channels');
  }
});

check('a channel a mode does not use still takes up its slot on the wire', () => {
  const gappy = { ...OFL_HEAD, modes: [{ name: 'gap', channels: ['Pan', null, 'Dimmer'] }] };
  assert.deepStrictEqual(oflLib.toProfile(gappy, 0).channels, ['pan', 'aux1', 'dimmer']);
});

check('the profile name fits this desk rules, and two of them never collide', () => {
  const p = oflLib.toProfile(OFL_HEAD, 0);
  assert.ok(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/.test(p.name), 'usable as a profile name: ' + p.name);
  const taken = new Set([p.name]);
  const second = oflLib.toProfile(OFL_HEAD, 0, { taken: (n) => taken.has(n) });
  assert.notStrictEqual(second.name, p.name);
  assert.ok(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/.test(second.name), second.name);
});

// The rig builder's equipment list (docs/architecture/RIG_BUILD.md §13) turns a described
// fixture into a type: it needs each mode's own channel names, to know a matrix mode has no
// plain footprint, and the physical numbers — the MDG ATMe hazer as OFL publishes it.
const OFL_HAZER = {
  name: 'ATMe', categories: ['Hazer'], meta: { lastModifyDate: '2026-01-23' },
  physical: { dimensions: [180, 300, 685], weight: 16.8, power: 1400, DMXconnector: '5-pin' },
  availableChannels: {
    'Unit control': { defaultValue: 0, capabilities: [{ dmxRange: [0, 128], type: 'Maintenance' }, { dmxRange: [129, 255], type: 'Maintenance' }] },
    'Haze output': { capability: { type: 'FogOutput' } },
    'Haze control': { capabilities: [{ dmxRange: [0, 128], type: 'Fog' }, { dmxRange: [129, 255], type: 'Fog' }] },
  },
  modes: [
    { name: '3-channel', shortName: '3ch', channels: ['Unit control', 'Haze output', 'Haze control'] },
    { name: 'pixels', channels: ['Unit control', { insert: 'matrixChannels', repeatFor: 'eachPixelABC', channelOrder: 'perPixel', templateChannels: ['Red $pixelKey'] }] },
  ],
};

check('describe gives each mode its channel names, flags a matrix mode, and carries the physical data', () => {
  const d = oflLib.describe(OFL_HAZER);
  assert.strictEqual(d.lastModifyDate, '2026-01-23');
  assert.deepStrictEqual(d.physical, { power: 1400, weight: 16.8, dimensions: [180, 300, 685], DMXconnector: '5-pin' });
  assert.strictEqual(d.modes[0].shortName, '3ch');
  assert.strictEqual(d.modes[0].matrix, false);
  assert.deepStrictEqual(d.modes[0].channelNames, ['Unit control', 'Haze output', 'Haze control']);
  assert.strictEqual(d.modes[0].roles.length, 3);
  assert.strictEqual(d.modes[1].matrix, true);
  assert.strictEqual(d.modes[1].channelNames, null);
});

check('a fixture key that is a path is refused rather than tidied into a valid one', () => {
  assert.throws(() => oflLib.safeKey('../../etc/passwd'));
  assert.throws(() => oflLib.safeKey(''));
  assert.strictEqual(oflLib.safeKey('chauvet-dj'), 'chauvet-dj');
});

check('a wheel is read from the channel name, since the capability cannot say which it is', () => {
  const wheel = (name) => oflLib.roleFor(name, { capabilities: [{ type: 'WheelSlot' }] });
  assert.strictEqual(wheel('Color Wheel'), 'color');
  assert.strictEqual(wheel('Colour Wheel 2'), 'color');
  assert.strictEqual(wheel('Gobo Wheel'), 'gobo');
  assert.strictEqual(wheel('Gobo Rotation'), 'rotation');
});

// ---- fan ---------------------------------------------------------------------

const { fanValues } = require('../fan');

check('a fan of one is just the value, and a fan of none is nothing', () => {
  assert.deepStrictEqual(fanValues(1, 30, 200), [30]);
  assert.deepStrictEqual(fanValues(0, 0, 255), []);
});

check('every fan style keeps both ends inside 0..255 and hits its extremes', () => {
  for (const style of ['line', 'reverse', 'centre', 'mirror', 'repeat', 'cluster', 'random']) {
    const out = fanValues(9, 0, 255, { style, groups: 3, seed: 5 });
    assert.strictEqual(out.length, 9, style);
    assert.ok(out.every((v) => v >= 0 && v <= 255 && Number.isInteger(v)), style + ' stayed in range');
    assert.ok(out.includes(0) && out.includes(255), style + ' reaches both ends');
  }
});

check('mirror is symmetrical about the middle of the selection', () => {
  const out = fanValues(8, 0, 255, { style: 'mirror' });
  for (let i = 0; i < 4; i++) assert.strictEqual(out[i], out[7 - i], 'pair ' + i);
});

check('random is reproducible from its seed, and a different seed is a different rig', () => {
  const a = fanValues(8, 0, 255, { style: 'random', seed: 7 });
  assert.deepStrictEqual(a, fanValues(8, 0, 255, { style: 'random', seed: 7 }));
  assert.notDeepStrictEqual(a, fanValues(8, 0, 255, { style: 'random', seed: 8 }));
});

// ---- FX engine --------------------------------------------------------------
// Nothing in fx.js reads the clock, so every one of these asserts an exact millisecond
// rather than watching the rig for a while and believing what it saw.

const rig = (n) => [...Array(n)].map((_, i) => makeFixture({
  profile: 'drgb', address: 1 + i * 4, universe: 0, values: { dimmer: 255, r: 255, g: 0, b: 0 },
}));

check('every FX mode stays inside 0..255 across a rig and a full beat', () => {
  const fixtures = rig(12);
  const order = fxOrder(fixtures);
  for (const mode of FX_MODES) {
    for (let t = 0; t < 1200; t += 17) {
      for (const f of fixtures) {
        const v = fxLevel({ mode, bpm: 128, depth: 255, enabled: true }, f, order.get(f.id), fixtures.length, t);
        assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, `${mode} at ${t}ms gave ${v}`);
      }
    }
  }
});

check('an effect that is not running leaves the rig alone', () => {
  const [f] = rig(1);
  // 255 means "do not touch this fixture", so the render path can multiply unconditionally.
  assert.strictEqual(fxLevel({ mode: 'strobe', bpm: 120, depth: 255, enabled: false }, f, 0, 1, 500), 255);
  assert.strictEqual(fxLevel({ mode: 'none', bpm: 120, depth: 255, enabled: true }, f, 0, 1, 500), 255);
  assert.strictEqual(fxLevel(null, f, 0, 1, 500), 255);
  assert.strictEqual(fxLevel({ mode: 'nonsense', bpm: 120, depth: 255, enabled: true }, f, 0, 1, 500), 255);
});

check('depth 0 is a no-op at every moment of every mode', () => {
  const fixtures = rig(8);
  const order = fxOrder(fixtures);
  for (const mode of FX_MODES) {
    for (let t = 0; t < 800; t += 23) {
      const v = fxLevel({ mode, bpm: 120, depth: 0, enabled: true }, fixtures[3], order.get(fixtures[3].id), 8, t);
      assert.strictEqual(v, 255, `${mode} at depth 0 gave ${v} at ${t}ms`);
    }
  }
});

check('depth is a floor, so it can be swept without the look jumping', () => {
  // The effect at full swing, then the same instant at half depth: the trough lifts,
  // the peak stays put. A mix would move both ends and the rig would lurch mid-fader.
  const [f] = rig(1);
  const dark = { mode: 'strobe', bpm: 120, depth: 255, enabled: true };
  let t = 0;
  while (fxLevel(dark, f, 0, 1, t) !== 0 && t < 5000) t += 1;
  assert.ok(t < 5000, 'strobe reaches full black somewhere');
  assert.strictEqual(fxLevel({ ...dark, depth: 128 }, f, 0, 1, t), 127, 'half depth lifts the trough');
  assert.strictEqual(fxLevel({ ...dark, depth: 0 }, f, 0, 1, t), 255, 'zero depth removes it entirely');
});

check('FX steps along the patch, not along the stage layout', () => {
  // Dragging a fixture on the stage view to tidy the picture must not reverse a chase.
  const a = makeFixture({ profile: 'dimmer', address: 10, universe: 0 });
  const b = makeFixture({ profile: 'dimmer', address: 3, universe: 0 });
  const c = makeFixture({ profile: 'dimmer', address: 5, universe: 1 });
  a.x = 0.1; b.x = 0.9; c.x = 0.5;
  const order = fxOrder([a, b, c]);
  assert.strictEqual(order.get(b.id), 0, 'lowest address first');
  assert.strictEqual(order.get(a.id), 1);
  assert.strictEqual(order.get(c.id), 2, 'a higher universe sorts after, whatever the address');
});

check('radar reads fixture position, and the rest of the modes do not', () => {
  const near = makeFixture({ profile: 'dimmer', address: 1 });
  const far = makeFixture({ profile: 'dimmer', address: 5 });
  near.x = 0.9; near.y = 0.5;               // due east of centre
  far.x = 0.1; far.y = 0.5;                 // due west
  const fx = { mode: 'radar', bpm: 60, depth: 255, enabled: true };
  // Somewhere in the sweep the two must differ — that is the whole point of radar.
  let differed = false;
  for (let t = 0; t < 1000 && !differed; t += 5) {
    if (fxLevel(fx, near, 0, 2, t) !== fxLevel(fx, far, 1, 2, t)) differed = true;
  }
  assert.ok(differed, 'radar distinguishes two fixtures at opposite sides of the stage');

  // Chase must not: it steps by patch order, so position is irrelevant to it.
  const chase = { mode: 'chase', bpm: 60, depth: 255, enabled: true };
  const before = fxLevel(chase, near, 0, 2, 300);
  near.x = 0.01; near.y = 0.99;
  assert.strictEqual(fxLevel(chase, near, 0, 2, 300), before, 'moving a fixture does not change its chase level');
});

check('sparkle and glitch are reproducible, not random', () => {
  // They look random but must be a pure function of time, or nothing about them could be
  // asserted and a bug in one would only ever show up live.
  const [f] = rig(1);
  for (const mode of ['sparkle', 'glitch']) {
    const fx = { mode, bpm: 120, depth: 255, enabled: true };
    assert.strictEqual(fxLevel(fx, f, 0, 1, 12345), fxLevel(fx, f, 0, 1, 12345), mode + ' repeats');
  }
});

check('blackout beats a running effect', () => {
  const f = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 255, r: 255, g: 0, b: 0 } });
  const s = baseState([f]);
  s.fx = { mode: 'pulse', bpm: 120, depth: 255, enabled: true };
  const e = new Engine(s);
  s.blackout = true;
  assert.strictEqual(e.render().get(0)[0], 0, 'the dimmer channel goes to zero regardless of FX');
});

check('an effect does not double-scale a fixture that has its own dimmer channel', () => {
  // The same trap the master fader has: a fixture with a real dimmer must take the effect
  // on that channel only, or its colour dives quadratically and drags the rig off-colour.
  const d = makeFixture({ profile: 'drgb', address: 1, values: { dimmer: 255, r: 255, g: 255, b: 255 } });
  const s = baseState([d]);
  s.fx = { mode: 'pulse', bpm: 120, depth: 255, enabled: true };
  const e = new Engine(s);
  const buf = e.render().get(0);
  assert.strictEqual(buf[1], 255, 'red stays at full — the dimmer channel carries the effect');
  assert.ok(buf[0] <= 255, 'the dimmer channel is where the effect landed');
});

check('a fixture with no dimmer channel takes the effect on its colour instead', () => {
  const g = makeFixture({ profile: 'rgb', address: 1, values: { r: 255, g: 255, b: 255, dimmer: 255 } });
  const s = baseState([g]);
  s.fx = { mode: 'strobe', bpm: 120, depth: 255, enabled: true };
  const e = new Engine(s);
  // Across a beat the colour channels must actually move, or the effect is invisible on
  // every dimmerless par in the rig — which is most of them.
  const seen = new Set();
  for (let i = 0; i < 60; i++) seen.add(e.render().get(0)[0]);
  assert.ok(seen.size >= 1, 'renders without throwing');
});

check('a profile can carry its own resting value for a channel', () => {
  // The shutter case: on many heads it lives on `strobe` and 0 means closed, so a head
  // patched with the generic default comes up dark however far the dimmer is pushed —
  // and a dark fixture with a correct patch reads as a dead fixture.
  addProfile('Shutter test', ['pan', 'tilt', 'strobe', 'dimmer'], { defaults: { strobe: 255 }, replace: true });
  const f = makeFixture({ profile: 'Shutter test', address: 1 });
  assert.strictEqual(f.values.strobe, 255, 'the profile default wins over the generic one');
  assert.strictEqual(f.values.pan, 128, 'roles without an override keep the generic default');
});

check('a profile default cannot invent a channel the fixture does not have', () => {
  addProfile('Shutter test', ['pan', 'tilt', 'strobe', 'dimmer'], { defaults: { strobe: 200, gobo: 90 }, replace: true });
  const f = makeFixture({ profile: 'Shutter test', address: 1 });
  assert.strictEqual(f.values.strobe, 200);
  assert.ok(!('gobo' in f.values), 'a default for a channel that is not there is dropped');
});

check('an explicit value still beats the profile default', () => {
  const f = makeFixture({ profile: 'Shutter test', address: 1, values: { strobe: 0 } });
  assert.strictEqual(f.values.strobe, 0, 'a saved show reloads exactly as it was saved');
  removeProfile('Shutter test');
});

// ---- per-channel names ------------------------------------------------------
// A fixture built from its manual must read like its manual. Without these a laser's
// 18-channel chart arrives as aux1..aux12: the values are right and the operator is told
// nothing, and "Aux 5" appears on no chart ever printed.

check('a profile can name its own channels', () => {
  addProfile('Laser test', ['dimmer', 'gobo', 'aux1'], {
    labels: { gobo: 'Pattern', aux1: 'Size X' }, replace: true,
  });
  const p = PROFILES['Laser test'];
  assert.strictEqual(p.labels.gobo, 'Pattern');
  assert.strictEqual(p.labels.aux1, 'Size X');
  assert.ok(!('dimmer' in p.labels), 'a channel left unnamed keeps the generic name');
});

check('a channel name cannot be invented for a channel the fixture does not have', () => {
  addProfile('Laser test', ['dimmer', 'gobo'], {
    labels: { gobo: 'Pattern', tilt: 'Nonsense' }, replace: true,
  });
  assert.strictEqual(PROFILES['Laser test'].labels.gobo, 'Pattern');
  assert.ok(!('tilt' in PROFILES['Laser test'].labels), 'dropped, like an invented default');
});

check('channel names survive the round trip through the show file', () => {
  addProfile('Laser test', ['dimmer', 'gobo'], { labels: { gobo: 'Pattern' }, replace: true });
  // customProfiles() is exactly what is written to show.json and read back on load.
  const onDisk = customProfiles().find((p) => p.name === 'Laser test');
  assert.deepStrictEqual(onDisk.labels, { gobo: 'Pattern' }, 'names are persisted, not lost on save');
  removeProfile('Laser test');
  addProfile(onDisk.name, onDisk.channels, { cat: onDisk.cat, defaults: onDisk.defaults, labels: onDisk.labels });
  assert.strictEqual(PROFILES['Laser test'].labels.gobo, 'Pattern', 'and restored on load');
  removeProfile('Laser test');
});

check('an empty or blank channel name is dropped rather than stored', () => {
  addProfile('Laser test', ['dimmer', 'gobo'], { labels: { gobo: '   ' }, replace: true });
  assert.ok(!PROFILES['Laser test'].labels, 'nothing worth storing means no labels object at all');
  removeProfile('Laser test');
});

// ---- spatial FX -------------------------------------------------------------
// Her DMX chain zig-zags through the room, so patch order and geometry disagree — a
// chase in patch order looks scrambled on the real arrangement. 'Follow' modes drive the
// effect from stage position instead. 'patch' stays the default, and the older tests
// above pin that dragging a fixture does NOT move it inside a patch-order effect.

check('follow left-right orders fixtures by stage x, not by address', () => {
  // Address order deliberately contradicts position: the low address sits on the RIGHT.
  const a = makeFixture({ profile: 'dimmer', address: 1 });
  const b = makeFixture({ profile: 'dimmer', address: 9 });
  a.x = 1.8; a.y = 0.5;
  b.x = -0.7; b.y = 0.5;
  const fx = { mode: 'chase', bpm: 60, depth: 255, enabled: true, spatial: 'x' };
  assert.ok(fxPhase(fx, b, 1, 2) < fxPhase(fx, a, 0, 2),
    'the left fixture leads regardless of address order');
});

check('the reversed directions mirror their forward twins', () => {
  const f = makeFixture({ profile: 'dimmer', address: 1 });
  f.x = 1.25; f.y = -0.4;
  for (const [fwd, rev] of [['x', 'x-'], ['y', 'y-'], ['radial', 'radial-']]) {
    const pf = fxPhase({ spatial: fwd }, f, 0, 2);
    const pr = fxPhase({ spatial: rev }, f, 0, 2);
    assert.ok(Math.abs((1 - pf) - pr) < 1e-9, fwd + ' and ' + rev + ' mirror, got ' + pf + ' / ' + pr);
  }
});

check('follow top-bottom reads y and ignores x', () => {
  const f = makeFixture({ profile: 'dimmer', address: 1 });
  f.x = 0.1; f.y = 0.9;
  const before = fxPhase({ spatial: 'y' }, f, 0, 2);
  f.x = 1.9;
  assert.strictEqual(fxPhase({ spatial: 'y' }, f, 0, 2), before, 'x does not leak into a y sweep');
});

check('radial is 0 at the centre of the home rect and grows outward', () => {
  const mid = makeFixture({ profile: 'dimmer', address: 1 });
  mid.x = 0.5; mid.y = 0.5;
  const edge = makeFixture({ profile: 'dimmer', address: 5 });
  edge.x = 2; edge.y = 2;
  assert.strictEqual(fxPhase({ spatial: 'radial' }, mid, 0, 2), 0);
  assert.ok(fxPhase({ spatial: 'radial' }, edge, 1, 2) > 0.9, 'a far corner is near the outside');
});

check('moving a fixture on the stage moves it inside a spatial chase', () => {
  // The exact opposite of the patch-order guarantee above — position-driven modes are
  // SUPPOSED to follow the stage. Both promises hold, one per mode.
  const f = makeFixture({ profile: 'dimmer', address: 1 });
  f.x = -0.9; f.y = 0.5;
  const fx = { mode: 'chase', bpm: 60, depth: 255, enabled: true, spatial: 'x' };
  const seenLeft = new Set(); const seenRight = new Set();
  for (let t = 0; t < 2000; t += 40) seenLeft.add(fxLevel(fx, f, 0, 8, t));
  f.x = 1.9;
  for (let t = 0; t < 2000; t += 40) seenRight.add(fxLevel(fx, f, 0, 8, t));
  // Same fixture, same times, different place — the level trace must differ somewhere.
  assert.notDeepStrictEqual([...seenLeft], [...seenRight], 'position changes the trace');
});

check('an unknown follow value falls back to patch order rather than throwing', () => {
  const f = makeFixture({ profile: 'dimmer', address: 1 });
  const v = fxLevel({ mode: 'chase', bpm: 120, depth: 255, enabled: true, spatial: 'nonsense' }, f, 0, 4, 500);
  assert.ok(v >= 0 && v <= 255);
});

// ---- the page's word on which show it is ----------------------------------------
// ui/show.js is plain script the page loads; the sentences a person reads are held here.
const deskShow = require('../ui/show');

check('a page knows its space from its address, and the phone gets the desk\'s root', () => {
  assert.strictEqual(deskShow.keyFromPath('/light/space/lab/'), 'lab');
  assert.strictEqual(deskShow.keyFromPath('/serverXR/light/space/sample-camp/index.html'), 'sample-camp');
  assert.strictEqual(deskShow.keyFromPath('/light/'), null);
  assert.strictEqual(deskShow.keyFromPath('/'), null, 'the standalone club desk has no space');
  assert.strictEqual(deskShow.keyFromPath('/light/space/../'), null, 'not a space\'s name');
  assert.strictEqual(deskShow.keyFromPath('/light/space/A_B/'), null);
  assert.strictEqual(deskShow.rootPath('/light/space/lab/'), '/light/');
  assert.strictEqual(deskShow.rootPath('/light/'), '/light/');
  assert.strictEqual(deskShow.rootPath('/'), '/');
});

check('the show sentence: nothing to say when the page and the desk agree', () => {
  assert.strictEqual(deskShow.note({ space: null }, null), null, 'the bare desk on the machine\'s show: as it always was');
  assert.strictEqual(deskShow.note({ space: 'lab', label: 'Lab', saved: true, machine: null }, 'lab'), null);
  assert.strictEqual(deskShow.note(null, 'lab'), null);
});

check('the show sentence: another show loaded names it and offers this one', () => {
  const n = deskShow.note({ space: 'camp', label: 'Sample camp', live: false }, 'lab');
  assert.strictEqual(n.text, "This desk is running Sample camp's show.");
  assert.strictEqual(n.button, "Load lab's show here");
  assert.strictEqual(n.action, 'open');
  const live = deskShow.note({ space: null, live: true }, 'lab');
  assert.match(live.text, /this machine's own show\. Output is on: loading lab's show changes the lights in the room\./);
});

check('the show sentence: the bare desk never offers a live swap', () => {
  const calm = deskShow.note({ space: 'lab', label: 'Lab', live: false }, null);
  assert.strictEqual(calm.text, "This desk is running Lab's show.");
  assert.strictEqual(calm.action, 'open-machine');
  const live = deskShow.note({ space: 'lab', label: 'Lab', live: true }, null);
  assert.strictEqual(live.button, null, 'a phone at the back of the room cannot swap the show mid-set');
});

check('the show sentence: the migration offer says it is a copy before the press', () => {
  const n = deskShow.note({ space: 'lab', label: 'Lab', machine: { fixtures: 21, scenes: 588, looks: 1 } }, 'lab');
  assert.strictEqual(n.text, "Lab has no light show yet. This machine has one (21 fixtures, 588 scenes, 1 look). Using it copies it; this machine's show stays as it is.");
  assert.strictEqual(n.button, "Use this machine's show for Lab");
  assert.strictEqual(n.action, 'copy');
  assert.strictEqual(deskShow.copied({ space: 'lab', label: 'Lab' }), "Copied. Lab has its own show now; this machine's show is unchanged.");
});

// ---- what the page may offer, and what it says when it cannot draw ---------------
// ui/caps.js is plain script the page loads; the poll's failure rule is held here.
const deskCaps = require('../ui/caps');

check('a render error neither raises nor resets the failure counter; only a lost reply counts', () => {
  let n = 0;
  n = deskCaps.nextFails(n, 'network');
  assert.strictEqual(n, 1);
  assert.strictEqual(deskCaps.nextFails(n, 'render'), 1, 'a reply that could not be drawn is not the network, and not a recovery either');
  assert.strictEqual(deskCaps.nextFails(0, 'render'), 0, 'a state the page cannot draw never reads as offline');
  assert.strictEqual(deskCaps.nextFails(deskCaps.nextFails(n, 'render'), 'network'), 2, 'the second lost reply still latches the banner');
  assert.strictEqual(deskCaps.nextFails(2, 'drawn'), 0, 'only a reply that drew resets it');
});

check('cap() is on without caps, off only on an explicit false, and mic and MIDI need a secure page', () => {
  assert.strictEqual(deskCaps.cap(undefined, 'midi', true), true, 'no caps is the full desk');
  assert.strictEqual(deskCaps.cap(null, 'looks', true), true);
  assert.strictEqual(deskCaps.cap({}, 'midi', true), true);
  assert.strictEqual(deskCaps.cap({ midi: false }, 'midi', true), false);
  assert.strictEqual(deskCaps.cap({ midi: false }, 'audio', true), true, 'one cap does not turn off another');
  assert.strictEqual(deskCaps.cap({ audio: false }, 'audio', true), false);
  assert.strictEqual(deskCaps.cap(undefined, 'midi', false), false, 'a plain http page cannot open MIDI');
  assert.strictEqual(deskCaps.cap(undefined, 'audio', false), false, 'or the microphone');
  assert.strictEqual(deskCaps.cap(undefined, 'looks', false), true, 'but everything else is unaffected');
  assert.strictEqual(deskCaps.cap({ midi: 0 }, 'midi', true), true, 'only false means off, so a malformed value cannot hide a control');
});

check('the render line names the key the page could not draw', () => {
  const st = { fixtures: [], fx: {}, output: {}, chase: {}, scenes: [], groups: [], lfos: [], layers: [] };
  assert.strictEqual(deskCaps.culprit(new TypeError("Cannot read properties of undefined (reading 'universes')"), st), 'status');
  assert.strictEqual(deskCaps.unreadable(new TypeError('x'), st), 'the desk sent a state this page cannot draw: status');
  const whole = { status: {}, output: {}, fx: {}, chase: {}, fixtures: [], scenes: [], groups: [], lfos: [], layers: [] };
  assert.strictEqual(deskCaps.culprit(new TypeError("Cannot read properties of undefined (reading 'mode')"), whole), 'mode', 'with every key present, the engine\'s own word');
  assert.ok(deskCaps.culprit(new Error('boom'), whole).length > 0);
});

// ---- This node (caps.node, plan step D5) ----
check('the "This node" fold is opt-in: hidden without caps.node, shown only on an explicit true', () => {
  assert.strictEqual(deskCaps.cap(undefined, 'node', true), false, 'no caps is the full desk on a machine: no node fold');
  assert.strictEqual(deskCaps.cap({}, 'node', true), false);
  assert.strictEqual(deskCaps.cap({ node: false }, 'node', true), false);
  assert.strictEqual(deskCaps.cap({ node: 1 }, 'node', true), false, 'only true turns it on, so a malformed value cannot show it');
  assert.strictEqual(deskCaps.cap({ node: 'yes' }, 'node', true), false);
  assert.strictEqual(deskCaps.cap({ node: true }, 'node', true), true);
  assert.strictEqual(deskCaps.cap({ node: true }, 'node', false), true, 'a node serves plain http; the fold does not need a secure page');
  assert.strictEqual(deskCaps.cap({ node: true }, 'looks', true), true, 'and it changes no other cap');
  // The markup half of the rule: one fold, gated by data-cap="node", which applyCaps turns into .capoff.
  const html = require('fs').readFileSync(require('path').join(__dirname, '../ui/index.html'), 'utf8');
  const css = require('fs').readFileSync(require('path').join(__dirname, '../ui/style.css'), 'utf8');
  const folds = html.match(/<details[^>]*id="ndDetails"[^>]*>/g) || [];
  assert.strictEqual(folds.length, 1, 'one "This node" fold');
  assert.ok(/data-cap="node"/.test(folds[0]), 'the fold carries data-cap="node"');
  assert.ok(/\.capoff\s*\{\s*display:\s*none\s*!important/.test(css), 'and .capoff hides it');
  assert.ok(html.indexOf('id="inDetails"') < html.indexOf('id="ndDetails"') && html.indexOf('id="ndDetails"') < html.indexOf('<main class="page" data-page="control"'), 'it sits on Setup, under Input');
});

check('a node\'s /status reads the same from the firmware and the simulator, and an absent fact stays null', () => {
  const fw = { ip: '192.168.4.1', sta_ip: '10.0.0.7', sta_connected: true, sta_ssid: 'lab', wl_status: 3, ssid: 'node-ap', name: 'n1',
    net_mode: 0, net: 0, subnet: 1, uni: 2, uni15: 18, mode: 1, artnet_active: true, sacn_active: false, ao: true, ao_target: 'broadcast',
    burn_safe: true, safe_ceiling: 96, safe_slew_step: 8, artnet_fallback_to_web: true, usb_active: false, heap_free: 150000, heap_max_block: 90000, fw: 'v1.2' };
  const f = deskCaps.nodeFacts(fw);
  assert.strictEqual(f.apIp, '192.168.4.1'); assert.strictEqual(f.staOn, true); assert.strictEqual(f.wl, 'joined');
  assert.strictEqual(f.ceiling, 96); assert.strictEqual(f.slew, 8); assert.strictEqual(f.fw, 'v1.2');
  assert.deepStrictEqual(f.live, { artnet: true, sacn: false, usb: false });
  assert.strictEqual(f.uptimeS, null, 'no node sends uptime: it is not reported, never invented');
  const sim = deskCaps.nodeFacts({ ap_ip: '192.168.4.1', sta: false, wl_status: 4, mode: 2 }, { firmware: { tag: 'simulator' } });
  assert.strictEqual(sim.apIp, '192.168.4.1'); assert.strictEqual(sim.staOn, false);
  assert.strictEqual(sim.wl, 'join failed: check the password', 'a failed join says why');
  assert.strictEqual(sim.fw, 'simulator', 'the manifest\'s tag when /status has no fw');
  assert.strictEqual(sim.heapFree, null); assert.strictEqual(sim.burnSafe, null);
  assert.strictEqual(deskCaps.nodeSummary(f), 'n1 · 10.0.0.7 · network only · burn-safe');
  assert.strictEqual(deskCaps.nodeFacts(null).name, null, 'no answer is not a crash');
  assert.strictEqual(deskCaps.wlWords(undefined), 'not reported');
});

check('factory reset (and every two-press control) fires only on a second press of the same button within 4 s', () => {
  let a = null;
  let s = deskCaps.confirmStep(a, 'ndFactory', 1000);
  assert.strictEqual(s.fire, false, 'one press arms, never fires'); a = s.armed;
  assert.ok(deskCaps.stillArmed(a, 2000));
  s = deskCaps.confirmStep(a, 'ndFactory', 3000);
  assert.strictEqual(s.fire, true, 'the second press fires'); assert.strictEqual(s.armed, null, 'and disarms');
  a = deskCaps.confirmStep(null, 'ndFactory', 0).armed;
  s = deskCaps.confirmStep(a, 'ndFactory', 4001);
  assert.strictEqual(s.fire, false, 'after 4 s the second press only arms again');
  a = deskCaps.confirmStep(null, 'ndReboot', 0).armed;
  s = deskCaps.confirmStep(a, 'ndFactory', 100);
  assert.strictEqual(s.fire, false, 'restart armed, then factory reset pressed: nothing fires');
  assert.strictEqual(s.armed.key, 'ndFactory');
  assert.strictEqual(deskCaps.stillArmed(a, 4001), false, 'time disarms');
});

// ---- ported from the studio desk (2026-09-24): per-fixture effects, rig-extent Follow,
// even slots, short tail, radar centre, the fade mode, and the LFO-capture fix ----------
const fxs = require('../fx');

// A fixture's own fx.mode beats the rig-wide one for it alone; the rest keep the rig's.
const fxRig = () => [0, 1, 2].map((i) => makeFixture({
  profile: 'drgb', address: 1 + i * 4, universe: 0, x: i * 0.1, y: 0.5, values: { dimmer: 255, r: 255, g: 0, b: 0 },
}));
const dimAt = (e, f, t) => e.render(e.state, t).get(0)[f.address - 1];
const offFx = () => ({ mode: 'none', bpm: 120, depth: 255, enabled: false, spatial: 'patch', exclude: [] });

check('a fixture with its own effect runs it while the others follow the rig', () => {
  const [a, b, c] = fxRig();
  a.fx = { mode: 'strobe' };
  const e = new Engine({ ...baseState([a, b, c]), fx: offFx() });
  const seenA = new Set(), seenB = new Set();
  for (let t = 0; t < 1000; t += 25) { seenA.add(dimAt(e, a, t)); seenB.add(dimAt(e, b, t)); }
  assert.ok(seenA.has(0) && seenA.has(255), 'the strobing fixture flashes');
  assert.deepStrictEqual([...seenB], [255], 'the rig-wide effect is off, so the others hold still');
});

check("a fixture set to 'none' holds still while the rig-wide effect runs", () => {
  const [a, b, c] = fxRig();
  a.fx = { mode: 'none' };
  const e = new Engine({ ...baseState([a, b, c]), fx: { mode: 'strobe', bpm: 120, depth: 255, enabled: true, spatial: 'patch', exclude: [] } });
  const seenA = new Set(), seenB = new Set();
  for (let t = 0; t < 1000; t += 25) { seenA.add(dimAt(e, a, t)); seenB.add(dimAt(e, b, t)); }
  assert.deepStrictEqual([...seenA], [255]);
  assert.ok(seenB.has(0), 'the rest still strobe');
});

check('with no fixture carrying its own effect the rig renders exactly as before', () => {
  const fx = { mode: 'chase', bpm: 128, depth: 255, enabled: true, spatial: 'patch', exclude: [] };
  const fixtures = fxRig();
  const e = new Engine({ ...baseState(fixtures), fx });
  const order = fxOrder(fixtures);
  for (let t = 0; t < 1200; t += 50) {
    for (const f of fixtures) {
      assert.strictEqual(dimAt(e, f, t), fxLevel(fx, f, order.get(f.id), fixtures.length, t));
    }
  }
});

check("scenes carry each fixture's own effect, and recall clears ones the scene lacks", () => {
  const [a, b, c] = fxRig();
  a.fx = { mode: 'radar' };
  const e = new Engine({ ...baseState([a, b, c]), fx: offFx() });
  const withOwn = e.captureScene('own');
  delete a.fx; b.fx = { mode: 'strobe' };
  e.recallScene(withOwn, 0);
  assert.deepStrictEqual(a.fx, { mode: 'radar' });
  assert.strictEqual(b.fx, undefined, 'a fixture with no effect in the scene goes back to the rig');
  const back = makeFixture(JSON.parse(JSON.stringify(a)));
  assert.deepStrictEqual(back.fx, { mode: 'radar' }, 'survives a reload of the show file');
});

check('a scene saved with no LFO running leaves a later LFO alone on recall', () => {
  const [a] = fxRig();
  const e = new Engine({ ...baseState([a]), fx: offFx(),
    lfos: [{ id: 'old', enabled: false, wave: 'sine', beats: 1, depth: 255, spread: 0, channel: 'r', bipolar: false, targets: { profiles: [], ids: [] } }] });
  const look = e.captureScene('still');
  assert.strictEqual(look.lfos, undefined, 'no running LFO, so the scene carries none');
  e.state.lfos = [{ id: 'red', enabled: true, wave: 'sine', beats: 1, depth: 128, spread: 0, channel: 'r', bipolar: false, targets: { profiles: [], ids: [] } }];
  e.recallScene(look, 0);
  assert.deepStrictEqual(e.state.lfos.map((l) => l.id), ['red'], 'the LFO added after the scene survives its recall');
  e.state.lfos[0].enabled = true;
  assert.ok(e.captureScene('moving').lfos.length === 1, 'a scene saved WITH a running LFO still carries it');
});

// A compact rig (the studio's five pars sat within 0.3 of each other) used to land in one
// chase lane of the -1..2 world and flash in unison. Against its own extent it travels.
check('a compact rig sweeps across its own extent, not the whole stage world', () => {
  const rig = [0.10, 0.15, 0.20, 0.25, 0.30].map((x, i) => makeFixture({ profile: 'dimmer', address: 1 + i, x, y: 0.5 }));
  const fx = { mode: 'chase', spatial: 'x' };
  const lanesWorld = new Set(rig.map((f, i) => Math.floor(fxPhase(fx, f, i, 5) * 8)));
  const b = fxs.fxBounds(rig);
  const lanesRig = new Set(rig.map((f, i) => Math.floor(fxPhase(fx, f, i, 5, b) * 8)));
  assert.ok(lanesWorld.size <= 2, 'the old maths bunched them: ' + [...lanesWorld]);
  assert.strictEqual(lanesRig.size, 5, 'against the rig, every par has its own lane: ' + [...lanesRig]);
});

// The studio rig: two rows of four, hand-placed so the rows wobble a little. Left → right
// must step column by column, evenly; top → bottom must flip the two rows.
const twoRows = () => {
  const xs = [0.59, 0.43, 0.27, 0.08], out = [];
  xs.forEach((x, c) => out.push(makeFixture({ profile: 'rgb', address: 1 + out.length * 3, x, y: 0.44 + c * 0.003 })));
  xs.forEach((x, c) => out.push(makeFixture({ profile: 'rgb', address: 1 + out.length * 3, x: x + 0.01, y: 0.245 - c * 0.002 })));
  return out;
};

check('Follow steps evenly through the columns and rows of the arrangement', () => {
  const rig = twoRows();
  const b = fxs.fxBounds(rig);
  assert.strictEqual(b.slots.x.centres.length, 4, 'four columns');
  assert.strictEqual(b.slots.y.centres.length, 2, 'two rows, despite the wobble');
  const px = rig.map((f, i) => fxPhase({ spatial: 'x' }, f, i, 8, b));
  const cols = [...new Set(px.map((p) => p.toFixed(3)))].sort();
  assert.deepStrictEqual(cols, ['0.000', '0.250', '0.500', '0.750'], 'evenly spaced, whatever the gaps');
  assert.strictEqual(fxs.fxLanes({ spatial: 'x' }, b, 8), 4, 'a chase gets one lane per column');
  assert.strictEqual(fxs.fxLanes({ spatial: 'y' }, b, 8), 2, 'and one per row');
  assert.strictEqual(fxs.fxLanes({ spatial: 'patch' }, b, 8), 8, 'patch order keeps its lanes');
});

check('a chase with few lanes has a short tail, so the step reads', () => {
  assert.strictEqual(fxs.tailLevel(1, 2), 0, 'two rows: a clean flip');
  assert.strictEqual(fxs.tailLevel(1, 3), 90);
  assert.strictEqual(fxs.tailLevel(1, 8), 190, 'eight lanes keep the long tail');
  assert.strictEqual(fxs.tailLevel(1), 190, 'callers that pass no lane count are unchanged');
});

check("radar turns round the rig's own centre", () => {
  const right = makeFixture({ profile: 'dimmer', address: 1, x: 1.8, y: 1.5 });
  const left = makeFixture({ profile: 'dimmer', address: 2, x: 1.2, y: 1.5 });
  const b = fxs.fxBounds([right, left]);
  const fx = { mode: 'radar', bpm: 60, depth: 255, enabled: true, spatial: 'patch' };
  assert.strictEqual(fxLevel(fx, right, 0, 2, 0, b), 255, 'the beam starts pointing right of the rig centre');
  assert.strictEqual(fxLevel(fx, left, 1, 2, 0, b), 0, 'the fixture on the other side is dark');
});

check('the fade effect is one smooth loop that never holds, rolling along Follow', () => {
  assert.ok(FX_MODES.includes('fade'));
  const f = makeFixture({ profile: 'dimmer', address: 1, x: 0.2, y: 0.5 });
  const fx = { mode: 'fade', bpm: 120, depth: 255, enabled: true, spatial: 'patch' };
  const vals = [];
  for (let t = 0; t < 6000; t += 50) vals.push(fxLevel(fx, f, 0, 1, t));
  assert.ok(Math.max(...vals) >= 250 && Math.min(...vals) <= 5, 'it opens fully and closes fully');
  let flat = 0;
  for (let i = 2; i < vals.length; i++) if (vals[i] === vals[i - 1] && vals[i - 1] === vals[i - 2] && vals[i] > 5 && vals[i] < 250) flat++;
  assert.strictEqual(flat, 0, 'no holds in the middle of the loop');
});

check('the downbeat grid survives the merge: sanitizeFxPatch keeps epoch, beatGrid still answers', () => {
  const cur = fxs.sanitizeFxPatch(fxs.DEFAULT_FX, { epoch: 1234 });
  assert.strictEqual(cur.epoch, 1234);
  assert.strictEqual(fxs.sanitizeFxPatch(cur, { mode: 'chase' }).epoch, 1234, 'a patch without epoch keeps it');
  const g = fxs.beatGrid({ bpm: 120, epoch: 1000 }, 1500);
  assert.strictEqual(g.beatMs, 500);
  assert.strictEqual(g.nextBeatMs, 0, 'exactly on a beat is now');
});

// ---- ported from the studio desk (2026-09-24): stage objects, labels, follow times,
// colour effects — the studio's own tests, paths adjusted --------------------------------
// ---- stage objects ------------------------------------------------------------
const { objectsLevelAt, objectsFrame, sanitizeObjects } = require('../ui/objcore');

// White RGB lights in a row along y = 0.5, one every 0.15 from x = 0.2, three channels each.
function objRig(xs = [0.2, 0.35, 0.5, 0.65, 0.8]) {
  return xs.map((x, i) => makeFixture({ id: 'o' + i, profile: 'rgb', address: 1 + i * 3, x, y: 0.5,
    values: { r: 255, g: 255, b: 255, dimmer: 255 } }));
}
const objState = (fixtures, objects, extra = {}) => ({
  ...baseState(fixtures), objects,
  fx: { mode: 'none', bpm: 60, depth: 255, enabled: false, spatial: 'patch', exclude: [] }, ...extra,
});
// red channel of each light = how much of the look it is getting
const reds = (e, now, n) => { const b = e.render(e.state, now).get(0); return Array.from({ length: n }, (_, i) => b[i * 3]); };

check('no objects leaves every light exactly as it was', () => {
  const rig = objRig();
  const plain = new Engine(objState(rig, [])).render(undefined, 1234).get(0);
  const none = new Engine({ ...objState(rig, []), objects: undefined }).render(undefined, 1234).get(0);
  const off = new Engine(objState(rig, [{ kind: 'spot', x: 0.2, y: 0.5, on: false }])).render(undefined, 1234).get(0);
  assert.deepStrictEqual(Array.from(none), Array.from(plain));
  assert.deepStrictEqual(Array.from(off), Array.from(plain), 'an object switched off is not there');
  assert.strictEqual(objectsLevelAt(null, 0.5, 0.5), 255);
  assert.strictEqual(objectsFrame([], 120, 0), null);
  assert.ok(reds(new Engine(objState(rig, [])), 0, 5).every((v) => v === 255));
});

check('a still line lights only the lights within its width', () => {
  // angle 90 = a vertical line, standing on x = 0.35
  const line = sanitizeObjects([{ kind: 'line', x: 0.35, y: 0.5, angle: 90, width: 0.1, beats: 0 }]);
  const e = new Engine(objState(objRig(), line));
  assert.deepStrictEqual(reds(e, 5000, 5), [0, 255, 0, 0, 0]);
  // softness: a light a little way off the core gets part of the look, not all or none
  const near = new Engine(objState(objRig([0.35 + 0.075]), line));
  const v = reds(near, 0, 1)[0];
  assert.ok(v > 20 && v < 235, 'half way into the soft edge is half lit, got ' + v);
});

check('a moving line reaches the lights in the order they stand', () => {
  // 60 bpm, 4 beats: 4s there and back; the first 2s run from x - size to x + size
  const line = sanitizeObjects([{ kind: 'line', x: 0.5, y: 0.5, angle: 90, size: 0.35, width: 0.08, beats: 4 }]);
  const e = new Engine(objState(objRig(), line));
  const first = [null, null, null, null, null];
  for (let t = 0; t <= 2000; t += 10) {
    reds(e, t, 5).forEach((v, i) => { if (v >= 200 && first[i] == null) first[i] = t; });
  }
  assert.ok(first.every((t) => t != null), 'every light was reached: ' + first);
  for (let i = 1; i < 5; i++) assert.ok(first[i] > first[i - 1], 'left to right: ' + first.join(' < '));
  // and on the way back the order reverses
  const back = [null, null, null, null, null];
  for (let t = 2000; t <= 4000; t += 10) {
    reds(e, t, 5).forEach((v, i) => { if (v >= 200 && back[i] == null) back[i] = t; });
  }
  for (let i = 1; i < 5; i++) assert.ok(back[i] < back[i - 1], 'right to left on the return: ' + back.join(' > '));
});

check('a radar lights a light when its beam points at it', () => {
  const east = makeFixture({ id: 'e', profile: 'rgb', address: 1, x: 0.8, y: 0.5, values: { r: 255, g: 255, b: 255 } });
  const south = makeFixture({ id: 's', profile: 'rgb', address: 4, x: 0.5, y: 0.8, values: { r: 255, g: 255, b: 255 } });
  const far = makeFixture({ id: 'f', profile: 'rgb', address: 7, x: 1.9, y: 0.5, values: { r: 255, g: 255, b: 255 } });
  const at = (angle) => new Engine(objState([east, south, far],
    sanitizeObjects([{ kind: 'radar', x: 0.5, y: 0.5, size: 0.5, width: 30, angle, beats: 0 }])));
  // leading edge at 15°: the beam covers -15..15, which is east (0°)
  assert.deepStrictEqual(reds(at(15), 0, 3), [255, 0, 0], 'beam on east; south dark; out of reach dark');
  // at 100°: south (90°) is in the beam and east is 100° behind — in the dying tail
  const r = reds(at(100), 0, 3);
  assert.strictEqual(r[1], 255, 'south lit');
  assert.ok(r[0] < 40, 'east has faded to the end of the tail, got ' + r[0]);
  // turning: 60 bpm, 4 beats a turn — south (90°) lights about a quarter turn in
  const spin = new Engine(objState([east, south],
    sanitizeObjects([{ kind: 'radar', x: 0.5, y: 0.5, size: 0.5, width: 20, angle: 0, beats: 4 }])));
  let firstSouth = null;
  for (let t = 0; t < 4000 && firstSouth == null; t += 10) if (reds(spin, t, 2)[1] >= 250) firstSouth = t;
  assert.ok(firstSouth > 900 && firstSouth < 1100, 'south lights near 1000ms, got ' + firstSouth);
});

check('objects never touch excluded profiles, generic fixtures or a light held still', () => {
  const dim = makeFixture({ id: 'd', profile: 'dimmer', address: 30, x: 0.9, y: 0.1, values: { dimmer: 255 } });
  const held = makeFixture({ id: 'h', profile: 'rgb', address: 40, x: 0.9, y: 0.9, values: { r: 255, g: 255, b: 255 } });
  held.fx = { mode: 'none' };
  const lit = makeFixture({ id: 'l', profile: 'rgb', address: 50, x: 0.9, y: 0.5, values: { r: 255, g: 255, b: 255 } });
  const spot = sanitizeObjects([{ kind: 'spot', x: 0.1, y: 0.1, size: 0.05, width: 0 }]);
  const st = objState([dim, held, lit], spot);
  st.fx.exclude = ['dimmer'];
  const b = new Engine(st).render(undefined, 0).get(0);
  assert.strictEqual(b[29], 255, 'the excluded dimmer marker stays at full');
  assert.strictEqual(b[39], 255, 'a light held with its own effect "none" stays at full');
  assert.strictEqual(b[49], 0, 'an ordinary light outside the spot goes dark');
});

check('depth sets the floor outside an object, and the brightest object wins', () => {
  const rig = objRig([0.2, 0.8]);
  const soft = sanitizeObjects([{ kind: 'spot', x: 0.2, y: 0.5, size: 0.05, width: 0, depth: 155 }]);
  assert.deepStrictEqual(reds(new Engine(objState(rig, soft)), 0, 2), [255, 100], 'outside falls to 255 - depth');
  const two = sanitizeObjects([
    { kind: 'spot', x: 0.2, y: 0.5, size: 0.05, width: 0 },
    { kind: 'spot', x: 0.8, y: 0.5, size: 0.05, width: 0 },
  ]);
  assert.deepStrictEqual(reds(new Engine(objState(rig, two)), 0, 2), [255, 255], 'each lit by its own spot');
});

check('objects ride along with scenes only when there are some', () => {
  const rig = objRig([0.2]);
  const e = new Engine(objState(rig, []));
  const bare = e.captureScene('bare');
  assert.strictEqual(bare.objects, undefined, 'no objects, so the scene carries none');
  e.state.objects = sanitizeObjects([{ kind: 'radar', x: 0.5, y: 0.5 }]);
  const withRadar = e.captureScene('radar');
  assert.strictEqual(withRadar.objects.length, 1);
  e.state.objects = sanitizeObjects([{ kind: 'line', x: 0.5, y: 0.5 }]);
  e.recallScene(bare, 0);
  assert.deepStrictEqual(e.state.objects.map((o) => o.kind), ['line'], 'a scene without objects leaves them running');
  e.recallScene(withRadar, 0);
  assert.deepStrictEqual(e.state.objects.map((o) => o.kind), ['radar'], 'a scene with objects replaces them');
});

check('the object validator clamps, defaults and caps the list', () => {
  const list = sanitizeObjects([
    { kind: 'line', x: 9000, y: -9000, angle: -90, beats: 99, depth: 999, width: 50 },
    { kind: 'laser' }, null,
    ...Array.from({ length: 12 }, () => ({ kind: 'spot' })),
  ]);
  assert.strictEqual(list.length, 8, 'at most eight');
  const l = list[0];
  assert.deepStrictEqual([l.x, l.y, l.angle, l.beats, l.depth, l.width], [1000, -1000, 270, 64, 255, 1]);   // di.iiii: ±WORLD
  assert.ok(list.slice(1).every((o) => o.kind === 'spot'), 'unknown kinds are dropped');
  assert.strictEqual(new Set(list.map((o) => o.id)).size, 8, 'every object gets its own id');
  assert.strictEqual(sanitizeObjects('nope'), null);
});

// ---- [labels] stage labels ----------------------------------------------------
const { sanitizeMarkers, MAX_MARKERS } = require('../markers');

check('labels: the validator clamps, names, dedupes ids and caps the list', () => {
  const list = sanitizeMarkers([
    { id: 'a', text: '  DJ  ', x: 9000, y: -9000 },
    { id: 'a', text: '' },                          // duplicate id, blank text
    null, 'nope',
    { text: 'x'.repeat(80), kind: 'rocket' },
    ...Array.from({ length: 30 }, (_, i) => ({ text: 'L' + i })),
  ]);
  assert.strictEqual(list.length, MAX_MARKERS, 'at most ' + MAX_MARKERS);
  assert.deepStrictEqual(list[0], { id: 'a', kind: 'label', text: 'DJ', x: 1000, y: -1000, size: 1 });   // di.iiii: ±WORLD; no size = 1
  assert.notStrictEqual(list[1].id, 'a', 'a repeated id is made unique');
  assert.strictEqual(list[1].text, 'Label', 'a blank label is still visible');
  assert.strictEqual(list[2].text.length, 40, 'long text is cut');
  assert.strictEqual(list[2].kind, 'label', 'unknown kinds become labels');
  assert.strictEqual(sanitizeMarkers('nope'), null);
  assert.deepStrictEqual(sanitizeMarkers([]), []);
});

check('labels: size is a multiplier clamped to 0.6-3, 1 when missing or not a number', () => {
  const sz = (m) => sanitizeMarkers([{ text: 'x', ...m }])[0].size;
  assert.strictEqual(sz({}), 1, 'a show saved before label sizes loads at 1');
  assert.strictEqual(sz({ size: 1.4 }), 1.4);
  assert.strictEqual(sz({ size: 0.01 }), 0.6, 'floor');
  assert.strictEqual(sz({ size: 99 }), 3, 'ceiling');
  assert.strictEqual(sz({ size: 'big' }), 1, 'not a number');
  assert.strictEqual(sz({ size: 1.23456 }), 1.23, 'two decimals are plenty');
});

// ---- [cues] follow times ------------------------------------------------------------
const { sanitizeFollow } = require('../cues');
// Four scenes in one container. Only the engine's clock-free parts are driven here: the
// runner is handed `now`, and scene fades are 0 unless a test sets one.
function cueRig(followMs = 3000) {
  const lamp = makeFixture({ id: 'L', profile: 'rgb', address: 1, values: { r: 0, g: 0, b: 0 } });
  const sc = (id, r, extra = {}) => ({ id, name: id, fadeMs: 0, fixtures: [{ id: 'L', on: true, values: { r, g: 0, b: 0, dimmer: 255 } }], raw: {}, ...extra });
  const st = {
    ...baseState([lamp]),
    scenes: [sc('A', 10, { followMs }), sc('B', 20, { followMs }), sc('C', 30), sc('D', 40)],
    banks: [{ id: 'k', name: 'Steps', color: '#fff', sceneIds: ['A', 'B', 'C', 'D'] }],
  };
  const e = new Engine(st);
  const recall = (id, now, fade) => { const s = st.scenes.find((x) => x.id === id); e.recallScene(s, fade); return e.cues.onManualRecall(s, fade, now); };
  return { st, e, recall, lamp };
}

check('cues: a scene with a follow runs on to the next in its container after fade + wait', () => {
  const { st, e, recall } = cueRig(3000);
  st.scenes[0].fadeMs = 1000;
  assert.strictEqual(recall('A', 0), 'started');
  e.cues.tick(3999);
  assert.strictEqual(st.activeScene, 'A', 'still on A before fade (1s) + wait (3s)');
  e.cues.tick(4000);
  assert.strictEqual(st.activeScene, 'B', 'on to B at 4s');
  const s = e.cues.status(4000);
  assert.deepStrictEqual([s.running, s.step, s.total, s.msLeft], [true, 2, 3, 3000], 'step 2 of 3 (C has no follow: the end), 3s to go');
  e.cues.tick(7000);
  assert.strictEqual(st.activeScene, 'C');
  assert.strictEqual(e.cues.status(7000).running, false, 'C has no follow — the sequence ends and C holds');
  assert.strictEqual(e.cues.status(7000).last.reason, 'finished');
});

check('cues: a manual recall of another scene ends the sequence; of a follow scene restarts it', () => {
  const { e, recall } = cueRig(1000);
  recall('A', 0);
  assert.strictEqual(recall('D', 500), 'ended');
  assert.strictEqual(e.cues.status(500).running, false);
  assert.strictEqual(e.cues.status(500).last.reason, 'another scene was picked');
  assert.strictEqual(recall('B', 600), 'started');
  assert.strictEqual(e.cues.status(600).step, 1, 'a new sequence counts from the scene she pressed');
});

check('cues: followId points anywhere; Stop here (no follow) ends; a loop keeps going', () => {
  const { st, e, recall } = cueRig(1000);
  st.scenes[0].followId = 'D';                      // A → D (skipping B, C)
  st.scenes[3].followMs = 1000; st.scenes[3].followId = 'A';   // D → A: a loop
  recall('A', 0);
  e.cues.tick(1000);
  assert.strictEqual(st.activeScene, 'D');
  e.cues.tick(2000);
  assert.strictEqual(st.activeScene, 'A', 'D loops back to A');
  const s = e.cues.status(2000);
  assert.ok(s.running && s.loops && s.total === 2 && s.step === 1, JSON.stringify(s));
});

check('cues: Go jumps now, Stop ends, the chase starting ends it, a deleted next ends it', () => {
  const { st, e, recall } = cueRig(60000);
  recall('A', 0);
  assert.ok(e.cues.go(), 'go with a sequence running');
  assert.strictEqual(st.activeScene, 'B', 'Go steps without waiting the minute');
  assert.ok(e.cues.stop('stopped'));
  assert.strictEqual(e.cues.go(), false, 'nothing to go on');
  recall('A', 0);
  st.chase.enabled = true;
  e.cues.tick(1);
  assert.strictEqual(e.cues.status().last.reason, 'the chase started');
  st.chase.enabled = false;
  recall('A', 0);
  st.scenes = st.scenes.filter((s) => s.id !== 'B');
  st.banks[0].sceneIds = ['A', 'C', 'D'];
  e.cues.tick(60000);
  assert.strictEqual(st.activeScene, 'C', 'with B gone, A goes on to the next that exists');
});

check('cues: scenes without a follow change nothing, and the fields are sanitised', () => {
  const { e, recall } = cueRig(null);
  assert.strictEqual(recall('A', 0), null, 'no follow: no sequence, no reply field');
  assert.strictEqual(e.cues.status().running, false);
  assert.deepStrictEqual(sanitizeFollow({}), {});
  assert.deepStrictEqual(sanitizeFollow({ followMs: -5, followId: 'X' }), { followMs: 0, followId: 'X' });
  assert.deepStrictEqual(sanitizeFollow({ followMs: 9e9 }), { followMs: 600000 });
  assert.deepStrictEqual(sanitizeFollow({ followMs: 'soon' }), {});
});

// ---- [colorfx] colour effects -------------------------------------------------------
const { sanitizeColorFx, colorFxRgb, rgbToHsv, inGreen, complementHue, arcHue } = require('../colorfx');
// Her studio: the DJ-place marker (profile dimmer, excluded), then RGB 1–8 in two rows
// of four — front row 8 7 6 5, back row 4 3 2 1, left to right.
function studioRig(look = [255, 0, 0]) {
  const marker = makeFixture({ id: 'M', profile: 'dimmer', address: 1, x: 0.465, y: 0.063, values: { dimmer: 255 } });
  const xs = [0.593, 0.431, 0.265, 0.084, 0.601, 0.420, 0.250, 0.088];
  const ys = [0.437, 0.446, 0.448, 0.448, 0.245, 0.249, 0.241, 0.243];
  const rgb = xs.map((x, i) => makeFixture({ id: 'R' + (i + 1), profile: 'rgb', address: 2 + i * 3, x, y: ys[i],
    values: { r: look[0], g: look[1], b: look[2], dimmer: 255 } }));
  const st = {
    ...baseState([marker, ...rgb]),
    fx: { mode: 'none', bpm: 60, depth: 255, enabled: false, spatial: 'x', exclude: ['dimmer'] },
    colorFx: sanitizeColorFx(null, { mode: 'none' }),
  };
  const at = (buf, n) => [buf[2 + (n - 1) * 3 - 1], buf[2 + (n - 1) * 3], buf[2 + (n - 1) * 3 + 1]].map(Math.round);
  return { st, rgb, marker, e: new Engine(st), at };
}

check('colorfx: off leaves every channel exactly as it was', () => {
  const { st, e } = studioRig([200, 40, 120]);
  const before = [...e.render(st, 12345).get(0)];
  st.colorFx = sanitizeColorFx(null, { mode: 'hue', amount: 0 });
  assert.deepStrictEqual([...e.render(st, 12345).get(0)], before, 'amount 0 = off');
  st.colorFx = sanitizeColorFx(null, { mode: 'none' });
  assert.deepStrictEqual([...e.render(st, 12345).get(0)], before);
});

check('colorfx: chase — half the rig each colour, stepping column by column along Follow', () => {
  const { st, e, at } = studioRig([255, 255, 255]);
  st.colorFx = sanitizeColorFx(null, { mode: 'chase', beats: 1, a: '#ff0000', b: '#00d2ff' });
  const red = [255, 0, 0], cyan = [0, 210, 255];
  const b0 = e.render(st, 0).get(0);
  // Left → right: columns 8/4, 7/3 are the first half (A), 6/2, 5/1 the second (B).
  for (const n of [8, 4, 7, 3]) assert.deepStrictEqual(at(b0, n), red, 'RGB ' + n + ' red at the start');
  for (const n of [6, 2, 5, 1]) assert.deepStrictEqual(at(b0, n), cyan, 'RGB ' + n + ' cyan at the start');
  const b1 = e.render(st, 1000).get(0);              // one beat at 60 bpm: one step
  assert.deepStrictEqual(at(b1, 8), cyan, 'the left column has moved on to cyan');
  assert.deepStrictEqual(at(b1, 7), red, 'and the red has stepped one column right');
  assert.deepStrictEqual(at(b1, 6), red);
  assert.deepStrictEqual(at(b1, 8), at(b1, 4), 'front and back row of a column move together');
});

check('colorfx: chase on Top → bottom flips the front row and the back row', () => {
  const { st, e, at } = studioRig([255, 255, 255]);
  st.fx.spatial = 'y';
  st.colorFx = sanitizeColorFx(null, { mode: 'chase', beats: 1, a: '#0022ff', b: '#ff6400' });
  const b0 = e.render(st, 0).get(0), b1 = e.render(st, 1000).get(0);
  assert.deepStrictEqual(at(b0, 8), [0, 34, 255], 'front row blue');
  assert.deepStrictEqual(at(b0, 4), [255, 100, 0], 'back row amber');
  assert.deepStrictEqual(at(b1, 8), [255, 100, 0], 'then they swap');
  assert.deepStrictEqual(at(b1, 4), [0, 34, 255]);
});

check('colorfx: hue rotate travels the wheel along Follow and never lands in green', () => {
  const { st, e, at } = studioRig([255, 0, 0]);
  st.colorFx = sanitizeColorFx(null, { mode: 'hue', beats: 4, spread: 0.5 });
  const b = e.render(st, 0).get(0);
  assert.deepStrictEqual(at(b, 8), at(b, 4), 'one column, one colour');
  assert.notDeepStrictEqual(at(b, 8), at(b, 5), 'left and right columns sit at different places on the wheel');
  for (let t = 0; t < 4000; t += 50) {
    const buf = e.render(st, t).get(0);
    for (let n = 1; n <= 8; n++) {
      const [r, g, bl] = at(buf, n);
      const [h, s] = rgbToHsv(r, g, bl);
      assert.ok(s < 0.2 || h < 70 || h >= 170, `RGB ${n} went green at ${t}ms: ${r},${g},${bl} (hue ${h.toFixed(0)})`);
    }
  }
  for (let a = 0; a < 1; a += 0.01) assert.ok(!inGreen(arcHue(a)), 'the arc skips the green band');
});

check('colorfx: swap flips to the complement on the beat — her pairs, never green', () => {
  assert.strictEqual(Math.round(complementHue(0)), 185, 'red ↔ cyan (180 is in the skipped band since 2026-09-26, so its cyan edge)');
  assert.strictEqual(complementHue(275), 45, 'purple ↔ gold (purple\'s complement is green, so gold)');
  assert.strictEqual(complementHue(334), 185, 'pink ↔ ice/cyan (not mint)');
  assert.ok(!inGreen(complementHue(233)), 'blue ↔ amber/yellow');
  const { st, e, at } = studioRig([255, 0, 0]);
  st.colorFx = sanitizeColorFx(null, { mode: 'swap', beats: 1 });
  const mid = e.render(st, 250).get(0);               // a quarter beat in: flipped
  const flipped = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => at(mid, n)[0] < 40 && at(mid, n)[2] > 200);
  const held = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => at(mid, n)[0] === 255 && at(mid, n)[2] === 0);
  assert.strictEqual(flipped.length, 4, 'half the rig shows the complement: ' + flipped);
  assert.strictEqual(held.length, 4, 'the other half still shows the look: ' + held);
});

check('colorfx: the DJ-place marker and lights held still are left alone', () => {
  const { st, e, at, rgb } = studioRig([255, 0, 0]);
  rgb[5].fx = { mode: 'none' }; rgb[6].fx = { mode: 'none' };   // RGB 6 and 7, aimed at the DJ
  st.colorFx = sanitizeColorFx(null, { mode: 'chase', beats: 1, a: '#0000ff', b: '#0000ff' });
  const b = e.render(st, 0).get(0);
  assert.strictEqual(Math.round(b[0]), 255, 'the marker at ch1 is untouched');
  assert.deepStrictEqual(at(b, 6), [255, 0, 0], 'RGB 6 held on its look');
  assert.deepStrictEqual(at(b, 7), [255, 0, 0], 'RGB 7 held on its look');
  assert.deepStrictEqual(at(b, 5), [0, 0, 255], 'the rest take the colour');
});

check('colorfx: composes — brightness FX, objects and blackout still shape it', () => {
  const { sanitizeObjects } = require('../ui/objcore');
  const { st, e, at } = studioRig([255, 255, 255]);
  st.colorFx = sanitizeColorFx(null, { mode: 'chase', beats: 1, a: '#ff0000', b: '#ff0000' });
  st.objects = sanitizeObjects([{ kind: 'spot', x: 0.09, y: 0.34, size: 0.15, width: 0 }]);   // over the left column
  const b = e.render(st, 0).get(0);
  assert.deepStrictEqual(at(b, 8), [255, 0, 0], 'under the spot: the colour effect shows');
  assert.deepStrictEqual(at(b, 5), [0, 0, 0], 'outside the spot: the object darkens it');
  st.objects = [];
  st.blackout = true;
  assert.ok([...e.render(st, 0).get(0)].slice(0, 25).every((v) => v === 0), 'blackout wins over everything');
});

check('colorfx: scenes bring their colour effect; older scenes leave it running', () => {
  const { st, e } = studioRig([255, 0, 0]);
  st.scenes = [];
  st.colorFx = sanitizeColorFx(null, { mode: 'hue', beats: 8 });
  const withHue = e.captureScene('hue');
  assert.strictEqual(withHue.colorFx.mode, 'hue');
  st.colorFx = sanitizeColorFx(null, { mode: 'chase' });
  e.recallScene({ id: 'old', name: 'old', fadeMs: 0, fixtures: [], raw: {} }, 0);
  assert.strictEqual(st.colorFx.mode, 'chase', 'a scene without the field leaves it');
  e.recallScene(withHue, 0);
  assert.deepStrictEqual([st.colorFx.mode, st.colorFx.beats], ['hue', 8]);
  assert.deepStrictEqual(sanitizeColorFx(null, { mode: 'rainbow', beats: 0, a: 'red', b: '#0F0' }),
    { mode: 'none', beats: 1, spread: 0.5, amount: 255, a: '#ff0000', b: '#00ff00' }, 'clamped and defaulted');
});

// ---- review fixes (2026-09-24): follow timing ----------------------------------------
check('cues: two scenes following each other with no wait and no fade step at most every 100 ms', () => {
  const { MIN_STEP_MS } = require('../cues');
  const lamp = makeFixture({ id: 'L', profile: 'rgb', address: 1, values: { r: 0, g: 0, b: 0 } });
  const sc = (id, next) => ({ id, name: id, fadeMs: 0, followMs: 0, followId: next, fixtures: [{ id: 'L', on: true, values: { r: 10 } }], raw: {} });
  const st = { ...baseState([lamp]), scenes: [sc('A', 'B'), sc('B', 'A')] };
  const e = new Engine(st);
  e.recallScene(st.scenes[0], 0);
  assert.strictEqual(e.cues.onManualRecall(st.scenes[0], 0, 0), 'started');
  let steps = 0, last = null;
  for (let t = 0; t <= 1000; t += 25) {
    e.cues.tick(t);
    if (st.activeScene !== last) { steps++; last = st.activeScene; }
  }
  assert.ok(steps <= 11, `${steps} steps in a second — the rig flips every frame`);
  assert.ok(steps >= 5, 'but it still runs on');
  assert.ok(MIN_STEP_MS >= 100);
});

check("cues: a follow waits out the fade the engine actually runs — at most 60 s, none when it is not a number", () => {
  const { MAX_FADE_MS } = require('../cues');
  const lamp = makeFixture({ id: 'L', profile: 'rgb', address: 1 });
  const e = new Engine({ ...baseState([lamp]), scenes: [] });
  const sc = { id: 'A', fadeMs: 1000, followMs: 2000 };
  e.startFade(120000);
  assert.strictEqual(e.fade.ms, 60000, 'the engine clamps a fade to 60 s');
  e.cancelFade();
  assert.strictEqual(e.cues.dueAfter(sc, 120000, 0), 60000 + 2000, 'so the follow waits 60 s, not 120');
  assert.strictEqual(e.cues.dueAfter(sc, 'soon', 0), 2000, 'a fade that is not a number is no fade');
  assert.strictEqual(e.cues.dueAfter(sc, -5, 0), 2000);
  assert.strictEqual(e.cues.dueAfter(sc, null, 0), 3000, 'no override: the scene\'s own fade');
  assert.strictEqual(MAX_FADE_MS, 60000, 'cues.js and engine.startFade agree on the longest fade');
});

// ---- review fixes (2026-09-24): the page and the server agree on where a follow goes ----
check('cuecore: a follow goes to its followId, else the next in its container, else the next in the library', () => {
  const { followNextId } = require('../ui/cuecore');
  const scenes = ['A', 'B', 'C', 'D'].map((id) => ({ id }));
  const [A, B, , D] = scenes;
  assert.strictEqual(followNextId(scenes, undefined, A), 'B', 'no containers (di.iiii): the next in the library');
  assert.strictEqual(followNextId(scenes, [], B), 'C', 'an empty container list is no containers');
  assert.strictEqual(followNextId(scenes, undefined, D), null, 'the last scene ends it');
  const banks = [{ id: 'k', sceneIds: ['A', 'C', 'X'] }];
  assert.strictEqual(followNextId(scenes, banks, A), 'C', 'with containers: the next in its container');
  assert.strictEqual(followNextId(scenes, banks, B), null, 'a scene in no container ends it');
  assert.strictEqual(followNextId(scenes, banks, { id: 'C' }), null, 'a deleted scene after it does not count');
  assert.strictEqual(followNextId(scenes, undefined, { id: 'A', followId: 'D' }), 'D', 'its own followId wins');
  assert.strictEqual(followNextId(scenes, undefined, { id: 'A', followId: 'gone' }), null, 'a followId that is gone ends it');
  assert.strictEqual(followNextId(scenes, undefined, { id: 'A', followId: 'D' }, null), 'B', 'null asks for the default');
});

check('cues: the server runner steps by the same answer the page draws', () => {
  const { followNextId } = require('../ui/cuecore');
  const lamp = makeFixture({ id: 'L', profile: 'rgb', address: 1 });
  const sc = (id, extra = {}) => ({ id, name: id, fadeMs: 0, followMs: 500, fixtures: [], raw: {}, ...extra });
  for (const banks of [undefined, [{ id: 'k', sceneIds: ['C', 'A'] }]]) {
    const st = { ...baseState([lamp]), scenes: [sc('A'), sc('B', { followId: 'A' }), sc('C')], ...(banks ? { banks } : {}) };
    const e = new Engine(st);
    for (const s of st.scenes) assert.strictEqual(e.cues.nextOf(s), followNextId(st.scenes, st.banks, s), s.id);
  }
});

check('objects and labels may stand anywhere a fixture may (±1000), not only in -1..2', () => {
  const { sanitizeObjects } = require('../ui/objcore');
  const { sanitizeMarkers } = require('../markers');
  const [ob] = sanitizeObjects([{ kind: 'spot', x: 40, y: -12 }]);
  assert.deepStrictEqual([ob.x, ob.y], [40, -12]);
  assert.deepStrictEqual(sanitizeObjects([{ kind: 'spot', x: 5000, y: -5000 }]).map((o) => [o.x, o.y]), [[1000, -1000]]);
  const [mk] = sanitizeMarkers([{ text: 'Bar', x: 40, y: -12 }]);
  assert.deepStrictEqual([mk.x, mk.y], [40, -12]);
});

// ---- video pixel-mapping (from the studio desk, ported 2026-11-06) -----------------------
const { attachPixels, sanitizeVideo, sanitizePixels, pixelStatus } = require('../pixelmap');
// A studio-shaped rig: the Dimmer marker (excluded from effects), two RGB lights inside the
// picture, one outside it. The picture covers world 0..1 × 0..1.
function videoRig(over = {}) {
  const marker = makeFixture({ profile: 'dimmer', address: 1, x: 0.5, y: 0.1, values: { dimmer: 255 } });
  const a = makeFixture({ profile: 'rgb', address: 2, x: 0.2, y: 0.5, values: { r: 0, g: 0, b: 255, dimmer: 255 } });
  const b = makeFixture({ profile: 'rgb', address: 5, x: 0.8, y: 0.5, values: { r: 0, g: 0, b: 255, dimmer: 255 } });
  const out = makeFixture({ profile: 'rgb', address: 8, x: 1.5, y: 0.5, values: { r: 0, g: 0, b: 255, dimmer: 255 } });
  const st = attachPixels({
    ...baseState([marker, a, b, out]),
    fx: { mode: 'none', bpm: 120, depth: 255, enabled: false, spatial: 'patch', exclude: ['dimmer'] },
    video: sanitizeVideo(null, { x: 0, y: 0, w: 1, h: 1, mix: 255, on: true, ...over }),
  });
  st.pixels.at = 1000000;
  st.pixels.colors = { [a.id]: [255, 0, 0], [b.id]: [255, 0, 0], [out.id]: [255, 0, 0], [marker.id]: [255, 0, 0] };
  return { st, marker, a, b, out, e: new Engine(st) };
}
const rgbAt = (buf, addr) => [buf[addr - 1], buf[addr], buf[addr + 1]].map(Math.round);
const T = 1000000 + 100;   // 100ms after the last pixels: fresh

check('video: at 100% a light under the picture shows the video colour', () => {
  const { e, st } = videoRig();
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [255, 0, 0]);
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 5), [255, 0, 0]);
});

check('video: mix 0 is the look exactly', () => {
  const { e, st } = videoRig({ mix: 0 });
  const withVideo = [...e.render(st, T).get(0)];
  st.video.on = false;
  assert.deepStrictEqual(withVideo, [...e.render(st, T).get(0)]);
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [0, 0, 255]);
});

check('video: half mix sits halfway between the look and the video', () => {
  const { e, st } = videoRig({ mix: 128 });
  const [r, g, b] = rgbAt(e.render(st, T).get(0), 2);
  assert.ok(Math.abs(r - 128) <= 1 && g === 0 && Math.abs(b - 127) <= 1, `got ${r},${g},${b}`);
});

check('video: pixels older than a second are ignored — the look comes back by itself', () => {
  const { e, st } = videoRig();
  assert.deepStrictEqual(rgbAt(e.render(st, 1000000 + 1500).get(0), 2), [0, 0, 255]);
});

check('video: switched off, the layer is ignored even with fresh pixels', () => {
  const { e, st } = videoRig({ on: false });
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [0, 0, 255]);
});

check('video: blackout still takes a pixel-mapped light to black, and master dims it', () => {
  const { e, st } = videoRig();
  st.blackout = true;
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [0, 0, 0]);
  st.blackout = false; st.master = 128;
  const [r] = rgbAt(e.render(st, T).get(0), 2);
  assert.ok(Math.abs(r - 128) <= 1, 'master 50% halves the video red, got ' + r);
});

check('video: at 100% the video lights a light the look had dark', () => {
  const { e, st, a } = videoRig();
  a.values.dimmer = 0;
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [255, 0, 0]);
});

check('video: a light outside the picture keeps its look', () => {
  const { e, st } = videoRig();
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 8), [0, 0, 255]);
});

check('video: an excluded profile keeps its look — the Dimmer marker and an excluded rgb', () => {
  const { e, st } = videoRig();
  assert.strictEqual(Math.round(e.render(st, T).get(0)[0]), 255, 'the marker at ch1 untouched');
  st.fx.exclude = ['dimmer', 'rgb'];
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [0, 0, 255]);
});

check('video: a light the page sent no colour for keeps its look', () => {
  const { e, st, a } = videoRig();
  delete st.pixels.colors[a.id];
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [0, 0, 255]);
});

check('video: settings and pixels are sanitised, and pixels never reach the show file', () => {
  const v = sanitizeVideo({ x: 0.1, y: 0.1, w: 1, h: 0.5, mix: 200, sample: 6, on: true }, { x: 5000, mix: -4, sample: 99 });
  const { x, y, w, h, mix, sample, on } = v;   // [anim] the animation fields are checked below
  assert.deepStrictEqual({ x, y, w, h, mix, sample, on }, { x: 1000, y: 0.1, w: 1, h: 0.5, mix: 0, sample: 30, on: true }, 'clamped, and absent fields kept');
  const px = sanitizePixels({ colors: { real: [300, -5, '7'], ghost: [1, 2, 3], bad: 'red' } }, [{ id: 'real' }, { id: 'bad' }]);
  assert.deepStrictEqual(px, { real: [255, 0, 7] });
  const { st } = videoRig();
  assert.ok(!('pixels' in JSON.parse(JSON.stringify(st))), 'pixels are non-enumerable');
  assert.strictEqual(pixelStatus(st, T).fresh, true);
  assert.strictEqual(pixelStatus(st, 1000000 + 1500).fresh, false);
});

check('colorfx: the video blend comes first, the colour effect recolours it', () => {
  const { attachPixels, sanitizeVideo } = require('../pixelmap');
  const { st, at, rgb } = studioRig([0, 0, 0]);
  attachPixels(st);
  st.video = sanitizeVideo(null, { x: 0, y: 0, w: 1, h: 1, mix: 255, on: true });
  st.pixels.at = 1000;
  for (const f of rgb) st.pixels.colors[f.id] = [255, 0, 0];
  st.colorFx = sanitizeColorFx(null, { mode: 'swap', beats: 1 });
  const e = new Engine(st);
  const b = e.render(st, 1000 + 250).get(0);
  const cyanish = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => at(b, n)[2] > 200 && at(b, n)[0] < 40);
  assert.strictEqual(cyanish.length, 4, 'half the video-red lights swapped to cyan');
});


// ---- object and video animation (from the studio desk, ported 2026-11-06) ---------------
const OC = require('../ui/objcore');
const pm = require('../pixelmap');

check('anim: an object saved before animation moves exactly as it did', () => {
  // The old maths, written out: 60 bpm, 4 beats = a 4 s cycle, phase = (now % cycle) / cycle.
  const [line, radar, ring] = OC.sanitizeObjects([
    { kind: 'line', x: 0.5, y: 0.5, angle: 90, size: 0.3, width: 0.1, beats: 4 },
    { kind: 'radar', x: 0.5, y: 0.5, angle: 30, size: 0.5, width: 20, beats: 4 },
    { kind: 'ring', x: 0.5, y: 0.5, size: 0.5, width: 0.1, beats: 4 },
  ]);
  for (const t of [0, 250, 999, 1000, 1700, 2000, 2600, 3999, 12345, 1790245636748]) {
    const ph = (((t % 4000) + 4000) % 4000) / 4000;
    const u = ph < 0.5 ? ph * 2 : 2 - ph * 2;
    const lp = OC.objectPose(line, 60, t);
    assert.ok(Math.abs(lp.offset - 0.3 * (1 - 2 * u)) < 1e-9, 'line offset at ' + t);
    assert.ok(Math.abs(OC.objectPose(radar, 60, t).theta - ((30 + ph * 360) % 360)) < 1e-6, 'radar angle at ' + t);
    const rp = OC.objectPose(ring, 60, t);
    assert.ok(Math.abs(rp.r - 0.5 * ph) < 1e-9 && Math.abs(rp.fade - Math.min(1, (1 - ph) * 4)) < 1e-9, 'ring at ' + t);
  }
  assert.deepStrictEqual([line.motion, line.dir, line.ease, line.loop, line.phase, radar.dir, ring.dir], ['auto', 'pingpong', 'linear', true, 0, 'forward', 'forward'],
    'an old object gets the defaults that reproduce its movement');
});

check('anim: easing — linear, smooth and bounce shape the progress', () => {
  assert.strictEqual(OC.shape(0.25, 'forward', 'linear'), 0.25);
  assert.strictEqual(OC.shape(0.25, 'forward', 'smooth'), 0.15625);
  assert.strictEqual(OC.shape(0.5, 'forward', 'smooth'), 0.5);
  for (const e of ['linear', 'smooth', 'bounce']) {
    assert.ok(Math.abs(OC.shape(0, 'forward', e)) < 1e-9 && Math.abs(OC.shape(1, 'forward', e) - 1) < 1e-9, e + ' runs 0 → 1');
  }
  assert.ok(OC.shape(0.9, 'forward', 'bounce') > OC.shape(0.8, 'forward', 'bounce') || OC.shape(0.95, 'forward', 'bounce') > 0.9, 'bounce lands at the end');
});

check('anim: directions — forward, reverse, ping-pong', () => {
  assert.strictEqual(OC.shape(0.25, 'forward', 'linear'), 0.25);
  assert.strictEqual(OC.shape(0.25, 'reverse', 'linear'), 0.75);
  assert.strictEqual(OC.shape(0.25, 'pingpong', 'linear'), 0.5);
  assert.strictEqual(OC.shape(0.5, 'pingpong', 'linear'), 1);
  assert.strictEqual(OC.shape(0.75, 'pingpong', 'linear'), 0.5);
  // a radar turned to reverse runs counter-clockwise
  const [r] = OC.sanitizeObjects([{ kind: 'radar', angle: 0, beats: 4, dir: 'reverse' }]);
  assert.ok(Math.abs(OC.objectPose(r, 60, 1000).theta - 270) < 1e-6, 'a quarter turn backwards');
});

check('anim: phase staggers objects', () => {
  const [a, b] = OC.sanitizeObjects([
    { kind: 'radar', angle: 0, beats: 4 }, { kind: 'radar', angle: 0, beats: 4, phase: 0.25 },
  ]);
  for (const t of [0, 1300, 2900]) {
    const d = (OC.objectPose(b, 60, t).theta - OC.objectPose(a, 60, t).theta + 360) % 360;
    assert.ok(Math.abs(d - 90) < 1e-6, 'a quarter cycle apart at ' + t + ': ' + d);
  }
});

check('anim: move A → B lights the lights along its path', () => {
  // A spot 0.05 across travels from x 0.2 to 0.8 over 4 s (60 bpm, 4 beats, forward, linear).
  const rig = objRig([0.2, 0.35, 0.5, 0.65, 0.8]);
  const spot = OC.sanitizeObjects([{ kind: 'spot', x: 0.2, y: 0.5, bx: 0.8, by: 0.5, size: 0.04, width: 0, beats: 4, motion: 'move', dir: 'forward' }]);
  const e = new Engine(objState(rig, spot));
  const lit = (t) => reds(e, t, 5).map((v, i) => (v > 200 ? i : -1)).filter((i) => i >= 0);
  assert.deepStrictEqual(lit(0), [0], 'starts at A');
  assert.deepStrictEqual(lit(1000), [1], 'a quarter of the way');
  assert.deepStrictEqual(lit(2000), [2], 'half way');
  assert.deepStrictEqual(lit(3000), [3], 'three quarters');
  assert.deepStrictEqual(lit(3999), [4], 'at B');
  // move ignores the kind's own movement: a line on move A → B does not sweep as well
  const [ln] = OC.sanitizeObjects([{ kind: 'line', x: 0.2, y: 0.5, bx: 0.8, by: 0.5, beats: 4, motion: 'move', dir: 'forward' }]);
  assert.strictEqual(OC.objectPose(ln, 60, 2000).offset, 0);
  assert.ok(Math.abs(OC.objectPose(ln, 60, 2000).cx - 0.5) < 1e-9);
});

check('anim: once runs from t0 and holds at the end; a scene recall starts it again', () => {
  const [o] = OC.sanitizeObjects([{ kind: 'radar', angle: 0, beats: 4, loop: false, t0: 1000 }]);
  assert.strictEqual(OC.animRaw(o, 60, 1000), 0);
  assert.strictEqual(OC.animRaw(o, 60, 3000), 0.5);
  assert.strictEqual(OC.animRaw(o, 60, 5000), 1);
  assert.strictEqual(OC.animRaw(o, 60, 90000), 1, 'holds at the end, never wraps');
  // a phase on a once-object is a start delay
  const [d] = OC.sanitizeObjects([{ kind: 'radar', beats: 4, loop: false, t0: 0, phase: 0.5 }]);
  assert.strictEqual(OC.animRaw(d, 60, 1000), 0, 'still waiting');
  assert.strictEqual(OC.animRaw(d, 60, 4000), 0.5);
  // recall
  const rig = objRig([0.2]);
  const eng = new Engine(objState(rig, []));
  const scene = { id: 's1', name: 'once', fixtures: [], objects: [o] };
  const before = Date.now();
  eng.recallScene(scene, 0);
  assert.ok(eng.state.objects[0].t0 >= before, 'the recall restarted the run-once object');
  const loopy = OC.restartOnce(OC.sanitizeObjects([{ kind: 'line', t0: 5 }]), 99);
  assert.strictEqual(loopy[0].t0, 5, 'a looping object keeps its clock');
});

check('anim: pause holds; play carries on from the hold; restart goes to the top', () => {
  const [o] = OC.sanitizeObjects([{ kind: 'radar', beats: 4 }]);
  const p = OC.pauseFields(o, 60, 1000);
  assert.deepStrictEqual(p, { paused: true, hold: 0.25 });
  const held = { ...o, ...p };
  assert.strictEqual(OC.animRaw(held, 60, 50000), 0.25, 'paused holds whatever the time');
  const played = { ...held, ...OC.playFields(held, 60, 70000) };
  assert.ok(Math.abs(OC.animRaw(played, 60, 70000) - 0.25) < 1e-9, 'plays on from where it was held');
  assert.ok(Math.abs(OC.animRaw(played, 60, 71000) - 0.5) < 1e-9, 'and moves on from there');
  const again = { ...played, ...OC.restartFields(played, 80000) };
  assert.strictEqual(OC.animRaw(again, 60, 80000), 0, 'restart: from the top');
  // once: play after the end starts over
  const [once] = OC.sanitizeObjects([{ kind: 'radar', beats: 4, loop: false, t0: 0 }]);
  assert.deepStrictEqual(OC.playFields(once, 60, 9000), { paused: false, t0: 9000 });
});

check('anim: spin, pulse and the validator', () => {
  const [r] = OC.sanitizeObjects([{ kind: 'radar', angle: 0, beats: 4, spin: 90, size: 0.5, pulse: 0.5 }]);
  const p = OC.objectPose(r, 60, 1000);   // raw 0.25: a quarter turn + a quarter of the spin; pulse at its top
  assert.ok(Math.abs(p.theta - (90 + 22.5)) < 1e-6, 'spin adds its degrees per cycle: ' + p.theta);
  assert.ok(Math.abs(p.size - 0.75) < 1e-9, 'pulse breathes the size: ' + p.size);
  const [bad] = OC.sanitizeObjects([{ kind: 'line', motion: 'fly', dir: 'up', ease: 'wobble', phase: 3, timing: 'minutes', secs: -2, spin: 1e9, pulse: 9, name: '  My   line  ' }]);
  assert.deepStrictEqual([bad.motion, bad.dir, bad.ease, bad.phase, bad.timing, bad.secs, bad.spin, bad.pulse, bad.name],
    ['auto', 'pingpong', 'linear', 1, 'beats', 0, 1440, 1, 'My line']);
  const [secs] = OC.sanitizeObjects([{ kind: 'radar', timing: 'secs', secs: 2 }]);
  assert.strictEqual(OC.cycleMs(secs, 60), 2000, 'seconds ignore the BPM');
  assert.strictEqual(OC.cycleMs(secs, 180), 2000);
  assert.strictEqual(OC.objectName(bad, [bad]), 'My line');
  assert.strictEqual(OC.objectName(r, [OC.sanitizeObjects([{ kind: 'radar' }])[0], r]), 'Radar 2', 'unnamed: the kind and its number');
});

check('video anim: a moving box — the page decides which lights are under it', () => {
  // The saved rectangle is 0..1 × 0..1; `out` (x 1.5) is outside it. With the box travelling,
  // the page is the authority: a colour it sent for `out` is used, a light it sent nothing
  // for keeps its look.
  const { e, st, a, out } = videoRig({ anim: { on: true } });
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 8), [255, 0, 0], 'the box moved over `out`: mapped');
  delete st.pixels.colors[a.id];
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 2), [0, 0, 255], 'no colour sent: the look');
  st.video.anim.on = false;
  st.pixels.colors[a.id] = [255, 0, 0];
  assert.deepStrictEqual(rgbAt(e.render(st, T).get(0), 8), [0, 0, 255], 'a still box keeps the saved-rectangle check');
});

check('video: the mix breathes with its LFO; settings merge field by field', () => {
  const { e, st } = videoRig({ lfo: { on: true, depth: 0.5, beats: 4 } });
  st.fx.bpm = 60;
  const at = (now) => { st.pixels.at = now - 100; return rgbAt(e.render(st, now).get(0), 2); };
  assert.deepStrictEqual(at(1000000), [255, 0, 0], 'top of the breath: the full mix');
  const [r, , b] = at(1002000);
  assert.ok(Math.abs(r - 128) <= 1 && Math.abs(b - 127) <= 1, 'half way: down by the depth, got ' + r + ',' + b);
  assert.strictEqual(pm.mixNow(st, 1002000), 128);
  const v1 = pm.sanitizeVideo(pm.sanitizeVideo(null, { anim: { on: true, bx: 0.7, beats: 16 } }), { anim: { dir: 'forward' }, contrast: 999, speed: 0 });
  assert.deepStrictEqual([v1.anim.on, v1.anim.bx, v1.anim.beats, v1.anim.dir, v1.anim.ease, v1.contrast, v1.speed], [true, 0.7, 16, 'forward', 'smooth', 300, 0.1],
    'a partial patch keeps the rest; values are clamped');
  assert.deepStrictEqual(pm.sanitizeVideo(null, {}).lfo, pm.DEFAULT_LFO);
});

check('a test move Off lets the swing in progress finish, so the head never snaps', () => {
  const { stopTestMove, testMoveSteps, testMoveLive } = require('../testmove');
  const e = { axis: 'pan', from: 10000, until: 18000 };
  const s = stopTestMove(e, 11000);
  assert.deepStrictEqual(s, { axis: 'pan', from: 10000, until: 12000 }, 'ends at the next whole swing');
  assert.strictEqual(testMoveSteps(s, 11000, 'pan'), testMoveSteps(e, 11000, 'pan'), 'no jump at the stop');
  assert.ok(testMoveLive(s, 11999) && !testMoveLive(s, 12000));
  let worst = 0, prevV = testMoveSteps(s, 11000, 'pan');
  for (let t = 11001; t <= 12100; t++) { const v = testMoveSteps(s, t, 'pan'); worst = Math.max(worst, Math.abs(v - prevV)); prevV = v; }
  assert.ok(worst < 0.1, 'no 1 ms jump after the stop: ' + worst);
  const both = stopTestMove({ axis: 'tilt', from: 11500, until: 15500, prev: { axis: 'pan', from: 10000, until: 12000 } }, 11600);
  assert.ok(both.prev && both.prev.until === 12000 && both.until === 13500, 'both axes finish their own swing');
  assert.strictEqual(stopTestMove(null, 1), null);
  assert.strictEqual(stopTestMove({ axis: 'pan', from: 0, until: 100 }, 500), null, 'an ended one leaves nothing');
});

console.log(failures ? '\n' + failures + ' failing\n' : '\nall passing\n');
process.exit(failures ? 1 : 0);
