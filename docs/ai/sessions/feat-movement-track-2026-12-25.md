## 2026-12-25 — A look of the light desk can carry 16-bit motor paths, so slow moves glide

- Seen on a rig of 33 moving lamps: slow pans and tilts went in small jumps. A step holds whole numbers, one of them is 1 to 2
  degrees on a head, and the blend between steps is rounded again.
- A look may carry `moves`: one path per lamp and axis, 16 bit, up to 1024 points in a loop, played on the look's own clock
  (`serverXR/src/lighting/moveTrack.js`, called from `looks.js`). The desk writes the coarse and the fine byte in every frame; a
  layer fade treats both as one number.
- A look without `moves` never reaches the new code. A desk without the file drops the field and plays the steps, so a show file
  goes both ways.
- Measured with 160 looks on one rig: 6.05 jumps a second before, 0.01 after; one frame 0.81 ms before, 0.89 after.
- Not done: the desk has no editor for a path. Pan or tilt changed in a step does not move a lamp that has a path; its trim does.
- Seen on the way, not changed here: the desk counts the place in a loop from 1970 (`epoch` 0), so any new tempo or layer speed
  throws a running look to another place. A controller program can hide it by sending only speeds that keep the place; the right
  repair belongs into the desk.
- Tests: `npx vitest run serverXR/src/lighting src/wiki`.
