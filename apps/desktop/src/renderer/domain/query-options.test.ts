import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import {
  entriesQueryOptions,
  entriesQueryKey,
  entryDetailQueryKey,
  entryDetailsQueryPrefix,
  fetchFreshQuery,
  tagSuggestionsQueryOptions,
  tagsQueryKey,
} from './query-options.js';
import type { LibraryFilters } from './library-state.js';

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
    | ((value: { entries: Array<{ id: string }>; total: number }) => void)
    | undefined;
  const firstRequest = client.fetchQuery({
    ...firstOptions,
    queryFn: () =>
      new Promise<{ entries: Array<{ id: string }>; total: number }>((resolve) => {
        resolveFirst = resolve;
      }),
  });
  const nextPage = await client.fetchQuery({
    ...nextOptions,
    queryFn: async () => ({ entries: [{ id: 'page-2' }], total: 150 }),
  });
  resolveFirst?.({ entries: [{ id: 'old-page' }], total: 150 });
  await firstRequest;

  assert.deepEqual(
    nextPage.entries.map((entry) => entry.id),
    ['page-2'],
  );
  assert.deepEqual(client.getQueryData(nextOptions.queryKey), nextPage);
  assert.deepEqual(client.getQueryData(firstOptions.queryKey), {
    entries: [{ id: 'old-page' }],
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

void test('final scan fetch supersedes an in-flight list request for the same filter key', async () => {
  type Result = { entries: Array<{ title: string }>; total: number };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let callCount = 0;
  let releaseHeldRequest: ((result: Result) => void) | undefined;
  let markHeldRequestStarted: (() => void) | undefined;
  const heldRequestStarted = new Promise<void>((resolve) => {
    markHeldRequestStarted = resolve;
  });
  const options = {
    ...entriesQueryOptions('http://server-a', filters),
    queryFn: async (): Promise<Result> => {
      callCount += 1;
      if (callCount === 1) {
        markHeldRequestStarted?.();
        return new Promise((resolve) => {
          releaseHeldRequest = resolve;
        });
      }
      return { entries: [{ title: 'Committed after scan' }], total: 1 };
    },
  };

  const heldRequest = client.fetchQuery(options).catch(() => undefined);
  await heldRequestStarted;
  const finalFetch = fetchFreshQuery(client, options);
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  releaseHeldRequest?.({ entries: [{ title: 'Held pre-settlement result' }], total: 1 });
  const result = await finalFetch;
  await heldRequest;

  assert.equal(callCount, 2);
  assert.equal(result.entries[0]?.title, 'Committed after scan');
  assert.equal(client.getQueryData(options.queryKey), result);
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
    assert.deepEqual(options.queryKey, [...tagsQueryKey('http://server-a'), 'artist:', 50]);
    assert.equal(options.enabled, true);
    assert.deepEqual(await options.queryFn(), ['artist:alice']);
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
