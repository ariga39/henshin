import { atom } from 'jotai';
import type { ReaderProfile } from '../shared/ipc.js';

export type ReaderDraft = {
  reader: ReaderProfile;
  readerArgs: string;
  readerInitialized: boolean;
};

export function createInitialReaderDraft(): ReaderDraft {
  return {
    reader: { id: crypto.randomUUID(), name: '', mode: 'executable', executable: '', args: [], isDefault: true },
    readerArgs: '',
    readerInitialized: false,
  };
}

export const readerDraftAtom = atom(createInitialReaderDraft());
