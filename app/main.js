'use strict';
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Store } = require('./store');

// Tests point this at a throwaway folder.
if (process.env.OWL_DATA_DIR) app.setPath('userData', process.env.OWL_DATA_DIR);

protocol.registerSchemesAsPrivileged([{ scheme: 'art', privileges: { standard: true, secure: true } }]);

const page = path.join(__dirname, '..', 'ui', 'index.html');
let store;
let window;

// Errors go back as data, so the screen can show the message as written.
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (event.senderFrame.url !== pathToFileURL(page).href) throw new Error('Refused.');
      return { ok: true, value: await fn(...args) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });
}

function createWindow() {
  window = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 700,
    minHeight: 560,
    backgroundColor: '#14121c',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.loadFile(page);
}

if (!app.requestSingleInstanceLock()) app.quit();

app.on('second-instance', () => window && window.focus());

app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  // The game is offline: refuse every request that would leave this computer.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, done) => done({ cancel: true }));
  session.defaultSession.setSpellCheckerEnabled(false);

  protocol.handle('art', (request) => {
    const file = store.artPath(new URL(request.url).pathname.slice(1));
    return file ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
  });

  handle('load', () => ({ state: store.state, notice: store.notice, day: store.today() }));
  handle('act', (action, args) => {
    const state = store.act(action, args);
    return { state, result: store.result, day: store.today() };
  });
  handle('backup', async () => {
    const pick = await dialog.showSaveDialog(window, { defaultPath: 'waifu-life-backup.json', filters: [{ name: 'Backup', extensions: ['json'] }] });
    if (pick.canceled) return false;
    store.backup(pick.filePath);
    return true;
  });
  handle('restore', async () => {
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Backup', extensions: ['json'] }] });
    return pick.canceled ? null : store.restore(pick.filePaths[0]);
  });

  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
