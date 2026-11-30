import { atom } from 'jotai';
import type { createStore } from 'jotai';

export type RootFormValues = { label: string; serverPath: string; exclusions: string };
export type NewRootDraft = RootFormValues;
export const newRootDraftAtom = atom<NewRootDraft>({ label: '', serverPath: '', exclusions: '' });
export type RootEditValues = RootFormValues;

export type RootEditDraft = { id: string; baseline: RootEditValues; values: RootEditValues };
export type RootEditPatch = { label?: string; serverPath?: string; exclusions?: Array<string> };
export type RootEditFieldMeta = Partial<Record<keyof RootFormValues, { isDefaultValue: boolean }>>;

export const rootEditDraftAtom = atom<RootEditDraft | null>(null);

export function rootEditPatch(values: RootEditValues, fieldMeta: RootEditFieldMeta): RootEditPatch {
  const patch: RootEditPatch = {};
  if (fieldMeta.label && !fieldMeta.label.isDefaultValue) { patch.label = values.label; }
  if (fieldMeta.serverPath && !fieldMeta.serverPath.isDefaultValue) { patch.serverPath = values.serverPath; }
  if (fieldMeta.exclusions && !fieldMeta.exclusions.isDefaultValue) {
    patch.exclusions = values.exclusions.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return patch;
}

export function sameRootFormValues(current: RootFormValues, submitted: RootFormValues): boolean {
  return current.label === submitted.label && current.serverPath === submitted.serverPath && current.exclusions === submitted.exclusions;
}

export function advanceRootEditDraft(current: RootEditDraft | null, submitted: RootEditDraft): RootEditDraft | null {
  if (!current || current.id !== submitted.id || !sameRootFormValues(current.baseline, submitted.baseline)) { return current; }
  if (sameRootFormValues(current.values, submitted.values)) { return null; }
  return { ...current, baseline: submitted.values };
}

export function resetRootState(store: ReturnType<typeof createStore>): void {
  store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
  store.set(rootEditDraftAtom, null);
}
