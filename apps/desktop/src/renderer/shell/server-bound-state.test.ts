import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from 'jotai';
import { activateBookSelection, captureBookDetailAction, continueBookDetailAction } from '../detail/book-detail-actions.js';
import { bookDetailDirtyAtom, bookDetailPersonalDraftAtom, bookDetailSessionAtom, lookupSessionAtom } from '../detail/book-detail-state.js';
import type { BookDetailPersonalDraft } from '../detail/book-detail-state.js';
import { confirmBookDetailDraftDiscard, resetBookDetailState } from '../detail/book-detail-actions.js';
import { batchSelectedIdsAtom, ehBatchSummaryDismissedAtom, resetLibraryBatchState } from '../library/library-batch-state.js';
import { libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryHasIndexErrorAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryOrderAtom, libraryQueryAtom, libraryRootIdAtom, librarySearchTextAtom, librarySortAtom, libraryStatusAtom, libraryUnboundAtom, resetLibraryBrowseState } from '../library/library-browse-state.js';
import { newRootDraftAtom, resetRootState, rootEditDraftAtom } from '../roots-scans/root-state.js';
import { connectionDraftAtom } from '../settings/connection-settings-state.js';
import { readerDraftAtom } from '../settings/reader-settings-state.js';
import { createServerOriginStore, serverOriginFromUrl } from './server-origin-store.js';

function withConfirm(answer: boolean, action: () => void): void {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { confirm: () => answer } });
  try { action(); }
  finally {
    if (originalWindow) { Object.defineProperty(globalThis, 'window', originalWindow); }
    else { Reflect.deleteProperty(globalThis, 'window'); }
  }
}

void test('server-bound feature resets clear only their own state', () => {
  const store = createStore();
  store.set(librarySearchTextAtom, 'search');
  store.set(libraryQueryAtom, 'query');
  store.set(libraryIncludeTagsAtom, ['include']);
  store.set(libraryExcludeTagsAtom, ['exclude']);
  store.set(libraryRootIdAtom, 'root');
  store.set(libraryStatusAtom, 'missing');
  store.set(librarySortAtom, 'title');
  store.set(libraryOrderAtom, 'desc');
  store.set(libraryOffsetAtom, 40);
  store.set(libraryEhBindSourceAtom, 'auto');
  store.set(libraryUnboundAtom, true);
  store.set(libraryHasIndexErrorAtom, true);

  store.set(batchSelectedIdsAtom, ['entry']);
  store.set(ehBatchSummaryDismissedAtom, true);
  const bookDraft: BookDetailPersonalDraft = { origin: 'http://previous.test', entryId: 'entry', values: {
    customTitle: 'draft', note: '', localTags: [], hiddenTags: [],
  }, dirtyFields: ['customTitle'] };
  store.set(bookDetailSessionAtom, {
    origin: 'http://previous.test', entryId: 'entry', versionId: 'version',
    selectionGeneration: 0, versionGeneration: 0,
  });
  store.set(bookDetailPersonalDraftAtom, bookDraft);
  store.set(bookDetailDirtyAtom, { origin: bookDraft.origin, entryId: bookDraft.entryId, dirty: true });
  store.set(lookupSessionAtom, { scope: null, pending: true, candidates: [], message: 'pending' });
  withConfirm(false, () => assert.equal(confirmBookDetailDraftDiscard(store), false));

  const rootDraft = { label: 'draft', serverPath: '', exclusions: '' };
  const rootEditDraft = {
    id: 'root',
    baseline: { label: 'Comics', serverPath: '/media/comics', exclusions: '' },
    values: { label: 'edit', serverPath: '/media/comics', exclusions: '' },
  };
  store.set(newRootDraftAtom, rootDraft);
  store.set(rootEditDraftAtom, rootEditDraft);

  resetLibraryBrowseState(store);
  assert.deepEqual([
    store.get(librarySearchTextAtom), store.get(libraryQueryAtom), store.get(libraryIncludeTagsAtom),
    store.get(libraryExcludeTagsAtom), store.get(libraryRootIdAtom), store.get(libraryStatusAtom),
    store.get(librarySortAtom), store.get(libraryOrderAtom), store.get(libraryOffsetAtom), store.get(libraryEhBindSourceAtom),
    store.get(libraryUnboundAtom), store.get(libraryHasIndexErrorAtom),
  ], ['', '', [], [], '', 'active', 'added', '', 0, '', false, false]);
  assert.equal(store.get(bookDetailPersonalDraftAtom), bookDraft);
  assert.equal(store.get(newRootDraftAtom), rootDraft);

  resetLibraryBatchState(store);
  assert.deepEqual(store.get(batchSelectedIdsAtom), []);
  assert.equal(store.get(ehBatchSummaryDismissedAtom), false);
  assert.equal(store.get(bookDetailPersonalDraftAtom), bookDraft);
  assert.equal(store.get(rootEditDraftAtom), rootEditDraft);

  resetBookDetailState(store);
  assert.deepEqual(store.get(bookDetailSessionAtom), {
    origin: '', entryId: null, versionId: '', selectionGeneration: 2, versionGeneration: 2,
  });
  assert.equal(store.get(bookDetailPersonalDraftAtom), null);
  assert.equal(store.get(bookDetailDirtyAtom), null);
  assert.deepEqual(store.get(lookupSessionAtom), { scope: null, pending: false, candidates: [], message: '' });
  assert.equal(store.get(newRootDraftAtom), rootDraft);
  assert.equal(store.get(rootEditDraftAtom), rootEditDraft);

  resetRootState(store);
  assert.deepEqual(store.get(newRootDraftAtom), { label: '', serverPath: '', exclusions: '' });
  assert.equal(store.get(rootEditDraftAtom), null);
});

void test('server-origin stores isolate late library updates while device drafts remain separate', async () => {
  const deviceStore = createStore();
  const oldServerStore = createServerOriginStore();
  const readerDraft = {
    values: { reader: { id: 'reader-1', name: 'Reader', mode: 'system' as const, executable: '', args: [], isDefault: true }, readerArgs: '' },
    defaultFieldDirty: false,
  };
  deviceStore.set(connectionDraftAtom, { connectionUrl: 'http://new.test', connectionInitialized: true });
  deviceStore.set(readerDraftAtom, readerDraft);
  oldServerStore.set(libraryQueryAtom, 'old search');
  activateBookSelection(oldServerStore, 'http://old.test', 'entry-1');
  oldServerStore.set(bookDetailPersonalDraftAtom, {
    origin: 'http://old.test', entryId: 'entry-1',
    values: { customTitle: 'Old title', note: '', localTags: [], hiddenTags: [] },
  });
  const action = captureBookDetailAction(oldServerStore, 'http://old.test', 'entry-1');

  const nextServerStore = createServerOriginStore();
  assert.equal(nextServerStore.get(libraryQueryAtom), '');
  assert.equal(nextServerStore.get(bookDetailSessionAtom).entryId, null);
  assert.equal(nextServerStore.get(bookDetailPersonalDraftAtom), null);
  assert.deepEqual(deviceStore.get(connectionDraftAtom), {
    connectionUrl: 'http://new.test', connectionInitialized: true,
  });
  assert.equal(deviceStore.get(readerDraftAtom), readerDraft);
  assert.equal(serverOriginFromUrl('http://old.test/one'), serverOriginFromUrl('http://old.test/two'));

  let finishReply!: () => void;
  const reply = new Promise<void>((resolve) => { finishReply = resolve; });
  const lateUpdate = continueBookDetailAction(oldServerStore, action, reply, () => {
    oldServerStore.set(libraryQueryAtom, 'late old-server search');
  });
  finishReply();
  await lateUpdate;
  assert.equal(oldServerStore.get(libraryQueryAtom), 'late old-server search');
  assert.equal(nextServerStore.get(libraryQueryAtom), '');
});
