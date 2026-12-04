# share-wires — step 2 of SPEC_machine_share.md (wires between machines)

Owner ask (2026-12-04): his machines as one system; example the capture card on studio-mac full screen on aylmo's TV
"MT5531" (DP-3). He said "yes, show it on the tv when ready", then "move work to cloud and turn off we go hayfilm".

## Done (work in progress, not reviewed)
- `serverXR/src/machines/wires.js`: a wire `{from: camera, to: screen}` → each machine writes its own half as a systemd
  user unit (`di-wire-<id>-send|show.service`, Restart=always, enabled), removes cut ones; status live/starting/failed.
- `serverXR/src/machines/picture-wire.sh`: send = ffmpeg VAAPI MJPEG→H.264 8M → SRT caller (120 ms, pkt 1128);
  show = gst srtsrc → nvh264dec → waylandsink fullscreen-output; probe = delay from the card's own frame time.
- Tests `wires.test.js` 5/5.
- Live run 2026-12-04 19:46: TV full screen ("on screen 0 full screen [1536, 864]"), 279 frames / 0 dropped, delay
  median 280 ms minus clock offset 21 ms ≈ 257 ms card → decoded on aylmo. Wire cut again when the owner left.

## Open (next)
- Store wires per space (routes + machines/sync carries them; newest wins), apply on change.
- Desk: send a camera to a screen, see live/failed, cut.
- studio-mac has no installed di: install (START-HERE door 1/2) and follow aylmo's space so it runs its own half.
- Fresh review, full test run, PR to dev (step 1 is PR #1423, separate).
