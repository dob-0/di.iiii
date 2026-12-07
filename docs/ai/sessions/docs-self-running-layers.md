## 2026-12-03 — decision: di runs itself on every layer, and the download promise becomes a promise of consent

- Owner asked that di keep itself working for analog artists, outside the web too, keeping the keeper's promise but extending it.
- Decision record: `docs/ai/decisions/2026-12-03-di-runs-itself.md` — the browser stays the interface; one Node supervisor (`di supervise`) with a few lines per OS to start it (systemd / launchd LaunchAgent / Task Scheduler at logon); consent per thing, given by a button, listed in one place and revocable; hard limits (no admin, only `~/.di`, checksums, guide without shell); the OS prompts di must explain (macOS Local Network, Windows firewall, Gatekeeper/SmartScreen, antivirus).
- Docs only. Nothing built yet; order of work is in the record.
