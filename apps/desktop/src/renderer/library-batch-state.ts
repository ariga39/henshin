import { atom } from 'jotai';
import { atomWithReducer } from 'jotai/utils';
import type { EhBatchProgress, EhBatchProgressAction } from './libraryState.js';
import { reduceEhBatchProgress } from './libraryState.js';

export const batchSelectedIdsAtom = atom<Array<string>>([]);
export const ehBatchProgressAtom = atomWithReducer<EhBatchProgress | null, EhBatchProgressAction>(null, reduceEhBatchProgress);
export const batchNavigationLockAtom = atom((get) => Boolean(get(ehBatchProgressAtom)?.running));
