'use strict';
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Profiles } = require('./profiles');
const Settings = require('./settings');

// The portable Windows build keeps its saves beside the .exe. Tests use a throwaway folder.
const { OWL_DATA_DIR, PORTABLE_EXECUTABLE_DIR } = process.env;
if (OWL_DATA_DIR) app.setPath('userData', OWL_DATA_DIR);
else if (PORTABLE_EXECUTABLE_DIR) app.setPath('userData', path.join(PORTABLE_EXECUTABLE_DIR, 'OfflineWaifuLife-data'));

protocol.registerSchemesAsPrivileged([{ scheme: 'art', privileges: { standard: true, secure: true } }]);

const page = path.join(__dirname, '..', 'ui', 'index.html');
let profiles;
let store = null;
let window;

// Errors go back as data, so the screen can show the message as written.
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      // Only the game window may ask. Compare the frame, not its address: the same folder can be
      // written more than one way (a "~" in a Windows temp path broke a text comparison).
      // The window cannot navigate anywhere else.
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Refused.');
      return { ok: true, value: await fn(...args) };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });
}

function createWindow() {
  const settings = Settings.load(app.getPath('userData'));
  window = new BrowserWindow({
    fullscreen: settings.fullscreen,
    width: 1100,
    height: 800,
    minWidth: 700,
    minHeight: 560,
    backgroundColor: settings.mode === 'light' ? '#f0eff5' : '#14121c',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  // A guest is warned before losing a game that has something in it.
  window.on('close', (event) => {
    if (!store || !store.profile.guest || !(store.state.cards.length || store.state.stories.length || store.state.vns.length)) return;
    const answer = dialog.showMessageBoxSync(window, {
      type: 'warning', buttons: ['Keep playing', 'Quit and lose it'], defaultId: 0, cancelId: 0,
      message: 'This is a guest game and it will be thrown away.', detail: 'Use "Save game" to keep it as a profile.',
    });
    if (answer === 0) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('did-finish-load', () => window.webContents.setZoomFactor(settings.size / 100));
  window.loadFile(page);
  // Package tests: confirm the game screen really draws, then quit.
  if (process.env.OWL_SMOKE) {
    window.webContents.once('did-finish-load', async () => {
      const drawn = await window.webContents.executeJavaScript(`new Promise((done) => {
        const look = () => (document.querySelector('#view h2') ? done(true) : setTimeout(look, 100));
        setTimeout(() => done(false), 15000);
        look();
      })`);
      console.log(drawn ? 'smoke ok' : 'smoke failed');
      app.exit(drawn ? 0 : 1);
    });
  }
}

if (!app.requestSingleInstanceLock()) app.quit();

app.on('second-instance', () => window && window.focus());

app.whenReady().then(() => {
  profiles = new Profiles(app.getPath('userData'));
  // The game is offline: refuse every request that would leave this computer.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, done) => done({ cancel: true }));
  // Electron fetches a spelling dictionary from Google at start, even with the checker off, and that
  // request is not stopped by the filter above. Point it at a place on this computer that holds nothing.
  session.defaultSession.setSpellCheckerDictionaryDownloadURL('file:///nowhere/');
  session.defaultSession.setSpellCheckerEnabled(false);

  protocol.handle('art', (request) => {
    const file = store && store.artPath(new URL(request.url).pathname.slice(1));
    return file ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
  });

  // What the screen needs after a game is opened.
  const snapshot = () => ({ state: store.state, notice: store.notice, day: store.today(), profile: store.profile });
  const current = () => {
    if (!store) throw new Error('Choose a profile first.');
    return store;
  };
  const switchTo = (next) => {
    profiles.discard(store);
    store = next;
  };

  handle('profiles', () => profiles.list());
  handle('settings', () => ({
    settings: Settings.load(app.getPath('userData')),
    sizes: Settings.SIZES, version: app.getVersion(), folder: app.getPath('userData'),
  }));
  handle('setSettings', (raw) => {
    const settings = Settings.save(app.getPath('userData'), raw);
    window.setFullScreen(settings.fullscreen);
    window.webContents.setZoomFactor(settings.size / 100);
    return settings;
  });
  // Only ever the game's own folder: the screen cannot name a path.
  handle('openDataFolder', async () => {
    const problem = await shell.openPath(app.getPath('userData'));
    if (problem) throw new Error(problem);
  });
  handle('createProfile', (name) => {
    switchTo(profiles.open(profiles.create(name)));
    return snapshot();
  });
  handle('openProfile', (id) => {
    switchTo(profiles.open(id));
    return snapshot();
  });
  handle('guest', () => {
    switchTo(profiles.guest());
    return snapshot();
  });
  handle('keepGuest', (name) => {
    store = profiles.keep(current(), name);
    return snapshot();
  });
  handle('leave', () => switchTo(null));
  handle('deleteProfile', (id) => {
    if (store && store.profile.id === id) throw new Error('Leave that profile first.');
    profiles.remove(id);
  });
  handle('setHidden', (id, hidden) => profiles.setHidden(id, !!hidden));
  handle('setBlurred', (id, blurred) => profiles.setBlurred(id, !!blurred));
  handle('save', () => current().write());
  handle('sendCard', (cardId, target, move) => {
    const to = profiles.send(current(), cardId, { id: target.id, name: target.name }, !!move);
    return { state: store.state, to };
  });
  handle('act', (action, args) => {
    const state = current().act(action, args);
    return { state, result: store.result, day: store.today() };
  });
  // The plain choice asked before any backup or eject writes a file; null if cancelled.
  async function saveAs(name, ending, title) {
    const format = await dialog.showMessageBox(window, { message: 'Save as', buttons: ['Normal file', 'Zip file (smaller)', 'Cancel'], defaultId: 0, cancelId: 2 });
    if (format.response === 2) return null;
    const end = format.response === 1 ? 'zip' : ending;
    const pick = await dialog.showSaveDialog(window, { title, defaultPath: `${name}.${end}`, filters: [{ name: format.response === 1 ? 'Zip file' : 'Normal file', extensions: [end] }] });
    if (pick.canceled) return null;
    // The ending decides how it is written, so it is put on if the dialog left it off.
    return format.response === 1 && !/\.zip$/i.test(pick.filePath) ? `${pick.filePath}.zip` : pick.filePath;
  }
  handle('backup', async () => {
    const source = current();
    const file = await saveAs('waifu-life-backup', 'json', 'Save a backup');
    return file ? { away: source.backup(file) } : false;
  });
  handle('ejectProfile', async (id) => {
    if (store && store.profile.id === id) throw new Error('Leave that profile first.');
    const info = profiles.info(id);
    if (!info) throw new Error('No such profile.');
    const sure = await dialog.showMessageBox(window, { type: 'question', message: `Eject the profile "${info.name}"?`,
      detail: 'All of it, cards and pictures too, is saved to one file of yours and then leaves the game. Cartridge files are not inside it.\nKeep your art and story folders where they are. Moving or renaming them after you back up or eject can interrupt your game.', buttons: ['No', 'Yes'], defaultId: 0, cancelId: 0 });
    if (sure.response !== 1) return null;
    const file = await saveAs(info.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'profile', 'owlprofile', 'Eject profile');
    if (!file) return null;
    // The save dialog has already asked about writing over a file; an eject never does.
    if (fs.existsSync(file)) throw new Error('Choose a new file. Nothing was removed.');
    const kept = await profiles.ejectProfile(id, file);
    return { file, kept };
  });
  handle('bringBackProfile', async () => {
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Profile', extensions: ['owlprofile', 'zip'] }] });
    return pick.canceled ? null : profiles.bringBackProfile(pick.filePaths[0]);
  });
  handle('missingArt', () => current().missingArt());
  handle('findArt', async () => {
    const target = current();
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Picture', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] });
    return pick.canceled ? null : target.findArt(pick.filePaths[0]);
  });
  handle('restore', async () => {
    const target = current();
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Backup', extensions: ['json', 'zip'] }] });
    return pick.canceled ? null : target.fromZip(pick.filePaths[0], (file) => target.restore(file));
  });

  const cardFiles = [{ name: 'Cards', extensions: ['owlcards', 'zip'] }];
  handle('exportCards', async (ids) => {
    const source = current();
    const file = await saveAs('my-cards', 'owlcards', 'Export cards');
    return file ? source.exportCards(file, Array.isArray(ids) ? ids : null) : null;
  });
  // Several files can be picked at once. One that cannot be read does not stop the rest.
  handle('importCards', async () => {
    const target = current();
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: cardFiles });
    if (pick.canceled) return null;
    const total = { added: 0, skipped: 0, failed: [] };
    for (const file of pick.filePaths) {
      try {
        const { added, skipped } = await target.fromZip(file, (plain) => target.importCards(plain));
        total.added += added;
        total.skipped += skipped;
      } catch (error) {
        total.failed.push(`${path.basename(file)}: ${error.message}`);
      }
    }
    return { ...total, state: target.state };
  });

  const gameFiles = [{ name: 'Story game', extensions: ['owlstory'] }];
  handle('sharePreview', async (kind, id, extra) => {
    const source = current();
    if (kind === 'vn') await source.shareLoad(id);
    const preview = source.sharePreview(kind, id, extra);
    source.cartText = null;
    return preview;
  });
  handle('vnSlots', async (id) => {
    const source = current();
    await source.vnLoad(id);
    return source.vnSlots(id);
  });
  handle('exportStory', async (id, extra) => {
    const source = current();
    // The suggested file name has the names taken out too.
    const file = `${source.sharePreview('story', id, extra).title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'game'}.owlstory`;
    const pick = await dialog.showSaveDialog(window, { defaultPath: file, filters: gameFiles });
    if (pick.canceled) return false;
    source.exportStory(id, pick.filePath, extra);
    return true;
  });
  handle('importStory', async () => {
    const target = current();
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: gameFiles });
    if (pick.canceled) return null;
    const title = target.importStory(pick.filePaths[0]);
    return { title, state: target.state };
  });

  handle('vnImport', async (replace) => {
    const target = current();
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'],
      filters: [{ name: 'Visual novel', extensions: ['run', 'zip', 'html', 'json'] }, { name: 'All files', extensions: ['*'] }] });
    if (pick.canceled) return null;
    const name = await target.importVn(pick.filePaths[0], replace);
    return { name, state: target.state };
  });
  handle('vnStory', async (id) => {
    const source = current();
    await source.vnLoad(id);
    const story = source.vnStory(id);
    source.cartText = null;
    return story;
  });
  handle('cartList', () => current().cartList());
  handle('insertCart', async () => {
    const target = current();
    const pick = await dialog.showOpenDialog(window, { properties: ['openFile'],
      filters: [{ name: 'Cartridge', extensions: ['owlstory', 'run', 'zip', 'html', 'json'] }, { name: 'All files', extensions: ['*'] }] });
    if (pick.canceled) return null;
    const got = await target.insertCart(pick.filePaths[0]);
    return { ...got, state: target.state };
  });
  handle('ejectCart', async (kind, id) => {
    const target = current();
    if (!target.ejectNeedsFile(kind, id)) return { state: target.ejectCart(kind, id) };
    const file = await saveAs(kind === 'vn' ? 'visual-novel' : 'game', kind === 'vn' ? 'json' : 'owlstory', 'Eject cartridge to a file');
    return file ? { state: target.ejectCart(kind, id, file), file } : null;
  });
  handle('forgetCart', (key) => ({ state: current().forgetCart(key) }));
  handle('vnMade', () => current().vnMade());
  handle('vnOutline', (id) => current().vnOutline(id));
  handle('vnNew', (title) => {
    const target = current();
    const id = target.vnNew(title);
    return { id, state: target.state };
  });
  handle('vnEdit', async (id, action, args = {}) => {
    const target = current();
    // The window never names a file or hands over bytes: a picture is picked here.
    const { pick, bytes, file, ...given } = args;
    if (pick) {
      const chosen = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Picture', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] });
      if (chosen.canceled) return null;
      given.bytes = fs.readFileSync(chosen.filePaths[0]);
    }
    return { result: target.vnEdit(id, action, given), state: target.state };
  });
  handle('vnExport', async (id, extra) => {
    const source = current();
    await source.shareLoad(id);
    const file = `${source.sharePreview('vn', id, extra).title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'visual-novel'}.json`;
    const pick = await dialog.showSaveDialog(window, { defaultPath: file, filters: [{ name: 'Visual novel story', extensions: ['json'] }] });
    if (pick.canceled) return false;
    await source.shareLoad(id); // again, as anything may have happened while the dialog was open
    source.exportVn(id, pick.filePath, extra);
    source.cartText = null;
    return true;
  });

  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on('will-quit', () => profiles && profiles.discard(store));
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
