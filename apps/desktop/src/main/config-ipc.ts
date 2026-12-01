import { connectionForSave } from './config.js';
import type { DesktopConfig } from './config.js';
import type {
  ConnectionInput,
  DesktopConfigInput,
  DesktopConfigView,
  ReaderProfile,
} from '../shared/ipc.js';

type ConfigIpcHandlers = {
  'config:get': (_event: unknown) => DesktopConfigView;
  'config:save': (_event: unknown, value: DesktopConfigInput) => Promise<DesktopConfigView>;
  'connection:save': (_event: unknown, value: ConnectionInput) => Promise<DesktopConfigView>;
  'root:map': (_event: unknown, rootId: string, folder: string) => Promise<Record<string, string>>;
  'reader:save': (_event: unknown, readers: Array<ReaderProfile>) => Promise<Array<ReaderProfile>>;
};

export function createConfigIpcHandlers(
  getConfig: () => DesktopConfig,
  setConfig: (config: DesktopConfig) => void,
  persist: (config: DesktopConfig) => Promise<void>,
) {
  let writes: Promise<void> = Promise.resolve();
  const update = (change: (current: DesktopConfig) => DesktopConfig) => {
    const write = writes.then(async () => {
      const next = change(getConfig());
      await persist(next);
      setConfig(next);
      return next;
    });
    writes = write.then(
      () => undefined,
      () => undefined,
    );
    return write;
  };
  const configView = (): DesktopConfigView => {
    const config = getConfig();
    return {
      connection: { url: config.connection.url, tokenConfigured: Boolean(config.connection.token) },
      mappings: config.mappings,
      readers: config.readers,
    };
  };

  const handlers: ConfigIpcHandlers = {
    'config:get': () => configView(),
    'config:save': async (_event, input) => {
      await update((current) => ({
        ...input,
        connection: connectionForSave(current.connection, {
          ...input.connection,
          token: input.connection.token ?? '',
        }),
        mappings: input.mappings,
        readers: input.readers,
      }));
      return configView();
    },
    'connection:save': async (_event, connection) => {
      await update((current) => ({
        ...current,
        connection: connectionForSave(current.connection, connection),
      }));
      return configView();
    },
    'root:map': async (_event, rootId, folder) => {
      await update((current) => ({
        ...current,
        mappings: { ...current.mappings, [rootId]: folder },
      }));
      return getConfig().mappings;
    },
    'reader:save': async (_event, readers) => {
      await update((current) => ({ ...current, readers }));
      return getConfig().readers;
    },
  };
  return handlers;
}
