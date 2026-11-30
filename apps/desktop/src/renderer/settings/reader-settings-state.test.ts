import assert from 'node:assert/strict';
import test from 'node:test';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { applyExecutableSelection, applyReaderListDefaultSelection, clearDeletedReaderDraft, createInitialReaderDraft, deleteReaderProfiles, readerDraftAtom, readerListMutationKey, readerValidationError, reconcileReaderDraftAfterSave, reconcileReaderDraftDefault, upsertReaderProfile } from './reader-settings-state.js';
import type { ReaderDraft } from './reader-settings-state.js';
import { createStore } from 'jotai';

function createPickerResponse() {
  let resolve!: (executable: string) => void;
  const promise = new Promise<string>((finish) => { resolve = finish; });
  return { promise, resolve };
}

void test('a new reader draft has an id before the first save', () => {
  assert.match(createInitialReaderDraft().reader.id, /^[0-9a-f-]{36}$/i);
});

void test('reader names are required in both modes and executable mode requires a path', () => {
  const reader = createInitialReaderDraft().reader;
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

void test('deleting the default reconciles an edited reader draft before saving it', () => {
  const readers = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true },
    { id: 'b', name: 'Reader B', mode: 'executable' as const, executable: '/reader-b', args: [], isDefault: false },
  ];
  const editingB: ReaderDraft = {
    reader: { ...readers[1], name: 'Edited B', executable: '/edited-reader-b' },
    readerArgs: '--page\n3',
    readerInitialized: true,
  };

  const afterDelete = deleteReaderProfiles(readers, 'a');
  const reconciledDraft = reconcileReaderDraftDefault(editingB, afterDelete);
  assert.equal(reconciledDraft.reader.name, 'Edited B');
  assert.equal(reconciledDraft.reader.executable, '/edited-reader-b');
  assert.equal(reconciledDraft.readerArgs, '--page\n3');
  assert.equal(reconciledDraft.reader.isDefault, true);

  const saved = upsertReaderProfile(afterDelete, {
    ...reconciledDraft.reader,
    args: reconciledDraft.readerArgs.split('\n').filter(Boolean),
  });
  assert.deepEqual(saved.map(({ id, name, args, isDefault }) => ({ id, name, args, isDefault })), [
    { id: 'b', name: 'Edited B', args: ['--page', '3'], isDefault: true },
  ]);
});

void test('deleting the profile being edited clears its draft', () => {
  const initial = createInitialReaderDraft();
  const editing = { ...initial, reader: { ...initial.reader, id: 'one', name: 'One' }, readerArgs: '--page 4', readerInitialized: true };
  const cleared = clearDeletedReaderDraft(editing, 'one', true);
  assert.notEqual(cleared.reader.id, 'one');
  assert.equal(cleared.reader.name, '');
  assert.equal(cleared.readerArgs, '');
  assert.equal(cleared.reader.isDefault, false);
  assert.equal(clearDeletedReaderDraft(editing, 'other', true), editing);
});

void test('reader draft survives outside the Settings route', () => {
  const store = createStore();
  const initial = createInitialReaderDraft();
  store.set(readerDraftAtom, { ...initial, reader: { ...initial.reader, name: 'Draft reader' } });

  assert.equal(store.get(readerDraftAtom).reader.name, 'Draft reader');
});

void test('a late save reconciles against the current shared reader draft', () => {
  const saved = { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true };
  const submitted: ReaderDraft = {
    reader: { ...saved, name: 'Submitted name' },
    readerArgs: '',
    readerInitialized: true,
  };
  const current: ReaderDraft = {
    reader: { ...saved, name: 'Newer draft' },
    readerArgs: '--newer',
    readerInitialized: true,
  };
  const store = createStore();
  store.set(readerDraftAtom, submitted);
  store.set(readerDraftAtom, current);
  store.set(readerDraftAtom, (latest) => reconcileReaderDraftAfterSave(latest, submitted, [saved], [{ ...saved, name: 'Submitted name' }]));
  assert.deepEqual(store.get(readerDraftAtom), current);
});

void test('deleting the default promotes a newly selected clean draft', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
  ];
  const current: ReaderDraft = {
    reader: { ...previous[1] },
    readerArgs: '',
    readerInitialized: true,
  };
  const afterDelete = [{ ...previous[1], isDefault: true }];
  const store = createStore();
  store.set(readerDraftAtom, { ...current, reader: previous[0] });
  store.set(readerDraftAtom, current);
  store.set(readerDraftAtom, (latest) => reconcileReaderDraftAfterSave(latest, { ...current, reader: previous[0] }, previous, afterDelete, 'a'));

  const reconciled = store.get(readerDraftAtom);
  assert.equal(reconciled.reader.id, 'b');
  assert.equal(reconciled.reader.isDefault, true);
});

void test('deleting an unrelated reader preserves a dirty default toggle in the shared snapshot', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: false },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
    { id: 'c', name: 'Reader C', mode: 'system' as const, args: [], isDefault: true },
  ];
  const submitted: ReaderDraft = {
    reader: { ...previous[0], isDefault: true },
    readerArgs: '',
    readerInitialized: true,
  };
  const current: ReaderDraft = { ...submitted, reader: { ...submitted.reader } };

  const store = createStore();
  store.set(readerDraftAtom, current);
  store.set(readerDraftAtom, (latest) => reconcileReaderDraftAfterSave(latest, submitted, previous, [previous[0], previous[2]], 'b'));
  const reconciled = store.get(readerDraftAtom);
  assert.equal(reconciled.reader.id, 'a');
  assert.equal(reconciled.reader.isDefault, true);
});

void test('Set default overrides the earlier toggle and a later toggle keeps priority', () => {
  const previous = [
    { id: 'a', name: 'Reader A', mode: 'system' as const, args: [], isDefault: true },
    { id: 'b', name: 'Reader B', mode: 'system' as const, args: [], isDefault: false },
  ];
  const edited: ReaderDraft = {
    reader: { ...previous[0], name: 'Edited A', isDefault: false },
    readerArgs: '--keep-this',
    readerInitialized: true,
  };
  const explicitDefault = applyReaderListDefaultSelection(edited, 'a');
  assert.equal(explicitDefault.reader.isDefault, true);
  assert.equal(explicitDefault.reader.name, 'Edited A');
  assert.equal(explicitDefault.readerArgs, '--keep-this');
  assert.equal(applyReaderListDefaultSelection(edited, 'b'), edited);

  const submitted = explicitDefault;
  const laterToggle: ReaderDraft = {
    ...explicitDefault,
    reader: { ...explicitDefault.reader, isDefault: false },
  };
  const reconciled = reconcileReaderDraftAfterSave(laterToggle, submitted, previous, [previous[0], previous[1]]);
  assert.equal(reconciled.reader.isDefault, false);
  assert.equal(reconciled.reader.name, 'Edited A');
  assert.equal(reconciled.readerArgs, '--keep-this');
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
  const initial = createInitialReaderDraft();
  const selectedReaderId = initial.reader.id;
  let current: ReaderDraft = {
    ...initial,
    reader: { ...initial.reader, name: 'Original name', executable: '/old/reader' },
    readerArgs: '--old-arg',
    readerInitialized: true,
  };
  const picker = createPickerResponse();
  const pendingUpdate = picker.promise.then((executable) => applyExecutableSelection(current, selectedReaderId, executable));

  current = {
    ...current,
    reader: { ...current.reader, name: 'Edited name' },
    readerArgs: '--new-arg',
  };
  picker.resolve('/chosen/reader');
  current = await pendingUpdate;

  assert.equal(current.reader.name, 'Edited name');
  assert.equal(current.reader.executable, '/chosen/reader');
  assert.equal(current.readerArgs, '--new-arg');
});

void test('a delayed picker does not change a reader selected while the dialog was open', async () => {
  const initial = createInitialReaderDraft();
  const selectedReaderId = initial.reader.id;
  let current = initial;
  const picker = createPickerResponse();
  const pendingUpdate = picker.promise.then((executable) => applyExecutableSelection(current, selectedReaderId, executable));

  current = {
    ...current,
    reader: { ...current.reader, id: 'another-reader', name: 'Other reader', executable: '/other/reader' },
    readerArgs: '--other-arg',
  };
  const selectedReaderDraft = current;
  picker.resolve('/chosen/reader');
  current = await pendingUpdate;

  assert.equal(current, selectedReaderDraft);
  assert.equal(current.reader.id, 'another-reader');
  assert.equal(current.reader.executable, '/other/reader');
});
