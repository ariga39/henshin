import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import {
  bookDetailDirtyAtom,
  bookDetailPersonalDraftAtom,
  clearPersonalPending,
  personalDirtyFields,
  personalDirtyValues,
  personalPendingPatch,
  personalValuesWithOverrides,
  reconcilePersonalValues,
  remainingPersonalEdits,
  setPersonalPending,
  writePersonalDraft,
} from './book-detail-state.js';
import type { EntryPersonalFields } from '../domain/library-state.js';

const personal = (overrides: Partial<EntryPersonalFields> = {}): EntryPersonalFields => ({
  customTitle: '',
  note: '',
  localTags: [],
  hiddenTags: [],
  ...overrides,
});

void test('a server refresh updates untouched fields without replacing dirty edits', () => {
  const current = personal({ customTitle: 'A', note: 'N2', localTags: ['local:a'] });
  const refreshed = personal({ customTitle: 'B', note: 'old', localTags: [] });
  const next = reconcilePersonalValues(current, ['note', 'localTags'], refreshed);

  assert.equal(next.values.customTitle, 'B');
  assert.equal(next.values.note, 'N2');
  assert.deepEqual(next.values.localTags, ['local:a']);
  assert.deepEqual(next.overrides, { note: 'N2', localTags: ['local:a'] });
});

void test('a save keeps only edits typed while the earlier patch was in flight', () => {
  const submitted = personal({ note: 'v1', localTags: ['local:read'] });
  const current = personal({ note: 'v2', localTags: ['local:read'], customTitle: 'Later' });

  const later = personalDirtyValues(current, submitted);
  assert.deepEqual(later, { note: 'v2', customTitle: 'Later' });
  assert.deepEqual(
    remainingPersonalEdits(later, personalDirtyValues(submitted, personal())),
    later,
  );
});

void test('a save without later edits clears the dirty record and only patched fields', () => {
  const recorded = personalDirtyValues(
    personal({ note: 'v1', localTags: ['local:read'] }),
    personal(),
  );
  assert.deepEqual(remainingPersonalEdits(recorded, recorded), {});
});

void test('a pending save compares edits with the submitted patch, not the old server values', () => {
  const initial = personal({ note: 'old' });
  const pending = personalValuesWithOverrides(initial, { note: 'draft note' });

  assert.deepEqual(personalDirtyValues(personal({ note: 'old' }), pending), { note: 'old' });
  assert.deepEqual(personalDirtyValues(personal({ note: 'draft note' }), pending), {});
  assert.deepEqual(personalDirtyValues(personal({ note: 'newer note' }), pending), {
    note: 'newer note',
  });
});

void test('a late save acknowledges its patch without replacing edits from a remounted form', () => {
  const patch = personalDirtyValues(
    personal({ note: 'v1', localTags: ['local:read'] }),
    personal(),
  );
  const remounted = personalDirtyValues(
    personal({ note: 'v2', localTags: ['local:read'] }),
    personal(),
  );
  assert.deepEqual(remainingPersonalEdits(remounted, patch), { note: 'v2' });
  assert.deepEqual(remainingPersonalEdits(patch, patch), {});
});

void test('reverting a field to the server baseline removes it from the dirty record', () => {
  const baseline = personal({ customTitle: 'Transient' });
  assert.deepEqual(personalDirtyValues(personal({ customTitle: 'Transient' }), baseline), {});
  assert.deepEqual(personalDirtyValues(personal({ customTitle: 'Changed' }), baseline), {
    customTitle: 'Changed',
  });
});

void test('stored overrides hydrate a remounted form and clone array fields', () => {
  const server = personal({ note: 'server note', localTags: ['source'] });
  const values = personalValuesWithOverrides(server, {
    note: 'draft note',
    hiddenTags: ['artist:sample'],
  });

  assert.deepEqual(values, {
    customTitle: '',
    note: 'draft note',
    localTags: ['source'],
    hiddenTags: ['artist:sample'],
  });
  assert.deepEqual(personalDirtyFields({ note: 'draft note' }), ['note']);
});

void test('a pending save is scoped to its own book and server', () => {
  const store = createStore();
  setPersonalPending(store, 'server-a\u0000book-a\u0000', { note: 'v1' });
  assert.deepEqual(personalPendingPatch(store, 'server-a\u0000book-a\u0000'), { note: 'v1' });
  assert.deepEqual(personalPendingPatch(store, 'server-a\u0000book-b\u0000'), {});

  clearPersonalPending(store, 'server-a\u0000book-b\u0000');
  assert.deepEqual(personalPendingPatch(store, 'server-a\u0000book-a\u0000'), { note: 'v1' });
  clearPersonalPending(store, 'server-a\u0000book-a\u0000');
  assert.deepEqual(personalPendingPatch(store, 'server-a\u0000book-a\u0000'), {});
});

void test('a remounted edit and a pre-save revert both survive the pending save response', () => {
  const submitted = { note: 'draft note' };
  const serverAfterSave = personal({ note: 'draft note' });
  const pendingBaseline = personalValuesWithOverrides(personal({ note: 'old' }), submitted);

  for (const edited of ['newer note', 'old']) {
    const record = personalDirtyValues(personal({ note: edited }), pendingBaseline);
    const remaining = remainingPersonalEdits(record, submitted);
    const next = reconcilePersonalValues(
      personal({ note: edited }),
      personalDirtyFields(remaining),
      serverAfterSave,
    );
    assert.deepEqual(next.overrides, { note: edited });
    assert.equal(next.values.note, edited);
  }
});

void test('a draft write clears only its own scope and leaves other books untouched', () => {
  const store = createStore();
  writePersonalDraft(store, 'http://server-a', 'book-a', { note: 'Keep this edit.' });
  assert.equal(store.get(bookDetailDirtyAtom), true);
  assert.deepEqual(store.get(bookDetailPersonalDraftAtom)?.overrides, {
    note: 'Keep this edit.',
  });

  writePersonalDraft(store, 'http://server-a', 'book-b', {});
  assert.equal(store.get(bookDetailPersonalDraftAtom)?.entryId, 'book-a');

  writePersonalDraft(store, 'http://server-a', 'book-a', {});
  assert.equal(store.get(bookDetailPersonalDraftAtom), null);
  assert.equal(store.get(bookDetailDirtyAtom), false);
});
