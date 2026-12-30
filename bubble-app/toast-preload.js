const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('zt', {
  onData: (cb) => ipcRenderer.on('data', (_e, d) => cb(d)),
  click: () => ipcRenderer.send('toast:click'),
  close: () => ipcRenderer.send('toast:close'),
});
