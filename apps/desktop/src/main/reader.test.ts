import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchReader } from './reader.js';
import type { ReaderChild, ReaderSpawner } from './reader.js';

void test('system mode delegates to OS association and reports failure', async () => {
  let got = '';
  await launchReader(
    { id: 's', name: '', mode: 'system', args: [], isDefault: true },
    '/books/a.zip',
    async (file) => {
      got = file;
      return '';
    },
  );
  assert.equal(got, '/books/a.zip');
  await assert.rejects(
    launchReader(
      { id: 's', name: '', mode: 'system', args: [], isDefault: true },
      '/x',
      async () => 'no app',
    ),
    /no app/,
  );
});
void test('executable mode uses argument boundaries and shell false', async () => {
  const child: ReaderChild = {
    unref() {},
    once(event, callback) {
      if (event === 'spawn') {
        setImmediate(() => callback());
      }
      return this;
    },
  };
  const mock: ReaderSpawner = (command, args, options) => {
    assert.deepEqual(
      [command, args, options],
      [
        '/reader',
        ['-a', '/Applications/Reader.app', '--label=value with spaces', '/books/[name] $(x);.zip'],
        { detached: true, stdio: 'ignore', shell: false },
      ],
    );
    return child;
  };
  await launchReader(
    {
      id: 'a',
      name: '',
      mode: 'executable',
      executable: '/reader',
      args: ['-a', '/Applications/Reader.app', '--label=value with spaces'],
      isDefault: true,
    },
    '/books/[name] $(x);.zip',
    async () => '',
    mock,
  );
});

void test('macOS app bundle mode uses a fresh instance to preserve reader arguments', async () => {
  if (process.platform !== 'darwin') {
    return;
  }
  const base = await mkdtemp(path.join(os.tmpdir(), 'henshin-reader-'));
  const executable = path.join(base, 'Comic Reader.app');
  await mkdir(executable);
  const child: ReaderChild = {
    unref() {},
    once(event, callback) {
      if (event === 'exit') {
        setImmediate(() => callback(0));
      }
      return this;
    },
  };
  try {
    const mock: ReaderSpawner = (command, args, options) => {
      assert.deepEqual(
        [command, args, options],
        [
          '/usr/bin/open',
          ['-n', '-a', executable, '/books/chapter 1.zip', '--args', '--page', '4'],
          { detached: true, stdio: 'ignore', shell: false },
        ],
      );
      return child;
    };
    await launchReader(
      {
        id: 'bundle',
        name: '',
        mode: 'executable',
        executable,
        args: ['--page', '4'],
        isDefault: true,
      },
      '/books/chapter 1.zip',
      async () => '',
      mock,
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

void test('macOS app bundle mode reuses a running instance when the reader has no arguments', async () => {
  if (process.platform !== 'darwin') {
    return;
  }
  const base = await mkdtemp(path.join(os.tmpdir(), 'henshin-reader-'));
  const executable = path.join(base, 'Comic Reader.app');
  await mkdir(executable);
  const child: ReaderChild = {
    unref() {},
    once(event, callback) {
      if (event === 'exit') {
        setImmediate(() => callback(0));
      }
      return this;
    },
  };
  try {
    const mock: ReaderSpawner = (command, args, options) => {
      assert.deepEqual(
        [command, args, options],
        [
          '/usr/bin/open',
          ['-a', executable, '/books/chapter 1.zip'],
          { detached: true, stdio: 'ignore', shell: false },
        ],
      );
      return child;
    };
    await launchReader(
      { id: 'bundle', name: '', mode: 'executable', executable, args: [], isDefault: true },
      '/books/chapter 1.zip',
      async () => '',
      mock,
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

void test('macOS app bundle mode rejects an unsuccessful open command', async () => {
  if (process.platform !== 'darwin') {
    return;
  }
  const base = await mkdtemp(path.join(os.tmpdir(), 'henshin-reader-'));
  const executable = path.join(base, 'Invalid Reader.app');
  await mkdir(executable);
  const child: ReaderChild = {
    unref() {},
    once(event, callback) {
      if (event === 'exit') {
        setImmediate(() => callback(1));
      }
      return this;
    },
  };
  try {
    await assert.rejects(
      launchReader(
        { id: 'bundle', name: '', mode: 'executable', executable, args: [], isDefault: true },
        '/books/chapter.zip',
        async () => '',
        () => child,
      ),
      /open exited with status 1/,
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

void test('macOS executable files with a .app suffix still launch directly', async () => {
  if (process.platform !== 'darwin') {
    return;
  }
  const base = await mkdtemp(path.join(os.tmpdir(), 'henshin-reader-'));
  const executable = path.join(base, 'reader.app');
  await writeFile(executable, 'executable');
  const child: ReaderChild = {
    unref() {},
    once(event, callback) {
      if (event === 'spawn') {
        setImmediate(() => callback());
      }
      return this;
    },
  };
  try {
    const mock: ReaderSpawner = (command, args) => {
      assert.deepEqual([command, args], [executable, ['/books/chapter.zip']]);
      return child;
    };
    await launchReader(
      { id: 'binary', name: '', mode: 'executable', executable, args: [], isDefault: true },
      '/books/chapter.zip',
      async () => '',
      mock,
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
