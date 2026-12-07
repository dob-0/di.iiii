## Automatic updates wait for a dark desk; hand updates queue (2026-12-07)

Owner 12-07 (N8806-N8808): "and it not fix", "why we still have the gaps and bags.... like that", and yes to a step that installs every merged change on his laptop automatically.
Measured: the laptop was 5 merges behind dev (#1434-#1437) at 17:48; `di autoupdate status` off since 2026-11-26 (switched off for the Reika show).
Change: autoupdate holds while the light desk lights a rig or plays its cue list (`deskLit`, desk summary `output.answering`); hand `di update` waits in one queue (`waitForUpdateLock`).
Limit: an Art-Net node that never answers ArtPoll is not seen as a rig.
Tests: scripts/di/autoupdateDesk.test.js, scripts/di/autoupdate.test.js, scripts/di/updateGuard.test.js.
