'use strict'
// The toolbar page's only door to the app: send an action, receive what to draw.
// Runs sandboxed with context isolation; the page gets these two functions, no Node.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('diBar', {
    send: (action, arg) => ipcRenderer.send('di-bar', { action: String(action), arg: arg === undefined ? null : arg }),
    onState: (callback) => ipcRenderer.on('di-bar-state', (event, state) => callback(state))
})
