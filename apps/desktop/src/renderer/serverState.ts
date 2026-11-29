import type { QueryClient } from '@tanstack/react-query';
import type { createStore } from 'jotai';
import {
  libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom,
  libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySearchTextAtom,
  librarySortAtom, libraryStatusAtom, batchSelectedIdsAtom, ehBatchProgressAtom,
} from './appState.js';
import { newRootDraftAtom, rootEditDraftAtom } from './rootState.js';
import { selectedEntryIdAtom, selectedVersionIdAtom, entryDraftAtom, bookDetailLookupQueryAtom, lookupSessionAtom } from './book-detail.js';
import { activateBookSelection } from './book-detail-actions.js';
import { cancelEhLookupBatch } from './eh-batch-runner.js';

export function resetServerScopedState(queryClient: QueryClient, store: ReturnType<typeof createStore>) {
  cancelEhLookupBatch();
  queryClient.removeQueries({ queryKey: ['server'] });
  activateBookSelection('', null);
  store.set(selectedEntryIdAtom, null);
  store.set(selectedVersionIdAtom, '');
  store.set(bookDetailLookupQueryAtom, '');
  store.set(lookupSessionAtom, { scope: null, pending: false, candidates: [], message: '' });
  store.set(entryDraftAtom, null);
  store.set(batchSelectedIdsAtom, []);
  store.set(ehBatchProgressAtom, { type: 'reset' });
  store.set(librarySearchTextAtom, '');
  store.set(libraryQueryAtom, '');
  store.set(libraryIncludeTagsAtom, []);
  store.set(libraryExcludeTagsAtom, []);
  store.set(libraryRootIdAtom, '');
  store.set(libraryStatusAtom, 'active');
  store.set(librarySortAtom, 'added');
  store.set(libraryOffsetAtom, 0);
  store.set(libraryEhBindSourceAtom, '');
  store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
  store.set(rootEditDraftAtom, null);
}
