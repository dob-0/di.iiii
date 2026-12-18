## 2026-12-18 — di desktop app: one main app, one test app (N10668)

Owner: many di apps open; a new build does not update the running one and the old ones never close.

Found (the laptop, checked before 21:08): two di-desktop apps at once (their start times 19:35:14 and 20:40:58 from ps, separate AppImage mounts); 11 `di-desktop-custom-<hash>` profiles, one per dev address. Cause: one profile per address = one app per dev copy; and a second start of a running profile is handed to the OLD app, so a newer build never runs.

Change (desktop/src/policy.js `takeoverOf`, `readBuild`; desktop/src/main.js second-instance):
- every address that is not prod/dev/local is the one test app, profile `di-desktop-test`;
- a newer main build (CI stamp `src/build.json`, written by the "Build stamp" step) takes the running app's place: tabs saved, it quits, `app.relaunch` starts the new build (the .AppImage path from `APPIMAGE`, not its mount);
- a new test build or another address replaces the running test app;
- never while a live desk is locked or a show window is up (said on stderr).
Old `di-desktop-custom-*` profiles are left on disk (deleting is the owner's).

Tests: `node --test test/policy.check.js` 13/13. Agent-screen run of the CI AppImage: see the PR.

### Round 2 (after the fresh review said no)
Review must-fix: main/test by address put his dev-copy apps in the test slot; parallel starts could open two; old env carried. Now:
- test app only by `--test` / `DI_DESKTOP_TEST=1`; a dev copy without it opens as a tab in the main local di;
- main never restarted: a newer build is armed for its quit (will-quit -> app.relaunch, not on shut down);
- one takeover at a time (`takingOver`, `relaunched`); the new start's argv, cwd and DI_DESKTOP_* are used.
