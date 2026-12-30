const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('zb', {
  onList: (cb) => ipcRenderer.on('list', (_e, l) => cb(l)),
  open: (key) => ipcRenderer.send('open', key),
  home: () => ipcRenderer.send('home'),
  menu: () => ipcRenderer.send('menu'),
  unpin: (key) => ipcRenderer.send('unpin', key),
  settings: () => ipcRenderer.invoke('settings:get'),
  onSettings: (cb) => ipcRenderer.on('settings', (_e, s) => cb(s)),
});
