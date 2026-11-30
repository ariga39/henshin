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

function snapshot(values: ReaderFormValues, defaultValues = values, dirtyFields: ReaderDraftSnapshot['dirtyFields'] = []): ReaderDraftSnapshot {
  return { values, defaultValues, dirtyFields };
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
  const draft: ReaderDraftSnapshot = {
    values: { ...readerFormValuesForProfile(previous[1]), reader: { ...previous[1], name: 'Edited B' }, readerArgs: '--page\n3' },
    defaultValues: readerFormValuesForProfile(previous[1]),
    dirtyFields: ['reader.name', 'readerArgs'],
  };
  const afterDelete = deleteReaderProfiles(previous, 'a');
  const restored = reconcileReaderSnapshotAfterSave(draft, draft.values, deleteReaderProfiles(previous, 'a'), 'delete', 'a')!;
  assert.equal(restored.values.reader.name, 'Edited B');
  assert.equal(restored.values.reader.executable, '/reader-b');
  assert.equal(restored.values.readerArgs, '--page\n3');
  assert.equal(restored.values.reader.isDefault, true);

  const saved = upsertReaderProfile(afterDelete, {
    ...restored.values.reader,
    executable: '/edited-reader-b',
    args: restored.values.readerArgs.split('\n').filter(Boolean),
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
  const draft = snapshot(values, readerFormValuesForProfile(previous[0]), ['reader.isDefault']);
  const store = createStore();
  store.set(readerDraftAtom, draft);

  const afterDelete = deleteReaderProfiles(previous, 'b');
  const reconciled = reconcileReaderSnapshotAfterSave(store.get(readerDraftAtom), values, afterDelete, 'delete', 'b');
  store.set(readerDraftAtom, reconciled);
  assert.equal(restoreReaderDraftSnapshot(store.get(readerDraftAtom)!, afterDelete).values.reader.isDefault, true);
  assert.equal(store.get(readerDraftAtom)?.values.reader.isDefault, true);
});

void test('a dirty default toggle survives implicit promotion after deleting the default', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: true },
  ];
  const values = { ...readerFormValuesForProfile(previous[0]), reader: { ...previous[0], isDefault: true } };
  const draft = snapshot(values, readerFormValuesForProfile(previous[0]), ['reader.isDefault']);
  const promoted = deleteReaderProfiles(previous, 'b');
  assert.equal(promoted[0].isDefault, true);
  assert.equal(restoreReaderDraftSnapshot(draft, promoted).values.reader.isDefault, true);
});

void test('deleting the profile being edited clears its snapshot', () => {
  const readers = [{ id: 'one', name: 'One', mode: 'system' as const, args: [], isDefault: true }];
  const draft: ReaderDraftSnapshot = {
    values: { ...readerFormValuesForProfile(readers[0]), readerArgs: '--page 4' },
    defaultValues: readerFormValuesForProfile(readers[0]),
    dirtyFields: ['readerArgs'],
  };
  const cleared = reconcileReaderSnapshotAfterSave(draft, draft.values, [], 'delete', 'one');
  assert.notEqual(cleared?.values.reader.id, 'one');
  assert.equal(cleared?.values.reader.name, '');
  assert.equal(cleared?.values.reader.isDefault, true);
  assert.deepEqual(cleared?.values, cleared?.defaultValues);
});

void test('the cross-route snapshot keeps form values without owning the live form', () => {
  const store = createStore();
  const values = createInitialReaderValues();
  values.reader.name = 'Draft reader';
  store.set(readerDraftAtom, snapshot(values));

  assert.equal(store.get(readerDraftAtom)?.values.reader.name, 'Draft reader');
});

void test('restoring an Add reader draft keeps its new identity beside the saved default', () => {
  const savedDefault = { id: 'saved-default', name: 'Saved default', mode: 'system' as const, args: [], isDefault: true };
  const draft = createInitialReaderValues();
  draft.reader.name = 'Unsaved reader';
  const baseline = { ...draft, reader: { ...draft.reader, name: '' } };

  const restored = restoreReaderDraftSnapshot(snapshot(draft, baseline, ['reader.name']), [savedDefault]);

  assert.equal(restored.values.reader.id, draft.reader.id);
  assert.notEqual(restored.values.reader.id, savedDefault.id);
  assert.equal(restored.values.reader.name, 'Unsaved reader');
  assert.equal(restored.defaultValues.reader.id, draft.reader.id);
});

void test('route restoration preserves serialized Form dirty fields without deriving them from values', () => {
  const values = createInitialReaderValues();
  const baseline = { ...values, reader: { ...values.reader } };
  // A list-level default action may leave a field intentionally dirty even when
  // a later reconciliation makes its current value equal to the baseline.
  const draft = snapshot(values, baseline, ['reader.isDefault']);
  assert.deepEqual(restoreReaderDraftSnapshot(draft, []).dirtyFields, ['reader.isDefault']);
});

void test('a late save leaves a newer shared draft intact', () => {
  const saved = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true };
  const submitted = readerFormValuesForProfile({ ...saved, name: 'Submitted name' });
  const current: ReaderDraftSnapshot = {
    values: { ...readerFormValuesForProfile(saved), reader: { ...saved, name: 'Newer draft' }, readerArgs: '--newer' },
    defaultValues: readerFormValuesForProfile(saved),
    dirtyFields: ['reader.name', 'readerArgs'],
  };
  assert.equal(reconcileReaderSnapshotAfterSave(current, submitted, [{ ...saved, name: 'Submitted name' }], 'form'), current);
});

void test('a late delete promotes a clean newer route draft without losing its edits', () => {
  const deleted = { id: 'deleted', name: 'Deleted', mode: 'system' as const, args: [], isDefault: true };
  const currentReader = { id: 'current', name: 'Current', mode: 'system' as const, args: [], isDefault: false };
  const submitted = readerFormValuesForProfile(deleted);
  const current = snapshot({ ...readerFormValuesForProfile(currentReader), reader: { ...currentReader, name: 'Newer edit' } }, readerFormValuesForProfile(currentReader), ['reader.name']);
  const readers = deleteReaderProfiles([deleted, currentReader], deleted.id);

  const reconciled = reconcileReaderSnapshotAfterSave(current, submitted, readers, 'delete', deleted.id)!;

  assert.equal(reconciled.values.reader.id, currentReader.id);
  assert.equal(reconciled.values.reader.name, 'Newer edit');
  assert.equal(reconciled.values.reader.isDefault, true);
  assert.equal(reconciled.defaultValues.reader.isDefault, true);
});

void test('a late list response preserves a newer dirty default toggle', () => {
  const selected = { id: 'selected', name: 'Selected', mode: 'system' as const, args: [], isDefault: false };
  const deleted = { id: 'deleted', name: 'Deleted', mode: 'system' as const, args: [], isDefault: false };
  const submitted = readerFormValuesForProfile(selected);
  const laterToggle = snapshot({ ...submitted, reader: { ...selected, isDefault: true } }, submitted, ['reader.isDefault']);
  const readers = deleteReaderProfiles([selected, deleted], deleted.id);

  const reconciled = reconcileReaderSnapshotAfterSave(laterToggle, submitted, readers, 'delete', deleted.id)!;

  assert.equal(reconciled.values.reader.isDefault, true);
  assert.equal(reconciled.defaultValues.reader.isDefault, false);
});

void test('a successful save rebaselines only the submitted snapshot', () => {
  const saved = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true };
  const submitted = readerFormValuesForProfile({ ...saved, name: 'Edited A' });
  const exact: ReaderDraftSnapshot = snapshot(submitted);
  const updated = reconcileReaderSnapshotAfterSave(exact, submitted, [{ ...saved, name: 'Edited A' }], 'form');
  assert.deepEqual(updated?.values, updated?.defaultValues);
  assert.equal(updated?.values.reader.name, 'Edited A');

  const later: ReaderDraftSnapshot = snapshot({ ...submitted, reader: { ...submitted.reader, name: 'Later A' } }, submitted, ['reader.name']);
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
    defaultValues: explicitB,
    dirtyFields: ['reader.name', 'reader.isDefault'],
  };
  const reconciledAction = reconcileReaderSnapshotAfterSave(newerText, submitted, [a, b], 'default');
  assert.equal(reconciledAction?.values.reader.name, 'Later A');
  assert.equal(reconciledAction?.values.reader.isDefault, false);
  assert.equal(reconciledAction?.defaultValues.reader.isDefault, false);

  const later: ReaderDraftSnapshot = {
    values: { ...explicitB, reader: { ...explicitB.reader, isDefault: true, name: 'Later A' } },
    defaultValues: explicitB,
    dirtyFields: ['reader.name', 'reader.isDefault'],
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
  let current: ReaderDraftSnapshot = snapshot(initial);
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
  let current: ReaderDraftSnapshot = snapshot(initial);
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
