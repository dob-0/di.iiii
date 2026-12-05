'use strict'

const FORGET_MEDIA_LABEL = 'Forget camera and microphone answers'

// `actions`, when given, is the di window with tabs (diWindow.js): the menu
// items act on the open tab and go through its lock. Without it the menu is
// the plain window's, as before.
const SHOW_TOOLBAR_LABEL = 'Show the toolbar'
const UNLOCK_LABEL = 'Unlock the live desk'
const FULL_SCREEN_LABEL = 'Full screen'
const LEAVE_SHOW_LABEL = 'Leave show mode'
const buildMenuTemplate = ({ isMac, onForgetMedia, actions = null }) => {
    const act = (name) => () => actions && actions(name)
    return [
        ...(isMac ? [{ role: 'appMenu' }] : []),
        {
            label: 'File',
            submenu: [
                ...(actions
                    ? [
                        { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: act('newTab') },
                        { label: 'Close tab', accelerator: 'CmdOrCtrl+W', click: act('closeTab') },
                        { type: 'separator' }
                    ]
                    : []),
                { label: FORGET_MEDIA_LABEL, click: () => onForgetMedia && onForgetMedia() },
                { type: 'separator' },
                actions && !isMac
                    ? { label: 'Quit', accelerator: 'Ctrl+Q', click: act('quit') }
                    : isMac ? (actions ? { role: 'close', accelerator: 'Cmd+Shift+W' } : { role: 'close' }) : { role: 'quit' }
            ]
        },
        { role: 'editMenu' },
        {
            label: 'View',
            submenu: actions
                ? [
                    { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: act('reload') },
                    { label: 'Force reload', accelerator: 'CmdOrCtrl+Shift+R', click: act('forceReload') },
                    { label: SHOW_TOOLBAR_LABEL, accelerator: 'CmdOrCtrl+Shift+B', click: act('toggleBar') },
                    { label: 'Address', accelerator: 'CmdOrCtrl+L', click: act('focusAddress') },
                    { type: 'separator' },
                    // zoom of the open tab, never of the toolbar; remembered per site
                    { label: 'Actual size', accelerator: 'CmdOrCtrl+0', click: act('zoomReset') },
                    { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: act('zoomIn') },
                    { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: act('zoomOut') },
                    { type: 'separator' },
                    { label: FULL_SCREEN_LABEL, accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11', click: act('fullScreen') },
                    { label: LEAVE_SHOW_LABEL, accelerator: 'CmdOrCtrl+Shift+F11', click: act('leaveShow') },
                    { label: UNLOCK_LABEL, click: act('unlockDesk') }
                ]
                : [
                    { role: 'reload' },
                    { role: 'forceReload' },
                    { type: 'separator' },
                    { role: 'resetZoom' },
                    { role: 'zoomIn' },
                    { role: 'zoomOut' },
                    { type: 'separator' },
                    { role: 'togglefullscreen' }
                ]
        },
        {
            label: 'Go',
            submenu: actions
                ? [
                    { label: 'Back', accelerator: isMac ? 'Cmd+[' : 'Alt+Left', click: act('back') },
                    { label: 'Forward', accelerator: isMac ? 'Cmd+]' : 'Alt+Right', click: act('forward') }
                ]
                : [
                    { label: 'Back', accelerator: isMac ? 'Cmd+[' : 'Alt+Left', click: (item, win) => win && win.webContents.navigationHistory.goBack() },
                    { label: 'Forward', accelerator: isMac ? 'Cmd+]' : 'Alt+Right', click: (item, win) => win && win.webContents.navigationHistory.goForward() }
                ]
        },
        { role: 'windowMenu' }
    ]
}

// The dialog's second line names the real place of the item: the top menu and
// the item's label, read from the template of that system (File on macOS too).
const mediaDialogDetail = (isMac) => {
    const menu = buildMenuTemplate({ isMac }).find((top) => top.submenu && top.submenu.some((item) => item.label === FORGET_MEDIA_LABEL))
    return `Your answer is remembered for this address. To be asked again: ${menu.label} > ${FORGET_MEDIA_LABEL}.`
}

module.exports = { buildMenuTemplate, mediaDialogDetail, FORGET_MEDIA_LABEL, SHOW_TOOLBAR_LABEL, UNLOCK_LABEL, FULL_SCREEN_LABEL, LEAVE_SHOW_LABEL }
