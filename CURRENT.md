# Current State

**Every AI reads this before anything else. ≤50 lines. Read in full.**
Updated at the end of every session. Replace content — do not append.

active_branch: dev
lanes: `dev` → dev.diiii.xyz (rehearsal) · `main` → diiii.xyz (live)

---

No commit SHAs or branch positions below — run `npm run state` for those; see
`docs/ai/golden_rules.md` for why. Agents share this tree: **stage explicit paths**.

## Last session

- Monitor: Machines brain block, Usage tab (AI week across machines), Models Colab tab, and Chats tab (live tmux terminals, per-chat questions on top, Yes/No taps)
- `dev:quest`: run the dev server inside a Meta Quest over adb
- Approve tap (`/yes`), CLI owner doors (`di login` / `di connect`), and `/<space>/create` open models
- Mapping desk studio effects, zoomed-out readable node cards, and desktop tab/link fixes
- …and 406 more folded notes, each in full in PROGRESS.md

Full detail: `PROGRESS.md`.

## What works

Studio (six panels + phone), Raw, WCC, viewer, local personal installs (`http://diiii.localhost/`), Monitor, Approve tap, `/<space>/create`, Follow sync, Lighting/Laser/Mapping desks, auth (session-cookie, roles, OAuth-first) + open-space/sandbox grants, Open Jam and vanity links.

## Open

- **Tiers:** `dev.diiii.xyz` tracks `dev` on every green run; live `diiii.xyz` remains on its standby release until promoted on the owner's word. Port 443 on local installs uses `setcap` on the Node binary (a Node upgrade wipes it).
- **Five projects reference assets no tier holds** — `open/front-room`, `front-room-light`, `look-signal`, `look-night`, `look-paper`, uuid ids from before content addressing (gated by `npm run assets:audit`).
- **`algovrithm` waits on one word** — `src/algoVrithm/` owns that route before space lookup, making the space row unreachable. `the-light-put-back` is public on prod; its master photographs still live outside the repo.
- **Follow (`serverXR/src/follow/assets.js`)** carries project files both ways; space-scene files and legacy uuid-id files are still uncarried (`di follows` counts them).
- **Open Jam** — `/open_jam` still opens the editor; repointing the printed QR or adding a `/open/jam` door waits on the owner.
- **Front door & UI debt:** `main` room auto-frame (`0.8,0.45,1`) and payload weight; bare phone canvas exit; 3D eye-level text; `main/privacy` url; CSS spine debt in `src/styles/spine.test.js`.
- **Owner items:** staging Google OAuth secret parked; per-space byte quota unset; `wcc` dual naming; `LIVE_API_URL` inconsistency across scripts.
- **Dev note folding:** CI's fold push is refused by `dev`'s branch protection (GH006); run `npm run land:branch` (`chore/fold-notes-*`) and open a PR into `dev`. Trim this file at every land — the 50-line limit fails the deploy.
- **Flaky tests:** `httpContracts.test.js` and CI-only `SpaceHub.test.jsx` preview-stub timing — rerun before trusting a red.

## Deploy & validation — [docs/ai/known-fixes.md](docs/ai/known-fixes.md), check before any bug hunt

```bash
gh pr create --base dev    # → dev tier once merged · prod: a release, only by the owner's word (docs/ai/deploy.md)
npm run lint && npm run build && npm run test -- --run && npm run test:server-contracts
```
