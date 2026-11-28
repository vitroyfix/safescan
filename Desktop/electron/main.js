'use strict';
// Electron shell. Adds no functionality: it starts the backend (0.0.0.0:4000,
// reachable by the mobile app on the same Wi-Fi) and shows the React UI.
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

// Keep data in the user profile when installed; in the project folder in dev.
if (!process.env.SAFESCAN_DATA_DIR) {
  process.env.SAFESCAN_DATA_DIR = app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(__dirname, '..', 'data');
}

const PORT = Number(process.env.PORT || 4000);
let win = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(startApp);
}

async function startServer() {
  const { start } = require('../server/index.js');
  try {
    await start({ port: PORT });
    return 'started';
  } catch (e) {
    if (e.code === 'EADDRINUSE') {
      // A server is already running (e.g. `npm run server`). Use it if it is SafeScan.
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/api/health`);
        const body = await res.json();
        if (body.service === 'safescan') return 'existing';
      } catch {
        /* fall through */
      }
      throw new Error(`Port ${PORT} is in use by another program. Close it and start SafeScan again.`);
    }
    throw e;
  }
}

async function startApp() {
  const dist = path.join(__dirname, '..', 'client', 'dist', 'index.html');
  if (!fs.existsSync(dist)) {
    dialog.showErrorBox('SafeScan', 'The user interface has not been built. Run "npm run build" (or "npm start", which builds first).');
    app.quit();
    return;
  }
  try {
    await startServer();
  } catch (e) {
    dialog.showErrorBox('SafeScan could not start', e.message);
    app.quit();
    return;
  }

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'File', submenu: [{ label: 'Print...', accelerator: 'CmdOrCtrl+P', click: () => win && win.webContents.print() }, { type: 'separator' }, { role: 'quit' }] },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
      { label: 'Help', submenu: [{ label: 'Downtime sheet', click: () => win && win.loadURL(`http://127.0.0.1:${PORT}/#/downtime`) }, { label: 'Data folder', click: () => shell.openPath(process.env.SAFESCAN_DATA_DIR) }] },
    ])
  );

  win = new BrowserWindow({
    width: 1300,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'SafeScan - DEMO (synthetic data only)',
    backgroundColor: '#ffffff',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // External links open in the normal browser; no other windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith(`http://127.0.0.1:${PORT}`)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${PORT}`)) e.preventDefault();
  });
  win.loadURL(`http://127.0.0.1:${PORT}/`);
}

app.on('window-all-closed', () => app.quit());
