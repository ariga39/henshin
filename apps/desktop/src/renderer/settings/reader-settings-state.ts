import { atom } from 'jotai';
import type { ReaderProfile } from '../../shared/ipc.js';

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

export function applyExecutableSelection(
  current: ReaderDraft,
  selectedReaderId: string,
  executable: string,
): ReaderDraft {
  if (current.reader.id !== selectedReaderId) { return current; }
  return {
    ...current,
    reader: { ...current.reader, executable },
  };
}

export const readerDraftAtom = atom(createInitialReaderDraft());
