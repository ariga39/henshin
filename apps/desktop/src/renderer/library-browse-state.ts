import { atom } from 'jotai';
import { currentLibraryFilters } from './libraryState.js';

export const librarySearchTextAtom = atom('');
export const libraryQueryAtom = atom('');
export const libraryIncludeTagsAtom = atom<Array<string>>([]);
export const libraryExcludeTagsAtom = atom<Array<string>>([]);
export const libraryRootIdAtom = atom('');
export const libraryStatusAtom = atom('active');
export const librarySortAtom = atom('added');
export const libraryOffsetAtom = atom(0);
export const libraryEhBindSourceAtom = atom<'' | 'auto'>('');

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
