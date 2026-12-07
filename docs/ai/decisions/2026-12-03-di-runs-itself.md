# 2026-12-03 — di runs itself, on every layer, and keeps its promise

Owner, 2026-12-03 (chat): an analog artist — someone who will not open a
terminal or edit a file — installs di from one link and it keeps itself
working: starts, heals, updates, finds a model, asks for help only when it
must. "We go out of the web, so we need to think well." "Go with the promise
… modify it so we are extended." di should be a tool for multimedia artists
that uses every layer it can, and the good parts of the web.

This extends [THREE_DISTANCES.md](../../architecture/THREE_DISTANCES.md)
(this machine · this network · the world). It does not replace it.

## Decision

### 1. The browser stays the interface

Everything an artist sees is the studio in a browser, local or hosted. No
native rebuild of any panel. What runs outside the browser is only what keeps
di alive and what the web cannot reach.

### 2. Every layer, each doing what only it can

| Layer | What only it can do | Exists today |
|---|---|---|
| the web (diiii.xyz) | share by address, open on any phone, sync between installs | yes |
| the browser | the studio, XR, WebGPU models, camera | yes |
| this machine — server | files, show, light desk, NDI, offline | yes (`di up`) |
| this machine — supervisor | start at login, heal, update, model, report | Linux only |
| this machine — tray | one dot: green/amber/red, open, restart, send report | no |
| this network | Art-Net/sACN, stages, other installs, phones on the wifi | yes |
| models | keeper, LM Studio/Ollama/Jan, artist's Claude, studio server | partly (PR #1418) |

A feature lives in the lowest layer that can do it, and the layers above
degrade to a sentence, never to a silent failure.

### 3. One supervisor, written once

`di supervise` — Node, like the rest of the CLI — is the only long-running
thing the OS starts. It owns: start the server, health checks, restart with
backoff, `di update` with its existing stage → rehearse → backup → flip →
rollback, the model, and problem reports. The per-OS part is only "start
`di supervise` at login", a few lines each:

- Linux: the systemd user units that exist (`service.mjs`, `autoupdate.mjs`)
- macOS: a launchd LaunchAgent in `~/Library/LaunchAgents` (KeepAlive, RunAtLoad)
- Windows: a Task Scheduler task at logon for the current user, restart on failure

No administrator rights on any OS. Everything under `~/.di`.

### 4. The promise, extended — not dropped

The keeper's promise ("nothing is downloaded until that command is typed")
stays a promise of consent. What changes is the shape of the yes, and what one
yes may cover:

> **di asks once, in the studio, in plain words — what, how big, why. One yes
> covers that thing and its updates, nothing else. It downloads only on a
> network the artist did not mark as metered, only with room to spare, resumes
> by itself, and says when it is done. Every yes is listed in one place and
> can be taken back there, and taking it back removes the files.**

So: a button replaces the typed command; the yes is per thing (the keeper,
the guide model, NDI), never a blanket; the daily version check stays the
only request di makes without one.

### 5. Hard limits (on someone's own computer)

- never administrator rights; never write outside `~/.di` and the OS's own
  per-user autostart place
- every download checked against a checksum published from a different
  endpoint (as the keeper already is)
- the AI guide gets di's own tools only — no shell, no file access; making a
  space public, minting an invite, deleting a space still need a human's yes
- a problem report is sent only with the artist's yes, shows what it
  contains first, and carries no project content

### 6. The OS will ask — di explains it first

These prompts cannot be avoided, only prepared for. For each, di detects the
state and shows one sentence with a picture of the button:

- macOS Local Network permission — the first Art-Net packet; "Don't Allow"
  silences the desk
- Windows Defender Firewall — the first listen on the LAN
- unsigned app warnings (Gatekeeper, SmartScreen) — until installers are signed
- antivirus flags on the llama.cpp binary

## Order of work

1. `di supervise` + macOS LaunchAgent + Windows logon task (Linux keeps its units)
2. the self-check loop: server, model, disk, network, desk output — fix what it
   can, say one sentence when it cannot
3. the consent panel: every yes in one place, the keeper as its first entry
4. the tray dot (Tauri, optional)
5. the guide in di's own chat (roadmap step B, `docs/roadmaps/ARTIST_AI_PATH.md`)
6. signed installers for one link, one double-click

## Not decided (owner's call)

- signing budget (Apple Developer Program, a Windows code-signing certificate)
- where problem reports go, and who reads them
- whether the tray ships in the first installer or after
