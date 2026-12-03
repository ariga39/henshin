import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import {
  bookDetailDirtyAtom,
  bookDetailPersonalPendingAtom,
  bookDetailPersonalDraftAtom,
  clearBookDetailPersonalPending,
  detailBusyScope,
  personalDirtyFields,
  personalDirtyValues,
  personalEditsAfterFailure,
  personalValuesWithOverrides,
  remainingPersonalEdits,
  setBookDetailPersonalPending,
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
  const refreshed = personal({ customTitle: 'B', note: 'old', localTags: [] });
  const values = personalValuesWithOverrides(refreshed, {
    note: 'N2',
    localTags: ['local:a'],
  });

  assert.equal(values.customTitle, 'B');
  assert.equal(values.note, 'N2');
  assert.deepEqual(values.localTags, ['local:a']);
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

void test('a remounted edit and a pre-save revert both survive the pending save response', () => {
  const submitted = { note: 'draft note' };
  const serverAfterSave = personal({ note: 'draft note' });
  const pendingBaseline = personalValuesWithOverrides(personal({ note: 'old' }), submitted);

  for (const edited of ['newer note', 'old']) {
    const record = personalDirtyValues(personal({ note: edited }), pendingBaseline);
    const remaining = remainingPersonalEdits(record, submitted);
    const values = personalValuesWithOverrides(serverAfterSave, remaining);
    assert.deepEqual(remaining, { note: edited });
    assert.equal(values.note, edited);
  }
});

void test('a failed save drops a revert to server data and retains a newer edit', () => {
  const baseline = personal({ note: 'old' });
  assert.deepEqual(
    personalEditsAfterFailure({ note: 'draft note' }, { note: 'old' }, baseline),
    {},
  );
  assert.deepEqual(
    personalEditsAfterFailure({ note: 'draft note' }, { note: 'newer note' }, baseline),
    { note: 'newer note' },
  );
  assert.deepEqual(
    personalEditsAfterFailure({ note: 'draft note' }, {}, personal({ note: 'draft note' })),
    {},
  );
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

  writePersonalDraft(store, 'http://server-b', 'book-a', { note: 'Other origin edit.' });
  writePersonalDraft(store, 'http://server-a', 'book-a', {});
  assert.deepEqual(store.get(bookDetailPersonalDraftAtom), {
    origin: 'http://server-b',
    entryId: 'book-a',
    overrides: { note: 'Other origin edit.' },
  });
});

void test('pending personal writes remain isolated by origin and book through remounts', () => {
  const store = createStore();
  const scopeA = detailBusyScope('http://server-a', 'book-a');
  const scopeB = detailBusyScope('http://server-a', 'book-b');
  const scopeOtherOrigin = detailBusyScope('http://server-b', 'book-a');
  const patchA = { note: 'A sent' };
  const patchB = { note: 'B sent' };
  const patchOtherOrigin = { note: 'Other server sent' };
  const newerPatchA = { note: 'A sent again' };

  setBookDetailPersonalPending(store, scopeA, patchA);
  setBookDetailPersonalPending(store, scopeB, patchB);
  setBookDetailPersonalPending(store, scopeOtherOrigin, patchOtherOrigin);
  assert.deepEqual(store.get(bookDetailPersonalPendingAtom)[scopeA]?.patch, patchA);
  assert.deepEqual(store.get(bookDetailPersonalPendingAtom)[scopeB]?.patch, patchB);
  assert.deepEqual(
    store.get(bookDetailPersonalPendingAtom)[scopeOtherOrigin]?.patch,
    patchOtherOrigin,
  );

  setBookDetailPersonalPending(store, scopeA, newerPatchA);
  clearBookDetailPersonalPending(store, scopeA, patchA);
  assert.deepEqual(store.get(bookDetailPersonalPendingAtom)[scopeA]?.patch, newerPatchA);

  clearBookDetailPersonalPending(store, scopeB, patchB);
  assert.deepEqual(store.get(bookDetailPersonalPendingAtom)[scopeA]?.patch, newerPatchA);
  assert.equal(store.get(bookDetailPersonalPendingAtom)[scopeB], undefined);
  assert.deepEqual(
    store.get(bookDetailPersonalPendingAtom)[scopeOtherOrigin]?.patch,
    patchOtherOrigin,
  );
});
