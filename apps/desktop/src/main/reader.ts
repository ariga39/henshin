import { spawn as nodeSpawn } from 'node:child_process';
import type { SpawnOptions } from 'node:child_process';
import type { ReaderProfile } from './config.js';

export type ReaderChild = {
  once(event: 'error' | 'spawn', listener: (error?: Error) => void): ReaderChild;
  unref(): void;
};
export type ReaderSpawner = (command: string, args: Array<string>, options: SpawnOptions) => ReaderChild;

export async function launchReader(reader: ReaderProfile, file: string, openPath: (file: string) => Promise<string>, spawnProcess: ReaderSpawner = nodeSpawn): Promise<void> {
  if (reader.mode === 'system') {
    const error = await openPath(file);
    if (error) {
      throw new Error(`Could not open the file with the system default app: ${error}`);
    }
    return;
  }
  const executable = reader.executable;
  if (!executable) {
    throw new Error('Choose an executable for this reader in Settings.');
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawnProcess(executable, [...reader.args, file], { detached: true, stdio: 'ignore', shell: false });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
