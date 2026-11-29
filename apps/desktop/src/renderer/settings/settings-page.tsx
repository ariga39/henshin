import { ConnectionSettings } from './connection-settings..js';
import { EhSettings } from './eh-settings..js';
import { ReaderSettings } from './reader-settings..js';
import { RootMappings } from '../roots-scans/root-mappings..js';
import { SettingsBackup } from './settings-backup..js';

export function SettingsPage() {
  return <main className="content grid gap-4 lg:grid-cols-2">
    <ConnectionSettings />
    <EhSettings />
    <SettingsBackup />
    <RootMappings />
    <ReaderSettings className="lg:col-span-2" />
  </main>;
}
