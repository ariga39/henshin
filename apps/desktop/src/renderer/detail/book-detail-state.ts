import { atom } from 'jotai';
import type { Store } from 'jotai/vanilla/store';
import type { EntryPersonalFields } from '../domain/library-state.js';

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
export type BookDetailPersonalField = keyof EntryPersonalFields;
export type BookDetailPersonalDraft = {
  origin: string;
  entryId: string;
  values: EntryPersonalFields;
  dirtyFields: Array<BookDetailPersonalField>;
};
export function rebaseBookDetailPersonalDraft(
  draft: BookDetailPersonalDraft | null,
  origin: string,
  entryId: string,
  saved: EntryPersonalFields,
  submitted: Partial<EntryPersonalFields>,
): BookDetailPersonalDraft | null {
  if (!draft || draft.origin !== origin || draft.entryId !== entryId) { return draft; }
  const values = clonePersonalFields(saved);
  for (const field of personalFields) {
    const submittedValue = submitted[field];
    const changedAfterSubmit = submittedValue === undefined
      ? draft.dirtyFields.includes(field)
      : !samePersonalField(field, draft.values[field], submittedValue);
    if (changedAfterSubmit) {
      setPersonalField(values, field, draft.values[field]);
    }
  }
  const dirtyFields = personalFields.filter((field) => !samePersonalField(field, values[field], saved[field]));
  return { ...draft, values, dirtyFields };
}

const personalFields: Array<BookDetailPersonalField> = ['customTitle', 'note', 'localTags', 'hiddenTags'];
function clonePersonalFields(fields: EntryPersonalFields): EntryPersonalFields {
  return { ...fields, localTags: [...fields.localTags], hiddenTags: [...fields.hiddenTags] };
}
function samePersonalField(field: BookDetailPersonalField, left: EntryPersonalFields[BookDetailPersonalField], right: EntryPersonalFields[BookDetailPersonalField]): boolean {
  return field === 'localTags' || field === 'hiddenTags'
    ? Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((tag, index) => tag === right[index])
    : left === right;
}
function setPersonalField(values: EntryPersonalFields, field: BookDetailPersonalField, value: EntryPersonalFields[BookDetailPersonalField]): void {
  if (field === 'customTitle' && typeof value === 'string') { values.customTitle = value; }
  else if (field === 'note' && typeof value === 'string') { values.note = value; }
  else if (field === 'localTags' && Array.isArray(value)) { values.localTags = [...value]; }
  else if (field === 'hiddenTags' && Array.isArray(value)) { values.hiddenTags = [...value]; }
}
export const bookDetailPersonalDraftAtom = atom<BookDetailPersonalDraft | null>(null);
export const bookDetailDirtyAtom = atom<{ origin: string; entryId: string; dirty: boolean } | null>(null);
export type LookupCandidate = { gid: string; token: string; domain: string; url: string; title: string };
export type LookupSession = {
  scope: { origin: string; entryId: string; versionId: string } | null;
  pending: boolean;
  candidates: Array<LookupCandidate>;
  message: string;
};
export const lookupSessionAtom = atom<LookupSession>({ scope: null, pending: false, candidates: [], message: '' });
export type DetailBusyKind = 'save' | 'attach' | 'gallery';
export const detailBusyAtom = atom<Record<string, Partial<Record<DetailBusyKind, boolean>>>>({});
export const detailBusyScope = (origin: string, entryId: string, versionId = '') => `${origin}\u0000${entryId}\u0000${versionId}`;
export function setDetailBusy(store: Store, scope: string, kind: DetailBusyKind, busy: boolean) {
  store.set(detailBusyAtom, (current) => {
    const next = { ...current };
    const state = { ...next[scope] };
    if (busy) { state[kind] = true; } else { delete state[kind]; }
    if (Object.keys(state).length) { next[scope] = state; } else { delete next[scope]; }
    return next;
  });
}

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
