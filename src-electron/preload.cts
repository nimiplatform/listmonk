import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('listmonkNimiHost', {
  connect: (payload: {
    serverUrl: string;
    username: string;
    apiToken: string;
    authMode?: 'token' | 'basic';
  }) => ipcRenderer.invoke('listmonk:connect', payload),
  disconnect: () => ipcRenderer.invoke('listmonk:disconnect'),
  getConnection: () => ipcRenderer.invoke('listmonk:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('listmonk:get-reconnect-hint'),
  openExternal: (url: string) => ipcRenderer.invoke('listmonk:open-external', { url }),
  testConnection: (payload: {
    serverUrl: string;
    username: string;
    apiToken: string;
    authMode?: 'token' | 'basic';
  }) => ipcRenderer.invoke('listmonk:test-connection', payload),
});
