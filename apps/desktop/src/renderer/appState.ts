import { atom } from 'jotai';

export type AppRoute = '/library' | '/roots' | '/settings';

export const noticeAtom = atom('');
export const errorAtom = atom('');
export const batchNavigationLockAtom = atom(false);
export const activeRouteAtom = atom<AppRoute>('/library');
