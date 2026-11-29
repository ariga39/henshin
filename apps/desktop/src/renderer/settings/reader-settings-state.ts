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

export function readerValidationError(reader: ReaderProfile): string | undefined {
  if (!reader.name.trim()) { return 'Enter a reader name.'; }
  if (reader.mode === 'executable' && !reader.executable?.trim()) { return 'Choose an executable path.'; }
  return undefined;
}

export function deleteReaderProfiles(readers: Array<ReaderProfile>, readerId: string): Array<ReaderProfile> {
  const remaining = readers.filter((reader) => reader.id !== readerId);
  if (!readers.some((reader) => reader.id === readerId && reader.isDefault) || remaining.length === 0) {
    return remaining;
  }
  return remaining.map((reader, index) => ({ ...reader, isDefault: index === 0 }));
}

export function reconcileReaderDraftDefault(current: ReaderDraft, readers: Array<ReaderProfile>): ReaderDraft {
  const savedReader = readers.find((reader) => reader.id === current.reader.id);
  if (!savedReader || current.reader.isDefault === savedReader.isDefault) { return current; }
  return {
    ...current,
    reader: { ...current.reader, isDefault: savedReader.isDefault },
  };
}

export function upsertReaderProfile(readers: Array<ReaderProfile>, saved: ReaderProfile): Array<ReaderProfile> {
  return [
    ...readers
      .flatMap((reader) => reader.id === saved.id
        ? []
        : [{ ...reader, isDefault: saved.isDefault ? false : reader.isDefault }]),
    saved,
  ];
}

export function clearDeletedReaderDraft(current: ReaderDraft, readerId: string, hasReaders: boolean): ReaderDraft {
  if (current.reader.id !== readerId) { return current; }
  const fresh = createInitialReaderDraft();
  return {
    ...fresh,
    reader: { ...fresh.reader, isDefault: !hasReaders },
    readerInitialized: true,
  };
}

export const readerDraftAtom = atom(createInitialReaderDraft());
