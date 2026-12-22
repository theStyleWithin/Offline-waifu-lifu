'use strict';
const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const reply = await ipcRenderer.invoke(channel, ...args);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
}

contextBridge.exposeInMainWorld('game', {
  load: () => call('load'),
  act: (action, args) => call('act', action, args),
  backup: () => call('backup'),
  restore: () => call('restore'),
});
