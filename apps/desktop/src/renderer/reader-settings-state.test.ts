import assert from 'node:assert/strict';
import test from 'node:test';
import { applyExecutableSelection, createInitialReaderDraft, readerDraftAtom } from './reader-settings-state.js';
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

void test('reader draft survives outside the Settings route', () => {
  const store = createStore();
  const initial = createInitialReaderDraft();
  store.set(readerDraftAtom, { ...initial, reader: { ...initial.reader, name: 'Draft reader' } });

  assert.equal(store.get(readerDraftAtom).reader.name, 'Draft reader');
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
