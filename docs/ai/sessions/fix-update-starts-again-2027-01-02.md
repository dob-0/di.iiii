## 2027-01-02 — di starts again after an update on a busy machine

- Seen on a laptop at 99 C: the update stopped the running di and did not start it again. The health check gives up after
  2 seconds, so a server too busy to answer read as "not running".
- Update, `di open --force`, `di restore` and `di service install`/`remove` now ask one question before they stop it,
  `howItStands` (`scripts/di/cli.mjs`): the process table and systemd count, not only the health check. Whether it was open
  to the room (`--lan`) is read from `/proc` when the server is too busy to say it; where that list does not exist it comes
  back for this machine only.
- A server that ran before and is only slow to answer after the restart is left running; before, it was stopped after
  30 seconds. A start typed by a person keeps the old rule.
- `scripts/di/comesBack.test.js` runs a real update over a server that never answers: red on the old code, green now.
- The row for the tool ring now says "a page" (a di window or a web page), on its settings page and in the wiki.
- Not done: the update that brings this fix is still run by the old code. The trial start of a new version picks its port
  by the clock, not a free one (`smokeTest` in `install.mjs`), as before.
