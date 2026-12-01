import { spawn as nodeSpawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import type { SpawnOptions } from 'node:child_process';
import type { ReaderProfile } from './config.js';

export type ReaderChild = {
  once(
    event: 'error' | 'spawn' | 'exit',
    listener: (value?: Error | number | null) => void,
  ): ReaderChild;
  unref(): void;
};
export type ReaderSpawner = (
  command: string,
  args: Array<string>,
  options: SpawnOptions,
) => ReaderChild;

async function isMacAppBundle(executable: string): Promise<boolean> {
  if (process.platform !== 'darwin' || !executable.toLowerCase().endsWith('.app')) {
    return false;
  }
  try {
    return (await stat(executable)).isDirectory();
  } catch {
    return false;
  }
}

export async function launchReader(
  reader: ReaderProfile,
  file: string,
  openPath: (file: string) => Promise<string>,
  spawnProcess: ReaderSpawner = nodeSpawn,
): Promise<void> {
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
  const bundle = await isMacAppBundle(executable);
  await new Promise<void>((resolve, reject) => {
    const command = bundle ? '/usr/bin/open' : executable;
    const args = bundle
      ? [
          ...(reader.args.length ? ['-n'] : []),
          '-a',
          executable,
          file,
          ...(reader.args.length ? ['--args', ...reader.args] : []),
        ]
      : [...reader.args, file];
    const child = spawnProcess(command, args, { detached: true, stdio: 'ignore', shell: false });
    child.once('error', reject);
    if (bundle) {
      child.once('exit', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(
              `Could not open the selected file with the macOS app bundle (open exited with status ${code ?? 'unknown'}).`,
            ),
          );
        }
      });
      return;
    }
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
