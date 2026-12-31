'use strict';
const { contextBridge, ipcRenderer } = require('electron');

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
  act: (action, args) => call('act', action, args),
  backup: () => call('backup'),
  restore: () => call('restore'),
  exportCards: (ids) => call('exportCards', ids),
  importCards: () => call('importCards'),
  exportStory: (id) => call('exportStory', id),
  importStory: () => call('importStory'),
  vnImport: (replace) => call('vnImport', replace),
  vnStory: (id) => call('vnStory', id),
  vnExport: (id) => call('vnExport', id),
});
