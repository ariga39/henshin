import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from 'jotai';
import { entryDraft, updateEntryDraft } from '../domain/library-state.js';
import { bookDetailSessionAtom, entryDraftAtom, lookupSessionAtom } from '../detail/book-detail-state.js';
import { confirmBookDetailDraftDiscard, resetBookDetailState } from '../detail/book-detail-actions.js';
import { batchNavigationLockAtom, batchSelectedIdsAtom, ehBatchProgressAtom } from '../library/library-batch-state.js';
import { resetEhLookupBatchForServerSwitch } from '../library/eh-batch-runner.js';
import { libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryHasIndexErrorAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryOrderAtom, libraryQueryAtom, libraryRootIdAtom, librarySearchTextAtom, librarySortAtom, libraryStatusAtom, libraryUnboundAtom, resetLibraryBrowseState } from '../library/library-browse-state.js';
import { newRootDraftAtom, resetRootState, rootEditDraftAtom } from '../roots-scans/root-state.js';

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
  store.set(ehBatchProgressAtom, { type: 'start', total: 1 });
  const bookDraft = updateEntryDraft(entryDraft({ id: 'entry' }), { customTitle: 'draft' });
  store.set(bookDetailSessionAtom, {
    origin: 'http://previous.test', entryId: 'entry', versionId: 'version',
    selectionGeneration: 0, versionGeneration: 0,
  });
  store.set(entryDraftAtom, bookDraft);
  store.set(lookupSessionAtom, { scope: null, pending: true, candidates: [], message: 'pending' });
  withConfirm(false, () => assert.equal(confirmBookDetailDraftDiscard(store), false));

  const rootDraft = { label: 'draft', serverPath: '', exclusions: '' };
  const rootEditDraft = { id: 'root', label: 'edit', serverPath: '/media/comics', originalServerPath: '/media/comics', exclusions: '' };
  store.set(newRootDraftAtom, rootDraft);
  store.set(rootEditDraftAtom, rootEditDraft);

  resetLibraryBrowseState(store);
  assert.deepEqual([
    store.get(librarySearchTextAtom), store.get(libraryQueryAtom), store.get(libraryIncludeTagsAtom),
    store.get(libraryExcludeTagsAtom), store.get(libraryRootIdAtom), store.get(libraryStatusAtom),
    store.get(librarySortAtom), store.get(libraryOrderAtom), store.get(libraryOffsetAtom), store.get(libraryEhBindSourceAtom),
    store.get(libraryUnboundAtom), store.get(libraryHasIndexErrorAtom),
  ], ['', '', [], [], '', 'active', 'added', '', 0, '', false, false]);
  assert.equal(store.get(entryDraftAtom), bookDraft);
  assert.equal(store.get(newRootDraftAtom), rootDraft);

  assert.equal(store.get(batchNavigationLockAtom), true);
  resetEhLookupBatchForServerSwitch(store);
  assert.deepEqual(store.get(batchSelectedIdsAtom), []);
  assert.equal(store.get(batchNavigationLockAtom), false);
  assert.equal(store.get(entryDraftAtom), bookDraft);
  assert.equal(store.get(rootEditDraftAtom), rootEditDraft);

  resetBookDetailState(store);
  assert.deepEqual(store.get(bookDetailSessionAtom), {
    origin: '', entryId: null, versionId: '', selectionGeneration: 2, versionGeneration: 2,
  });
  assert.equal(store.get(entryDraftAtom), null);
  assert.deepEqual(store.get(lookupSessionAtom), { scope: null, pending: false, candidates: [], message: '' });
  assert.equal(store.get(newRootDraftAtom), rootDraft);
  assert.equal(store.get(rootEditDraftAtom), rootEditDraft);

  resetRootState(store);
  assert.deepEqual(store.get(newRootDraftAtom), { label: '', serverPath: '', exclusions: '' });
  assert.equal(store.get(rootEditDraftAtom), null);
});
