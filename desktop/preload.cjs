const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  removeHistory: id => ipcRenderer.invoke('remove-history', id),
  state: () => ipcRenderer.invoke('state'),
  enqueue: text => ipcRenderer.invoke('enqueue', text),
  reveal: id => ipcRenderer.invoke('reveal', id),
  folder: () => ipcRenderer.invoke('folder'),
  subscribe: fn => ipcRenderer.on('state', (_, data) => fn(data))
});
