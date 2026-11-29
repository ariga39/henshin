import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { entriesQueryOptions, entriesQueryKey, tagsQueryKey } from './queryOptions.js';
import type { LibraryFilters } from './libraryState.js';

const filters: LibraryFilters = {
  q: 'recent', includeTags: ['artist:sample'], excludeTags: [], rootId: 'comics',
  status: 'missing', sort: 'lastOpened', limit: 100, offset: 0,
};

void test('late page results stay under their filter key after a recent page change', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const firstOptions = entriesQueryOptions('http://server-a', filters);
  const nextFilters = { ...filters, offset: 100, q: 'recently added' };
  const nextOptions = entriesQueryOptions('http://server-a', nextFilters);
  let resolveFirst: ((value: { entries: Array<{ id: string }>; total: number }) => void) | undefined;
  const firstRequest = client.fetchQuery({
    ...firstOptions,
    queryFn: () => new Promise<{ entries: Array<{ id: string }>; total: number }>((resolve) => { resolveFirst = resolve; }),
  });
  const nextPage = await client.fetchQuery({
    ...nextOptions,
    queryFn: async () => ({ entries: [{ id: 'page-2' }], total: 150 }),
  });
  resolveFirst?.({ entries: [{ id: 'old-page' }], total: 150 });
  await firstRequest;

  assert.deepEqual(nextPage.entries.map((entry) => entry.id), ['page-2']);
  assert.deepEqual(client.getQueryData(nextOptions.queryKey), nextPage);
  assert.deepEqual(client.getQueryData(firstOptions.queryKey), { entries: [{ id: 'old-page' }], total: 150 });
  assert.notDeepEqual(firstOptions.queryKey, nextOptions.queryKey);
  assert.notDeepEqual(entriesQueryKey('http://server-a', filters), entriesQueryKey('http://server-b', filters));
  assert.notDeepEqual(tagsQueryKey('http://server-a'), tagsQueryKey('http://server-b'));
  client.clear();
});
