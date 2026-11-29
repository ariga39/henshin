import { atom } from 'jotai';
import type { EntryDraft } from './libraryState.js';

// Owned by the persistent book detail feature, hosted by the app shell.
export const selectedEntryIdAtom = atom<string | null>(null);
export const selectedVersionIdAtom = atom('');
export const bookDetailLookupQueryAtom = atom('');
export const entryDraftAtom = atom<EntryDraft | null>(null);
export type LookupCandidate = { gid: string; token: string; domain: string; url: string; title: string };
export const lookupSessionAtom = atom<{
  scope: { origin: string; entryId: string; versionId: string } | null;
  pending: boolean;
  candidates: Array<LookupCandidate>;
  message: string;
}>({ scope: null, pending: false, candidates: [], message: '' });
