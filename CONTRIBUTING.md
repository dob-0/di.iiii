# Contributing — two lines: code and spaces

di.iiii has two lines of work, and they live in different places:

| Line | Lives in | Copies |
| --- | --- | --- |
| **Code** | git (this repo) | your clone/fork, `dev`, `main` |
| **Space content** | each tier's own database (scenes, projects, documents) | local, **dev.diiii.xyz**, **diiii.xyz** — three separate databases, nothing keeps them in sync automatically |

Almost every real task touches both at once: you change some code AND some content
while testing it. Treat them as two things you sync separately, not one.

**The addresses today:** `dev.diiii.xyz` is the rehearsal tier, and its only address —
the old name `staging.di-studio.xyz` was switched off on 2026-09-16, and the scripts say
`dev` (`--tier dev`). `diiii.xyz` is the only host for anything you write down as a new link;
`di-studio.xyz` is the old production name; it still answers and is to forward to `diiii.xyz`.

## Every hand, one flow

Code comes from people typing git, from Claude, from other assistants, from an editor's
buttons. The rules below don't depend on any of them reading this file — git and GitHub
enforce them — so they hold for all of them the same way.

| Rule | What enforces it | Who it catches |
|---|---|---|
| No commit straight on `dev` or `main` — every change starts on its own branch | `scripts/git-hooks/pre-commit` | anyone committing in a checkout |
| No push to `dev` or `main` — dev moves by merged PR, main by promotion | `scripts/git-hooks/pre-push`, and branch protection on GitHub (required checks; the repo admin is exempt) | any push, including one from the GitHub web editor |
| Lint, schema-sync, wiki and AI-docs checks before a push | `scripts/push-checks.sh` (run by the pre-push hook) | any push |
| Two required checks green before a merge | branch protection on `dev` | every PR |
| A fork's `dev` stays a byte copy of upstream `dev` | the fork's hourly `sync-upstream.yml` (refuses when it has drifted) | a fork |
| Nothing lives only on one machine | `npm run start-check` (this checkout) and `npm run unsaved -- <folders>` (every repo under them) | a laptop's unpushed branches, uncommitted files, stashes |

**The hooks switch on by themselves.** `npm install` runs `scripts/install-git-hooks.mjs`,
which copies `scripts/git-hooks/` into the repo's own git dir (`.git/di-hooks`) and points
`core.hooksPath` there, so every worktree gets them, whatever branch it is on (skipped in
CI and outside a git checkout; left alone if you already point hooks elsewhere). Undo with
`git config --unset core.hooksPath`. Escapes exist for a deliberate exception, never
as a habit: `DI_ALLOW_FLOW_COMMIT=1`, `DI_ALLOW_FLOW_PUSH=1`, `DI_SKIP_PUSH_GATE=1`.

**Only on this machine.** A branch that was never pushed, a file never committed, a
stash — each exists on one disk and is gone with it. `npm run unsaved -- ~/dev ~/Desktop`
lists every such thing in every git repo under those folders (di.iiii or not) with the
command that saves it, and exits 1 when there is any — so a scheduled task can raise it.
**The daily watch** does that for you, once installed on a machine: every day at 18:00 (or at
the next boot or logon if it was off) it lists what has sat only there for more than 24 hours,
raises a desktop notification, and appends the full list to one log.
`scripts/unsaved-watch/install.sh [folders]` on Linux (systemd user timer; log
`~/.local/state/di/unsaved.log`), `scripts\unsaved-watch\install.ps1 [-Folders …]` on Windows
(Task Scheduler; log `%LOCALAPPDATA%\di\unsaved.log`). `--uninstall` / `-Uninstall` removes it.
Push your branch the day you make it, even unfinished; a draft PR is fine. On a fork,
every pushed branch opens an upstream PR (`auto-pr.yml`) — except `backup/…` and `wip/…`,
which are for keeping work safe, not for review.

## Starting a dev server

**On main-desk: `di-dev up <tree>` (di-atlas tools/di-dev); never a relative `DATA_ROOT`.** serverXR refuses to start in a git checkout with an unset or relative `DATA_ROOT` (absolute path, or `DI_SCRATCH=1` for a throwaway) — `serverXR/src/dataRootGuard.js`.

## The start check

Before you start any task, and before you push:

```bash
npm run start-check
```

It fetches, then tells you ONE thing: **LATEST** or **NOT LATEST — do this first**,
covering both lines:

- **Code** — is your branch caught up with `origin/dev`? If you're on a fork, is your
  fork's `dev` caught up with upstream?
- **Spaces** — for the spaces this box holds (or `--space <id>` for just one), does the
  dev tier hold newer work than what's on this box?

It is read-only and safe to run any time. `--strict` exits 1 when the answer is NOT
LATEST — useful in a script; the default (exit 0) is for a human glancing at output.
If a network step can't complete in about ten seconds, that step reports "not
checked" — it never claims LATEST when it doesn't actually know. A `SessionStart`
hook already runs this for you in Claude Code; `pre-push-gate.sh` warns (never blocks)
when your branch is behind before a push.

A space is "behind" only when its normalized content differs (versions and asset addresses
drift by themselves); projects this box put in its trash are never offered as a pull, and
pairs it couldn't read in time are one "not confirmed: N" line.
If `tier-sync.mjs --changed` refuses everything, rebuild its baseline:
`node scripts/tier-sync.mjs --rebuild-baseline --dry-run` (then without `--dry-run`).

If it tells you a space is behind, it names the exact pull command. If it can't reach
a tier (no token configured, or the tier is unreachable), that space is reported as
"not checked" — not as "in sync". Don't read silence as safety.

## Writing to a tier refuses when it's stale

The write-side tools (`space-push.mjs`, `space-sync.mjs`, `tier-sync.mjs`,
`space-bundle.mjs import`) all refuse to overwrite a destination that changed since
you last knew about it, instead of silently clobbering someone else's work. Each
refusal prints the exact command to pull the newer copy down, or the explicit flag
(`--force`, and where that still isn't enough, `--force-stale`) to override it on
purpose. If you hit a refusal, read it before reaching for the override — it exists
because something real changed.

A replace also says what it **removes**, before it writes anything. `project-pull.mjs`,
`tier-sync.mjs`, `space-push.mjs`, `space-bundle.mjs import --force` and `npm run send`
(the server's proposal door) compare the target with what is about to replace it and
print it plainly — `prod main-dii-project: this replace REMOVES 76 of 85 items — 76 image
(media)`, then each media item by name. When media would go (images, videos, models,
audio, anything pointing at a file) they refuse unless you pass `--accept-loss <N>` with
the exact number printed; a stale or guessed number refuses again. Other removals are
printed, not blocked. `--dry-run` prints the summary and writes nothing. The count is
not permission — look at every one of those items first, and let the owner decide
(2026-09-18: a carry removed 76 slides from the front room on prod and printed "ok").

This is the first piece of the safety net: it stops a routine sync from being the
thing that erases someone's afternoon. The rest is in `serverXR/src/spaceHistory.js`
and is on every tier: **every change has an author** (stamped from the session, never
from the client), a **restore point** is taken at the first change of each burst — a
different person, or the same person after a 15-minute pause — and a whole replace
always takes one; `GET /api/spaces/:id/changes` reads the history in plain words
("+3 images, 1 object removed, title changed"), and a restore point restores by id.
When someone who is not the owner finishes a burst, **one signed notice** goes to the
inner console with the summary, a link and an Undo — that part is off until
`CONTENT_CHANGE_NOTICES_ENABLED=true` plus the console's `APPROVAL_BOT_URL` /
`APPROVAL_SHARED_SECRET` are set on the tier.

## Who decides what, in a space

Three zones, and a start check before any of them:

| Zone | Who | What happens to a change |
| --- | --- | --- |
| **Mine** — the platform, prod, what goes live | the owner of di.iiii | your hand: the promotion PR, the `production` environment gate |
| **Theirs** — a space that belongs to a person (`ownerUserId`) | that person, and the people they **trust** (`trustedUserIds`, owner-managed) | applied at once, with author + restore point; the owner is told and can undo |
| **About them** — their entry on our side (a room in `network`, a page in `main`) | anyone | a **proposal**: a `.diiii` for an existing space is summarized and waits for Apply / Reject in the inner console (`space-bundle.mjs propose`) |

Being the owner or trusted in one space grants nothing anywhere else — it is a
relationship to one place, not a role. Two things stay with the platform whoever owns
the space: its `kind` and `permanent` flags, and handing it to someone else.

A space is also the **workshop** for what the program cannot do yet: build it there,
with your own tools or your own AI, and when it is good the mechanism graduates into
the platform (`docs/ai/golden_rules.md` → "Platform and works"). A private,
non-permanent space with a trusted group is the experimental zone; nothing in it
reaches the front door without a deliberate act by its owner.

## The program line, end to end

```
1  START     npm run start-check          — LATEST or NOT LATEST, both lines
2  WORK      a worktree off fresh origin/dev; a fork works the same way
3  SEE IT    your own install runs it     — npm run di:pack, then di update --from
4  LAND      PR → dev; two required checks; merge
5  NOTE      docs/ai/sessions/<branch>.md — folded into CURRENT.md at landing
6  DEV TIER  push to dev deploys dev.diiii.xyz — look at it, desktop and phone
7  PROMOTE   one PR dev → main, on the owner's word
8  PROD      the production environment gate, the owner's hand
9  TAG       tag-on-promotion → a version an installed di.iiii can update to
```

Two quiet failures to know by name: the notes in step 5 must be **landed** on `dev`
before step 7 (`npm run land`, through a PR — CI cannot push its own fold), and
`CURRENT.md` must stay under 50 lines after the fold, or `docs:ai:check` fails and the
tier deploy is **skipped while the run looks green**. That is the failure that cost
ten days in September 2026; `start-check` and the deploy log are the two places it shows.

## Info layers

Every piece of information has one layer: **personal** (one person's own life), **private**
(a studio team's work) or **di.iiii** (the tools given to everyone). This repo is public and
carries only the last. `npm run check:layers` (`scripts/check-layers.mjs`) reads the lines a
branch adds and fails on a tailnet address (the 100.64/10 range) outside test files, on a network
card address in any file, and on any pattern from a private list kept outside this repo: the file
named by `DI_LAYER_DENYLIST`, the `LAYER_DENYLIST` CI secret, or the file where our own machines
keep it (`HOME_LIST` in the script). With no list it says so and runs the generic rules only. It runs
in the pre-push checks and in CI, and prints `file:line` and the rule, never the matched text.
Use made-up values in tests (`192.0.2.7`, `00:00:5E:00:53:01`) and generic words in docs. The Monitor tags each panel with its
layer (`shared/infoLayers.cjs`) and its shared picture leaves out everything personal.

## The five doors

Every door writes through the same APIs, so the rule is the same everywhere: **run
the start check first**, and if a write is refused as stale, pull before you retry.

### Studio, by hand

Sign in, edit. Studio always reads and writes the tier you're signed into — it can't
accidentally reach across tiers. There's nothing else to do beyond the ordinary
"pull before you start a session" habit.

### A script

Anything in `scripts/` that writes to a tier (`space-push.mjs`, `space-sync.mjs`,
`tier-sync.mjs`, `space-bundle.mjs import`, `project-pull.mjs`, …) reads its target
tier from `--to`/`--tier`/env — always name the tier out loud, never rely on a
default, and read `docs/ai/local-workflow.md`'s "two live footguns" section once
before your first push. `--dry-run` first is always free.

### An LLM or agent — any tool, not just Claude

Claude Code, another assistant, a custom agent — same rule. Run `npm run start-check`
before starting, don't skip a refusal by reaching straight for `--force`, and read
`AGENTS.md` (step 0 points here) before improvising a workflow this repo already has
one for. `docs/ai/parallel-agents.md` covers running more than one agent at a time
without them clobbering each other's *code*; this file is the space-content half of
the same problem.

### Telegram

The bot writes through the same content APIs as everything else — a change made
through Telegram is a change made by an authenticated actor, subject to the same
per-tier separation as any other door. There is no separate Telegram-only path that
bypasses the tier a space actually lives on.

### A fork, on Windows

Onboard with `ONBOARDING.md`; its [§9 Known Windows gotchas](ONBOARDING.md#9-known-windows-gotchas-already-handled)
covers the platform-specific setup traps. Once you're running, the two-line rule
above still applies exactly as written — a fork just means your **code** line has an
extra hop (fork → PR → `dev`) before it's caught up; your **space** line (local tier)
is unaffected by which fork you're on.

## Carrying a whole space to another tier

A space has **one home tier** while it is being worked on — edit it there, and only
there. It moves up (collaborator's install → `dev` → `diiii.xyz`) as one file, in this
order, with a look between every step:

1. **Export** on the home tier: `node scripts/space-bundle.mjs export <space> --out <space>.diiii`
   (a collaborator on a fork publishes the file as a **release** on the fork — Telegram
   cannot carry it).
2. **Dev first.** On the dev server: `space-bundle.mjs import <file> --force --tier dev`.
   On a hosted tier the tool refuses a replace unless `--tier` is given **and is the tier
   it is actually running on** — the 2026-09-17 accident was a file meant for dev landing
   on prod because nothing said where it was. Address the container by **name**
   (`dii-dev-server-1`, `dii-server-1`), never by `cd` + `docker compose`.
3. **Look at dev** — desktop and phone, the space's own links — before anything else.
4. **Prod on the owner's word**, same command with `--tier prod`.

What a replace does and does not do: it keeps the projects the file does not carry
(`--prune` deletes them, and says which), keeps the space's label and owner, carries each
project's draft/archived/trash state, and writes a before-copy to
`<data-root>/_backups/space-replace/` first. It still refuses a target that changed after
the file was exported unless `--force-stale` — read that refusal as "somebody else worked
here", not as an obstacle.

## Moving one project into a different space

Folding several one-page spaces into one, or just reorganising, doesn't need a whole
space export — `node scripts/project-move.mjs <projectId> --to <spaceId> --data-root <dir>`
moves a single project's row and directory in place, on the SAME tier's data root
(local, or run it inside a tier's container the same way `space-bundle.mjs` does).
`--dry-run` first is free, and reports exactly what it would touch. It refuses to
move a project the source space is currently showing to visitors
(`published_project_id`) unless you add `--unpublish` — moving a space's front door
must never happen silently. Any of the project's own asset files, and copies of any
space-shared assets its document references, move/copy with it; nothing is ever
deleted from the source space.

Old public links keep answering: `/{space}/p/{projectId}` and `/api/projects/{id}`
resolve by the project's id alone, unaffected by a move. The short vanity form
`/{space}/{slugOrId}` is the one address the move tool has to explain itself for — it
writes a `project_moves` row, and the server's resolver
(`GET /api/resolve/:spaceSegment/:projectSegment`) answers a project that left with a
pointer to its new address instead of a 404.

**From the product (2026-10-05):** the same move is `POST /api/projects/:id/move`
(`{ "toSpace": "...", "unpublish": false, "dryRun": false }`; an admin, or the owner of both
spaces) and `di move PROJECT --to SPACE [--from URL] [--dry-run] [--unpublish]` (a token for
`--from` comes from `DI_TOKEN` or `--token -` on stdin). Both call `serverXR/src/projectMove.js`,
which the script also uses. Unlike the script, the route refuses a slug already used in the
target (409) instead of dropping it. A follow does not carry a move: run it on each install
that follows either space.

## Golden rule

See `docs/ai/golden_rules.md` for the one-line version of this file's rule, kept
alongside every other hard-won behavior rule in the repo.
