# fix/desktop-page-links — links inside a code page open (2026-12-08)

## Why
Owner N8932: in the di app the links of a page could not be opened.

## Cause (reproduced)
A code page is a sandboxed iframe in a process of its own. Electron's `input-event` reports the main frame only, so the
external gate (`desktop/src/handlers.js`) saw no press and logged `refused to open … (no recent click or key)`.

## Change
`desktop/src/pageInput.js`: the preload of page views; an inner frame sends `di-page-input` on a trusted press. It exposes
nothing to the page. The gate's window (2 s) and rate (1 per second, 5 per minute) are unchanged.

## Tests
`node --test desktop/test/handlers.check.js` (a press inside a frame counts once); the CI smoke test clicks a link inside a
sandboxed srcdoc frame.
