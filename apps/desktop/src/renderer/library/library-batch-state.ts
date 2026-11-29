import { atom } from 'jotai';
import { atomWithReducer } from 'jotai/utils';
import type { createStore } from 'jotai';
import type { EhBatchProgress, EhBatchProgressAction } from '../domain/library-state.js';
import { reduceEhBatchProgress } from '../domain/library-state.js';

export const batchSelectedIdsAtom = atom<Array<string>>([]);
export const ehBatchProgressAtom = atomWithReducer<EhBatchProgress | null, EhBatchProgressAction>(null, reduceEhBatchProgress);
export const ehBatchSummaryDismissedAtom = atom(false);
export const batchNavigationLockAtom = atom((get) => Boolean(get(ehBatchProgressAtom)?.running));

export function resetLibraryBatchState(store: ReturnType<typeof createStore>): void {
  store.set(batchSelectedIdsAtom, []);
  store.set(ehBatchProgressAtom, { type: 'reset' });
  store.set(ehBatchSummaryDismissedAtom, false);
}
