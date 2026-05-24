import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronConfig', {
  load: () => ipcRenderer.invoke('config:load'),
  save: (config: any) => ipcRenderer.invoke('config:save', config),
});

contextBridge.exposeInMainWorld('electronLog', {
  read: () => ipcRenderer.invoke('log:read'),
});
