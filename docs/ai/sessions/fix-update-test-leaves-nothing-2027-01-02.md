## 2027-01-02 — the update test no longer announces di.local to the wifi

- `scripts/di/comesBack.test.js` starts di open to the room, and that starts `avahi-publish`: "di.local is this machine", said to
  the whole network by a program that outlives the server. The test ended its servers but not that program; eight runs left 16 alive.
- The test now puts a stand-in announcer first in the path that always fails, so di takes the machine for one without it. After
  the last test it ends any announcer a test home still holds, and fails.
- A test that starts di with `--lan` needs the same stand-in. Only the test changed, nothing in di itself.
