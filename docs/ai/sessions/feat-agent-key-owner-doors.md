## 2026-12-07 — terminal login: the owner doors (invite, rename, let go of the keep, trash a space you own)

- The owner asked that his own agent, signed in by `di login`, do the space moves he otherwise did by hand
  ("i dont want to do the manually steps", N8781; "lets change the system", N8783; "fix and make all right", N8798).
- `serverXR/src/cliTokenGate.js` now lets four `reach: public` moves pass for a terminal login: mint an invite,
  rename (PATCH with only `label`/`blurb`), let go of the keep (PATCH with only `permanent: false`), and trash
  (DELETE, soft, 30 days). The route handlers still require the caller to own the space; an admin account's key is
  capped to editor and is refused on spaces it does not own. The trash door also passes the one below-root rule
  for the same path. Each pass logs `[cli-token] owner-door` once the token is known live.
- `DI_CLI_OWNER_DOORS=off` shuts all four again. Never through a key: making anything public, purge, owner change,
  setting `permanent`, sharing keys, accounts, sign-in.
- `serverXR/src/routes/spaceRoutes.js`: a non-admin owner may clear `permanent` on their own space (never set it).
- Tests: gate unit tests (the doors, the switch, a probe) and contract tests (non-owner refused at the handler;
  owner invites, renames, unkeeps and trashes; the switch). Docs: CLI_LOGIN.md, SPEC_agent_door.md §6.
- Open: if the approval gate is on for a tier, unkeep and trash answer 202 and wait for an approval tap.
