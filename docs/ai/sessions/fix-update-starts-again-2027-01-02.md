## 2027-01-02 — di starts again after an update on a busy machine

- Seen on a laptop at 99 C: the update stopped the running di and did not start it again. The health check gives up after
  2 seconds, so a server too busy to answer read as "not running".
- Update, `di open --force`, `di restore` and `di service install`/`remove` now ask one question before they stop it,
  `howItStands` (`scripts/di/cli.mjs`): the process table and systemd count (and docker's own answer), not only the health check.
- It comes back on the terms it had: open to the room (`--lan`) AND visitors as guests (`--guests`). Before, only `--lan` came
  back, so a server with guests came back open to everybody as the owner. The start writes its terms down
  (`run/server.terms.json`, or systemd's start file); a server of an older di is asked; one that cannot answer comes back for
  this machine only, and the command says so.
- An old pid file whose number belongs to another program now is no longer taken for a running di (that program was ended).
- A server that ran before and is only slow to answer after the restart is left running, also when it died once and systemd has
  it up again; before, it was stopped after 30 seconds. A start typed by a person keeps the old rule.
- A slow `--lan` start publishes its `di.local` name before it waits for the answer.
- `scripts/di/comesBack.test.js` runs real updates: over a server that never answers, with guests, off, started by an older di, with another
  program's number in the pid file.
- The row for the tool ring now says "a page" (a di window or a web page), on its settings page and in the wiki.
- A test of that page once saved over the real ring of the person at the computer. Saving (and "back") now refuses a page a
  program drives (`navigator.webdriver`, a headless browser) and a copy of the page served on another port than the server's;
  reading and drawing stay open, and a server with a ring folder of its own (`DI_TOOL_RING_CONFIG`) takes every save.
- Docker only with a stand-in `docker` that starts the small server; a real docker install, macOS and Windows were not tried.
- Not done: the update that brings this fix is still run by the old code. The trial start of a new version picks its port
  by the clock, not a free one (`smokeTest` in `install.mjs`), as before.
