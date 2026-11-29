import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import {
  libraryCurrentFiltersAtom, libraryEhBindSourceAtom, libraryExcludeTagsAtom,
  libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom,
  librarySortAtom, libraryStatusAtom,
} from './library-browse-state.js';

void test('current library filters derive from browse state and update with it', () => {
  const store = createStore();
  store.set(libraryQueryAtom, '猫');
  store.set(libraryIncludeTagsAtom, ['artist:foo']);
  store.set(libraryExcludeTagsAtom, ['language:english']);
  store.set(libraryRootIdAtom, 'root-1');
  store.set(libraryStatusAtom, 'missing');
  store.set(librarySortAtom, 'title');
  store.set(libraryOffsetAtom, 200);
  store.set(libraryEhBindSourceAtom, 'auto');

  assert.deepEqual(store.get(libraryCurrentFiltersAtom), {
    q: '猫', includeTags: ['artist:foo'], excludeTags: ['language:english'],
    rootId: 'root-1', status: 'missing', sort: 'title', limit: 100, offset: 200,
    ehBindSource: 'auto',
  });

  store.set(libraryOffsetAtom, 0);
  store.set(libraryEhBindSourceAtom, '');
  assert.deepEqual(store.get(libraryCurrentFiltersAtom), {
    q: '猫', includeTags: ['artist:foo'], excludeTags: ['language:english'],
    rootId: 'root-1', status: 'missing', sort: 'title', limit: 100, offset: 0,
  });
});
