## 2026-12-05 — spaces/ holds only public spaces: three private spaces' snapshots leave the public repo
- Audit of every folder under spaces/ against the three info layers rule and each space's live door
  (anonymous GET /api/spaces/<id> on the local install, the dev tier and prod; read only).
- Three folders were snapshots of spaces that are private on the tiers that hold them: a client camp
  (its page, partner credits, the kids' names, a real building survey with a business contact), a kids'
  room, and a work made of someone else's photographs (its own README said the space is private).
  They are removed here; the originals are kept whole in the studio's private layer.
- New `spaces/layers.test.mjs`: every folder under spaces/ must be a declared public space or be named
  with the reason it is public. It failed on exactly those three folders before the removal; passes now.
- Not changed: the network people pages (public on purpose, owner's decision), live tiers (a space
  that is public on dev but private elsewhere is reported to the owner, not flipped here), git history.
- Undone: the four test files of the removed camp tools no longer run in this repo's vitest (they
  went with the code they test).
