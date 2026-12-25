# Artist AI path — one link, a guide that leads, nothing to configure

Owner request, 2026-12-03: an analog artist — someone who will not open a
terminal or edit a file — gets di.iiii and an AI that helps them, from one link,
and can later connect whatever they want. Max automation, plain words when
something breaks, and nothing that a third party can switch off.

## The rule this follows

Depend only on what di owns or what cannot be taken back: our code, open-weight
model files pinned by checksum (Apache-2.0), and our own server. Free cloud
tiers and other companies' apps are optional extras, never the floor (Gemini
CLI's free tier was cut ~50× and its repo stopped serving in June 2026).

## The fallback chain (each step works without the ones before it)

1. the artist's own Claude — key in the account menu, or the `claude` login
2. the di.studio model server — no key, no account (step D)
3. a model on this computer — the keeper, LM Studio, Ollama or Jan, found by itself
4. offline — the small keeper, which answers but does not drive tools

`aiChatRoutes.js` already walks 1 → 3 → 4 and falls through on a network
failure. Step 2 slots in between.

## Steps

- **A — found, not configured. DONE (this change).** `serverXR/src/localModelDetect.js`:
  with LLM_BASE_URL unset, the local operator's chat asks the keeper (8099),
  LM Studio (1234), Ollama (11434) and Jan (1337) for `/v1/models` and uses the
  first chat model. Cached 30 s found / 10 s missing; `DI_LOCAL_MODEL_DETECT=0`
  turns it off; a named LLM_BASE_URL always wins.

- **B — the guide lives in di, not in OpenCode.** Give the chat the same tools
  `di mcp` exposes (make a space, make a project, open the desk, import a scan),
  private moves only, the MCP's existing confirm rule for public ones. No shell,
  no file edits. A first-run greeting in hy / ru / en. OpenCode stays an
  optional extra for technical people.

- **C — two keeper sizes.** Keep granite-4.0-h-1b as the floor. Add a "guide"
  model (~4–8B, Apache-2.0) for machines with ≥16 GB RAM, picked by the same
  12-request bench as the keeper plus multi-step tool calls. `di keeper get`
  chooses by RAM. Still nothing downloaded without a yes — but the yes becomes a
  button in the studio, with a progress bar and a resumable download.

- **D — the di.studio model server.** One GPU machine running an open model
  (llama.cpp or vLLM). Installs authenticate with the Ed25519 `install.key`
  they already have for the name broker (`brokerClient.mjs`). Rate limit per
  install. Cost: hardware, power, uptime.

- **E — one link, one double-click.** diiii.xyz/get detects the OS and offers a
  signed installer (macOS notarised; Windows signed) that runs install.sh /
  install.ps1 silently, then `di up`, then opens the studio. Without signing,
  the OS warnings stop an analog artist; budget ~$99/yr Apple + a Windows cert.

- **F — errors in one sentence, one button.** No internet → "Try again". Disk
  full → "Open storage settings". Bad checksum → re-download silently. Helper
  stopped → "Wake up" (restarts llama.cpp). Anything else → "Send this to
  di.studio": `di status` + logs packed into one file to send by messenger.

## Not decided (owner's call)

- whether the first-run guide may use a free cloud model when step D is not up
- the size and licence of the "guide" model (bench first)
- who pays for step D and signing in step E
