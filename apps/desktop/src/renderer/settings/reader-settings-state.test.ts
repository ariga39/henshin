import assert from 'node:assert/strict';
import test from 'node:test';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { createStore } from 'jotai';
import { applyExecutableSelection, applyReaderListDefaultSelection, createInitialReaderValues, deleteReaderProfiles, readerDraftAtom, readerListMutationKey, readerValidationError, readerFormValuesForProfile, reconcileReaderSnapshotAfterSave, restoreReaderDraftSnapshot, upsertReaderProfile } from './reader-settings-state.js';
import type { ReaderDraftSnapshot, ReaderFormValues } from './reader-settings-state.js';

function createPickerResponse() {
  let resolve!: (executable: string) => void;
  const promise = new Promise<string>((finish) => { resolve = finish; });
  return { promise, resolve };
}

void test('a new reader draft has an id before the first save', () => {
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

void test('a clean selected field adopts implicit promotion after deleting the default', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true },
    { id: 'b', name: 'Reader B', mode: 'executable' as const, executable: '/reader-b', args: [], isDefault: false },
  ];
  const snapshot: ReaderDraftSnapshot = {
    values: { ...readerFormValuesForProfile(previous[1]), reader: { ...previous[1], name: 'Edited B' }, readerArgs: '--page\n3' },
    defaultFieldDirty: false,
  };
  const afterDelete = deleteReaderProfiles(previous, 'a');
  const restored = restoreReaderDraftSnapshot(snapshot, afterDelete);
  assert.equal(restored.reader.name, 'Edited B');
  assert.equal(restored.reader.executable, '/reader-b');
  assert.equal(restored.readerArgs, '--page\n3');
  assert.equal(restored.reader.isDefault, true);

  const saved = upsertReaderProfile(afterDelete, {
    ...restored.reader,
    executable: '/edited-reader-b',
    args: restored.readerArgs.split('\n').filter(Boolean),
  });
  assert.deepEqual(saved.map(({ id, name, args, isDefault }) => ({ id, name, args, isDefault })), [
    { id: 'b', name: 'Edited B', args: ['--page', '3'], isDefault: true },
  ]);
});

void test('a dirty selected default survives unrelated deletion and route restoration', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
    { id: 'c', name: 'Reader C', mode: 'system' as const, args: [], isDefault: true },
  ];
  const values: ReaderFormValues = { ...readerFormValuesForProfile(previous[0]), reader: { ...previous[0], isDefault: true } };
  const snapshot: ReaderDraftSnapshot = { values, defaultFieldDirty: true };
  const store = createStore();
  store.set(readerDraftAtom, snapshot);

  const afterDelete = deleteReaderProfiles(previous, 'b');
  const reconciled = reconcileReaderSnapshotAfterSave(store.get(readerDraftAtom), values, afterDelete, 'delete', 'b');
  store.set(readerDraftAtom, reconciled);
  assert.equal(restoreReaderDraftSnapshot(store.get(readerDraftAtom)!, afterDelete).reader.isDefault, true);
  assert.equal(store.get(readerDraftAtom)?.defaultFieldDirty, true);
});

void test('a dirty default toggle survives implicit promotion after deleting the default', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: true },
  ];
  const values = readerFormValuesForProfile(previous[0]);
  const snapshot: ReaderDraftSnapshot = { values, defaultFieldDirty: true };
  const promoted = deleteReaderProfiles(previous, 'b');
  assert.equal(promoted[0].isDefault, true);
  assert.equal(restoreReaderDraftSnapshot(snapshot, promoted).reader.isDefault, false);
});

void test('deleting the profile being edited clears its snapshot', () => {
  const readers = [{ id: 'one', name: 'One', mode: 'system' as const, args: [], isDefault: true }];
  const snapshot: ReaderDraftSnapshot = {
    values: { ...readerFormValuesForProfile(readers[0]), readerArgs: '--page 4' },
    defaultFieldDirty: true,
  };
  const cleared = reconcileReaderSnapshotAfterSave(snapshot, snapshot.values, [], 'delete', 'one');
  assert.notEqual(cleared?.values.reader.id, 'one');
  assert.equal(cleared?.values.reader.name, '');
  assert.equal(cleared?.values.reader.isDefault, true);
  assert.equal(cleared?.defaultFieldDirty, false);
});

void test('the cross-route snapshot keeps form values without owning the live form', () => {
  const store = createStore();
  const values = createInitialReaderValues();
  values.reader.name = 'Draft reader';
  store.set(readerDraftAtom, { values, defaultFieldDirty: false });

  assert.equal(store.get(readerDraftAtom)?.values.reader.name, 'Draft reader');
});

void test('restoring an Add reader draft keeps its new identity beside the saved default', () => {
  const savedDefault = { id: 'saved-default', name: 'Saved default', mode: 'system' as const, args: [], isDefault: true };
  const draft = createInitialReaderValues();
  draft.reader.name = 'Unsaved reader';

  const restored = restoreReaderDraftSnapshot({ values: draft, defaultFieldDirty: false }, [savedDefault]);

  assert.equal(restored.reader.id, draft.reader.id);
  assert.notEqual(restored.reader.id, savedDefault.id);
  assert.equal(restored.reader.name, 'Unsaved reader');
});

void test('a late save leaves a newer shared draft intact', () => {
  const saved = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true };
  const submitted = readerFormValuesForProfile({ ...saved, name: 'Submitted name' });
  const current: ReaderDraftSnapshot = {
    values: { ...readerFormValuesForProfile(saved), reader: { ...saved, name: 'Newer draft' }, readerArgs: '--newer' },
    defaultFieldDirty: false,
  };
  assert.equal(reconcileReaderSnapshotAfterSave(current, submitted, [{ ...saved, name: 'Submitted name' }], 'form'), current);
});

void test('a successful save rebaselines only the submitted snapshot', () => {
  const saved = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true };
  const submitted = readerFormValuesForProfile({ ...saved, name: 'Edited A' });
  const exact: ReaderDraftSnapshot = { values: submitted, defaultFieldDirty: true };
  const updated = reconcileReaderSnapshotAfterSave(exact, submitted, [{ ...saved, name: 'Edited A' }], 'form');
  assert.equal(updated?.defaultFieldDirty, false);
  assert.equal(updated?.values.reader.name, 'Edited A');

  const later: ReaderDraftSnapshot = { values: { ...submitted, reader: { ...submitted.reader, name: 'Later A' } }, defaultFieldDirty: true };
  assert.equal(reconcileReaderSnapshotAfterSave(later, submitted, [{ ...saved, name: 'Edited A' }], 'form'), later);
});

void test('Set default on another row overrides the selected reader toggle and later edits win', () => {
  const a = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false };
  const b = { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: true };
  const editedA: ReaderFormValues = {
    ...readerFormValuesForProfile(a),
    reader: { ...a, name: 'Edited A', isDefault: true },
    readerArgs: '--keep-this',
  };
  const explicitB = applyReaderListDefaultSelection(editedA, 'b');
  assert.equal(explicitB.reader.isDefault, false);
  assert.equal(explicitB.reader.name, 'Edited A');
  assert.equal(explicitB.readerArgs, '--keep-this');

  const submitted = explicitB;
  const newerText: ReaderDraftSnapshot = {
    values: { ...explicitB, reader: { ...explicitB.reader, name: 'Later A' } },
    defaultFieldDirty: true,
  };
  const reconciledAction = reconcileReaderSnapshotAfterSave(newerText, submitted, [a, b], 'default');
  assert.equal(reconciledAction?.values.reader.name, 'Later A');
  assert.equal(reconciledAction?.defaultFieldDirty, false);

  const later: ReaderDraftSnapshot = {
    values: { ...explicitB, reader: { ...explicitB.reader, isDefault: true, name: 'Later A' } },
    defaultFieldDirty: true,
  };
  assert.equal(reconcileReaderSnapshotAfterSave(later, submitted, [a, { ...b, isDefault: true }], 'default'), later);
});

void test('a pending reader-list mutation remains countable after its observer unmounts', async () => {
  const queryClient = new QueryClient();
  const response = createPickerResponse();
  const observer = new MutationObserver<string, Error, void>(queryClient, {
    mutationKey: readerListMutationKey,
    mutationFn: () => response.promise.then(() => '/done'),
  });
  const unsubscribe = observer.subscribe(() => {});
  const pending = observer.mutate();
  unsubscribe();
  assert.equal(queryClient.isMutating({ mutationKey: readerListMutationKey }), 1);

  response.resolve('/done');
  assert.equal(await pending, '/done');
  assert.equal(queryClient.isMutating({ mutationKey: readerListMutationKey }), 0);
  queryClient.clear();
});

void test('a delayed picker merges its executable into edits to the selected reader', async () => {
  const initial = createInitialReaderValues();
  const selectedReaderId = initial.reader.id;
  let current: ReaderDraftSnapshot = { values: initial, defaultFieldDirty: false };
  const picker = createPickerResponse();
  const pendingUpdate = picker.promise.then((executable) => applyExecutableSelection(current, selectedReaderId, executable));

  current = {
    ...current,
    values: { ...current.values, reader: { ...current.values.reader, name: 'Edited name' }, readerArgs: '--new-arg' },
  };
  picker.resolve('/chosen/reader');
  current = (await pendingUpdate)!;

  assert.equal(current.values.reader.name, 'Edited name');
  assert.equal(current.values.reader.executable, '/chosen/reader');
  assert.equal(current.values.readerArgs, '--new-arg');
});

void test('a delayed picker does not change a reader selected while the dialog was open', async () => {
  const initial = createInitialReaderValues();
  const selectedReaderId = initial.reader.id;
  let current: ReaderDraftSnapshot = { values: initial, defaultFieldDirty: false };
  const picker = createPickerResponse();
  const pendingUpdate = picker.promise.then((executable) => applyExecutableSelection(current, selectedReaderId, executable));

  current = {
    ...current,
    values: { ...current.values, reader: { ...current.values.reader, id: 'another-reader', name: 'Other reader', executable: '/other/reader' }, readerArgs: '--other-arg' },
  };
  const selectedReaderDraft = current;
  picker.resolve('/chosen/reader');
  current = (await pendingUpdate)!;

  assert.equal(current, selectedReaderDraft);
  assert.equal(current.values.reader.id, 'another-reader');
  assert.equal(current.values.reader.executable, '/other/reader');
});
