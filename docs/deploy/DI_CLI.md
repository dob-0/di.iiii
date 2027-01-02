# `di` — di.iiii on your own machine

One line, any system, and after that it keeps working with no network. (One
thing still asks for it: `di up`'s once-a-day newer-version notice — bounded
at 3 seconds, failure swallowed, never blocking. Everything else is local.)

```
macOS / Linux   curl -fsSL https://diiii.xyz/get | sh
Windows         irm https://diiii.xyz/get.ps1 | iex
```

`https://diiii.xyz/get` and `/get.ps1` serve the same bytes and always
will — that line is printed on handouts — and must never become a redirect: a
plain `curl … | sh` does not follow one. If neither host is reachable, the same
script is at
`https://raw.githubusercontent.com/dob-0/di.iiii/main/install.sh`.

Then:

```
di up          start it, and open it
di up --lan    the same, answering on this wifi too — for phones in the room
di down        stop it
di status      what is running, where, whether the room can reach it, how big,
               and whether the other di.iiii on the network can see it (the rig line)

di new NAME    start a new space
di save SPACE  save it as one file you can carry anywhere
di open FILE   open a file someone saved
di open FILE --to URL   open it on another di.iiii with your login there (--as ID names it; --token - reads a token from stdin)
di spaces      what is in this di.iiii

di backup      write your whole di.iiii to one file
di update      get the newest — never touches your work
di channel     which channel this install follows: stable (releases) or dev (what dev.diiii.xyz serves)
di autoupdate  on | off | status — keep it on its channel every 5 minutes (Linux)
di doctor      what this machine can and cannot do
di keeper get  a small model on this machine — works with no internet
di ndi get     video in and out over the network — OBS, Resolume, a projector
di login       sign in once from the terminal — then di and Claude act as you (needs a di newer than 0.4.3)
di whoami      who this terminal is signed in as · di logout ends it
di help        the rest
```

## NDI — video in and out over the network

`di ndi get` fetches the **NDI® runtime** and puts it in `~/.di/ndi/lib/`, then
writes `DI_NDI_LIB` into `di.env`. With it, a Send Out operator puts a picture
on the network as an NDI source, and another machine's source arrives as an
operator. OBS, Resolume and most projector boxes see it as a camera.
`di ndi status` says whether it is there and whether di.iiii can load it;
`di ndi remove` takes it off.

**It is fetched, never bundled, and that is a licence and not a preference.**
di.iiii is AGPL-3.0; the runtime is Vizrt's under their own EULA. Shipping the
binary in the repo or the release artifact would be redistribution. So the
bytes come from Vizrt and `di ndi get` is the command that does the clicking.
Nothing is downloaded until somebody types it — the same promise `di keeper
get` makes.

**No admin rights, on any of the three.** It lands under `~/.di`, which is why
`DI_NDI_LIB` exists: serverXR's loader tries it before the system paths. An
artist on a borrowed laptop does not have the machine's password, and
`sudo pacman -S ndi-sdk` is not an instruction that survives a venue.

| platform | what is fetched | size | form |
|---|---|---|---|
| linux | `Install_NDI_SDK_v6_Linux.tar.gz` | 62 MB | tar → a self-extracting `.sh` with a second tar glued on after `__NDI_ARCHIVE_BEGIN__` |
| macOS | `Install_NDI_SDK_v6_Apple.pkg` | 225 MB | xar → `NDI_SDK_Component.pkg/Payload`, a gzipped cpio |
| windows | `NDI 6 Runtime.exe` (`ndi.link/NDIRedistV6`) | 9.6 MB | Inno Setup 6.1, installed unattended into `~/.di/ndi/sdk` |

Windows is the redistributable, not the 42 MB SDK: it is the runtime and
nothing else, which is all we load. If it is already on the machine from NDI's
own installer, `NDI_RUNTIME_DIR_V6` is read and the file is copied — checked
*before* the network, so nobody waits for a download they do not need.

The Linux tarball carries seven builds — x86_64, i686, aarch64 and four
Raspberry Pi ARM variants. `process.arch` picks one; `--variant NAME` overrides
it, which is the only way to tell a Pi Zero (armv6) from a Pi 3 (armv7), since
Node calls both `arm`.

**On integrity, plainly.** `keeper get` can check its downloads against a
checksum published by a different endpoint than the bytes. NDI publishes no
such thing, and the URLs are version-agnostic — `Install_NDI_SDK_v6_Linux.tar.gz`
is whatever 6.x is current, so a checksum pinned in the source would be wrong
the day Vizrt cuts 6.3.3. Instead: TLS to Vizrt's CDN; the archive must contain
the library at the path expected; the extracted file must be a real shared
object for *this* platform by magic number, not by extension; and `--sha256 HEX`
refuses anything else for a person who has a checksum they trust. A receipt
beside the library records what arrived, so a second machine can be compared
against the first. That proves the bytes are loadable and came from Vizrt over
TLS. It does not prove the CDN was not compromised, and no checksum we could
write would prove that either.

**Verified by loading, not by looking.** After a fetch, `di ndi get` runs
serverXR's own `library.js` in a short-lived process against the file it just
installed, and prints what the library says its version is. A file of the right
shape in the right place proves nothing; the question is whether the process
that will do the sending can `dlopen` it.

NDI® is a registered trademark of Vizrt NDI AB — https://ndi.video

## The keeper — a model that comes with it

`di keeper get` fetches **granite-4.0-h-1b** (Q4_K_M, 901 MB, Apache-2.0) and
llama.cpp's own CPU build for this platform (11–17 MB), puts both under
`~/.di/keeper/`, and writes `LLM_BASE_URL=http://127.0.0.1:8099` into `di.env`.
After that, the agent node answers from the machine when no Claude key is
connected and when the internet is gone — which at a venue is most of the time.
`di up` starts it whenever it is present, loopback-only even under `--lan`;
`di down` stops it; `di keeper status` says whether it is answering;
`di keeper remove` takes it off.

**Nothing is downloaded until that command is typed.** 901 MB is not something
a CLI helps itself to, and the promise at the top of this file — one outbound
request a day, for the version check — is the reason.

Why that model: benched on CPU against eight candidates ≤2B on 2026-09-11
(twelve requests routed into one JSON action, two of which must route to
nothing, one in Armenian, free-form and grammar-constrained). granite-4.0-h-1b
was the only one right twelve times out of twelve in both modes. LFM2-1.2B —
the earlier pick from a two-prompt bench — got seven, and its licence (LFM Open
License v1.0, Apache's text plus a $10M revenue ceiling on commercial use) bars
an open platform from handing it to everyone who installs it anyway.

It is small on purpose. It answers in about two seconds on four threads, it
knows nothing about di.iiii or about your spaces, and it will invent a menu item
if you ask it how to do something — it is the model that is THERE, not the model
that writes the show.

Both downloads are checked against a checksum published by a different endpoint
than the bytes: HuggingFace's LFS pointer for the weights, the GitHub API's
asset digest for the binary. A mismatch is refused and nothing is left on disk.
The llama.cpp build is pinned (`LLAMA_BUILD` in `scripts/di/keeper.mjs`) rather
than following the tip — that project cuts several releases a day, and an
install nobody can reproduce is not one you want at a venue. `--build TAG`
overrides it.

`-c 16384` is its window (`KEEPER_CONTEXT`): enough for the chat below to read a file or two. Measured on a phone with
12 GB, going from 4096 to 16384 costs 100 MB of memory. Both downloads go on from where they were when the network drops.

## The chat — `di chat`

A chat in the command line, in di's look: OpenCode (MIT) with our theme and our screen (`scripts/di/chat/`), and with the models that run on this
machine already in its list. The first `di chat` fetches OpenCode, one pinned version and only the build this machine can run (262 MB unpacked on a PC), into
`~/.di/chat/`; `di chat get` does only that. Words after `di chat` go to OpenCode as they are: `di chat run "…"`.

| What it finds by itself | Where |
| --- | --- |
| the keeper | 8099 |
| llama.cpp | 8090 |
| Ollama, without the ones Ollama runs online | 11434 |
| LM Studio | 1234 |
| models on another computer | `DI_CHAT_MODELS=http://<address>:<port>[,…]` |

With none of them it offers the keeper, once. What it does with a model depends on how much that model can read at a time:

- **32768 tokens or more:** the chat opens with it, in OpenCode's own Build agent. It can change files.
- **less, the keeper too:** it opens as **Helper**, which reads and searches files and changes nothing. OpenCode's own instructions alone
  would fill a small model's window. Build stays one `tab` away, with the model OpenCode picks. That one is **online**: what you type there leaves the machine.

Its settings, talks and logins are in `~/.di/chat/` too. An OpenCode you already have is neither read nor changed. `di uninstall` takes that whole
folder away, the talks with it. A new di may bring a newer OpenCode: the one that is here stays and opens until the new one has come.

## Work as files

The model is Blender: you install the app, and your work is files you open, save,
copy to a stick and still open in ten years.

A **space bundle** is that file — `my-show.diiii`, one tar.gz holding everything a
space is made of: its scene, its whole op-log, every project document, its assets
and its blob store. Sync keys and GitHub links are stripped on the way out, so it
carries no secrets and no host-specific bindings and lands cleanly on any other
install.

The format is older than the commands. `scripts/space-bundle.mjs` has done this
since before `di` existed — what it did not have was a door, and
`node scripts/space-bundle.mjs export <id>` is not a thing anyone saves their work
with. `di new` / `di save` / `di open` / `di spaces` are that door and nothing more:
they run the same tool against this install's data root.

**Where the Blender model deliberately stops.** A `.blend` is yours alone and
"save" means flushing your buffer. A di.iiii space is *live* — someone else may be
standing in it — so there is no unsaved state and no moment where the work exists
only in memory. The server keeps it, continuously. A file is therefore the
**portable form** of the work, not the place it lives, and `di save` never means
"flush", it means "give me a copy I can carry". `di save` runs against a running
server for exactly that reason; `di open` stops it, imports, and puts it back,
because that one does write.

**In the browser too.** Every space card on the Spaces page has **Save to file**;
**Open a file** sits beside + Create. Two routes back them —
`GET /api/spaces/:id/bundle` and `POST /api/spaces/bundle` — and both SPAWN the
same `scripts/space-bundle.mjs` rather than reimplementing the format. One
implementation, because a second one living in the server would drift from it
quietly, in a file format, which is the worst place for a drift to hide. Export
only reads; import does its inserts in one transaction, and the server holds no
cache of space metadata (`listSpaces` hits the database every call), so an
imported space is visible immediately.

The two things that have to be translated on the way to a browser: node's
`ExperimentalWarning` when `node:sqlite` first loads (noise in a terminal, the
first thing read in a dialog) and the tool's "use `--force` or `--as <newId>`",
which is good advice where there are flags and meaningless where there are not.
A name already taken comes back as `409 { code: 'space_exists' }` and the page
asks for another name instead.

**A file says what wrote it.** The manifest carries `writtenBy` (the di.iiii
version) and `schemaVersion` (the shape its data was in) alongside the existing
`format`/`version`. A file from a NEWER di.iiii is refused by name rather than
half-imported:

```
this file was written by a newer di.iiii (0.9.0).
  the file stores work in shape 9; this di.iiii reads 1
  update first:  di update
```

Same rule as the database, for the same reason: a partial import does not fail, it
succeeds and means something slightly different. Files with no stamp at all — every
bundle written before 2026-08-19 — still open, because unknown must read as "open
it", never as "shape 0". `.diiii` is the extension now; `.space-bundle.tar.gz` files
keep opening, which is the entire point of having a format.

Offline is the default state, not a degraded one. The page requests zero
external origins (down to the 3D text labels, whose font is vendored — troika's
default resolver would have gone to a CDN), and the only outbound request the
CLI ever makes on its own is the once-a-day version check above. A laptop at a
venue with no wifi runs exactly the same as one at a desk.

---

## What gets installed, and where

```
~/.di/                       (%USERPROFILE%\.di on Windows)
  bin/di                     the shim on PATH
  runtime/node/              a node di downloaded, only if the system had none
  versions/<v>/              one immutable directory per version
  current -> versions/<v>    symlink (junction on Windows)
  previous -> versions/<v>   what --rollback returns to
  data/                      YOUR WORK — di.db, spaces/, uploads/
  keeper/                    the small model and llama.cpp, if `di keeper get` ran
  chat/                      OpenCode in di's look, if `di chat` ran
  ndi/                       the NDI runtime, if `di ndi get` ran
  di.env  state.json  logs/  run/
```

`data/` sits outside every `versions/` directory, so update, rollback and
uninstall physically cannot reach it. `di uninstall` removes the app and keeps
your work; `di uninstall --with-data` is the only thing that deletes it. The
keeper goes with the app: fetched weights are a component like the vendored
node, not the artist's work, and leaving 901 MB behind after an uninstall is
not a kindness. `di backup` does not carry it either — it is a download, and a
backup of your work should not be a gigabyte of somebody else's weights.

A 113.6 MB download, most of which is the studio's two pieces: algovrithm's
31 reels and photogrammetry scan (88 MB) and the wcc exhibition microsite
(25 MB), against ~15 MB of di.iiii itself. The repo's own `node_modules` is
877 MB, which is why an artist gets a built runtime rather than a checkout.

Three shapes come out of `npm run di:pack`, and the build writes which one it
made into `dist/build-profile.json` so the packer cannot mislabel it:

| command | what it carries | dist | tarball |
| --- | --- | --- | --- |
| `npm run di:pack` | the program and the works | 128 MB | 113.6 MB |
| `npm run di:pack -- --slim` | the program alone | 15 MB | 4.7 MB |
| `npm run di:pack -- --full` | the hosted shape, furniture and all | 128 MB | — |

`--slim` is the artifact the local profile used to produce unconditionally.
`DI_LOCAL_SLIM=1` leaves the works out of the graph rather than deleting the
files afterwards (see the local profile in `vite.config.js` — the reels were
reached through `raw/director/pieces.js`, the general tool, not through the
piece's own route, which is why the old `--lean` had to warn that a surface
would show missing media). It stopped being the default on 2026-09-10: an
install that answers "this piece lives on di-studio.xyz" when its owner opens
his own exhibition, on a machine with no internet, is not an offline install.
`--lean` is gone, and says so if you pass it.

Nothing is written outside `$HOME`. Nothing asks for sudo, on any OS.

## Node or Docker — the CLI decides, not the artist

```
1. node >= 22.15 (the system's, or one di downloads)                   → node
2. `docker info` succeeds AND the GHCR images are anonymously pullable → docker
3. neither → the two links that fix it; nothing is installed
```

**Docker mode is not reachable today.** `decideMode` (`scripts/di/detect.mjs`)
would obey a forced mode, but nothing passes one: `bootstrap.mjs` and
`di doctor` both call `probeAll({ home })` with no `forcedMode`, and nothing
reads `DI_MODE` or a `--docker` / `--node` flag. There is no `di install`
command either. And by the time `bootstrap.mjs` runs, `install.sh` /
`install.ps1` has already found or downloaded a node, so step 1 always wins
and every install records `mode: node`. Docker mode's runner
(`runner-docker.mjs`) is kept, and the branches below that read
`mode === 'docker'` stay, for the day a real switch is built.

**Node wins whenever it is viable** (changed 2026-08-10 — it used to be the
other way around). Docker Desktop merely being open would land an artist in
the one mode that carries none of the local operator surfaces: no `DI_LOCAL`,
a non-loopback `remoteAddress` seen by the server, and no way to reach a
`claude` binary on the host — so the agent board and the local Claude chat
node 404 there while the wiki promises them. Docker mode was meant to be the
deliberate choice, never the accident — but the switch that would make it a
choice was never wired (see above). The recorded mode of an existing install
never flips; this decision runs at install/doctor time only.

Docker is gated on the image probe, not just on the daemon, so an install can
never 403 halfway through. **The GHCR packages are private today** (checked
2026-09-23: an anonymous pull token for `dii-server` is refused), so
the docker branch skips itself. Making the packages public would not change
that on its own: an install always has a node by the time the decision is
made, so step 1 wins.

Docker mode composes **both** files — `docker-compose.yml` *then*
`docker-compose.di.yml`, the same pairing CI runs. The `.di` file is only an
override (`!reset` tags, no volume definitions): composed alone, the named
`di-local_data` volume never exists and the work lands in an anonymous volume
`di where` never mentions. Both files ship in the runtime tarball.

The node floor is **22.15**, not serverXR's `engines: ">=22.5.0"`. `node:sqlite`
landed in 22.5 behind `--experimental-sqlite` and was unflagged later in the 22
line, so an artist on 22.6 would meet a crash about an unknown module instead of
a sentence they can act on.

## How it runs

One process, one port. `serverXR` serves the API *and* the built app via
`CLIENT_DIR` — no Vite, no second port, no build on the artist's machine.
Bound to `127.0.0.1`: a laptop on café wifi with auth off is not meant to be an
editor the whole room shares.

### `di up --lan` — the room

The festival case (`docs/testing/FESTIVAL_MACHINE_2026-09-06.md`): one laptop,
no internet, and a phone that needs the lighting desk's Touch page. `di up --lan`
binds every interface for **that start only**, prints the machine's IPv4
addresses as URLs, and says the one thing that matters in plain words:

```
di.iiii is running.  http://localhost:4000
on this network:
  http://192.168.1.5:4000  (wlp3s0)
anyone on this network can open and edit it — auth is off. di down when the room is done.
```

What it does and does not change:

- **Nothing is written down.** `di.env` still holds only the port; the next
  plain `di up` is loopback again. `di status` and `di where` ask the running
  server which bind is in force (`GET /serverXR/api/config` →
  `listen: { lan, addresses }`) rather than remembering anything.
- **Auth stays off**, so "the room can open it" means "the room can edit it".
  That is the owner's decision for a festival, and the sentence above is printed
  on every such start so nobody inherits it by accident.
- **The device routes open with it.** The desk at `/light` sits behind the OSC
  lane's `DI_ALLOW_LAN_DEVICES` guard, which refuses non-loopback requests;
  `--lan` sets that flag for the child, since a phone that can reach the port but
  not the desk is the same broken evening. The desk's Phone box reads the bind
  from its own status and shows the real URL and QR under `--lan`, and
  "Phones cannot reach this desk — start it with: di up --lan" without it.
- **The operator surfaces stay on this machine.** The agent board, the local
  Claude chat, the model on the box and the work-status route all check the
  request's own socket address for loopback, with `trust proxy` off. A phone on
  the wifi gets 404 from them under `--lan` exactly as before.
- **A restart keeps the bind it found.** `di open FILE` and `di update` stop
  and restart the server; both ask for the bind before stopping and hand it back,
  so the phones in the room do not drop without a word.
- **Docker mode has no `--lan`** — its compose pins `127.0.0.1:${PORT}` — and
  the CLI says so rather than starting loopback and pretending. It also never
  asks that server which bind is in force: the container binds `0.0.0.0` inside
  and would say "network", but the published port is loopback, so `status` and
  `where` report "this machine only" on a docker install.
- **A headset is still out.** WebXR needs a secure context, and a LAN address
  over plain http is not one; `--lan` opens the page to a headset's browser but
  not the XR session. That gap is separate and unsolved.

### `di service install` — systemd keeps it up (Linux)

Without it, `di up` starts the server detached and walks away: if the process
dies — a crash, an out-of-memory kill, a `pkill -f` aimed at some other dev
server (that killed the installed di on main-desk three times in September 2026) —
nothing notices and nothing starts it again. `di service install` hands the
server to systemd:

```
di service install            # writes ~/.config/systemd/user/di-server.service, enables it
di service                    # the unit, its main pid, how often it was restarted
di service remove             # undo exactly that; a running server comes back unsupervised
```

- **The server IS the unit's main process** (`Type=exec`), so systemd sees it
  die. `Restart=always`, not `on-failure`: SIGTERM — what `kill` and `pkill`
  send — is a clean exit to `on-failure`, which would not restart the very
  kill this exists for. `systemctl stop` (what `di down` does) is never
  restarted by systemd under either. `RestartSec=2`, backing off to 60 s
  (`RestartSteps`/`RestartMaxDelaySec`, systemd ≥ 254); ten starts in five
  minutes and systemd gives up and `di status` says so — `di up` tries again.
- **The unit names `~/.di/current`, never a version.** `di update` stops the
  unit, flips `current`, starts it: the same unit runs the new build.
- **`di up / down / status / logs / update` drive the unit** once it is
  installed. `di logs` reads the journal (`journalctl --user -u di-server.service`).
- **The environment is the same one the detached start uses** (one
  `serverEnv()`), written to `~/.di/run/server.env` (0600). `--lan` and
  `--guests` go to `$XDG_RUNTIME_DIR/<unit>.start.env` (`<unit>` = the unit file's name without `.service`): a crash-restart keeps
  them, a reboot forgets them — `--lan` is still per start.
- **A user unit runs while you are logged in**, like any login item. To have it
  from boot without a login: `loginctl enable-linger $USER`.
- **Not covered:** macOS (launchd `KeepAlive`) and Windows are unchanged — the
  detached start, as before; a docker install is not covered either.

`npm run selfhost` still exists and is unchanged — that is the developer path,
for someone who wants the source and the dev stack.

## Updating

`di update` stages the new version to `<v>.partial`, verifies its sha256,
installs dependencies and health-checks it **on a scratch port** before stopping
anything. `current` flips last. Any failure leaves you exactly where you were
and says so. `di update --rollback` returns to `previous`.

### Channels and automatic updates

- `di update --channel stable` (the default) installs the newest published release.
- `di update --channel dev` installs the dev-channel build of the commit **dev.diiii.xyz is serving right now**
  (read from its `/serverXR/api/health`), so this install never runs ahead of or behind the hub. If CI has not
  published that commit yet it says so; run it again in a few minutes. The checksum is verified before anything is
  unpacked.
- No GitHub account is needed, ever: installs download public release files anonymously.
- `di channel dev` remembers the channel; `di channel` shows it.
- `di autoupdate on` installs a systemd **user** timer (Linux) that runs the update every 5 minutes (an install that had it on at 15 is rewritten by its next tick). It skips and
  logs while the CPU package is above 85 C. `di autoupdate status` (and `di status`) show last check, last update and
  last error; the log is `~/.di/logs/autoupdate.log`, one line per run. `di autoupdate off` removes it.
  To run with nobody logged in: `loginctl enable-linger $USER`.
- On a running di an automatic update restarts it, like `di update` does. Keep a show on `stable`, or `autoupdate off`.
- Windows and macOS: not built. The equivalent is a Task Scheduler task or a LaunchAgent running
  `di autoupdate run` every 5 minutes.

Why and the limits: `docs/architecture/decisions/2026-10-05-release-channels.md`.

### What an update actually risks

An update moves two things: the app, and sometimes the shape the work is stored
in. `--rollback` only moves one of them back. Four things stand between an
artist and finding that out afterwards.

**The health check opens your work, not an empty directory.** It used to boot the
staged build against a fresh `mkdtemp`, which proves the binary starts and
nothing else. It now copies the whole data root — database, spaces, assets — lets
the new build open the copy and run its migrations there, and throws the copy
away. A migration that cannot read *your* database fails before the flip, while
the old version is still running. `rehearseAgainst()` in `scripts/di/install.mjs`.

**The database says how far forward it has come.** `SCHEMA_VERSION` in
`serverXR/src/db.js`, written to `PRAGMA user_version` after the migrations run.
A build that cannot read that far **refuses to open the data** rather than
guessing — because the failure mode of guessing is not a crash.
`v2_user_is_unrestricted` rewrote every `spaces = 'null'` (the old spelling of
"unrestricted") into `'[]'` plus a flag; a build from before that reads `'[]'` as
"no access to anything" and locks people out of their own spaces, silently. Bump
`SCHEMA_VERSION` when a change would make an older build MISREAD data — not for
every schema edit, since adding a column is invisible to older code.
`DI_ALLOW_OLDER_CODE=1` opens it anyway, for a recovery that knows the difference.

**A copy is taken before the flip, when the schema moves.** Automatic, into
`~/.di/snapshots/before-<version>-<stamp>/`, and only when the update actually
moves the schema — otherwise there is nothing rollback cannot undo. `di restore
--snapshot` lists them; `di restore --snapshot <name> --yes` puts one back, and
moves what it replaces aside under `replaced-<stamp>` rather than deleting it.

**Rollback refuses to cross a schema boundary**, before moving anything, and
names the snapshot that fixes it:

```
that version is older than your work.
  your work is stored in shape 2; that version reads 1
  the copy taken before that update:  di restore --snapshot before-0.5.0-...
```

And `di update` refuses to walk backwards: a machine ahead of the release feed —
a build installed from a file, an rc, a test install — is told so rather than
downgraded. `--force` if you mean it.

### Updating with no network

```
di update --from ./di-runtime-0.5.0.tar.gz
```

The artifact on a USB stick, at a venue, with nothing to reach. `download()` has
spoken `file://` since the beginning and this document promised the capability,
but no command exposed it until 2026-08-19 — a promise no command keeps is not a
feature. Naming a file skips the feed and the is-this-newer question: someone who
names a file has chosen that file.

### Where versions come from

**Every `dev → main` promotion is tagged**, by `.github/workflows/tag-on-promotion.yml`,
which runs *after* the production deploy succeeds — a tag is a promise that this
code runs, and the honest moment to make it is once it has. It bumps the patch
from the newest tag, unless the commit is already tagged (someone chose a version
on purpose) or a `workflow_dispatch` names one.

It then **calls** `release.yml` rather than letting the tag trigger it: a tag
pushed with `GITHUB_TOKEN` does not fire `on: push: tags`, so waiting would leave
every automatic tag with no artifact behind it — a version that exists and cannot
be installed, which is worse than no version at all.

Tagging this often is only reasonable because the artifact is 3.1 MB. At that
size a release is a small thing to hand someone, and an update over a phone
hotspot at a venue is realistic.

`di up` mentions a newer version in one dim line and never installs it — silent
auto-update mid-gig is how you lose a show. That check runs *after* the app is
already up, swallows every failure, and only looks once a day, so an offline
machine never waits on it and never retries in a loop.

An update can also come from a file rather than a release: `stageVersion` accepts
a `file://` URL, which is how CI drives the real code path without publishing,
and how a venue with no network updates from a USB stick.

**What is actually asserted, on Linux and Windows, on every change** (the
`update` job): install a version, create a canary space with known contents,
update onto a second version, and diff the canary — byte for byte. Then roll
back and diff it again. Then assert `current` is still a *link* and the version
it points at is whole.

That last one is not paranoia. On Windows `current` is a junction, and
`fs.rm(junction, { recursive: true })` deletes **what it points at** — the
installed version. Every removal of a link goes through `unlinkLink()`, which
lstats first, unlinks a link, `rmdir`s only an empty directory, and refuses
anything else rather than deleting it.

Verified by hand as well as in CI, including the failure path: a version that
installs but cannot boot is caught by the scratch-port health check before
anything is stopped, and the artist stays exactly where they were.

## Releasing

`.github/workflows/release.yml` builds and attaches `di-runtime-<version>.tar.gz`
and `checksums.txt` to the GitHub Release — for every `v*` tag a human pushes, and
on demand when `tag-on-promotion.yml` calls it (see "Where versions come from"
above). The installer reads `releases/latest`, so the tag and the artifact
filename must agree — the packer takes the version from the tag, or from the
caller's input, for exactly that reason. Never from `package.json`, which is not
the released number and has read 0.2.0 since v0.2.0.

`release.json` inside the artifact records `version`, `profile` (local or hosted
— two artifacts with the same filename are otherwise indistinguishable) and
`schemaVersion`, which is what `di update` compares against the artist's own
database before it flips anything.

`.github/workflows/install-matrix.yml` is the stranger's-machine test: debian,
ubuntu, fedora, alpine (busybox ash + musl), node 20 (too old) and node 22, plus
an offline job, a Windows job, and a docker-mode job that self-skips while the
images are private.

## Testing a change without publishing a release

```bash
npm run di:pack -- --no-build                 # → dist-runtime/
DI_INSTALL_ARTIFACT=dist-runtime/di-runtime-0.2.0.tar.gz \
DI_INSTALL_VERSION=0.2.0 sh install.sh        # installs that build
DI_INSTALL_DRY=1 sh install.sh                # prints the plan, downloads nothing
DI_HOME=/tmp/di-test node scripts/di/cli.mjs up   # a throwaway install
```

To exercise a real stranger's machine locally:

```bash
podman run --rm --network host \
  -v "$PWD/install.sh:/tmp/install.sh:ro,Z" -v "$PWD/dist-runtime:/artifacts:ro,Z" \
  docker.io/library/debian:12 bash -c \
  'apt-get update -qq && apt-get install -y -qq curl ca-certificates
   DI_INSTALL_ARTIFACT=/artifacts/di-runtime-0.2.0.tar.gz DI_INSTALL_VERSION=0.2.0 sh /tmp/install.sh
   bash -lc "di up --port 4300 --no-open && curl -s -o /dev/null -w %{http_code} http://127.0.0.1:4300/main"'
```

**Use `DI_HOME` with a dot in it.** Three real bugs hid behind test paths that
looked nothing like a real install — see below.

## Things that were learned the hard way

- **`res.sendFile(absolutePath)` 404s under a hidden directory.** `send` applies
  `dotfiles: 'ignore'` to every segment of an absolute path, and the default
  install lives in `~/.di`. The API and static assets keep working, so it reads
  as a routing bug and is not one. Always `sendFile(name, { root })`. The
  contract fixture in `serverXR/src/spaHostingContracts.test.js` lives under a
  hidden directory for this reason.
- **A vendored node has no npm on PATH**, and that machine may have no npm at
  all. Resolve npm as a sibling of the running node, and put that node's
  directory on PATH for the child.
- **nodejs.org publishes no musl build.** Alpine's node comes from
  `unofficial-builds.nodejs.org`, and that binary needs `libstdc++` and `libgcc`,
  which Alpine's base image lacks. The installer prints the `apk add` line rather
  than failing in riddles.
- **Do not stage in `/tmp`.** Renaming from tmpfs into `$HOME` fails with EXDEV.
  Stage in `<versions>/<v>.partial`, on one volume.
- **Do not resolve files relative to a directory you are about to rename.**
- **The installer cannot see the artist's PATH.** It runs from a curl pipe, an
  ssh command or CI, each with its own reduced environment. Ask the login shell
  (`$SHELL -lc 'printf %s "$PATH"'`) instead of reading `process.env.PATH` — a
  shim dropped in a directory that is not really on PATH leaves
  `di: command not found` after an install that reported success. macOS found
  this: `~/.local/bin` existed but was not on the login PATH.
- **A batch file needs CRLF, or cmd.exe eats characters.** LF-only `di.cmd`
  drifts one byte per line and starts running `setlocal` as `etlocal` — it
  reports `di.iiii is not installed here ()` and names nothing that is wrong.
  `.gitattributes` pins `*.cmd` to `eol=crlf`; `scripts/di/shim.test.js` holds
  it. Keep the file pure ASCII too: it is read in the console code page.
- **Windows needed `detached` + `unref` too.** Without them the CLI's own event
  loop never empties, so `di up` starts the server, prints the URL and then
  never gives the prompt back. Nothing fails; the terminal just stops. Both
  Windows jobs now carry `timeout-minutes`, because a hang has to read as a
  failure rather than as a job still running.
- **When the command is renamed, the sentences have to be renamed with it.** The
  installer becomes `dii` if a foreign `di` already owns the name; the shim now
  exports its own basename so every message says the word the artist types.
- **A login zsh never reads `.zshrc`.** It reads `.zprofile` and `.zshenv`, so a
  PATH line in `.zshrc` is missing from exactly the shell an artist opens next.
  Pick the rc file from `$SHELL`, not from which files happen to exist —
  `.zshenv` for zsh, `.bash_profile` before `.bashrc` on macOS.

## Signing in from the terminal

`di login` needs a di newer than 0.4.3: the released 0.4.3 answers
`no such command: login`, and no stable release has it yet. `di --version` shows
which you have. On 0.4.3, everything above works without signing in; see
`docs/ai/public/join.md`.

`di login` signs this machine in once, so `di` and the agents started from it
(`di mcp`, Claude) act as the person in their own spaces — no trip to the
browser for every space. Method and wire format: `docs/architecture/CLI_LOGIN.md`
(the OAuth device flow, RFC 8628, the one `gh auth login` uses).

```
di login                        sign in to dev.diiii.xyz: the terminal shows a code, you type it in the browser you are signed in with
di login --tier prod            another di.iiii of ours   (--to https://example.org for any other)
di whoami                       who this terminal is signed in as, and when the login would end
di logout                       end it on the host and remove it here
di mcp --tier dev               hand dev.diiii.xyz to an agent, as that person
```

- Kept in `~/.config/di/credentials.json` (folder 0700, file 0600, written
  atomically) — the file the SDK already reads: an entry per tier (`dev`, `prod`,
  `local`), and one per origin for any other host. `DI_TOKEN` still wins, for CI.
  The token is never printed and never put in an argument.
- A terminal login can read and edit the person's spaces and projects. It cannot
  publish or delete a space, mint access, or change who owns or edits one: those
  stay in the browser.
- It ends when the person ends it (the list at `/device` on that di.iiii, or
  `di logout`), or after 90 days unused (a year at most). Signing out of the
  browser does not end it.
- Plain http to an address that is not yours is refused unless `--insecure`.
- Not seen yet on any machine but the one it was built on. Windows file
  permissions for the token file are untested.

## Handing it to an agent

`di mcp` speaks MCP over stdio, so Claude — or anything else that speaks it —
can drive this di.iiii with the same moves a person has.

```
claude mcp add di -- di mcp
```

Reading is free. Anything that opens a door — making a space public, minting an
invite, deleting a space — is **refused outright** unless the person who
launched the server set `DI_MCP_ALLOW_PUBLIC=1`, and even then every such call
must carry `confirm: true`. The decision to let an agent publish is made once,
by a human, outside the conversation that would ask for it.

The moves themselves are `sdk/` — one core, used by the library face and the
MCP face alike. `sdk/README.md` has the whole list and the traps it encodes.
The CLI does not run on that core yet; that is its own change.

## Not here yet

`di venue` with a QR for the room (phase 3) and the VJ output nodes (phase 4).

`di sync` (phase 2) has landed — `di link` verifies a sync key against the
remote and stores it 0600 with a ledger, `di sync <space>` reads both sides
verbatim-or-refuses, and a diverged pair is refused in both directions. What
made it hard was real and is fixed: `PUT /scene` replaced a space wholesale and
wiped its op-log both ways, and `GET /scene` returned a rendering rather than
the stored scene, so pull-then-push permanently deleted upstream entries this
machine had merely not downloaded.
