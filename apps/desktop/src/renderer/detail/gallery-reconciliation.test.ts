import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileGalleryBind, reconcileGalleryUnbind } from './gallery-reconciliation.js';
import { defaultLibrarySearch } from '../library/library-search.js';
import type { LibrarySearch } from '../library/library-search.js';

const autoSearch: LibrarySearch = { ...defaultLibrarySearch, ehBindSource: 'auto', offset: 200 };
const autoVersions = [{ versionId: 'version-1', status: 'active', ehBindSource: 'auto' as const }];
const action = { entryId: 'book-1', versionId: 'version-1', isCurrent: () => true };

void test('unbind clamps the refreshed auto-filter page through the owning interaction', async () => {
  let invalidated = false;
  const outcome = await reconcileGalleryUnbind({
    action,
    versions: autoVersions,
    getSearch: () => autoSearch,
    readPage: () =>
      invalidated ? { entries: [], total: 150 } : { entries: [{ id: 'book-1' }], total: 201 },
    invalidate: async () => {
      invalidated = true;
    },
  });

  assert.deepEqual(outcome, { removedFromAutoFilter: true, offset: 100 });
});

void test('bind keeps confirmed auto entries on the page without moving it', async () => {
  const outcome = await reconcileGalleryBind({
    action,
    versions: autoVersions,
    nextBindSource: 'auto',
    getSearch: () => autoSearch,
    readPage: () => ({ entries: [{ id: 'book-1' }], total: 201 }),
    invalidate: async () => undefined,
  });

  assert.deepEqual(outcome, { removedFromAutoFilter: false, offset: undefined });
});

void test('a late gallery result skips page correction after the selected book changes', async () => {
  let current = true;
  const outcome = await reconcileGalleryUnbind({
    action: { ...action, isCurrent: () => current },
    versions: autoVersions,
    getSearch: () => autoSearch,
    readPage: () => ({ entries: [], total: 150 }),
    invalidate: async () => {
      current = false;
    },
  });

  assert.deepEqual(outcome, { removedFromAutoFilter: false, offset: undefined });
});

void test('a search change during invalidation skips the stale page correction', async () => {
  let search = autoSearch;
  const outcome = await reconcileGalleryBind({
    action,
    versions: autoVersions,
    nextBindSource: 'manual',
    getSearch: () => search,
    readPage: () => ({ entries: [{ id: 'book-1' }], total: 201 }),
    invalidate: async () => {
      search = { ...search, q: 'changed' };
    },
  });

  assert.deepEqual(outcome, { removedFromAutoFilter: false, offset: undefined });
});
