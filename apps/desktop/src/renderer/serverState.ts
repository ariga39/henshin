import type { QueryClient } from '@tanstack/react-query';
import type { createStore } from 'jotai';
import {
  libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom,
  libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySearchTextAtom,
  librarySortAtom, libraryStatusAtom, newRootDraftAtom, rootEditDraftAtom,
} from './appState.js';

export function resetServerScopedState(queryClient: QueryClient, store: ReturnType<typeof createStore>) {
  queryClient.removeQueries({ queryKey: ['server'] });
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
