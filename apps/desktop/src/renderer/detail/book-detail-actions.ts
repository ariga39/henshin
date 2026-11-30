import type { createStore } from 'jotai';
import { bookDetailDirtyAtom, bookDetailLookupQueryAtom, bookDetailPersonalDraftAtom, bookDetailSessionAtom, detailBusyAtom, detailBusyScope, lookupSessionAtom } from './book-detail-state.js';

type DetailStore = ReturnType<typeof createStore>;

export type BookDetailActionScope = {
  origin: string;
  entryId: string;
  versionId?: string;
  selectionGeneration: number;
  versionGeneration: number;
};
type BookDetailOriginScope = { origin: string };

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
  store.set(bookDetailPersonalDraftAtom, null);
  store.set(bookDetailDirtyAtom, null);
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

export function captureBookDetailOriginAction(origin: string): BookDetailOriginScope {
  return { origin };
}

export function isCurrentBookDetailAction(store: DetailStore, scope: BookDetailActionScope | BookDetailOriginScope): boolean {
  const current = store.get(bookDetailSessionAtom);
  if (scope.origin !== current.origin) { return false; }
  if (!('entryId' in scope)) { return true; }
  return scope.entryId === current.entryId
    && scope.selectionGeneration === current.selectionGeneration
    && (scope.versionId === undefined || (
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
  const dirty = store.get(bookDetailDirtyAtom);
  const session = store.get(bookDetailSessionAtom);
  const savePending = session.entryId !== null
    && Boolean(store.get(detailBusyAtom)[detailBusyScope(session.origin, session.entryId)]?.save);
  const hasUnsavedDraft = dirty?.dirty && dirty.origin === session.origin && dirty.entryId === session.entryId;
  return !(hasUnsavedDraft || savePending) || window.confirm('Discard unsaved personal changes?');
}

export function resetBookDetailState(store: DetailStore): void {
  activateBookSelection(store, '', null);
  store.set(bookDetailLookupQueryAtom, '');
  store.set(bookDetailPersonalDraftAtom, null);
  store.set(bookDetailDirtyAtom, null);
  store.set(lookupSessionAtom, { scope: null, pending: false, candidates: [], message: '' });
}
