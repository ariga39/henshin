import { atom } from 'jotai';

export const noticeAtom = atom('');
export const errorAtom = atom('');
export const batchNavigationLockAtom = atom(false);
export const connectionTestedAtom = atom(0);
export const newRootDraftAtom = atom({ label: '', serverPath: '', exclusions: '' });
export const rootEditDraftAtom = atom<{ id: string; label: string; exclusions: string } | null>(null);
