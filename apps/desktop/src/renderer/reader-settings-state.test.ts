import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialReaderDraft, readerDraftAtom } from './reader-settings-state.js';
import { createStore } from 'jotai';

void test('a new reader draft has an id before the first save', () => {
  assert.match(createInitialReaderDraft().reader.id, /^[0-9a-f-]{36}$/i);
});

void test('reader draft survives outside the Settings route', () => {
  const store = createStore();
  const initial = createInitialReaderDraft();
  store.set(readerDraftAtom, { ...initial, reader: { ...initial.reader, name: 'Draft reader' } });

  assert.equal(store.get(readerDraftAtom).reader.name, 'Draft reader');
});
