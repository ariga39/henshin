import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canChangeServer,
  connectionDraftAtom,
  refreshOptionalEhSettings,
} from './connection-settings-state.js';
import { createStore } from 'jotai';

void test('connection changes confirm only when the server origin changes', () => {
  let confirmations = 0;
  const confirm = () => {
    confirmations += 1;
    return false;
  };

  assert.equal(canChangeServer('http://alpha.test', 'http://alpha.test/path', confirm), true);
  assert.equal(canChangeServer('http://alpha.test', 'http://beta.test', confirm), false);
  assert.equal(confirmations, 1);
  assert.equal(
    canChangeServer('http://alpha.test', 'http://beta.test', () => true),
    true,
  );
});

void test('connection draft state is owned independently', () => {
  const store = createStore();
  store.set(connectionDraftAtom, {
    connectionUrl: 'http://alpha.test',
    connectionInitialized: true,
    savePending: false,
  });
  assert.deepEqual(store.get(connectionDraftAtom), {
    connectionUrl: 'http://alpha.test',
    connectionInitialized: true,
    savePending: false,
  });
});

void test('an unavailable optional EH endpoint does not fail connection setup', async () => {
  await assert.doesNotReject(() =>
    refreshOptionalEhSettings(async () => {
      throw new Error('404 Not Found');
    }),
  );
});
