import { atom } from 'jotai';
import { atomWithReducer } from 'jotai/utils';
import type { EhBatchProgress, EhBatchProgressAction } from './libraryState.js';
import { reduceEhBatchProgress } from './libraryState.js';

export const noticeAtom = atom('');
export const errorAtom = atom('');
export const batchSelectedIdsAtom = atom<Array<string>>([]);
export const ehBatchProgressAtom = atomWithReducer<EhBatchProgress | null, EhBatchProgressAction>(null, reduceEhBatchProgress);
export const batchNavigationLockAtom = atom((get) => Boolean(get(ehBatchProgressAtom)?.running));
export const librarySearchTextAtom = atom('');
export const libraryQueryAtom = atom('');
export const libraryIncludeTagsAtom = atom<Array<string>>([]);
export const libraryExcludeTagsAtom = atom<Array<string>>([]);
export const libraryRootIdAtom = atom('');
export const libraryStatusAtom = atom('active');
export const librarySortAtom = atom('added');
export const libraryOffsetAtom = atom(0);
export const libraryEhBindSourceAtom = atom<'' | 'auto'>('');
