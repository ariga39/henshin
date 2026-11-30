import { atom } from 'jotai';
import type { ReaderProfile } from '../../shared/ipc.js';

export type ReaderFormValues = {
  reader: ReaderProfile;
  readerArgs: string;
};

export type ReaderDraftSnapshot = {
  values: ReaderFormValues;
  // Keep the Form-reported default-field intent across Settings route unmounts.
  defaultFieldDirty: boolean;
};

export const readerListMutationKey = ['desktop-config', 'reader-list'] as const;

export function createNewReaderValues(isDefault = true): ReaderFormValues {
  return {
    reader: { id: crypto.randomUUID(), name: '', mode: 'executable', executable: '', args: [], isDefault },
    readerArgs: '',
  };
}

export function createInitialReaderValues(readers: Array<ReaderProfile> = []): ReaderFormValues {
  const selected = readers.find((reader) => reader.isDefault) ?? readers[0];
  return selected
    ? readerFormValuesForProfile(selected)
    : createNewReaderValues(readers.length === 0);
}

export function readerFormValuesForProfile(reader: ReaderProfile): ReaderFormValues {
  return { reader, readerArgs: reader.args.join('\n') };
}

export function readerFormValuesEqual(left: ReaderFormValues, right: ReaderFormValues): boolean {
  return left.reader.id === right.reader.id
    && left.reader.name === right.reader.name
    && left.reader.mode === right.reader.mode
    && left.reader.executable === right.reader.executable
    && left.reader.isDefault === right.reader.isDefault
    && left.readerArgs === right.readerArgs;
}

export function restoreReaderDraftSnapshot(
  snapshot: ReaderDraftSnapshot,
  readers: Array<ReaderProfile>,
): ReaderFormValues {
  const savedReader = readers.find((reader) => reader.id === snapshot.values.reader.id);
  if (!savedReader || snapshot.defaultFieldDirty) { return snapshot.values; }
  return {
    ...snapshot.values,
    reader: { ...snapshot.values.reader, isDefault: savedReader.isDefault },
  };
}

export function applyReaderListDefaultSelection(current: ReaderFormValues, readerId: string): ReaderFormValues {
  return {
    ...current,
    reader: { ...current.reader, isDefault: current.reader.id === readerId },
  };
}

export function applyExecutableSelection(
  current: ReaderDraftSnapshot | null,
  selectedReaderId: string,
  executable: string,
): ReaderDraftSnapshot | null {
  if (!current || current.values.reader.id !== selectedReaderId) { return current; }
  return {
    ...current,
    values: {
      ...current.values,
      reader: { ...current.values.reader, executable },
    },
  };
}

export function reconcileReaderSnapshotAfterSave(
  current: ReaderDraftSnapshot | null,
  submitted: ReaderFormValues,
  readers: Array<ReaderProfile>,
  action: 'form' | 'default' | 'delete',
  deletedReaderId?: string,
): ReaderDraftSnapshot | null {
  if (!current) { return current; }

  if (action === 'delete' && current.values.reader.id === deletedReaderId) {
    return { values: createNewReaderValues(readers.length === 0), defaultFieldDirty: false };
  }

  if (action === 'default'
    && current.values.reader.id === submitted.reader.id
    && current.values.reader.isDefault === submitted.reader.isDefault) {
    return { ...current, defaultFieldDirty: false };
  }

  if (!readerFormValuesEqual(current.values, submitted)) { return current; }
  if (action === 'delete') { return current; }

  const savedReader = readers.find((reader) => reader.id === submitted.reader.id);
  return savedReader
    ? { values: readerFormValuesForProfile(savedReader), defaultFieldDirty: false }
    : current;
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

export function upsertReaderProfile(readers: Array<ReaderProfile>, saved: ReaderProfile): Array<ReaderProfile> {
  return [
    ...readers
      .flatMap((reader) => reader.id === saved.id
        ? []
        : [{ ...reader, isDefault: saved.isDefault ? false : reader.isDefault }]),
    saved,
  ];
}

export const readerDraftAtom = atom<ReaderDraftSnapshot | null>(null);
