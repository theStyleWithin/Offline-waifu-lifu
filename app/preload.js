'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
}

contextBridge.exposeInMainWorld('game', {
  profiles: () => call('profiles'),
  settings: () => call('settings'),
  setSettings: (settings) => call('setSettings', settings),
  openDataFolder: () => call('openDataFolder'),
  createProfile: (name) => call('createProfile', name),
  openProfile: (id) => call('openProfile', id),
  deleteProfile: (id) => call('deleteProfile', id),
  guest: () => call('guest'),
  keepGuest: (name) => call('keepGuest', name),
  leave: () => call('leave'),
  setHidden: (id, hidden) => call('setHidden', id, hidden),
  setBlurred: (id, blurred) => call('setBlurred', id, blurred),
  save: () => call('save'),
  sendCard: (cardId, target, move) => call('sendCard', cardId, target, move),
  // `file` is one the player chose. Only here is it turned into a path; the page cannot name one.
  act: (action, args, file) => {
    const { picked, ...given } = args || {};
    return call('act', action, file ? { ...given, picked: webUtils.getPathForFile(file) } : given);
  },
  missingArt: () => call('missingArt'),
  findArt: () => call('findArt'),
  backup: () => call('backup'),
  ejectProfile: (id) => call('ejectProfile', id),
  bringBackProfile: () => call('bringBackProfile'),
  restore: () => call('restore'),
  exportCards: (ids) => call('exportCards', ids),
  importCards: () => call('importCards'),
  exportStory: (id, extra) => call('exportStory', id, extra),
  sharePreview: (kind, id, extra) => call('sharePreview', kind, id, extra),
  vnSlots: (id) => call('vnSlots', id),
  importStory: () => call('importStory'),
  vnImport: (replace) => call('vnImport', replace),
  vnStory: (id) => call('vnStory', id),
  cartList: () => call('cartList'),
  insertCart: () => call('insertCart'),
  ejectCart: (kind, id) => call('ejectCart', kind, id),
  forgetCart: (key) => call('forgetCart', key),
  vnExport: (id, extra) => call('vnExport', id, extra),
  vnMade: () => call('vnMade'),
  vnNew: (title) => call('vnNew', title),
  vnOutline: (id) => call('vnOutline', id),
  vnEdit: (id, action, args) => call('vnEdit', id, action, args),
});
