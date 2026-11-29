import { useRouteContext } from '@tanstack/react-router';
import { ConnectionSettings } from './connection-settings.js';
import { EhSettings } from './eh-settings.js';
import { ReaderSettings } from './reader-settings.js';
import { RootMappings } from './root-mappings.js';
import { SettingsBackup } from './settings-backup.js';

export function SettingsPage() {
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  return <main className="content grid gap-4 lg:grid-cols-2">
    <ConnectionSettings confirmDraftDiscard={confirmDraftDiscard} />
    <EhSettings />
    <SettingsBackup />
    <RootMappings />
    <ReaderSettings className="lg:col-span-2" />
  </main>;
}
