import { connectionForSave } from './config.js';
import type { DesktopConfig } from './config.js';
import type { TestConnectionInput } from '../shared/ipc.js';
import { request } from './api.js';

export function createConnectionIpcHandler(getConfig: () => DesktopConfig) {
  return async (_event: unknown, candidate: TestConnectionInput) => {
    const connection = connectionForSave(getConfig().connection, {
      url: candidate.url,
      token: candidate.token,
    });
    return request<{ serverId: string; version: string }>(connection, '/api/health');
  };
}

export function registerConnectionIpcHandler(
  ipcMain: { handle: (channel: string, listener: (_event: unknown, candidate: TestConnectionInput) => Promise<{ serverId: string; version: string }>) => void },
  getConfig: () => DesktopConfig,
): void {
  ipcMain.handle('connection:test', createConnectionIpcHandler(getConfig));
}
