import { atom } from 'jotai';
import type { createStore } from 'jotai';
import { currentLibraryFilters } from '../domain/library-state.js';

export const librarySearchTextAtom = atom('');
export const libraryQueryAtom = atom('');
export const libraryIncludeTagsAtom = atom<Array<string>>([]);
export const libraryExcludeTagsAtom = atom<Array<string>>([]);
export const libraryRootIdAtom = atom('');
export const libraryStatusAtom = atom('active');
export const librarySortAtom = atom('added');
export const libraryOffsetAtom = atom(0);
export const libraryEhBindSourceAtom = atom<'' | 'auto'>('');

export function resetLibraryBrowseState(store: ReturnType<typeof createStore>): void {
  store.set(librarySearchTextAtom, '');
  store.set(libraryQueryAtom, '');
  store.set(libraryIncludeTagsAtom, []);
  store.set(libraryExcludeTagsAtom, []);
  store.set(libraryRootIdAtom, '');
  store.set(libraryStatusAtom, 'active');
  store.set(librarySortAtom, 'added');
  store.set(libraryOffsetAtom, 0);
  store.set(libraryEhBindSourceAtom, '');
}

export const libraryCurrentFiltersAtom = atom((get) => currentLibraryFilters({
  query: get(libraryQueryAtom),
  includeTags: get(libraryIncludeTagsAtom),
  excludeTags: get(libraryExcludeTagsAtom),
  rootId: get(libraryRootIdAtom),
  status: get(libraryStatusAtom),
  sort: get(librarySortAtom),
  offset: get(libraryOffsetAtom),
  ehBindSource: get(libraryEhBindSourceAtom),
}));
