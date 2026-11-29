import { atom } from 'jotai';

export const noticeAtom = atom('');
export const errorAtom = atom('');
export const batchNavigationLockAtom = atom(false);
export const connectionTestedAtom = atom(0);
