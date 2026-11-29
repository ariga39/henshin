import { atom } from 'jotai';

export const noticeAtom = atom('');
export const errorAtom = atom('');
export const batchNavigationLockAtom = atom(false);
export const newRootDraftAtom = atom({ label: '', serverPath: '', exclusions: '' });
export const rootEditDraftAtom = atom<{ id: string; label: string; exclusions: string } | null>(null);
export const librarySearchTextAtom = atom('');
export const libraryQueryAtom = atom('');
export const libraryIncludeTagsAtom = atom<Array<string>>([]);
export const libraryExcludeTagsAtom = atom<Array<string>>([]);
export const libraryRootIdAtom = atom('');
export const libraryStatusAtom = atom('active');
export const librarySortAtom = atom('added');
export const libraryOffsetAtom = atom(0);
export const libraryEhBindSourceAtom = atom<'' | 'auto'>('');
