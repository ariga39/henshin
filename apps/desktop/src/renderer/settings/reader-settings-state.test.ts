import assert from 'node:assert/strict';
import test from 'node:test';
import { applyExecutableSelection, applyReaderListDefaultSelection, createInitialReaderValues, deleteReaderProfiles, readerFormValuesForProfile, readerValidationError, reconcileReaderFormAfterListWrite, upsertReaderProfile } from './reader-settings-state.js';
import type { ReaderFormValues, ReaderListWrite } from './reader-settings-state.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

void test('a new reader has an identity before its first save', () => {
  assert.match(createInitialReaderValues().reader.id, /^[0-9a-f-]{36}$/i);
});

void test('reader names are required in both modes and executable mode requires a path', () => {
  const reader = createInitialReaderValues().reader;
  assert.equal(readerValidationError(reader), 'Enter a reader name.');
  assert.equal(readerValidationError({ ...reader, name: ' Reader ' }), 'Choose an executable path.');
  assert.equal(readerValidationError({ ...reader, name: ' Reader ', executable: '/reader' }), undefined);
  assert.equal(readerValidationError({ ...reader, mode: 'system', name: 'System app' }), undefined);
});

void test('deleting the default promotes the first remaining reader', () => {
  const readers = [
    { id: 'one', name: 'One', mode: 'system' as const, args: [], isDefault: true },
    { id: 'two', name: 'Two', mode: 'system' as const, args: [], isDefault: false },
  ];
  assert.deepEqual(deleteReaderProfiles(readers, 'one').map(({ id, isDefault }) => ({ id, isDefault })), [
    { id: 'two', isDefault: true },
  ]);
  assert.deepEqual(deleteReaderProfiles(readers.slice(0, 1), 'one'), []);
});

void test('deleting the selected reader selects its promoted successor', () => {
  const readers = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
  ];
  const submitted = readerFormValuesForProfile(readers[0]);
  const write: ReaderListWrite = {
    readers: deleteReaderProfiles(readers, 'a'),
    submittedDraft: submitted,
    submittedDefaultDirty: false,
    action: 'delete',
    deletedReaderId: 'a',
  };

  const result = reconcileReaderFormAfterListWrite(submitted, false, write);

  assert.equal(result.resetBaseline, true);
  assert.equal(result.values.reader.id, 'b');
  assert.equal(result.values.reader.isDefault, true);
});

void test('a clean selected default adopts promotion while preserving newer text', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true },
    { id: 'b', name: 'Reader B', mode: 'executable' as const, executable: '/reader-b', args: [], isDefault: false },
  ];
  const submitted = readerFormValuesForProfile(previous[0]);
  const selected = readerFormValuesForProfile(previous[1]);
  const current = { ...selected, reader: { ...selected.reader, name: 'Edited B' }, readerArgs: '--page\n3' };
  const write: ReaderListWrite = {
    readers: deleteReaderProfiles(previous, 'a'),
    submittedDraft: submitted,
    submittedDefaultDirty: false,
    action: 'delete',
    deletedReaderId: 'a',
  };

  const result = reconcileReaderFormAfterListWrite(current, false, write);

  assert.deepEqual(result.values, { ...current, reader: { ...current.reader, isDefault: true } });
  assert.equal(result.rebaseDefault, true);
  const saved = upsertReaderProfile(write.readers, {
    ...result.values.reader,
    executable: '/edited-reader-b',
    args: result.values.readerArgs.split('\n').filter(Boolean),
  });
  assert.deepEqual(saved.map(({ id, name, args, isDefault }) => ({ id, name, args, isDefault })), [
    { id: 'b', name: 'Edited B', args: ['--page', '3'], isDefault: true },
  ]);
});

void test('deleting another reader preserves a dirty default toggle', () => {
  const readers = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
    { id: 'c', name: 'Reader C', mode: 'system' as const, args: [], isDefault: true },
  ];
  const submitted = readerFormValuesForProfile(readers[0]);
  const current = { ...submitted, reader: { ...submitted.reader, isDefault: true } };
  const write: ReaderListWrite = {
    readers: deleteReaderProfiles(readers, 'b'),
    submittedDraft: current,
    submittedDefaultDirty: true,
    action: 'delete',
    deletedReaderId: 'b',
  };

  const result = reconcileReaderFormAfterListWrite(current, true, write);
  assert.equal(result.values.reader.isDefault, true);
  assert.equal(result.rebaseDefault, false);
});

void test('a default toggle made after a delete starts wins over the response', () => {
  const readers = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
  ];
  const submitted = readerFormValuesForProfile(readers[0]);
  const later = { ...submitted, reader: { ...submitted.reader, isDefault: true } };
  const write: ReaderListWrite = {
    readers: deleteReaderProfiles(readers, 'b'),
    submittedDraft: submitted,
    submittedDefaultDirty: false,
    action: 'delete',
    deletedReaderId: 'b',
  };

  const result = reconcileReaderFormAfterListWrite(later, true, write);
  assert.equal(result.values.reader.isDefault, true);
  assert.equal(result.rebaseDefault, false);
});

void test('a successful form save resets only when the current values still match the submission', () => {
  const saved = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true };
  const submitted = readerFormValuesForProfile({ ...saved, name: 'Edited A' });
  const write: ReaderListWrite = {
    readers: [{ ...saved, name: 'Edited A' }],
    submittedDraft: submitted,
    submittedDefaultDirty: false,
    action: 'form',
  };
  assert.equal(reconcileReaderFormAfterListWrite(submitted, false, write).resetBaseline, true);

  const newer = { ...submitted, reader: { ...submitted.reader, name: 'Later A' } };
  const result = reconcileReaderFormAfterListWrite(newer, false, write);
  assert.equal(result.values.reader.name, 'Later A');
  assert.equal(result.resetBaseline, false);
});

void test('Set default overrides the edited reader toggle while keeping other values', () => {
  const a = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false };
  const b = { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: true };
  const editedA: ReaderFormValues = {
    ...readerFormValuesForProfile(a),
    reader: { ...a, name: 'Edited A', isDefault: true },
    readerArgs: '--keep-this',
  };
  const selected = applyReaderListDefaultSelection(editedA, 'b');
  assert.equal(selected.reader.isDefault, false);
  assert.equal(selected.reader.name, 'Edited A');
  assert.equal(selected.readerArgs, '--keep-this');

  const write: ReaderListWrite = {
    readers: [a, b],
    submittedDraft: selected,
    submittedDefaultDirty: true,
    action: 'default',
  };
  const newer = { ...selected, reader: { ...selected.reader, name: 'Later A' } };
  const result = reconcileReaderFormAfterListWrite(newer, true, write);
  assert.equal(result.values.reader.name, 'Later A');
  assert.equal(result.values.reader.isDefault, false);
  assert.equal(result.rebaseDefault, true);
});

void test('a delayed picker updates only the reader that opened it', async () => {
  const initial = createInitialReaderValues();
  const selectedReaderId = initial.reader.id;
  const picker = deferred<string>();
  let current = initial;
  const pendingUpdate = picker.promise.then((executable) => applyExecutableSelection(current, selectedReaderId, executable));

  current = { ...current, reader: { ...current.reader, name: 'Edited name' }, readerArgs: '--new-arg' };
  picker.resolve('/chosen/reader');
  current = await pendingUpdate;
  assert.equal(current.reader.name, 'Edited name');
  assert.equal(current.reader.executable, '/chosen/reader');
  assert.equal(current.readerArgs, '--new-arg');

  const other = { ...current, reader: { ...current.reader, id: 'another-reader', executable: '/other/reader' } };
  assert.equal(applyExecutableSelection(other, selectedReaderId, '/stale/reader'), other);
});
