import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, useContext } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStore, Provider, useStore } from 'jotai';
import {
  activateBookSelection,
  activateDetailOrigin,
  captureBookDetailAction,
  continueBookDetailAction,
  isCurrentBookDetailAction,
} from '../detail/book-detail-actions.js';
import { bookDetailPersonalDraftAtom, bookDetailSessionAtom } from '../detail/book-detail-state.js';
import { batchSelectedIdsAtom, ehJobStartFeedbackAtom } from '../library/library-batch-state.js';
import { connectionDraftAtom } from '../settings/connection-settings-state.js';
import { serverOriginFromUrl } from './server-origin-store.js';
import { ServerOriginStateProvider, ServerOriginStoreContext } from './server-origin-state.js';

void test('server-origin stores isolate late library updates while device drafts remain separate', async () => {
  const deviceStore = createStore();
  deviceStore.set(connectionDraftAtom, {
    connectionUrl: 'http://new.test',
    connectionInitialized: true,
  });
  const oldServerStores: Array<ReturnType<typeof createStore>> = [];
  function SeedOldServer() {
    const serverStore = useStore();
    oldServerStores.push(serverStore);
    assert.equal(serverStore, useContext(ServerOriginStoreContext));
    serverStore.set(batchSelectedIdsAtom, ['old-entry']);
    serverStore.set(ehJobStartFeedbackAtom, {
      origin: 'http://old.test',
      jobId: null,
      message: 'Old batch feedback',
    });
    activateBookSelection(serverStore, 'http://old.test', 'entry-1');
    serverStore.set(bookDetailPersonalDraftAtom, {
      origin: 'http://old.test',
      entryId: 'entry-1',
      values: { customTitle: 'Old title', note: '', localTags: [], hiddenTags: [] },
      dirtyFields: ['customTitle'],
    });
    return createElement('span', null, serverStore.get(batchSelectedIdsAtom));
  }
  renderToStaticMarkup(
    createElement(
      Provider,
      { store: deviceStore },
      createElement(ServerOriginStateProvider, null, createElement(SeedOldServer)),
    ),
  );
  const oldServerStore = oldServerStores[0];
  assert.ok(oldServerStore);
  const action = captureBookDetailAction(oldServerStore, 'http://old.test', 'entry-1');

  const nextServerStores: Array<ReturnType<typeof createStore>> = [];
  function CaptureNewServer() {
    const serverStore = useStore();
    nextServerStores.push(serverStore);
    assert.equal(serverStore, useContext(ServerOriginStoreContext));
    return null;
  }
  renderToStaticMarkup(
    createElement(
      Provider,
      { store: deviceStore },
      createElement(ServerOriginStateProvider, null, createElement(CaptureNewServer)),
    ),
  );
  const nextServerStore = nextServerStores[0];
  assert.ok(nextServerStore);
  assert.deepEqual(nextServerStore.get(batchSelectedIdsAtom), []);
  assert.equal(nextServerStore.get(ehJobStartFeedbackAtom), null);
  assert.equal(nextServerStore.get(bookDetailSessionAtom).entryId, null);
  assert.equal(nextServerStore.get(bookDetailPersonalDraftAtom), null);
  assert.deepEqual(deviceStore.get(connectionDraftAtom), {
    connectionUrl: 'http://new.test',
    connectionInitialized: true,
  });
  assert.equal(
    serverOriginFromUrl('http://old.test/one'),
    serverOriginFromUrl('http://old.test/two'),
  );

  activateDetailOrigin(oldServerStore, '');
  assert.equal(isCurrentBookDetailAction(oldServerStore, action), false);
  let finishReply!: () => void;
  const reply = new Promise<void>((resolve) => {
    finishReply = resolve;
  });
  const lateUpdate = continueBookDetailAction(oldServerStore, action, reply, () => {
    oldServerStore.set(batchSelectedIdsAtom, ['late-entry']);
  });
  finishReply();
  assert.equal(await lateUpdate, undefined);
  assert.deepEqual(oldServerStore.get(batchSelectedIdsAtom), ['old-entry']);
  assert.deepEqual(nextServerStore.get(batchSelectedIdsAtom), []);
});
