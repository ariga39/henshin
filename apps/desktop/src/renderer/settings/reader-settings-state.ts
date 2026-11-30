import { atom } from 'jotai';
import type { ReaderProfile } from '../../shared/ipc.js';

export type ReaderFormValues = {
  reader: ReaderProfile;
  readerArgs: string;
};

export const readerFormFieldNames = ['reader.name', 'reader.mode', 'reader.executable', 'reader.isDefault', 'readerArgs'] as const;
export type ReaderFormFieldName = typeof readerFormFieldNames[number];

export type ReaderDraftSnapshot = {
  // This serializes Form values, baseline, and dirty field names for route remount hydration.
  values: ReaderFormValues;
  defaultValues: ReaderFormValues;
  dirtyFields: Array<ReaderFormFieldName>;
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
): ReaderDraftSnapshot {
  const savedReader = readers.find((reader) => reader.id === snapshot.values.reader.id);
  if (!savedReader || snapshot.dirtyFields.includes('reader.isDefault')) { return snapshot; }
  if (snapshot.values.reader.isDefault === savedReader.isDefault && snapshot.defaultValues.reader.isDefault === savedReader.isDefault) { return snapshot; }
  return {
    values: { ...snapshot.values, reader: { ...snapshot.values.reader, isDefault: savedReader.isDefault } },
    defaultValues: { ...snapshot.defaultValues, reader: { ...snapshot.defaultValues.reader, isDefault: savedReader.isDefault } },
    dirtyFields: snapshot.dirtyFields,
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
    const fresh = createNewReaderValues(readers.length === 0);
    return { values: fresh, defaultValues: fresh, dirtyFields: [] };
  }

  if (action === 'default'
    && current.values.reader.id === submitted.reader.id
    && current.values.reader.isDefault === submitted.reader.isDefault) {
    const savedReader = readers.find((reader) => reader.id === current.values.reader.id);
    return savedReader
      ? rebaseReaderDefault(current, savedReader.isDefault)
      : current;
  }

  if (action === 'form') {
    if (!readerFormValuesEqual(current.values, submitted)) { return current; }
    const savedReader = readers.find((reader) => reader.id === submitted.reader.id);
    return savedReader
      ? { values: readerFormValuesForProfile(savedReader), defaultValues: readerFormValuesForProfile(savedReader), dirtyFields: [] }
      : current;
  }

  return restoreReaderDraftSnapshot(current, readers);
}

function rebaseReaderDefault(snapshot: ReaderDraftSnapshot, isDefault: boolean): ReaderDraftSnapshot {
  if (snapshot.values.reader.isDefault === isDefault
    && snapshot.defaultValues.reader.isDefault === isDefault
    && !snapshot.dirtyFields.includes('reader.isDefault')) { return snapshot; }
  return {
    values: { ...snapshot.values, reader: { ...snapshot.values.reader, isDefault } },
    defaultValues: { ...snapshot.defaultValues, reader: { ...snapshot.defaultValues.reader, isDefault } },
    dirtyFields: snapshot.dirtyFields.filter((field) => field !== 'reader.isDefault'),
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
