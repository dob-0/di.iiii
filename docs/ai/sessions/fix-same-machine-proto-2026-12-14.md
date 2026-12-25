# fix/same-machine-proto-2026-12-14

## 2026-12-14 — the address router's scheme note alone is not a proxy (owner N9429)

Owner 2026-12-14 N9429: "yes fix the guard". After the Models tab (#1452) was installed, its door and the chat terminals'
door answered 403 "same machine only" at http://diiii.localhost on the owner's laptop: the address router there forwards a
loopback browser with only `X-Forwarded-Proto: http` (kept on purpose for sign-in callbacks), and the strict same-machine test
counts any `x-forwarded-*` header as a proxy. Measured: direct "200", the same request plus X-Forwarded-Proto "403".

- `localRuntimeGuard.isOwnerAtMachineRequest`: loopback peer, no client mark (X-Forwarded-For/-Host/-Port…, Forwarded, Via,
  X-Real-IP, CF-Connecting-IP, Tailscale-User-Login…), no TRUST_PROXY; X-Forwarded-Proto alone allowed.
- Used by the chat terminals' door and the Models door only. The laser door keeps the strict test (review round 2, 2026-10-14).
- Tests: the scheme note alone passes on both doors; with any client mark still 403; the laser "X-Forwarded-Proto alone" case
  stays refused. Control: the new tests fail on the old guard (2 failed).
- Fresh Opus review: READY, no must-fix. Its hardening taken: only the router's exact value `http` passes (a TLS-offload door
  hand-setting `https` with no client mark still refuses); unit tests for another peer, https, an extra X-Forwarded-Port and
  TRUST_PROXY; the chat terminals' header comment no longer says "the lasers' rule"; the strict list is marked "never sync down".
