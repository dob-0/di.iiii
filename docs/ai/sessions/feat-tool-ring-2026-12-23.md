## 2026-12-23 — Admin → Tool ring: the ring at your pointer is set from di

- Owner N11507 "i think we can have it as app and customzible where u can set what u want", N11509 "yes make the full tests and full usable thing".
- New section in Admin (Operate): which tools are on the ring, their order and names, your own tools (web page, program, desktop), the button that opens it. The picture is drawn by the ring itself (`di-tool-ring settings draw`), so the page never redraws the ring's look.
- Server: `serverXR/src/toolRing.js` runs one program with a fixed verb (get, set, draw, back), settings on stdin; `routes/toolRingRoutes.js` has the same strict local door as the Models tab. Four catalogue entries.
- Nothing changes on the ring until Save; the save before is one press away. The section is listed only where the ring is installed.
- The ring's own half (settings file, checks, drawing) is in di-atlas `tools/di-tool-ring`; without it the page says the ring here is an older one.
- Tests: `serverXR/src/toolRing.test.js`, `src/components/preferences/ToolRingSection.test.jsx`.
