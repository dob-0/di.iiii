'use strict';
// Does the interface actually reach the things it thinks it does?
//
// Every user-visible bug this project has shipped was the same shape: the code was right
// and the person could not tell. A rename field lost in a refactor, a control rendered but
// wired to nothing. `$('#gone')` returns null, the next property access throws inside a
// render function, and one dead id takes out a whole page with no error anybody sees.
//
// node --check cannot see this and neither can the HTTP suite: both files parse perfectly.
// This is cheap, needs no browser, and would have caught the rename bug.
//
// Run with: node test-wiring.js   (or npm test, which runs it alongside the others)

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const js = fs.readFileSync(path.join(ROOT, '../ui/app.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, '../ui/index.html'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, '../desk.js'), 'utf8');

let failures = 0;
function check(name, fn) {
  try { fn(); console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
// Ids the app builds into markup itself. Template literals are included with their
// `${...}` holes turned into a wildcard, because the fader page addresses channel strips
// as `#mf` + a number — a literal-only comparison would report every one of them dead.
const builtPatterns = [...js.matchAll(/id="([^"]*)"/g)].map((m) => m[1]).map((raw) =>
  new RegExp('^' + raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\$\\\{[^}]*\\\}/g, '.*') + '$'));
const isBuilt = (id) => builtPatterns.some((re) => re.test(id));

check('every id app.js reaches for exists in the markup', () => {
  const dead = [];
  js.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\$\(\s*'#([A-Za-z0-9_-]+)'/g)) {
      const id = m[1];
      // `$('#mf' + ch)` is a prefix, not an id — it is built, so it matches a pattern.
      if (!htmlIds.has(id) && !isBuilt(id)) dead.push(`#${id} (app.js:${i + 1})`);
    }
  });
  if (dead.length) throw new Error('dead references:\n       ' + dead.join('\n       '));
});

check('every control in the markup is read by the interface', () => {
  // A control that renders and does nothing is worse than a missing one: it looks broken
  // rather than absent. Ids used only as CSS or scroll targets are the exception.
  // phoneBox is the labelled wrapper around #phoneList/#phoneQr, which are both read.
  const DECORATIVE = new Set(['statusStrip', 'phoneBox']);
  // The stage modules from the studio desk read their own controls (objects.js: #objPill; the Stage
  // page's strip, inspector and effects: stagepage.js and colorfxui.js's #spCfx; aimpanel.js: the Setup Aim panel).
  const pageJs = js + ['objects.js', 'markers.js', 'video.js', 'stagepage.js', 'colorfxui.js', 'showfile.js', 'aimpanel.js', 'camera.js'].map((f) => fs.readFileSync(path.join(ROOT, '../ui', f), 'utf8')).join('\n');
  const orphans = [...htmlIds].filter((id) =>
    !DECORATIVE.has(id) && !pageJs.includes(`'#${id}'`) && !pageJs.includes(`"#${id}"`)
    && !pageJs.includes(`'${id}'`) && !pageJs.includes(`getElementById('${id}')`));
  if (orphans.length) throw new Error('rendered but never read: ' + orphans.join(', '));
});

check('every class a button in the markup carries is known to the code or the styles', () => {
  // The id checks above cannot see class-driven controls: a one-item tab bar shipped for
  // days as pure decoration — a <button> whose class no JavaScript ever queried — and
  // looked exactly like a working control. A button whose every class is unknown to both
  // app.js and the stylesheet is either dead or about to be.
  // showfile.css: the Show file panel's own sheet (its buttons are wired by showfile.js).
  const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8') + fs.readFileSync(path.join(ROOT, '../ui/showfile.css'), 'utf8');
  const dead = [];
  for (const m of html.matchAll(/<button[^>]*class="([^"]+)"[^>]*>/g)) {
    const classes = m[1].split(/\s+/);
    const known = classes.some((c) => js.includes(c) || css.includes('.' + c));
    if (!known) dead.push(m[1]);
  }
  if (dead.length) throw new Error('buttons nothing references: ' + dead.join('; '));
});

check('every /api call the interface makes has a route on the server', () => {
  // pixelmap.js serves the video layer's routes beside desk.js (undo posts /api/video back).
  const routes = new Set([...(server + fs.readFileSync(path.join(ROOT, '../pixelmap.js'), 'utf8')).matchAll(/'(?:GET|POST) (\/api\/[^']+)'/g)].map((m) => m[1]));
  // midiSend() is the MIDI page's own coalescing queue — it reaches the same routes as
  // post()/fetch() and has to be checked the same way, or a renamed route goes dead only
  // for the hardware controller, which is the surface nobody is watching while it breaks.
  const called = new Set([...js.matchAll(/(?:post|fetch|midiSend)\(\s*'\/?(api\/[^'?]+)'/g)].map((m) => '/' + m[1]));
  const missing = [...called].filter((r) => !routes.has(r));
  if (missing.length) throw new Error('no such route: ' + missing.join(', '));
});

check('every state field the interface renders is one the server sends', () => {
  // Catches the other half of a refactor: the server stops publishing something and the
  // page quietly renders `undefined` into a status line nobody reads closely.
  const publishes = server.slice(server.indexOf('function publicState'));
  for (const field of ['driver', 'serial', 'serialPorts', 'fxModes', 'roleKinds', 'packetsSent']) {
    if (!publishes.includes(field)) throw new Error(`publicState no longer sends "${field}"`);
  }
});

// Regression guard (docs/ai/known-fixes.md, "lights ignore a small rig's DMX"): every frame
// the desk sends is a full 512-slot universe. Trimming to the highest used channel sent a
// 25-channel studio rig 26-slot frames, and its lights ignored them while the UI looked right.
check('every DMX frame leaves full length — 512 slots, never trimmed to the patch', () => {
  if (!/const FULL_FRAME = 512;/.test(server)) throw new Error('desk.js no longer defines FULL_FRAME = 512');
  const trims = [...server.matchAll(/\|\|\s*24\b|Buffer\.alloc\(\s*24\s*\)|Math\.max\(\s*24\s*,/g)].map((m) => m[0]);
  if (trims.length) throw new Error('short-frame fallbacks are back in desk.js: ' + trims.join(', '));
  const fp = server.slice(server.indexOf('function footprints()'), server.indexOf('function pushFrame()'));
  if (!/out\.set\(u, FULL_FRAME\)/.test(fp)) throw new Error('footprints() no longer sets every universe to FULL_FRAME');
});

// Regression guard (docs/ai/known-fixes.md, "the desk's title squeezed to 32px at 1440"):
// the title keeps room to name the show, clips from its end rather than both sides, and the
// bar's Blackout does not take a full line on a screen wider than a phone.
check('the top bar keeps the show title readable and Blackout in the row', () => {
  const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8');
  const title = [...css.matchAll(/\.title\s*\{([^}]*)\}/g)].map((m) => m[1]).join(';');
  if (!/min-width:\s*min\(20em,\s*100%\)/.test(title)) throw new Error('.title lost its minimum width — it shrinks to nothing when the bar is full');
  if (!/justify-content:\s*safe center/.test(title)) throw new Error('.title centres without `safe` — an overflowing title spills out of both sides');
  if (!/@media \(min-width: 701px\) \{ \.topbo \{ width: auto; \} \}/.test(css)) throw new Error('the bar Blackout takes .blackout\'s full width on wide screens again');
});

// Regression guard: under a finger the desk's ways out are a finger tall (they were 25px).
check('the desk top links are 44px under a coarse pointer', () => {
  const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8');
  const coarse = css.slice(css.indexOf('@media (pointer: coarse)'));
  if (!/\.homelink \{ min-height: 44px;/.test(coarse)) throw new Error('.homelink lost its 44px touch height in the (pointer: coarse) block');
});

// Regression guard (2026-09-28): the desk had a tested Fan route and no way to reach it.
// The page offers exactly the server's styles and sends the selection in its ORDER.
check('the desk reaches Fan, with the server\'s own styles, in selection order', () => {
  const { STYLES } = require('../fan.js');
  const m = js.match(/const FAN_STYLES = \[([^\]]*)\]/);
  if (!m) throw new Error('app.js has no FAN_STYLES list');
  const ui = m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')).filter(Boolean);
  if (JSON.stringify(ui) !== JSON.stringify(STYLES)) throw new Error(`fan styles differ: ui ${ui.join(',')} vs server ${STYLES.join(',')}`);
  if (!/post\('api\/fan'/.test(js)) throw new Error('app.js never posts api/fan');
  if (!/fixtures:\s*\[\.\.\.sel\]/.test(js)) throw new Error('the fan does not send the selection in its order ([...sel])');
});

// Regression guard (2026-10-01, MOXIR): the Touch page showed only desk scenes, so a show of
// looks and cues (0 scenes) offered a tablet "Save some scenes" and nothing to tap. The page
// now fires looks and drives the cue list; every hook it needs is in the markup, wired, and
// the empty-state hint is gated on there being nothing else to play.
check('the Touch page fires looks and drives the cue list (hooks, routes, empty-state gate)', () => {
  const touch = html.slice(html.indexOf('data-page="touch"'), html.indexOf('id="liveStrip"'));
  for (const id of ['touchLooks', 'tLooks', 'tCueBar', 'tCueNow', 'tCueNext', 'tCueGo', 'tCueBack', 'tCueStop', 'tCueLoop']) {
    if (!touch.includes(`id="${id}"`)) throw new Error(`#${id} is not on the Touch page`);
    if (!js.includes(`'#${id}'`)) throw new Error(`app.js never reaches #${id}`);
  }
  for (const route of ['api/looks/fire', 'api/cues/go', 'api/cues/back', 'api/cues/stop', 'api/cues/loop']) {
    if (!js.includes(`'${route}'`)) throw new Error(`app.js never posts ${route}`);
    if (!server.includes(`'POST /${route}'`)) throw new Error(`desk.js has no POST /${route}`);
  }
  if (!/function buildTouchLooks\(/.test(js) || !/buildTouchLooks\(\);\s*paintTouchCues\(\);/.test(js)) {
    throw new Error('buildTouch no longer builds the looks and paints the cue bar');
  }
  if (!/hasLooks \|\| hasCues \? '' : '<p class="muted">Save some scenes/.test(js)) {
    throw new Error('the "save some scenes" hint is shown even when the desk has looks or cues');
  }
  // CUES is read by buildTouch, which showPage() can run before the poller at the foot of
  // the file: its declaration has to come first or the Touch page throws on a fresh load.
  const decl = js.indexOf('\nlet CUES = null;');
  if (decl < 0 || decl > js.indexOf('\nshowPage(location.hash.slice(1));')) throw new Error('`let CUES` is declared after the first showPage() call');
});

// Regression guard (2026-10-01, MOXIR UI audit, P0): framed as the visualiser's desk half,
// the desk kept its ways out (di.iiii, ← project, Studio / Nodes / Projection). On a phone
// the pane is ~240 px and those rows took all of it: not one look tile was on screen.
check("a framed desk (the visualiser's half) hides its ways out, from the first paint", () => {
  const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8');
  const head = js.slice(0, 4000);
  if (!/window\.self !== window\.top/.test(head) || !/classList\.add\('is-framed'\)/.test(head)) {
    throw new Error("app.js does not mark <html> 'is-framed' near its top (before the first render)");
  }
  const rule = css.match(/\.is-framed[^{]*\{[^}]*\}/g) || [];
  const hides = rule.join('\n');
  if (!/id="fullDesk"[^>]*target="_blank"/.test(html)) throw new Error('no "Full desk ↗" door for the framed desk');
  if (!/\.is-framed \.topbar > nav\.pages/.test(css)) throw new Error('the framed desk keeps its page tabs (they eat the pane)');
  for (const sel of ['.homelink', '#fromTools', '#bpm', '#tapBtn', '#snap', '#saveNow', '#goBtn', '#liveStrip']) {
    if (!hides.includes(sel) || !/display:\s*none/.test(hides)) throw new Error(`style.css does not hide ${sel} under .is-framed`);
  }
});

// Regression guard (2026-10-01, MOXIR UI audit, P0): a rig look whose fixtures are not on
// the desk, or are all held dark, fired into a black room with no word — and two looks of
// one name ("White cathedral", the set's hung-rig look and the ground one) sat side by side.
check('Touch look tiles say when a look lights nothing here, and keep the hung-rig looks apart', () => {
  const build = js.slice(js.indexOf('function buildTouchLooks'), js.indexOf("$('#touchLooks').addEventListener"));
  if (!/function lookHealth\(/.test(js)) throw new Error('no lookHealth() in app.js');
  if (!/lookHealth\(/.test(build)) throw new Error('buildTouchLooks does not ask lookHealth');
  if (!/class="tbtn lookbtn\$\{[^}]*dead/.test(build)) throw new Error('a dead look tile is not marked .dead');
  if (!/hung rig/.test(build) || !/bankhead/.test(build)) throw new Error('the hung-rig looks have no group header of their own');
  if (!/lookHealth\(l\)\.dead/.test(build.slice(build.indexOf('const sig')))) throw new Error('the tile signature ignores health — a patch change would not repaint the tiles');
});

// Regression guard (2026-10-01, MOXIR UI audit): the top-bar Go steps the desk's SCENES and
// silently did nothing on a show with none (looks + cues). It is hidden then, and says what it does.
check('the top-bar Go says "Next scene" and is hidden when the show has no scenes', () => {
  if (!/<button id="goBtn"[^>]*title="Step to the next desk scene"[^>]*>Next scene<\/button>/.test(html)) {
    throw new Error('#goBtn is not labelled "Next scene" with the title "Step to the next desk scene"');
  }
  const render = js.slice(js.indexOf('function renderAll('));
  if (!/\$\('#goBtn'\)\.hidden = !S\.scenes\.length/.test(render.slice(0, render.indexOf('\nfunction ', 10)))) {
    throw new Error('renderAll does not hide #goBtn when S.scenes is empty');
  }
});

// Regression guard (2026-10-01, MOXIR UI audit): "loop" wore the same filled accent as GO, so a
// state read as an action. It is a toggle: aria-pressed, outline + accent text, never the fill.
check('the Touch loop button is a toggle (aria-pressed, .toggle.on outline), not a GO-style fill', () => {
  const tag = (html.match(/<button[^>]*id="tCueLoop"[^>]*>/) || [''])[0];
  if (!tag) throw new Error('no #tCueLoop');
  if (/class="[^"]*\b(go|accent)\b/.test(tag)) throw new Error('#tCueLoop carries the go/accent fill class');
  if (!/class="[^"]*\btoggle\b/.test(tag)) throw new Error('#tCueLoop is not a .toggle');
  const paint = js.slice(js.indexOf('function paintTouchCues'), js.indexOf('async function touchCue'));
  if (!/\$\('#tCueLoop'\)\.setAttribute\('aria-pressed'/.test(paint)) throw new Error('paintTouchCues does not set aria-pressed on #tCueLoop');
  if (/\$\('#tCueLoop'\)\.classList\.toggle\('accent'/.test(paint)) throw new Error('paintTouchCues still fills #tCueLoop with accent');
  if (!/\$\('#tCueLoop'\)\.classList\.toggle\('on'/.test(paint)) throw new Error('paintTouchCues does not toggle .on');
  const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8');
  const rule = (css.match(/\.toggle\.on\s*\{([^}]*)\}/) || [])[1];
  if (!rule) throw new Error('style.css has no .toggle.on rule');
  if (/background:\s*var\(--accent\)/.test(rule)) throw new Error('.toggle.on is filled with the accent');
  if (!/border-color:\s*var\(--accent\)/.test(rule) || !/[^-]color:\s*var\(--accent\)/.test(rule)) throw new Error('.toggle.on is not an accent outline with accent text');
});

// Regression guard (2026-10-01, MOXIR UI audit): a looks+cues show with no desk scenes showed
// empty Scenes and Chase panes with three cyan buttons. Both hide, with one muted line.
check('a show with no desk scenes hides the Scenes and Chase panes and says where its looks are', () => {
  for (const id of ['ctlScenes', 'ctlChase', 'ctlNoScenes']) {
    if (!html.includes(`id="${id}"`)) throw new Error(`#${id} is not in the Control page`);
    if (!js.includes(`'#${id}'`)) throw new Error(`app.js never reaches #${id}`);
  }
  if (!html.includes('No desk scenes in this show — looks and the cue list are on Touch.')) throw new Error('the muted line is missing or reworded');
  const fn = js.slice(js.indexOf('function paintControlScenes'));
  const body = fn.slice(0, fn.search(/\r?\n\}/));
  if (!/S\.scenes\.length/.test(body) || !/\$\('#ctlScenes'\)\.hidden/.test(body) || !/\$\('#ctlChase'\)\.hidden/.test(body)) {
    throw new Error('paintControlScenes does not hide both panes on an empty scene list');
  }
  if (!/paintControlScenes\(\)/.test(js.slice(js.indexOf('function paintCues')))) throw new Error('a cue list arriving does not repaint the Control panes');
});

// Scene containers (ported from the studio desk): the tab rows and the right-click chase item are in
// the page, the routes they post to are on the desk, and the page asks the desk for its colours.
check('scene containers: tab rows, tile grid and chase item are in the page and their routes are on the desk', () => {
  for (const id of ['bankTabs', 'bankList', 'tBankTabs', 'miChase']) {
    if (!html.includes(`id="${id}"`)) throw new Error(`#${id} is not in the page`);
    if (!js.includes(`'#${id}'`)) throw new Error(`app.js never reaches #${id}`);
  }
  for (const r of ['api/banks', 'api/chase', 'api/scenes/save', 'api/scenes/update', 'api/scenes/remove']) {
    if (!js.includes(`'${r}'`)) throw new Error(`app.js never posts to ${r}`);
    if (!server.includes(`'POST /${r}'`)) throw new Error(`the desk has no POST /${r}`);
  }
  if (!/bankColors:\s*BANK_COLORS/.test(server)) throw new Error('publicState does not publish bankColors');
  if (/^let touchBank/m.test(js) === false || /^let bankView/m.test(js) === false) throw new Error('bankView / touchBank are not declared with the page state');
  if (!/askedAt < banksPostedAt\) next\.banks = S\.banks/.test(js)) throw new Error('pullState does not drop a poll older than the last container save');
  if (/sceneGroupOf|buildSceneDetail/.test(js)) throw new Error('the flat list helpers are back');
});

// Colour palettes and favourites (ported from the studio desk): the Color tab builds them and posts
// to a route the desk has; the built-in sixteen are the page's own and never saved.
check('colour palettes: the Color tab posts to api/colors, the desk has the route, and the built-ins stay out of the show', () => {
  if (!js.includes(`'api/colors'`)) throw new Error('app.js never posts to api/colors');
  if (!server.includes(`'POST /api/colors'`)) throw new Error('the desk has no POST /api/colors');
  if ((js.match(/^ {2}\['[^']+', \['#/gm) || []).length !== 16) throw new Error('PALETTES is not the sixteen built-in palettes');
  if (!/s\.colors = sanitizeColors\(disk\.colors\)/.test(server)) throw new Error('colours are not sanitised on load');
  for (const fn of ['paletteBlock', 'paletteMenuHtml', 'wirePalette']) if (!js.includes(`function ${fn}`)) throw new Error(`${fn} is missing`);
  if (!/lastColor = hexColor/.test(js)) throw new Error('applyColor does not remember the last colour for "+"');
  if (/\bHUES\b/.test(js)) throw new Error('the quick-hue strip is back beside the palette');
  // Auto white moved out of the picker column into the attribute header (the Color tab is
  // budgeted to fit without scrolling); it must still exist, and app.js must still wire it.
  if (!/id="autoWhite"/.test(html)) throw new Error('Auto white left the desk');
  if (!js.includes(`$('#autoWhite')`)) throw new Error('Auto white is not wired');
});

// Regression guard (2026-10-01, MOXIR UI audit): the Touch cue bar said "Nothing fired" while a
// look fired by hand was on. Its headline now reads the desk's one NOW (state.now).
check('the Touch cue bar headline reads state.now, never "Nothing fired"', () => {
  const paint = js.slice(js.indexOf('function paintTouchCues'), js.indexOf('async function touchCue'));
  if (/Nothing fired/.test(paint)) throw new Error('paintTouchCues still says "Nothing fired"');
  if (!/S\.now/.test(js.slice(js.indexOf('function touchHeadline'), js.indexOf('function paintTouchCues')))) throw new Error('touchHeadline does not read S.now');
  if (!/touchHeadline\(\)/.test(paint)) throw new Error('paintTouchCues does not use touchHeadline');
  if (!/now:\s*nowOnDesk\(\)/.test(server)) throw new Error('publicState no longer sends now');
});

// Regression guard (2026-10-01, MOXIR UI audit, P1 #5/#13 on the Control page): its cue
// strip said "nothing fired" beside a look lit by hand, its loop was styled as GO, and the
// empty scene-detail pane stayed when the Scenes list gave way.
check('the Control page reads the one NOW, its loop is a toggle, the empty scene pane gives way', () => {
  const paint = js.slice(js.indexOf('function paintCues()'), js.indexOf('async function pullCues'));
  if (!/touchHeadline\(\)/.test(paint)) throw new Error('paintCues does not use the one NOW (touchHeadline)');
  if (/classList\.toggle\('accent'/.test(paint)) throw new Error('#cueLoop still takes the accent (GO) fill');
  if (!/class="[^"]*toggle[^"]*" id="cueLoop"|id="cueLoop"[^>]*class="[^"]*toggle/.test(html)) throw new Error('#cueLoop is not a .toggle');
  // …and no top-row pane is hidden: the row is a fixed grid with its splitters as items, so
  // hiding one shifts the rest into the wrong columns (Layers and Master drew blank).
  const ctl = js.slice(js.indexOf('function paintControlScenes'), js.indexOf('function paintCues()'));
  if (/#ctlSceneArea'\)\.hidden/.test(ctl)) throw new Error('the scene detail pane is hidden — that breaks the top-row grid');
});

// Regression guard (2026-10-02, MOXIR UI audit #12): the desk showed 300 BPM on first load.
// That 300 was not a UI default: the markup and every fallback say 120 (fx.js DEFAULT_FX is
// 120 too) - it is a stored value the server sends back, put there by two taps 200 ms apart
// before the tap guard existed. The UI must never invent a tempo at the ends of the range.
check('the UI never defaults the tempo to an edge of the 20-300 range', () => {
  for (const id of ['bpm', 'tBpm']) {
    const m = html.match(new RegExp('id="' + id + '"[^>]*value="(\\d+)"')) || html.match(new RegExp('<b id="' + id + '">(\\d+)<'));
    if (!m) throw new Error('#' + id + ' has no initial value in the markup');
    if (+m[1] <= 20 || +m[1] >= 300) throw new Error('#' + id + ' starts at ' + m[1] + ', an edge of the range');
  }
  for (const m of js.matchAll(/bpm[^;\n]*\|\|\s*(\d+)/g)) {
    if (+m[1] <= 20 || +m[1] >= 300) throw new Error('a bpm fallback of ' + m[1] + ': ' + m[0]);
  }
  if (!/bpm >= 300 \|\| bpm <= 20/.test(js)) throw new Error('the tap guard that refuses a result at the ends of the range is gone');
});

// Regression guard (2026-10-02, MOXIR UI audit #3/#9/#11): the output badge was a small red
// outline touching the bar's edge, and phone hit areas were under 44px.
const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8');
check('the output badge is a filled chip with an off state, and has room', () => {
  if (!/\.wirepill \{[^}]*background: var\(--accent\)/.test(css)) throw new Error('.wirepill is not a filled chip');
  if (!/\.wirepill\.off \{[^}]*background:/.test(css)) throw new Error('.wirepill.off has no fill');
  if (!/wp\.classList\.toggle\('off', !S\.output\.enabled\)/.test(js)) throw new Error('app.js does not mark the badge .off');
  if (!/\.is-framed \.pills \{[^}]*margin-right/.test(css)) throw new Error('the framed header gives the badge no room before Blackout');
});
check('phone: Tap, the output badge and checkboxes are 44px targets on a coarse pointer', () => {
  const coarse = css.slice(css.indexOf('@media (pointer: coarse)'));
  const block = coarse.slice(0, coarse.indexOf('\n}'));
  if (!/\.tap \{[^}]*min-height: 44px/.test(block)) throw new Error('.tap has no 44px floor');
  if (!/\.wirepill[^{]*\{[^}]*min-height: 44px/.test(block)) throw new Error('.wirepill has no 44px floor');
  if (!/label:has\(> input\[type=checkbox\]\)[^{]*\{[^}]*min-height: 44px/.test(block)) throw new Error('checkbox labels have no 44px floor');
});

// Regression guard (2026-10-02, MOXIR UI audit #4/#13): the live strip was squeezed to 141px
// at 1440x900 (a hidden scene filter shifted the 3-row grid), clipping TAP / FX off / BPM; and
// the cue bar did not stay pinned when the body, not the pane, was the scroller.
check('Touch: the live strip is never squeezed and the cue bar pins in both layouts', () => {
  // A grid is allowed only when every child sits in a named cell (a hidden child then shifts nothing) and the strip's row is auto
  // (owner N6942, 2026-11-26: the wide mouse layout puts the stage beside the looks).
  const grid = css.match(/\.touchwrap \{[^}]*display: grid[^}]*\}/);
  if (grid) {
    if (!/grid-template-rows: minmax\(0, 1fr\) auto/.test(grid[0])) throw new Error('.touchwrap grid: the strip row is not auto (it can be squeezed)');
    for (const kid of ['.touchhead', '.touchwrap > .touchbody', '.touchwrap > .livestrip']) {
      if (!new RegExp(kid.replace(/[.>]/g, (c) => (c === '.' ? '\\.' : '>')) + ' \\{[^}]*grid-row: \\d').test(css)) throw new Error(kid + ' has no fixed grid row (a hidden child would shift the rows)');
    }
  }
  if (!/\.livestrip \{\s*flex: none/.test(css)) throw new Error('.livestrip can shrink');
  if (!/\.tcuebar \{\s*position: sticky/.test(css)) throw new Error('the cue bar is not sticky');
  if (!/@media \(max-width: 1100px\) \{ \.tcuebar \{ top: var\(--topbar-h/.test(css)) throw new Error('on the body-scroll layout the cue bar does not pin under the top bar');
  if (!/--topbar-h/.test(js)) throw new Error('app.js never sets --topbar-h');
});

// Regression guard (2026-10-02, MOXIR UI audit #14): Blackout said "Blackout" in both states.
check('every Blackout button says so when it is ON, through one painter', () => {
  if (!/function paintBlackout\(/.test(js)) throw new Error('no paintBlackout');
  if (!/Blackout ON · tap to release/.test(js)) throw new Error('the ON label is gone');
  for (const id of ['blackout', 'tBlackout', 'fBlackout', 'topBlackout']) {
    if (!new RegExp("'#" + id + "'").test(js)) throw new Error('#' + id + ' is not painted');
    if (!new RegExp('id="' + id + '"').test(html)) throw new Error('#' + id + ' is not in the markup');
  }
  if (/\$\('#(t|f|top)?[Bb]lackout'\)\.classList\.toggle\('on'/.test(js)) throw new Error('a Blackout button is toggled without its label');
  const toggle = js.slice(js.indexOf('const toggleBlackout'), js.indexOf("$('#blackout').addEventListener"));
  if (/classList\.toggle\('on'/.test(toggle)) throw new Error('toggleBlackout paints the fill without the label');
});

// Follow times and colour effects (from the studio desk): their own scripts, their routes.
check('cueui.js + colorfxui.js: every api call has a route, and the page loads them', () => {
  const ui = ['cueui.js', 'colorfxui.js'].map((f) => fs.readFileSync(path.join(ROOT, '../ui', f), 'utf8')).join('\n');
  const routes = new Set([...server.matchAll(/'(?:GET|POST) (\/api\/[^']+)'/g)].map((m) => m[1]));
  const called = new Set([...ui.matchAll(/(?:post|fetch)\(\s*'(api\/[^'?]+)'/g)].map((m) => '/' + m[1]));
  if (called.size < 3) throw new Error('the follow/colour scripts make fewer api calls than expected — the pattern is stale');
  const missing = [...called].filter((r) => !routes.has(r));
  if (missing.length) throw new Error('no such route: ' + missing.join(', '));
  for (const f of ['cueui.js', 'colorfxui.js']) if (!html.includes(`src="${f}"`)) throw new Error('index.html does not load ' + f);
  if (!html.includes('href="cuefx.css"')) throw new Error('index.html does not load cuefx.css');
  if (/'\/api\//.test(ui)) throw new Error('an absolute /api/ URL — the desk is mounted under /light');
});

// Stage objects, stage labels and the video layer (from the studio desk, 2026-11-06): their
// own scripts, loaded after app.js in order, every api call routed, every address relative.
check('objects.js + markers.js + video.js: loaded in order, every api call has a route, NDI named with its mark', () => {
  const files = ['objcore.js', 'objects.js', 'markers.js', 'video.js'];
  const ui = files.slice(1).map((f) => fs.readFileSync(path.join(ROOT, '../ui', f), 'utf8')).join('\n');
  const routes = new Set([...server.matchAll(/'(?:GET|POST) (\/api\/[^']+)'/g)].map((m) => m[1]));
  // video.js and objects.js name their routes as constants or literals; pixelmap.js defines two.
  for (const r of ['/api/video', '/api/pixels']) routes.add(r);
  const called = new Set([...ui.matchAll(/['"`](api\/[A-Za-z/_-]+)['"`]/g)].map((m) => '/' + m[1]));
  for (const r of ['/api/objects', '/api/markers', '/api/video', '/api/pixels']) {
    if (!called.has(r)) throw new Error('the page never calls ' + r + ' — the pattern is stale');
  }
  const missing = [...called].filter((r) => !routes.has(r));
  if (missing.length) throw new Error('no such route: ' + missing.join(', '));
  const pixelmap = fs.readFileSync(path.join(ROOT, '../pixelmap.js'), 'utf8');
  for (const r of ["'POST /api/video'", "'POST /api/pixels'"]) if (!pixelmap.includes(r)) throw new Error('pixelmap.js has no ' + r);
  if (!server.includes('...videoRoutes({ getState: () => state')) throw new Error('desk.js does not mount the video routes on the current state');
  let at = html.indexOf('src="app.js"');
  for (const f of files) {
    const i = html.indexOf(`src="${f}"`);
    if (i < 0) throw new Error('index.html does not load ' + f);
    if (i < at) throw new Error(f + ' is loaded before the script it needs');
    at = i;
  }
  if (html.indexOf('src="objects.js"') > html.indexOf('src="cueui.js"')) throw new Error('cueui.js needs deskNow from objects.js: load objects.js first');
  for (const css of ['objects.css', 'markers.css', 'video.css']) if (!html.includes(`href="${css}"`)) throw new Error('index.html does not load ' + css);
  if (/['"`]\/api\//.test(ui)) throw new Error('an absolute /api/ URL — the desk is mounted under /light');
  if ((html.match(/class="tool objBtn"/g) || []).length !== 12) throw new Error('the Line/Radar/Ring/Spot tools are not on all three stages (Setup, Control, Stage page)');
  // The NDI lane is the desk's sibling (…/light → …/ndi), and the product names NDI with its mark.
  const video = fs.readFileSync(path.join(ROOT, '../ui/video.js'), 'utf8');
  if (!/ndiBase\(\)\}api\/sources/.test(video) || !/'in\.mjpg\?name='/.test(video)) throw new Error('video.js no longer reads di.iiii\'s own NDI receiver');
  if (!video.includes('NDI® is a registered trademark of Vizrt NDI AB') || !video.includes('https://ndi.video')) throw new Error('where NDI is picked, its trademark line and ndi.video must show (docs/architecture/NDI.md)');
  for (const g of ['viewOf', 'snapv', 'objectsPostedAt', 'markersPostedAt']) {
    if (!new RegExp(`\\n(const|let) ${g}\\b`).test(js)) throw new Error('app.js no longer declares ' + g + ', which the stage modules read');
  }
  if (!js.includes('window.VideoMap.place()')) throw new Error('placeStages no longer places the video under the lights');
});

// The Stage page (from the studio desk, 2026-11-22): stagepage.js runs after app.js, objects.js and
// colorfxui.js, every id it reaches is in the markup, and it keeps its own pan/zoom (views.stage).
check('the Stage page: every id stagepage.js reaches exists, it loads after app.js, and it has its own view', () => {
  const sp = fs.readFileSync(path.join(ROOT, '../ui/stagepage.js'), 'utf8');
  const cfx = fs.readFileSync(path.join(ROOT, '../ui/colorfxui.js'), 'utf8');
  const missing = [];
  for (const m of sp.matchAll(/\$\(\s*'#([A-Za-z0-9_-]+)'/g)) if (!htmlIds.has(m[1])) missing.push('#' + m[1]);
  for (const m of sp.matchAll(/querySelector\('(\.[A-Za-z]+)'\)|\$\('(\.[A-Za-z]+)'\)/g)) {
    const c = (m[1] || m[2]).slice(1);
    if (!new RegExp('class="[^"]*\\b' + c + '\\b').test(html)) missing.push('.' + c);
  }
  if (!/\$\('#spCfx'\)/.test(cfx) || !htmlIds.has('spCfx')) missing.push('#spCfx (colorfxui.js)');
  if (missing.length) throw new Error('Stage-page ids missing from the markup: ' + [...new Set(missing)].join(', '));
  if (!/<main class="page stagepage" data-page="stage">/.test(html)) throw new Error('the Stage page is not in the markup');
  if (!/class="page-tab" data-page="stage"/.test(html)) throw new Error('there is no Stage tab');
  const at = html.indexOf('src="app.js"'), b = html.indexOf('src="objects.js"'), c = html.indexOf('src="colorfxui.js"'), i = html.indexOf('src="stagepage.js"');
  if (i < 0 || i < at || i < b || i < c) throw new Error('index.html must load stagepage.js after app.js, objects.js and colorfxui.js');
  for (const g of ['views', 'slidersOf']) if (!new RegExp(`\\n(const|let) ${g}\\b`).test(js)) throw new Error('app.js no longer declares ' + g);
  if (!/stage: \{ x: 0, y: 0, zoom: 1 \}/.test(js)) throw new Error('the Stage page has lost its own pan/zoom (views.stage)');
  if (!/\['setup', 'control', 'stage',/.test(js)) throw new Error('showPage does not know the stage page');
  if (/['"`]\/api\//.test(sp)) throw new Error('stagepage.js has an absolute /api/ URL');
});

// Review fixes (2026-09-24). A light may carry an effect of its own; a rig-wide FX pad,
// Touch's FX Off and MIDI's FX mode step must send {all: true}, or those lights keep
// running after "Off". Every api/fx call that sets a mode says it is for the whole rig.
check('every rig-wide FX mode change from the page is sent with all:true', () => {
  const calls = [...js.matchAll(/(?:post|midiSend)\(\s*'api\/fx',\s*([^;]*?)\)(?:\.then|;)/g)].map((m) => m[1]);
  const setsMode = calls.filter((c) => /\bmode\b/.test(c));
  if (setsMode.length < 3) throw new Error('fewer api/fx mode calls than expected — the pattern is stale: ' + calls.join(' | '));
  // A call that names ids is the FX pads acting on the selection (fxPadSelected, fxBackToRig),
  // deliberately not rig-wide. Only a call with neither all:true nor ids would leave lights running.
  const bare = setsMode.filter((c) => !/all:\s*true/.test(c) && !/\bids\b/.test(c));
  if (bare.length) throw new Error('api/fx mode change without all:true: ' + bare.join(' | '));
  if (!/fxPill\.hidden = !fxAnyRunning\(\)/.test(js)) throw new Error('the FX pill must count lights running their own effect');
});

// The page's "where does this follow go" is the server's (ui/cuecore.js), loaded first.
check('cueui.js asks cuecore.js where a follow goes, and the page loads cuecore.js before it', () => {
  const cueui = fs.readFileSync(path.join(ROOT, '../ui/cueui.js'), 'utf8');
  if (!/CueCore\.followNextId\(/.test(cueui)) throw new Error('cueui.js does not use CueCore.followNextId');
  const a = html.indexOf('src="cuecore.js"'), b = html.indexOf('src="cueui.js"');
  if (a < 0 || b < 0 || a > b) throw new Error('index.html must load cuecore.js before cueui.js');
});

// The server publishes status.save; a save that keeps failing must show on every page.
check('the page shows a failing show save (status.save) in the top bar', () => {
  if (!/id="savePill"/.test(html)) throw new Error('index.html has no #savePill');
  if (!/\$\('#savePill'\)/.test(js) || !/\bst\.save\b/.test(js)) throw new Error('app.js does not paint #savePill from status.save');
});

// The keyboard-mappings panel (the studio desk's keys button): every id the block reaches is
// in the markup, the button is in the top bar, and the safety rules are still in the code:
// B is refused, the Blackout buttons are not mappable, New goes through the ask bar, and a
// mapped key fires between the scene keys and the digit row.
check('the keyboard-mappings panel is wired: ids, top-bar button, B refused, New asks', () => {
  for (const id of ['keysBtn', 'keyPanel', 'keyClose', 'keyNew', 'keyImport', 'keyImportFile', 'keyExport', 'keyHint', 'keyLearn', 'keyList']) {
    if (!new RegExp('id="' + id + '"').test(html)) throw new Error('index.html has no #' + id);
  }
  if (html.indexOf('id="keysBtn"') > html.indexOf('</header>')) throw new Error('#keysBtn is not in the top bar');
  const block = js.slice(js.indexOf('keyboard mappings: any button'), js.indexOf('// ---- the menu rows ----'));
  if (!block) throw new Error('the keyboard-mappings block moved — update this check');
  if (!block.includes("b: 'B is the blackout key")) throw new Error('B is no longer refused as a mapping');
  if (!block.includes("matches('.blackout')")) throw new Error('the Blackout buttons are mappable again');
  if (!block.includes("askThen('Clear every keyboard mapping")) throw new Error('New no longer asks through the ask bar');
  if (/\bconfirm\(/.test(block)) throw new Error('the keys block uses a native confirm');
  const kd = js.indexOf('fireKeymap(deskKeymap['), scene = js.indexOf('recallByName(sceneHotkeys[e.key.toLowerCase()])'), digits = js.indexOf('/^[1-9]$/.test(e.key) && S');
  if (!(scene > 0 && kd > scene && digits > kd)) throw new Error('desk mappings must fire between the scene keys and the digit row');
});

// The stage tools (2026-11-23, her ask: "too many stuff — we had that hand button, I want to move in grid"):
// the hand and snap tools are on every editable stage, the light-size buttons on every stage,
// and ONE grid (GRID, in world units) is what the lines are drawn on, what a drag snaps to, what the
// arrange tools round to, and what objects and labels snap to.
check('stage tools: hand + snap + light size on every editable stage, one GRID for lines, snap and arrange', () => {
  const count = (re) => (html.match(re) || []).length;
  if (count(/data-tool="hand"/g) !== 3) throw new Error('the hand tool is not on all three editable stages (Setup, Control, Stage page)');
  if (count(/class="tool snapBtn"/g) !== 3) throw new Error('the snap tool is not on all three editable stages');
  if (count(/class="tool nodeSmaller"/g) !== 4 || count(/class="tool nodeBigger"/g) !== 4) throw new Error('light size - / + is not on Setup, Control, the Stage page and Touch');
  if (!/const GRID = 0\.05;/.test(js)) throw new Error('GRID is not 0.05');
  if (!/const snapv = \(v\) => Math\.round\(Math\.round\(v \/ GRID\) \* GRID/.test(js)) throw new Error('snapv is not built on GRID');
  if (/\* 40\) \/ 40|\* 24\) \/ 24/.test(js)) throw new Error('a 1/40 or 1/24 snap is back in app.js — one grid only');
  if (!js.includes('GRID * g.sc * v.zoom')) throw new Error('the drawn grid is not driven by GRID');
  if (!js.includes("localStorage.getItem('lightdeskSnap')") || !js.includes('let snap = true;')) throw new Error('snap is not on by default and remembered');
  if (!js.includes("'lightdeskNodeSize.'")) throw new Error('light size is not remembered per view in this browser');
  const post = js.slice(js.indexOf("lightdeskNodeSize.' + name"), js.indexOf("lightdeskNodeSize.' + name") + 200);
  if (/post\(/.test(post)) throw new Error('light size must never be sent to the desk (it is a view preference, not part of the show)');
  const css = fs.readFileSync(path.join(ROOT, '../ui/style.css'), 'utf8');
  if (!css.includes('calc(34px * var(--ns, 1))')) throw new Error('.fx-body no longer follows --ns (light size)');
  const dragAt = js.indexOf("drag.mode === 'move') {");
  if (!js.slice(dragAt, dragAt + 1500).includes('dx = snapv(a.x + dx) - a.x')) throw new Error('a light drag no longer snaps by its anchor');
});

// Stage labels (2026-11-23): size, a bar with size and Delete, Backspace, the layer above the lights.
check('stage labels: size field on the server, size bar + Delete in the page, Delete and Backspace keys', () => {
  const mk = fs.readFileSync(path.join(ROOT, '../ui/markers.js'), 'utf8');
  const srv = fs.readFileSync(path.join(ROOT, '../markers.js'), 'utf8');
  if (!/size: Math\.round\(num\(m\.size, SIZE_MIN, SIZE_MAX, 1\)/.test(srv)) throw new Error('sanitizeMarkers does not clamp size');
  for (const s of ['data-mk="smaller"', 'data-mk="bigger"', 'data-mk="del"', "e.key === 'Backspace'", 'e.key === \'Delete\'', '--mks']) {
    if (!mk.includes(s)) throw new Error('markers.js is missing ' + s);
  }
  if (/Ctrl\+Z/.test(mk)) throw new Error('a delete must not promise an undo the desk does not have');
  const mcss = fs.readFileSync(path.join(ROOT, '../ui/markers.css'), 'utf8');
  if (!mcss.includes('var(--mks, 1)') || !mcss.includes('.mk-bar')) throw new Error('markers.css lacks the size multiplier or the bar');
});

// Stage objects (2026-11-23, her ask: "objects are not comfortable to use at all, bigger than the grid").
// Each line is a defect that was found in the browser; this keeps it from coming back.
check('stage objects: born in view on the grid, handles catchable, editor under the stage, one world bound', () => {
  const ob = fs.readFileSync(path.join(ROOT, '../ui/objects.js'), 'utf8');
  const ocss = fs.readFileSync(path.join(ROOT, '../ui/objects.css'), 'utf8');
  if (/r\.reach \* 1\.15|r\.reach \* 1\.1\b/.test(ob)) throw new Error('objects are sized to the whole rig again (wider than a small stage)');
  if (!ob.includes('objViewFrame(stage)') || !ob.includes('snapv(rigInView')) throw new Error('a new object is not placed in view and on the grid');
  if (!ob.includes('objAdd(b.dataset.obj, pane')) throw new Error('the add buttons no longer tell objAdd which stage they are on');
  if (!/\.obj:not\(\.moveab\) \.ob-hb \{ pointer-events: none; \}/.test(ocss)) throw new Error('the hidden B handle takes presses again (it sits on the hub)');
  if (/clamp\([^)]*, -1, 2\)/.test(ob)) throw new Error('objects.js clamps to -1..2 again — a light may go to the WORLD bound, so may an object');
  if (!ob.includes('Math.max(GRID, snapv(s))')) throw new Error('resizing an object no longer snaps to the grid');
  if (!ob.includes("e.key === 'Delete' || e.key === 'Backspace'")) throw new Error('Backspace no longer deletes the selected object');
  if (/Ctrl\+Z/.test(ob)) throw new Error('a delete must not promise an undo the desk does not have');
  if (!/stagepane:not\(\.bigstage\) > \.objstrip \{\s*position: static/.test(ocss)) throw new Error('the object editor covers the small stage again');
  if (!ob.includes('const hs = 14 / zoom')) throw new Error('the object handles shrank');
});

console.log(failures ? '\n' + failures + ' failing\n' : '\nall passing\n');
process.exit(failures ? 1 : 0);
