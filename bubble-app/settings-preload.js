const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('zs', {
  get: () => ipcRenderer.invoke('settings:get'),
  set: (patch) => ipcRenderer.invoke('settings:set', patch),
});
