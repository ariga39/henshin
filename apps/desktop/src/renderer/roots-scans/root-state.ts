import { atom } from 'jotai';
import type { createStore } from 'jotai';

export type NewRootDraft = { label: string; serverPath: string; exclusions: string };
export const newRootDraftAtom = atom<NewRootDraft>({ label: '', serverPath: '', exclusions: '' });
export type RootEditDraft = {
  id: string;
  label: string;
  serverPath: string;
  originalServerPath: string;
  exclusions: string;
};

export const rootEditDraftAtom = atom<RootEditDraft | null>(null);

export function rootEditPatch(draft: RootEditDraft) {
  const patch = {
    label: draft.label,
    exclusions: draft.exclusions.split(',').map((item) => item.trim()).filter(Boolean),
  };
  return draft.serverPath === draft.originalServerPath
    ? patch
    : { ...patch, serverPath: draft.serverPath };
}

export function resetRootState(store: ReturnType<typeof createStore>): void {
  store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
  store.set(rootEditDraftAtom, null);
}
