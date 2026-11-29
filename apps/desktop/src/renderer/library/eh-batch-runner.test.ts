import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { createStore } from 'jotai';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from './library-batch-state.js';
import { runEhLookupBatchForPage } from './eh-batch-runner.js';
import { entryDetailQueryOptions, entriesQueryOptions, ehSettingsQueryOptions } from '../domain/query-options.js';
import type { LibraryFilters } from '../domain/library-state.js';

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

void test('a version lookup result does not populate an empty full-book detail cache', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const store = createStore();
  const origin = 'http://server-a';
  const filters: LibraryFilters = {
    q: '', includeTags: [], excludeTags: [], rootId: '', status: 'active', sort: 'added', limit: 100, offset: 0,
  };
  const version = { id: 'book-a', versionId: 'version-a', status: 'active' };
  const entry = { ...version, title: 'Book', versions: [version] };
  queryClient.setQueryData(entriesQueryOptions(origin, filters).queryKey, { entries: [entry], total: 1 });
  queryClient.setQueryData(ehSettingsQueryOptions(origin).queryKey, { interval: 0 });
  store.set(batchSelectedIdsAtom, ['book-a']);

  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Reflect.set(globalThis, 'window', {
      henshin: {
        request: async (path: string) => {
          const response = path === '/api/entries/book-a'
            ? entry
            : path === '/api/versions/version-a/eh-lookup'
              ? { entry: { ...version, ehGid: '123' }, candidates: [], autoBound: true }
              : undefined;
          if (!response) { throw new Error(`Unexpected request: ${path}`); }
          return response;
        },
      },
  });

  try {
    await runEhLookupBatchForPage({ origin, filters, queryClient, store, tokenConfigured: true });
    assert.equal(queryClient.getQueryData(entryDetailQueryOptions(origin, 'book-a').queryKey), undefined);
  } finally {
    if (previousWindow) { Object.defineProperty(globalThis, 'window', previousWindow); }
    else { Reflect.deleteProperty(globalThis, 'window'); }
    queryClient.clear();
  }
});
