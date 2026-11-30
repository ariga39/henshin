import type { createStore } from 'jotai';
import { bookDetailLookupQueryAtom, bookDetailSessionAtom, entryDraftAtom, lookupSessionAtom } from './book-detail-state.js';

type DetailStore = ReturnType<typeof createStore>;

export type BookDetailActionScope = {
  origin: string;
  entryId: string;
  versionId?: string;
  selectionGeneration: number;
  versionGeneration: number;
};
type BookDetailOriginScope = Omit<BookDetailActionScope, 'entryId' | 'versionId'> & { entryId: string | null };

function resetLookup(store: DetailStore): void {
  store.set(bookDetailLookupQueryAtom, '');
  store.set(lookupSessionAtom, { scope: null, pending: false, candidates: [], message: '' });
}

export function activateDetailOrigin(store: DetailStore, origin: string): void {
  const current = store.get(bookDetailSessionAtom);
  if (current.origin === origin) { return; }
  store.set(bookDetailSessionAtom, {
    ...current,
    origin,
    selectionGeneration: current.selectionGeneration + 1,
    versionGeneration: current.versionGeneration + 1,
  });
  resetLookup(store);
}

export function activateBookSelection(store: DetailStore, origin: string, entryId: string | null): void {
  const active = store.get(bookDetailSessionAtom);
  if (active.origin === origin && active.entryId === entryId) { return; }
  activateDetailOrigin(store, origin);
  const current = store.get(bookDetailSessionAtom);
  store.set(bookDetailSessionAtom, {
    ...current,
    entryId,
    versionId: '',
    selectionGeneration: current.selectionGeneration + 1,
    versionGeneration: current.versionGeneration + 1,
  });
  resetLookup(store);
  store.set(entryDraftAtom, null);
}

export function activateBookVersion(store: DetailStore, origin: string, entryId: string, versionId: string): void {
  activateDetailOrigin(store, origin);
  const current = store.get(bookDetailSessionAtom);
  const selectionChanged = current.entryId !== entryId;
  const versionChanged = selectionChanged || current.versionId !== versionId;
  if (!selectionChanged && !versionChanged) { return; }
  store.set(bookDetailSessionAtom, {
    ...current,
    entryId,
    versionId,
    selectionGeneration: current.selectionGeneration + Number(selectionChanged),
    versionGeneration: current.versionGeneration + Number(versionChanged),
  });
  if (versionChanged) { resetLookup(store); }
}

export function captureBookDetailAction(
  store: DetailStore,
  origin: string,
  entryId: string,
  versionId?: string,
): BookDetailActionScope {
  const current = store.get(bookDetailSessionAtom);
  return {
    origin,
    entryId,
    versionId,
    selectionGeneration: current.selectionGeneration,
    versionGeneration: current.versionGeneration,
  };
}

export function captureBookDetailOriginAction(store: DetailStore, origin: string): BookDetailOriginScope {
  const current = store.get(bookDetailSessionAtom);
  return {
    origin,
    entryId: current.entryId,
    selectionGeneration: current.selectionGeneration,
    versionGeneration: current.versionGeneration,
  };
}

export function isCurrentBookDetailAction(store: DetailStore, scope: BookDetailActionScope | BookDetailOriginScope): boolean {
  const current = store.get(bookDetailSessionAtom);
  return scope.origin === current.origin
    && scope.entryId === current.entryId
    && scope.selectionGeneration === current.selectionGeneration
    && (!('versionId' in scope) || scope.versionId === undefined || (
      scope.versionId === current.versionId && scope.versionGeneration === current.versionGeneration
    ));
}

export async function continueBookDetailAction<T>(
  store: DetailStore,
  scope: BookDetailActionScope,
  waitFor: Promise<unknown>,
  apply: () => T,
): Promise<T | undefined> {
  await waitFor;
  if (!isCurrentBookDetailAction(store, scope)) { return undefined; }
  return apply();
}

export function confirmBookDetailDraftDiscard(store: DetailStore): boolean {
  return !store.get(entryDraftAtom)?.dirty || window.confirm('Discard unsaved personal changes?');
}

export function resetBookDetailState(store: DetailStore): void {
  activateBookSelection(store, '', null);
  store.set(bookDetailLookupQueryAtom, '');
  store.set(entryDraftAtom, null);
  store.set(lookupSessionAtom, { scope: null, pending: false, candidates: [], message: '' });
}
