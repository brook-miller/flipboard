'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tv', {
  init: () => ipcRenderer.invoke('init'),
  toggle: (line, raw) => ipcRenderer.invoke('toggle', { line, raw }),
  rate: (file, rating) => ipcRenderer.invoke('rate', { file, rating }),
  heartbeat: () => ipcRenderer.send('heartbeat'),
  signal: (name) => ipcRenderer.send('signal', name),
  on: (channel, cb) => {
    if (!['tasks', 'photos', 'next-photo', 'shot-cmd'].includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  },
});
