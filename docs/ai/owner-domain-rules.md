# Owner's domain rules for di.iiii work

Moved verbatim on 2026-11-29 (owner N8142/N8143) out of the owner's global rules file `~/.claude/CLAUDE.md`, which is now a short core
that every chat loads (gaming, estate and other chats included). These sections apply to di.iiii, show, place, light, laser, install
and carry work, so they load here through `AGENTS.md`. Text unchanged except each heading is one level lower. The full old rules file:
`~/di-backups/workflow-fix-20261129-0116/claude-CLAUDE.md` (aylmo). Where a core rule overlaps (made once / every machine, where it
runs), the core file names it too.

## Physics first — nothing illogical on screen (owner's hard rule, 2026-10-13)
Light stops at the first surface; change one thing and recompute what depends on it; run `scripts/place/physics_check.py` (0 leaks) before showing.

## Dev and local stay one — the owner's hard rule (2026-10-04)
aylmo's installed di runs dev's commit; every shared space is FOLLOWED from dev (`di follow`), never fixed by copying by hand.
`di follows` + the read-only audit check it; a difference not explained is a ledger row.

## Nothing is left behind — the owner's hard rule (2026-10-13)
Everything built for a show or place is a di.iiii feature (data in the document, a control, a `scripts/` command) from the start; the platform
never checks a production by name; every process ends as a recipe (skill + scripts + decision record) in di.iiii.

## Local addresses are diiii.localhost — hard rule (owner, 2026-10-07)
Own di `diiii.localhost/<space>/<slug>`; test copy `<space>-test.diiii.localhost/…`; team `dev.diiii.xyz/…`. Never a bare port.
**One door (owner 2026-11-19, N5645/N5649):** his words: "after di install users,me enter the diiii.localhost and from there others that not miss with links, in there you can open admin and see everything diiii.localhost/admin".
The path for everyone (N5652): install di → `di up` → open `diiii.localhost` → work from there.
Every person (him too) enters at `diiii.localhost`; everything reaches from there, and `diiii.localhost/admin` shows everything (Monitor, brain, machines, chats).
A new view is a box or tab INSIDE that admin, never its own address. What he is shown is only `diiii.localhost/…`: a test tree (`*.diiii.localhost` side names, ports)
stays on the agent screen; if one of his tabs is on a side address, move that same tab back to `diiii.localhost/admin` and say so.

## Words — one source, everywhere (2026-10-02)
`~/work/di.iiii/docs/ai/vocabulary.md` is the one dictionary for replies, docs, commits and briefs: space, project, scene, object, place,
production. What a record IS comes from the record that made it.

## Lights and laser are one scene — the owner's rule (2026-10-31)
A scene is its light scene AND its laser look: change both sides in the same job, from one palette, checked together on camera.

## di.iiii signature, each project its own — the owner's hard rule (2026-10-21)
The frame is di.iiii's everywhere (bar, type, square corners, words, brand); inside, each project keeps its own concept. Artists' works are never touched.

## Carry to dev by the stored login — no login each time (owner, 2026-11-02)
The owner logs in ONCE (`di login`); that session sits in `~/.config/di/credentials.json` (mode 600, expiry rolls forward on use).
Agents carry to DEV through the API with that stored session: `space-bundle.mjs propose … --tier dev` (token read from the file, never printed,
never in argv or a log), and `--direct` when the server says he is trusted. Carry only what the job made (a project or page); a whole-space
carry or a replace goes through the proposal + his Apply. PROD is unchanged: window only. If the session is expired or dev answers 5xx, say so
once and retry later; never ask him to log in again before checking the file's expiry (`di whoami`). Supersedes the "never carry with his login" caution for dev.

## Installing and using di — one page, one method (owner 2026-11-19, N5659/N5660)
His words: "so there new rule" … "for installing and using di". (Drafted from the 11-18 walk; confirmed by him 2026-11-19, N5669.)
A machine gets di through `docs/START-HERE.md` (four doors: use, code, Claude, sign in), never a private recipe; a change to how di is installed or used
updates that page in the same change. Door 2 includes `npm --prefix serverXR ci`. Heavy installs, lints and full tests run on di-work (the Arch laptop,
Node 24 in `~/tools/node24`), never on r-di (Pi, door 1 only) or di-prod (the Mac, prod). A command on a port another program holds says so and stops.
