import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, useContext } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStore, Provider, useStore } from 'jotai';
import { activateBookSelection, activateDetailOrigin, captureBookDetailAction, continueBookDetailAction, isCurrentBookDetailAction } from '../detail/book-detail-actions.js';
import { bookDetailPersonalDraftAtom, bookDetailSessionAtom } from '../detail/book-detail-state.js';
import { libraryQueryAtom } from '../library/library-browse-state.js';
import { connectionDraftAtom } from '../settings/connection-settings-state.js';
import { readerDraftAtom } from '../settings/reader-settings-state.js';
import { serverOriginFromUrl } from './server-origin-store.js';
import { ServerOriginStateProvider, ServerOriginStoreContext } from './server-origin-state.js';

void test('server-origin stores isolate late library updates while device drafts remain separate', async () => {
  const deviceStore = createStore();
  const readerValues = { reader: { id: 'reader-1', name: 'Reader', mode: 'system' as const, executable: '', args: [], isDefault: true }, readerArgs: '' };
  const readerDraft = { values: readerValues, defaultValues: readerValues, dirtyFields: [] };
  deviceStore.set(connectionDraftAtom, { connectionUrl: 'http://new.test', connectionInitialized: true });
  deviceStore.set(readerDraftAtom, readerDraft);
  const oldServerStores: Array<ReturnType<typeof createStore>> = [];
  function SeedOldServer() {
    const serverStore = useStore();
    oldServerStores.push(serverStore);
    assert.equal(serverStore, useContext(ServerOriginStoreContext));
    serverStore.set(libraryQueryAtom, 'old search');
    activateBookSelection(serverStore, 'http://old.test', 'entry-1');
    serverStore.set(bookDetailPersonalDraftAtom, {
      origin: 'http://old.test', entryId: 'entry-1',
      values: { customTitle: 'Old title', note: '', localTags: [], hiddenTags: [] }, dirtyFields: ['customTitle'],
    });
    return createElement('span', null, serverStore.get(libraryQueryAtom));
  }
  renderToStaticMarkup(createElement(Provider, { store: deviceStore },
    createElement(ServerOriginStateProvider, null, createElement(SeedOldServer))));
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
  renderToStaticMarkup(createElement(Provider, { store: deviceStore },
    createElement(ServerOriginStateProvider, null, createElement(CaptureNewServer))));
  const nextServerStore = nextServerStores[0];
  assert.ok(nextServerStore);
  assert.equal(nextServerStore.get(libraryQueryAtom), '');
  assert.equal(nextServerStore.get(bookDetailSessionAtom).entryId, null);
  assert.equal(nextServerStore.get(bookDetailPersonalDraftAtom), null);
  assert.deepEqual(deviceStore.get(connectionDraftAtom), {
    connectionUrl: 'http://new.test', connectionInitialized: true,
  });
  assert.equal(deviceStore.get(readerDraftAtom), readerDraft);
  assert.equal(serverOriginFromUrl('http://old.test/one'), serverOriginFromUrl('http://old.test/two'));

  activateDetailOrigin(oldServerStore, '');
  assert.equal(isCurrentBookDetailAction(oldServerStore, action), false);
  let finishReply!: () => void;
  const reply = new Promise<void>((resolve) => { finishReply = resolve; });
  const lateUpdate = continueBookDetailAction(oldServerStore, action, reply, () => {
    oldServerStore.set(libraryQueryAtom, 'late old-server search');
  });
  finishReply();
  assert.equal(await lateUpdate, undefined);
  assert.equal(oldServerStore.get(libraryQueryAtom), 'old search');
  assert.equal(nextServerStore.get(libraryQueryAtom), '');
});
