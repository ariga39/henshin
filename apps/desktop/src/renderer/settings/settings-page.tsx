import { useContext } from 'react';
import { Provider as JotaiProvider } from 'jotai';
import { ConnectionSettings } from './connection-settings.js';
import { EhSettings } from './eh-settings.js';
import { ReaderSettings } from './reader-settings.js';
import { RootMappings } from './root-mappings.js';
import { SettingsBackup } from './settings-backup.js';
import { shellStore, ServerOriginStoreContext } from '../shell/server-origin-state.js';

export function SettingsPage({
  serverOrigin,
  connected,
}: {
  serverOrigin: string;
  connected: boolean;
}) {
  const serverStore = useContext(ServerOriginStoreContext);
  if (!serverStore) {
    throw new Error('Settings must be rendered inside the server-origin provider.');
  }
  return (
    <main className="grid gap-4 pt-6 lg:grid-cols-2">
      <JotaiProvider store={shellStore}>
        <ConnectionSettings serverStore={serverStore} />
        <SettingsBackup />
        <RootMappings />
        <ReaderSettings className="lg:col-span-2" />
      </JotaiProvider>
      <EhSettings serverOrigin={serverOrigin} connected={connected} />
    </main>
  );
}
