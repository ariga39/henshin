import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import {
  entriesQueryOptions,
  entriesQueryKey,
  entryDetailQueryKey,
  entryDetailsQueryPrefix,
  tagSuggestionsQueryOptions,
  tagsQueryKey,
} from './queries.js';
import type { LibraryListEntry } from './queries.js';
import type { LibraryFilters } from '../domain/library-state.js';

const pageEntry = (id: string): LibraryListEntry => ({
  id,
  rootId: 'comics',
  relativePath: `${id}.zip`,
  status: 'active',
  title: id,
  pageCount: 1,
  openCount: 0,
});

const filters: LibraryFilters = {
  q: 'recent',
  includeTags: ['artist:sample'],
  excludeTags: [],
  rootId: 'comics',
  status: 'missing',
  sort: 'lastOpened',
  limit: 100,
  offset: 0,
};

void test('late page results stay under their filter key after a recent page change', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const firstOptions = entriesQueryOptions('http://server-a', filters);
  const nextFilters = { ...filters, offset: 100, q: 'recently added' };
  const nextOptions = entriesQueryOptions('http://server-a', nextFilters);
  let resolveFirst:
    | ((value: { entries: Array<LibraryListEntry>; total: number }) => void)
    | undefined;
  const firstRequest = client.fetchQuery({
    ...firstOptions,
    queryFn: () =>
      new Promise<{ entries: Array<LibraryListEntry>; total: number }>((resolve) => {
        resolveFirst = resolve;
      }),
  });
  const nextPage = await client.fetchQuery({
    ...nextOptions,
    queryFn: async () => ({ entries: [pageEntry('page-2')], total: 150 }),
  });
  resolveFirst?.({ entries: [pageEntry('old-page')], total: 150 });
  await firstRequest;

  assert.deepEqual(
    nextPage.entries.map((entry) => entry.id),
    ['page-2'],
  );
  assert.deepEqual(client.getQueryData(nextOptions.queryKey), nextPage);
  assert.deepEqual(client.getQueryData(firstOptions.queryKey), {
    entries: [pageEntry('old-page')],
    total: 150,
  });
  assert.notDeepEqual(firstOptions.queryKey, nextOptions.queryKey);
  assert.notDeepEqual(
    entriesQueryKey('http://server-a', filters),
    entriesQueryKey('http://server-b', filters),
  );
  assert.notDeepEqual(tagsQueryKey('http://server-a'), tagsQueryKey('http://server-b'));
  assert.notDeepEqual(
    entryDetailQueryKey('http://server-a', 'book-a'),
    entryDetailQueryKey('http://server-a', 'book-b'),
  );
  assert.notDeepEqual(
    entryDetailQueryKey('http://server-a', 'book-a'),
    entryDetailQueryKey('http://server-b', 'book-a'),
  );
  assert.deepEqual(entryDetailsQueryPrefix('http://server-a'), [
    'server',
    'http://server-a',
    'entry',
  ]);
  client.clear();
});

void test('tag suggestions use a query-specific key and a bounded search request', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const requests: Array<string> = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string) => {
          requests.push(path);
          return { tags: ['artist:alice'] };
        },
      },
    },
  });
  try {
    const options = tagSuggestionsQueryOptions('http://server-a', ' artist: ', 50);
    const client = new QueryClient();
    assert.deepEqual(options.queryKey, [...tagsQueryKey('http://server-a'), 'artist:', 50]);
    assert.equal(options.enabled, true);
    assert.deepEqual(await client.fetchQuery(options), ['artist:alice']);
    assert.deepEqual(requests, ['/api/tags?q=artist%3A&limit=50']);
    assert.equal(tagSuggestionsQueryOptions('http://server-a', '  ').enabled, false);
  } finally {
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
});
