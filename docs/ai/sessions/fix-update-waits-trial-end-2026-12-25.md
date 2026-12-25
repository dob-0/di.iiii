## 2026-12-25 — an update waits for its trial server to end

- On Windows an update could stop at its last step: `EBUSY` on the trial copy's database, then `EPERM` on the rename of the new version's folder (install matrix, "update keeps the work", 22ad25777).
- Cause: `smokeTest()` told the trial server to end and did not wait; Windows keeps the folder and the open files of a program that still runs.
- Now it waits until the server is gone (at most 10 s), and `activate()` asks for the rename again for up to 15 s while something holds the folder. Any other fault is said at once.
- When it did stop, the old version stayed in place and working.
- Guard: `scripts/di/activateRetry.test.js`.
