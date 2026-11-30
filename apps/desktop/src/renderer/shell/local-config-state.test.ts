import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from 'jotai';
import { desktopConfigAtom, desktopConfigStatusAtom } from './local-config-state.js';

void test('local config atom contains only the sanitized view and accepts persisted updates', () => {
  const store = createStore();
  assert.deepEqual(store.get(desktopConfigAtom), {
    connection: { url: '', tokenConfigured: false },
    mappings: {},
    readers: [],
  });
  store.set(desktopConfigAtom, {
    connection: { url: 'http://server.local', tokenConfigured: true },
    mappings: { comics: '/media/comics' },
    readers: [],
  });
  store.set(desktopConfigStatusAtom, 'ready');
  assert.deepEqual(store.get(desktopConfigAtom).connection, {
    url: 'http://server.local',
    tokenConfigured: true,
  });
  assert.equal(store.get(desktopConfigStatusAtom), 'ready');
  assert.equal('token' in store.get(desktopConfigAtom).connection, false);
});
