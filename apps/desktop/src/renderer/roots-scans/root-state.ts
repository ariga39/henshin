import { atom } from 'jotai';
import type { createStore } from 'jotai';

export type NewRootDraft = { label: string; serverPath: string; exclusions: string };
export const newRootDraftAtom = atom<NewRootDraft>({ label: '', serverPath: '', exclusions: '' });
export type RootEditValues = {
  label: string;
  serverPath: string;
  exclusions: string;
};

export type RootEditDraft = { id: string; baseline: RootEditValues; values: RootEditValues };
export type RootEditPatch = { label?: string; serverPath?: string; exclusions?: Array<string> };

export const rootEditDraftAtom = atom<RootEditDraft | null>(null);

export function rootEditPatch(values: RootEditValues, baseline: RootEditValues): RootEditPatch {
  const patch: RootEditPatch = {};
  if (values.label !== baseline.label) { patch.label = values.label; }
  if (values.serverPath !== baseline.serverPath) { patch.serverPath = values.serverPath; }
  if (values.exclusions !== baseline.exclusions) {
    patch.exclusions = values.exclusions.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return patch;
}

export function sameNewRootDraft(current: NewRootDraft, submitted: NewRootDraft): boolean {
  return current.label === submitted.label && current.serverPath === submitted.serverPath && current.exclusions === submitted.exclusions;
}

export function sameRootEditValues(left: RootEditValues, right: RootEditValues): boolean {
  return left.label === right.label && left.serverPath === right.serverPath && left.exclusions === right.exclusions;
}

export function advanceRootEditDraft(current: RootEditDraft | null, submitted: RootEditDraft): RootEditDraft | null {
  if (!current || current.id !== submitted.id || !sameRootEditValues(current.baseline, submitted.baseline)) { return current; }
  if (sameRootEditValues(current.values, submitted.values)) { return null; }
  return { ...current, baseline: submitted.values };
}

export function resetRootState(store: ReturnType<typeof createStore>): void {
  store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
  store.set(rootEditDraftAtom, null);
}
