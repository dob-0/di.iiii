# Light — what is proven, and where

One row per feature. A feature is **proven** when its automated gate passed AND it was looked at once on a named device.
`tools/proven.js` reads this table: for each row it runs `git diff --quiet <proven commit>..HEAD -- <files watched>`.
Nothing changed → "proven, untouched", the gate is skipped. Something changed → the gate runs again and the look is owed again.

```
node serverXR/src/lighting/tools/proven.js            # list every row: untouched / changed / owed
node serverXR/src/lighting/tools/proven.js --run      # re-run the gate of every changed row only
```

Method: change-based test selection (Google, "Taming Google-scale continuous testing", 2017; Fowler, "Test Impact Analysis").
A row is added or its commit moved ONLY by the person or agent who ran the gate and saw the look, with the evidence link.
Format: cells split by ` | `; "files watched" are git pathspecs from the repo root, space separated; `-` = no commit yet (owed).

| feature | gate | look (device · page) | proven | by | files watched | evidence |
|---|---|---|---|---|---|---|
| desk core | `node serverXR/src/lighting/tests/test.js` | MOLEN hall rig · `/light` | 2026-10-17 fcc122dabc3d372606ebb5385fadf8ca1396a381 | MOLEN night, 17 Oct | serverXR/src/lighting :(exclude)serverXR/src/lighting/PROVEN.md :(exclude)serverXR/src/lighting/tools :(exclude)serverXR/src/lighting/lighting.test.js | docs/molen/MOLEN.md; docs/molen/devices/audit-loop.md |
| laser | `npx vitest run src/laser` (cwd serverXR) | LaserCube on the MOLEN rig · Laser Out | 2026-10-17 8f67adff9cdc883a8b9c9237367a9481d2df22c5 | MOLEN night, 17 Oct | serverXR/src/laser | docs/molen/devices/lasercube.md; docs/molen/devices/laser-swap-2026-10-17.json |
