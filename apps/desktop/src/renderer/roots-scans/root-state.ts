import { atom } from 'jotai';
import type { createStore } from 'jotai';

export const newRootDraftAtom = atom({ label: '', serverPath: '', exclusions: '' });
export const rootEditDraftAtom = atom<{ id: string; label: string; serverPath: string; exclusions: string } | null>(null);

export function resetRootState(store: ReturnType<typeof createStore>): void {
  store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
  store.set(rootEditDraftAtom, null);
}
