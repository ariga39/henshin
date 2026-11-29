import { atom } from 'jotai';
import type { createStore } from 'jotai';
import type { EntryDraft } from './libraryState.js';
import { activateBookSelection } from './book-detail-actions.js';

// Owned by the persistent book detail feature, hosted by the app shell.
export const bookDetailSessionAtom = atom({
  origin: '',
  entryId: null as string | null,
  versionId: '',
  selectionGeneration: 0,
  versionGeneration: 0,
});
export const selectedEntryIdAtom = atom((get) => get(bookDetailSessionAtom).entryId);
export const selectedVersionIdAtom = atom((get) => get(bookDetailSessionAtom).versionId);
export const bookDetailLookupQueryAtom = atom('');
export const entryDraftAtom = atom<EntryDraft | null>(null);
export const bookDetailGalleryMutationKeyAtom = atom((get) => {
  const session = get(bookDetailSessionAtom);
  return [
    'book-detail-gallery',
    session.origin,
    session.entryId,
    session.versionId,
    session.selectionGeneration,
    session.versionGeneration,
  ] as const;
});
export type LookupCandidate = { gid: string; token: string; domain: string; url: string; title: string };
export type LookupSession = {
  scope: { origin: string; entryId: string; versionId: string } | null;
  pending: boolean;
  candidates: Array<LookupCandidate>;
  message: string;
};
export const lookupSessionAtom = atom<LookupSession>({ scope: null, pending: false, candidates: [], message: '' });

export function recordLookupFeedback(
  current: LookupSession,
  scope: NonNullable<LookupSession['scope']>,
  message: string,
): LookupSession {
  const sameScope = current.scope?.origin === scope.origin
    && current.scope.entryId === scope.entryId
    && current.scope.versionId === scope.versionId;
  return { scope, pending: false, candidates: sameScope ? current.candidates : [], message };
}

export function confirmBookDetailDraftDiscard(store: ReturnType<typeof createStore>): boolean {
  return !store.get(entryDraftAtom)?.dirty || window.confirm('Discard unsaved personal changes?');
}

export function resetBookDetailState(store: ReturnType<typeof createStore>): void {
  activateBookSelection(store, '', null);
  store.set(bookDetailLookupQueryAtom, '');
  store.set(entryDraftAtom, null);
  store.set(lookupSessionAtom, { scope: null, pending: false, candidates: [], message: '' });
}
