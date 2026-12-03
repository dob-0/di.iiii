# Web chat handover — connecting artists and models, di runs itself (2026-12-03)

A claude.ai chat (mobile, session `session_01VvbvPBKcqLW7U4nHMM4R8Y`), 2026-12-03
02:32–16:14 Asia/Yerevan. Written for the aylmo chat because `claude --teleport`
could not load this session's history.

## The owner's messages, verbatim, in order

1. im looking cli free open model
2. I want to know what is best for di.iiii that i can easy connect artist
3. i want to free way to install i mean light desk and other
4. i mean di light studio
5. imagine it's someone who can't do the manually thign and mb there are error and person who's install imagine that's analog artist
6. mmm i mean we can have one link which install and connect to the open code and agent will lead then they can connect what's they want
7. what alternative we can have for permanent solution
8. yes i want that we can fully cover but and also max automate and make simple that we can easily connect artists and the PC's
9. we need to full auto i mean di will self working fully
10. can we have both and we go out of the web right so we need to think well
11. i want to go with promise so we can modify it so we are extended and di use the every kind of way be tool for multidia artist and we can use the all good parts from the web and the not only full full every layer that we can be
12. how can we move this chat to cli

## How the conversation went

- 1: general answer — free CLI agents (OpenCode, Aider, Qwen Code, Crush) with
  Ollama; Gemini CLI flagged as shut down in June 2026.
- 2: for a web platform: WebLLM in the browser, Ollama on the machine, or the
  artist's own key, all through one OpenAI-compatible slot.
- 3–4: free desktop runners (LM Studio, Jan, Ollama, GPT4All); then found di
  already has it: `di keeper get` (granite-4.0-h-1b + llama.cpp, sets
  LLM_BASE_URL) and `serverXR/src/localModelClient.js`.
- 5: the analog-artist path: one download, one double-click, a button instead
  of a command, one sentence + one button per error; code signing named as the
  hard part (Gatekeeper / SmartScreen).
- 6: OpenCode's built-in web UI + `di mcp` + a "di guide" agent could do it;
  caveats: first conversation needs internet (1B keeper too weak for tools),
  OpenCode can run shell — restrict to di's MCP, installer still needs signing.
- 7: permanent = depend only on what di owns or cannot be taken back: guide
  built into di's own chat, open-weight models pinned by checksum, a di.studio
  model server; fallback chain artist's Claude → studio server → local guide
  model → offline keeper.
- 9: inventory: `di autoupdate`, `di service`, `di stage` already self-run —
  Linux only. Missing: macOS/Windows, a self-check loop, model set up by
  itself, problem reports.
- 10: design: browser stays the interface; one Node supervisor with a few
  lines per OS to start it; optional tray (Tauri); hard limits; OS prompts to
  explain first (macOS Local Network, Windows firewall, antivirus).
- 12: pointed to `claude --teleport session_01VvbvPBKcqLW7U4nHMM4R8Y`.

## Decided

- Keep the keeper's download promise as a promise of **consent**, extended
  (message 11): asked once in the studio in plain words, per thing, on a
  non-metered network with room to spare, resumable, listed in one place,
  revocable (removes the files).
- di uses every layer — web, browser, local server, supervisor, tray, network,
  models — each doing only what it alone can; the browser stays the interface.
- The AI guide lives in di's own chat with di's tools only (no shell);
  publishing, invites and deleting still need a human. OpenCode is an optional
  extra, not the floor.

## Built

- **PR #1418** `feat/ai-local-autodetect` → dev: `serverXR/src/localModelDetect.js`
  (+ test). With LLM_BASE_URL unset, the local operator's chat probes loopback
  `/v1/models` on 8099 keeper, 1234 LM Studio, 11434 Ollama, 1337 Jan; first
  chat model wins; cached 30 s / 10 s; `DI_LOCAL_MODEL_DETECT=0` off; a named
  LLM_BASE_URL wins. `aiChatRoutes.js` passes the found address as `env`. Wiki
  "Chat with Claude" updated. Roadmap `docs/roadmaps/ARTIST_AI_PATH.md` (steps
  B–F). Session note included.
- **PR #1419** `docs/self-running-layers` → dev: decision record
  `docs/ai/decisions/2026-12-03-di-runs-itself.md`. Docs only.

## Open

- PR #1418: `npm run test:server-contracts` did not run in the cloud
  (`Cannot find module 'dotenv'`, same on a clean tree) — run on aylmo. Not yet
  tried against a real LM Studio / Ollama. Risk: another program on 1234 or
  1337 answering `/v1/models` would be taken for a model.
- PR #1419: worth Gevorg's read before merge (it changes a product promise).
- Next build step offered, not started: `di supervise` + macOS LaunchAgent +
  Windows logon task.
- Owner's calls: signing budget (Apple Developer Program, Windows cert); where
  problem reports go; tray in the first installer or later; whether the
  first-run guide may use a free cloud model; which "guide" model (bench
  first); who pays for a di.studio model server.
