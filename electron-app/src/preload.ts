import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronServer', {
  getUrl: () => ipcRenderer.invoke('server:getUrl'),
  getStatus: () => ipcRenderer.invoke('server:getStatus'),
  restart: () => ipcRenderer.invoke('server:restart'),
});
