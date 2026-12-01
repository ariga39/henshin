import { atom } from 'jotai';
import type { Store } from 'jotai/vanilla/store';
import type { EntryPersonalFields } from '../domain/library-state.js';
import type { LookupCandidate } from '../api/gallery.js';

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
export const personalFields = [
  'customTitle',
  'note',
  'localTags',
  'hiddenTags',
] as const satisfies ReadonlyArray<keyof EntryPersonalFields>;
export type BookDetailPersonalField = (typeof personalFields)[number];
export type BookDetailPersonalDraft = {
  origin: string;
  entryId: string;
  overrides: Partial<EntryPersonalFields>;
};
export const bookDetailPersonalDraftAtom = atom<BookDetailPersonalDraft | null>(null);
export type BookDetailPersonalPending = {
  scope: string;
  patch: Partial<EntryPersonalFields>;
};
export const bookDetailPersonalPendingAtom = atom<BookDetailPersonalPending | null>(null);
export const bookDetailDirtyAtom = atom((get) => get(bookDetailPersonalDraftAtom) !== null);
export type LookupSession = {
  scope: { origin: string; entryId: string; versionId: string } | null;
  pending: boolean;
  candidates: Array<LookupCandidate>;
  message: string;
};
export const lookupSessionAtom = atom<LookupSession>({
  scope: null,
  pending: false,
  candidates: [],
  message: '',
});
export type DetailBusyKind = 'save' | 'attach' | 'gallery';
export const detailBusyAtom = atom<Record<string, Partial<Record<DetailBusyKind, boolean>>>>({});
export const detailBusyScope = (origin: string, entryId: string, versionId = '') =>
  `${origin}\u0000${entryId}\u0000${versionId}`;
export function setDetailBusy(store: Store, scope: string, kind: DetailBusyKind, busy: boolean) {
  store.set(detailBusyAtom, (current) => {
    const next = { ...current };
    const state = { ...next[scope] };
    if (busy) {
      state[kind] = true;
    } else {
      delete state[kind];
    }
    if (Object.keys(state).length) {
      next[scope] = state;
    } else {
      delete next[scope];
    }
    return next;
  });
}

function sameTags(left: Array<string>, right: Array<string>): boolean {
  return left.length === right.length && left.every((tag, index) => tag === right[index]);
}

export function samePersonalField(
  field: BookDetailPersonalField,
  left: Partial<EntryPersonalFields>,
  right: Partial<EntryPersonalFields>,
): boolean {
  switch (field) {
    case 'customTitle':
      return left.customTitle === right.customTitle;
    case 'note':
      return left.note === right.note;
    case 'localTags':
      return sameTags(left.localTags ?? [], right.localTags ?? []);
    case 'hiddenTags':
      return sameTags(left.hiddenTags ?? [], right.hiddenTags ?? []);
  }
}

export function personalDirtyFields(
  overrides: Partial<EntryPersonalFields>,
): Array<BookDetailPersonalField> {
  return personalFields.filter((field) => field in overrides);
}

export function personalDirtyValues(
  values: EntryPersonalFields,
  baseline: EntryPersonalFields,
): Partial<EntryPersonalFields> {
  const dirty: Partial<EntryPersonalFields> = {};
  if (values.customTitle !== baseline.customTitle) {
    dirty.customTitle = values.customTitle;
  }
  if (values.note !== baseline.note) {
    dirty.note = values.note;
  }
  if (!sameTags(values.localTags, baseline.localTags)) {
    dirty.localTags = [...values.localTags];
  }
  if (!sameTags(values.hiddenTags, baseline.hiddenTags)) {
    dirty.hiddenTags = [...values.hiddenTags];
  }
  return dirty;
}

function pickPersonalFields(
  values: EntryPersonalFields,
  fields: ReadonlyArray<BookDetailPersonalField>,
): Partial<EntryPersonalFields> {
  const picked: Partial<EntryPersonalFields> = {};
  for (const field of fields) {
    Object.assign(picked, { [field]: values[field] });
  }
  return picked;
}

export function personalValuesWithOverrides(
  server: EntryPersonalFields,
  overrides: Partial<EntryPersonalFields>,
): EntryPersonalFields {
  return { ...server, ...overrides };
}

export function personalPendingPatch(store: Store, scope: string): Partial<EntryPersonalFields> {
  const pending = store.get(bookDetailPersonalPendingAtom);
  return pending?.scope === scope ? pending.patch : {};
}

export function setPersonalPending(
  store: Store,
  scope: string,
  patch: Partial<EntryPersonalFields>,
): void {
  store.set(bookDetailPersonalPendingAtom, { scope, patch });
}

export function clearPersonalPending(store: Store, scope: string): void {
  if (store.get(bookDetailPersonalPendingAtom)?.scope === scope) {
    store.set(bookDetailPersonalPendingAtom, null);
  }
}

export function reconcilePersonalValues(
  current: EntryPersonalFields,
  dirtyFields: ReadonlyArray<BookDetailPersonalField>,
  server: EntryPersonalFields,
) {
  const values = { ...server, ...pickPersonalFields(current, dirtyFields) };
  return { values, overrides: personalDirtyValues(values, server) };
}

function sameOverrides(
  left: Partial<EntryPersonalFields>,
  right: Partial<EntryPersonalFields>,
): boolean {
  return personalFields.every(
    (field) =>
      field in left === field in right &&
      (!(field in left) || samePersonalField(field, left, right)),
  );
}

export function remainingPersonalEdits(
  current: Partial<EntryPersonalFields>,
  submitted: Partial<EntryPersonalFields>,
): Partial<EntryPersonalFields> {
  const remaining: Partial<EntryPersonalFields> = {};
  for (const field of personalFields) {
    if (
      !(field in current) ||
      (field in submitted && samePersonalField(field, current, submitted))
    ) {
      continue;
    }
    Object.assign(remaining, { [field]: current[field] });
  }
  return remaining;
}

export function writePersonalDraft(
  store: Store,
  origin: string,
  entryId: string,
  overrides: Partial<EntryPersonalFields>,
): void {
  const current = store.get(bookDetailPersonalDraftAtom);
  if (!personalDirtyFields(overrides).length) {
    if (current?.origin === origin && current.entryId === entryId) {
      store.set(bookDetailPersonalDraftAtom, null);
    }
    return;
  }
  if (
    current?.origin === origin &&
    current.entryId === entryId &&
    sameOverrides(current.overrides, overrides)
  ) {
    return;
  }
  store.set(bookDetailPersonalDraftAtom, { origin, entryId, overrides });
}

export function recordLookupFeedback(
  current: LookupSession,
  scope: NonNullable<LookupSession['scope']>,
  message: string,
): LookupSession {
  const sameScope =
    current.scope?.origin === scope.origin &&
    current.scope.entryId === scope.entryId &&
    current.scope.versionId === scope.versionId;
  return { scope, pending: false, candidates: sameScope ? current.candidates : [], message };
}
