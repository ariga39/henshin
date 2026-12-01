import { connectionForSave } from './config.js';
import type { DesktopConfig } from './config.js';
import type { ConnectionInput } from '../shared/ipc.js';
import { ApiError, request } from './api.js';

type HealthResponse = { serverId: string; version: string };

function isHealthResponse(value: unknown): value is HealthResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'serverId' in value &&
    typeof value.serverId === 'string' &&
    value.serverId.trim().length > 0 &&
    'version' in value &&
    typeof value.version === 'string' &&
    value.version.trim().length > 0
  );
}

export function createConnectionIpcHandler(getConfig: () => DesktopConfig) {
  return async (_event: unknown, candidate: ConnectionInput) => {
    const connection = connectionForSave(getConfig().connection, {
      url: candidate.url,
      token: candidate.token,
    });
    const health: unknown = await request(connection, '/api/health');
    if (!isHealthResponse(health)) {
      throw new ApiError('The server returned an invalid health response. Check the server URL.');
    }
    return health;
  };
}

export function registerConnectionIpcHandler(
  ipcMain: {
    handle: (
      channel: string,
      listener: (
        _event: unknown,
        candidate: ConnectionInput,
      ) => Promise<{ serverId: string; version: string }>,
    ) => void;
  },
  getConfig: () => DesktopConfig,
): void {
  ipcMain.handle('connection:test', createConnectionIpcHandler(getConfig));
}
