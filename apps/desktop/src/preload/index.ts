import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '../shared/ipc.js';

contextBridge.exposeInMainWorld('henshin', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  saveConnection: (connection) => ipcRenderer.invoke('connection:save', connection),
  testConnection: (connection) => ipcRenderer.invoke('connection:test', connection),
  request: <T>(endpoint: string, method?: string, body?: unknown): Promise<T> =>
    ipcRenderer.invoke('api:request', endpoint, method, body),
  chooseDirectory: () => ipcRenderer.invoke('dialog:directory'),
  chooseExecutable: () => ipcRenderer.invoke('dialog:executable'),
  mapRoot: (rootId, folder) => ipcRenderer.invoke('root:map', rootId, folder),
  saveReaders: (readers) => ipcRenderer.invoke('reader:save', readers),
  openEntry: (entry) => ipcRenderer.invoke('entry:open', entry),
} satisfies DesktopBridge);
