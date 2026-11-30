import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import { entriesQueryKey } from '../domain/query-options.js';
import { libraryQuery } from '../domain/library-state.js';
import { batchSelectedIdsAtom } from './library-batch-state.js';
import {
  addLibraryTagFilter, libraryCurrentFiltersAtom, libraryEhBindSourceAtom, libraryExcludeTagsAtom,
  libraryHasIndexErrorAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryOrderAtom,
  libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom, libraryUnboundAtom,
} from './library-browse-state.js';

void test('current library filters derive from browse state and update with it', () => {
  const store = createStore();
  store.set(libraryQueryAtom, '猫');
  store.set(libraryIncludeTagsAtom, ['artist:foo']);
  store.set(libraryExcludeTagsAtom, ['language:english']);
  store.set(libraryRootIdAtom, 'root-1');
  store.set(libraryStatusAtom, 'missing');
  store.set(librarySortAtom, 'title');
  store.set(libraryOrderAtom, 'desc');
  store.set(libraryOffsetAtom, 200);
  store.set(libraryEhBindSourceAtom, 'auto');
  store.set(libraryUnboundAtom, true);
  store.set(libraryHasIndexErrorAtom, true);

  assert.deepEqual(store.get(libraryCurrentFiltersAtom), {
    q: '猫', includeTags: ['artist:foo'], excludeTags: ['language:english'],
    rootId: 'root-1', status: 'missing', sort: 'title', order: 'desc', limit: 100, offset: 200,
    ehBindSource: 'auto', hasIndexError: true,
  });

  store.set(libraryOffsetAtom, 0);
  store.set(libraryEhBindSourceAtom, '');
  store.set(libraryOrderAtom, '');
  store.set(libraryUnboundAtom, false);
  store.set(libraryHasIndexErrorAtom, false);
  assert.deepEqual(store.get(libraryCurrentFiltersAtom), {
    q: '猫', includeTags: ['artist:foo'], excludeTags: ['language:english'],
    rootId: 'root-1', status: 'missing', sort: 'title', limit: 100, offset: 0,
  });
});

void test('filter and order changes produce distinct list query parameters', () => {
  const store = createStore();
  store.set(libraryOffsetAtom, 200);
  store.set(libraryUnboundAtom, true);
  store.set(libraryHasIndexErrorAtom, true);
  store.set(libraryOrderAtom, 'asc');
  const filters = store.get(libraryCurrentFiltersAtom);
  const previouslyCachedPage = entriesQueryKey('server', filters);
  const query = new URLSearchParams(libraryQuery(filters));
  assert.equal(query.get('unbound'), 'true');
  assert.equal(query.get('hasIndexError'), 'true');
  assert.equal(query.get('order'), 'asc');
  assert.equal(query.get('offset'), '200');
  store.set(libraryOffsetAtom, 0);
  store.set(libraryUnboundAtom, false);
  const changed = new URLSearchParams(libraryQuery(store.get(libraryCurrentFiltersAtom)));
  assert.notDeepEqual(entriesQueryKey('server', store.get(libraryCurrentFiltersAtom)), previouslyCachedPage);
  assert.equal(changed.has('unbound'), false);
  assert.equal(changed.get('hasIndexError'), 'true');
  assert.equal(changed.get('offset'), '0');
});

void test('tag filters use server NFKC, lowercase, and namespace/value trimming identity', () => {
  const store = createStore();
  store.set(libraryIncludeTagsAtom, ['artist:sample']);
  store.set(libraryExcludeTagsAtom, ['Artist:Ｆoo', 'Artist : Foo', 'language:english']);
  store.set(libraryOffsetAtom, 200);
  store.set(batchSelectedIdsAtom, ['book-1']);

  addLibraryTagFilter(store, 'artist:foo');
  assert.deepEqual(store.get(libraryIncludeTagsAtom), ['artist:sample', 'artist:foo']);
  assert.deepEqual(store.get(libraryExcludeTagsAtom), ['language:english']);
  assert.equal(store.get(libraryOffsetAtom), 0);
  assert.deepEqual(store.get(batchSelectedIdsAtom), ['book-1']);
  assert.deepEqual(new URLSearchParams(libraryQuery(store.get(libraryCurrentFiltersAtom))).getAll('includeTags'), [
    'artist:sample', 'artist:foo',
  ]);

  addLibraryTagFilter(store, 'Artist:Ｆoo');
  assert.deepEqual(store.get(libraryIncludeTagsAtom), ['artist:sample', 'artist:foo']);
});

void test('tag filter bar can explicitly exclude a tag and moves it out of include', () => {
  const store = createStore();
  store.set(libraryIncludeTagsAtom, ['artist:sample']);
  store.set(libraryOffsetAtom, 100);

  addLibraryTagFilter(store, 'artist:sample', 'exclude');
  assert.deepEqual(store.get(libraryIncludeTagsAtom), []);
  assert.deepEqual(store.get(libraryExcludeTagsAtom), ['artist:sample']);
  assert.equal(store.get(libraryOffsetAtom), 0);
});
