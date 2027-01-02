'use strict'
// The toolbar page's only door to the app: send an action, receive what to draw.
// Runs sandboxed with context isolation; the page gets these two functions, no Node.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('diBar', {
    send: (action, arg) => ipcRenderer.send('di-bar', { action: String(action), arg: arg === undefined ? null : arg }),
    onState: (callback) => ipcRenderer.on('di-bar-state', (event, state) => callback(state)),
    // a right click on the page: the list to draw (null closes it), and the keys while it is open
    onPageMenu: (callback) => ipcRenderer.on('di-bar-page-menu', (event, list) => callback(list)),
    onMenuKey: (callback) => ipcRenderer.on('di-bar-menu-key', (event, key) => callback(String(key)))
})
