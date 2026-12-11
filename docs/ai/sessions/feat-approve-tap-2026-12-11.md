# feat/approve-tap-2026-12-11

## The approve tap: an agent's door step waits for your yes on /yes (owner N9157, N9159)

- Why: a terminal login (`di login`) is refused every door-opening step (cliTokenGate.js), so the owner's hand meant browser
  clicks. Now the agent ASKS (`X-Di-Ask: yes` on the same request); the gate answers 202 itself and nothing reaches the route.
- Where it waits: `/yes` (src/pages/YesPage.jsx) for the same account, signed in; di.net (the console) when one is configured.
- What runs: only after the yes, as that account, re-checked then (approvalGate.decideAsk / pickupAsk). First kinds:
  `ask.project.trash`, `ask.space.join-code` (four words handed to the asking terminal once, on pickup, never stored).
- State: sketch stage (B6) — waiting for the owner's yes on the look; tests and docs/architecture/APPROVE_TAP.md follow.
