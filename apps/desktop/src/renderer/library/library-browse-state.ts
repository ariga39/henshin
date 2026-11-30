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
export const libraryOrderAtom = atom<'' | 'asc' | 'desc'>('');
export const libraryOffsetAtom = atom(0);
export const libraryEhBindSourceAtom = atom<'' | 'auto'>('');
export const libraryUnboundAtom = atom(false);
export const libraryHasIndexErrorAtom = atom(false);

const tagIdentity = (tag: string) => {
  const normalized = tag.normalize('NFKC').toLowerCase();
  const colon = normalized.indexOf(':');
  if (colon === -1) { return normalized.trim(); }
  return `${normalized.slice(0, colon).trim()}:${normalized.slice(colon + 1).trim()}`;
};

export function addLibraryTagFilter(
  store: ReturnType<typeof createStore>,
  tag: string,
  mode: 'include' | 'exclude' = 'include',
): void {
  const includeTags = store.get(libraryIncludeTagsAtom);
  const excludeTags = store.get(libraryExcludeTagsAtom);
  const targetTags = mode === 'include' ? includeTags : excludeTags;
  const oppositeTags = mode === 'include' ? excludeTags : includeTags;
  const targetAtom = mode === 'include' ? libraryIncludeTagsAtom : libraryExcludeTagsAtom;
  const oppositeAtom = mode === 'include' ? libraryExcludeTagsAtom : libraryIncludeTagsAtom;
  const identity = tagIdentity(tag);

  if (!targetTags.some((item) => tagIdentity(item) === identity)) { store.set(targetAtom, [...targetTags, tag]); }
  if (oppositeTags.some((item) => tagIdentity(item) === identity)) {
    store.set(oppositeAtom, oppositeTags.filter((item) => tagIdentity(item) !== identity));
  }
  store.set(libraryOffsetAtom, 0);
}

export function resetLibraryBrowseState(store: ReturnType<typeof createStore>): void {
  store.set(librarySearchTextAtom, '');
  store.set(libraryQueryAtom, '');
  store.set(libraryIncludeTagsAtom, []);
  store.set(libraryExcludeTagsAtom, []);
  store.set(libraryRootIdAtom, '');
  store.set(libraryStatusAtom, 'active');
  store.set(librarySortAtom, 'added');
  store.set(libraryOrderAtom, '');
  store.set(libraryOffsetAtom, 0);
  store.set(libraryEhBindSourceAtom, '');
  store.set(libraryUnboundAtom, false);
  store.set(libraryHasIndexErrorAtom, false);
}

export const libraryCurrentFiltersAtom = atom((get) => currentLibraryFilters({
  query: get(libraryQueryAtom),
  includeTags: get(libraryIncludeTagsAtom),
  excludeTags: get(libraryExcludeTagsAtom),
  rootId: get(libraryRootIdAtom),
  status: get(libraryStatusAtom),
  sort: get(librarySortAtom),
  order: get(libraryOrderAtom),
  offset: get(libraryOffsetAtom),
  ehBindSource: get(libraryEhBindSourceAtom),
  unbound: get(libraryUnboundAtom),
  hasIndexError: get(libraryHasIndexErrorAtom),
}));
