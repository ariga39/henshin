import { atom } from 'jotai';

export const newRootDraftAtom = atom({ label: '', serverPath: '', exclusions: '' });
export const rootEditDraftAtom = atom<{ id: string; label: string; exclusions: string } | null>(null);
