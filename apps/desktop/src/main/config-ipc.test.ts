import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyConfig } from './config.js';
import type { DesktopConfig } from './config.js';
import { createConfigIpcHandlers } from './config-ipc.js';

void test('failed config IPC persistence leaves in-memory connection, mappings, and readers unchanged', async () => {
  const initial: DesktopConfig = {
    connection: { url: 'http://old.local', token: 'saved-secret' },
    mappings: { root: '/old/path' },
    readers: [{ id: 'old', name: 'Old reader', mode: 'system', args: [], isDefault: true }],
  };
  let config = initial;
  let rejectPersistence = true;
  const handlers = createConfigIpcHandlers(
    () => config,
    (next) => {
      config = next;
    },
    async () => {
      if (rejectPersistence) {
        throw new Error('disk is full');
      }
    },
  );

  await assert.rejects(
    handlers['config:save'](
      {},
      {
        connection: { url: 'http://new.local', token: 'new-secret' },
        mappings: {},
        readers: [],
      },
    ),
    /disk is full/,
  );
  assert.deepEqual(config, initial);

  await assert.rejects(handlers['root:map']({}, 'root', '/new/path'), /disk is full/);
  assert.deepEqual(config, initial);

  await assert.rejects(
    handlers['reader:save']({}, [
      { id: 'new', name: 'New reader', mode: 'system', args: [], isDefault: true },
    ]),
    /disk is full/,
  );
  assert.deepEqual(config, initial);

  rejectPersistence = false;
  await handlers['config:save'](
    {},
    {
      connection: { url: 'http://new.local', token: 'new-secret' },
      mappings: { root: '/new/path' },
      readers: [],
    },
  );
  assert.deepEqual(config.connection, { url: 'http://new.local', token: 'new-secret' });
  assert.deepEqual(await handlers['root:map']({}, 'root', '/mapped/path'), {
    root: '/mapped/path',
  });
  assert.deepEqual(await handlers['reader:save']({}, []), []);
});

void test('config view omits the saved bearer token', async () => {
  let config = { ...emptyConfig(), connection: { url: 'http://server.local', token: 'secret' } };
  const handlers = createConfigIpcHandlers(
    () => config,
    (next) => {
      config = next;
    },
    async () => undefined,
  );
  const view = handlers['config:get']({});
  assert.deepEqual(view, {
    connection: { url: 'http://server.local', tokenConfigured: true },
    mappings: {},
    readers: [],
  });
});
