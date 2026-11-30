import { useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { cancelEhLookupBatch, runEhLookupBatchForPage } from '../library/eh-batch-runner.js';
import { useEntries } from './books.js';
import type { LibraryFilters } from '../domain/library-state.js';

export function useEhBatch(origin: string, filters: LibraryFilters, tokenConfigured: boolean) {
  const client = useQueryClient();
  const store = useStore();
  return {
    run: () => runEhLookupBatchForPage({ origin, filters, queryClient: client, store, tokenConfigured }),
    cancel: cancelEhLookupBatch,
  };
}

export { useEntries };
