## 2026-12-24 — Admin, Tool ring: the shut door names the Tool ring window too

- Admin, Tool ring on a di that cannot set the ring (status 404): the sentence said the ring is set "only in your own di on this computer"; since di-atlas #489 the Tool ring window in the launcher sets it too. The sentence, the one for a refused address (403) and the Wiki article now name both. Tests: `npx vitest run serverXR/src/toolRing.test.js src/components/preferences/ToolRingSection.test.jsx src/components/PreferencesPage.test.jsx` (25 passed). See known-fixes.
