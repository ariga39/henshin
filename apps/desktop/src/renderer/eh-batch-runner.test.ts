import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { createStore } from 'jotai';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from './appState.js';
import { runEhLookupBatchForPage } from './eh-batch-runner.js';
import { entriesQueryOptions } from './queryOptions.js';
import type { LibraryFilters } from './libraryState.js';

void test('batch lookup does not start without a configured bearer token', async () => {
  const queryClient = new QueryClient();
  const store = createStore();
  const origin = 'http://server-a';
  const filters: LibraryFilters = {
    q: '', includeTags: [], excludeTags: [], rootId: '', status: 'active', sort: 'added', limit: 100, offset: 0,
  };
  queryClient.setQueryData(entriesQueryOptions(origin, filters).queryKey, {
    entries: [{ id: 'book-a' }], total: 1,
  });
  store.set(batchSelectedIdsAtom, ['book-a']);

  await runEhLookupBatchForPage({ origin, filters, queryClient, store, tokenConfigured: false });

  assert.equal(store.get(ehBatchProgressAtom), null);
  queryClient.clear();
});
