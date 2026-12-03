import { atom } from 'jotai';
import type { ReaderProfile } from '../../shared/ipc.js';

export type ReaderFormValues = {
  reader: ReaderProfile;
  readerArgs: string;
};

export type ReaderSettingsDraft = {
  values: ReaderFormValues;
  revision: number;
  saving: boolean;
  defaultBaseline: boolean;
  defaultDirty: boolean;
  message: string;
};

export const readerSettingsDraftAtom = atom<ReaderSettingsDraft | null>(null);

export function readerDefaultIsDirty(values: ReaderFormValues, baseline: boolean): boolean {
  return values.reader.isDefault !== baseline;
}

export type ReaderListAction = 'form' | 'default' | 'delete';

export type ReaderListWrite = {
  readers: Array<ReaderProfile>;
  submittedDraft: ReaderFormValues;
  submittedDefaultDirty: boolean;
  action: ReaderListAction;
  deletedReaderId?: string;
};

export type ReaderFormReconciliation = {
  values: ReaderFormValues;
  resetBaseline: boolean;
  rebaseDefault: boolean;
};

export function createInitialReaderValues(readers: Array<ReaderProfile> = []): ReaderFormValues {
  const selected = readers.find((reader) => reader.isDefault) ?? readers[0];
  return selected
    ? readerFormValuesForProfile(selected)
    : createNewReaderValues(readers.length === 0);
}

export function createNewReaderValues(isDefault = true): ReaderFormValues {
  return {
    reader: {
      id: crypto.randomUUID(),
      name: '',
      mode: 'executable',
      executable: '',
      args: [],
      isDefault,
    },
    readerArgs: '',
  };
}

export function readerFormValuesForProfile(reader: ReaderProfile): ReaderFormValues {
  return { reader, readerArgs: reader.args.join('\n') };
}

export function readerFormValuesEqual(left: ReaderFormValues, right: ReaderFormValues): boolean {
  return (
    left.reader.id === right.reader.id &&
    left.reader.name === right.reader.name &&
    left.reader.mode === right.reader.mode &&
    left.reader.executable === right.reader.executable &&
    left.reader.isDefault === right.reader.isDefault &&
    left.readerArgs === right.readerArgs
  );
}

export function applyExecutableSelection(
  current: ReaderFormValues,
  selectedReaderId: string,
  executable: string,
): ReaderFormValues {
  if (current.reader.id !== selectedReaderId) {
    return current;
  }
  return { ...current, reader: { ...current.reader, executable } };
}

export function reconcileReaderFormAfterListWrite(
  current: ReaderFormValues,
  currentDefaultDirty: boolean,
  write: ReaderListWrite,
): ReaderFormReconciliation {
  if (write.action === 'delete' && current.reader.id === write.deletedReaderId) {
    return {
      values: createInitialReaderValues(write.readers),
      resetBaseline: true,
      rebaseDefault: false,
    };
  }

  if (write.action === 'form' && readerFormValuesEqual(current, write.submittedDraft)) {
    const saved = write.readers.find((reader) => reader.id === write.submittedDraft.reader.id);
    if (saved) {
      return {
        values: readerFormValuesForProfile(saved),
        resetBaseline: true,
        rebaseDefault: false,
      };
    }
  }

  const saved = write.readers.find((reader) => reader.id === current.reader.id);
  const sameProfile = current.reader.id === write.submittedDraft.reader.id;
  const canReconcileDefault = sameProfile
    ? write.action === 'delete'
      ? !write.submittedDefaultDirty && !currentDefaultDirty
      : current.reader.isDefault === write.submittedDraft.reader.isDefault
    : !currentDefaultDirty;
  if (saved && canReconcileDefault) {
    return {
      values: { ...current, reader: { ...current.reader, isDefault: saved.isDefault } },
      resetBaseline: false,
      rebaseDefault: current.reader.isDefault !== saved.isDefault || currentDefaultDirty,
    };
  }

  return { values: current, resetBaseline: false, rebaseDefault: false };
}

export function deleteReaderProfiles(
  readers: Array<ReaderProfile>,
  readerId: string,
): Array<ReaderProfile> {
  const remaining = readers.filter((reader) => reader.id !== readerId);
  if (
    !readers.some((reader) => reader.id === readerId && reader.isDefault) ||
    remaining.length === 0
  ) {
    return remaining;
  }
  return remaining.map((reader, index) => ({ ...reader, isDefault: index === 0 }));
}

export function upsertReaderProfile(
  readers: Array<ReaderProfile>,
  saved: ReaderProfile,
): Array<ReaderProfile> {
  return [
    ...readers.flatMap((reader) =>
      reader.id === saved.id
        ? []
        : [{ ...reader, isDefault: saved.isDefault ? false : reader.isDefault }],
    ),
    saved,
  ];
}

export function readerValidationError(reader: ReaderProfile): string | undefined {
  if (!reader.name.trim()) {
    return 'Enter a reader name.';
  }
  if (reader.mode === 'executable' && !reader.executable?.trim()) {
    return 'Choose an executable path.';
  }
  return undefined;
}
