## 2026-12-02 — a new world behind ?world=new, built from R3F + drei + three

- New `src/world/` (NewWorld.jsx, WorldPost.jsx, worldData.js, world.css): the front page with `?world=new` becomes one walk through every image of the `main` room, ending at its portals. Without the switch the page and its room are unchanged; the new default only by the owner's word.
- Pieces taken: drei ScrollControls/useScroll (scroll is the walk), MeshReflectorMaterial (dark mirror floor), MeshPortalMaterial (doors; click blends in, then the space opens), Text/troika (scramble-in words), Float, Sparkles, PerformanceMonitor; three's EffectComposer + UnrealBloomPass + OutputPass + a vignette/grain ShaderPass.
- drei's Image has no fog chunk, so the pages use a small fog-aware ShaderMaterial with the same grey-until-hover / lift / zoom idea; a page's texture exists only near the walker (76 × 1500² would hold ~900 MB of video memory).
- Read-only: GET /api/spaces and the main document. The only POST seen in the browser is the app-wide anonymous /api/track beacon from src/index.jsx, not this code.
- Measured on the agent browser, 1536×864 and 390×844: 60 fps at start, mid-walk and at the doors; 0 console errors; nothing out of the screen. Tests: src/world 11 new, src/landing + src/world 294 pass.
- Not done: the owner has not seen it; no name per work (the document holds only 1.webp..77.webp), so a work shows its number; door insides are a shared shape, not each space's own picture.

## Round 2 (2026-12-03)
Reviewer FIX FIRST: the heart from the document, exact white and cyan (flat + troika linear cyan), doors show their own names, footer shade, lit-while-whole works, phone poses. Handover: ~/work/agent-reports-2026-12-02/world/HANDOVER-world-r3f.md

## Round 3 (2026-12-03)
REVIEW-2: heart stood up with a glossy black body and cyan rim, caption "Yeva — heart"; doors with full cyan frames, glow and sparks; white slide margins trimmed; line fades while focused.
