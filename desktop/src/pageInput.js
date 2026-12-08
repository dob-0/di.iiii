'use strict'
// The preload of every di page. It gives the page nothing.
//
// A link out of di opens the system browser only after a person's click or key
// (createExternalGate in handlers.js). Electron's `input-event` sees the main
// frame only: a code page is a sandboxed iframe, which Chromium runs in a
// process of its own, so its clicks never reached the gate and every link in
// it was refused (owner, 2026-12-08, N8932: "in di app i cant open links").
// So each frame inside a page says "a person pressed something here". Only a
// trusted event counts: a script cannot make one, and this runs in the isolated
// world, out of the page's reach.
const { ipcRenderer } = require('electron')

if (!process.isMainFrame) {
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'keydown', 'touchstart', 'touchend']) {
        window.addEventListener(type, (event) => { if (event.isTrusted) ipcRenderer.send('di-page-input') }, { capture: true, passive: true })
    }
}
