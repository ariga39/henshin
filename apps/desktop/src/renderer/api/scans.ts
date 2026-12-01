import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useScans } from './roots.js';
import {
  entriesQueryOptions,
  entriesQueryPrefix,
  entryDetailQueryOptions,
  tagsQueryKey,
} from './queries.js';
import type { LibraryFilters } from '../domain/library-state.js';

export { useScans };

export function useScanRefresh(origin: string) {
  const client = useQueryClient();
  return useMemo(
    () => ({
      refreshAfterScanSettle: (filters: LibraryFilters, selectedEntryId: string | null) =>
        Promise.all([
          client.invalidateQueries({
            queryKey: entriesQueryOptions(origin, filters).queryKey,
            exact: true,
            refetchType: 'active',
          }),
          ...(selectedEntryId
            ? [
                client.invalidateQueries({
                  queryKey: entryDetailQueryOptions(origin, selectedEntryId).queryKey,
                  exact: true,
                  refetchType: 'active',
                }),
              ]
            : []),
          client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
        ]),
      refreshWhileScanRuns: (selectedEntryId: string | null) =>
        Promise.all([
          client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
          ...(selectedEntryId
            ? [
                client.invalidateQueries({
                  queryKey: entryDetailQueryOptions(origin, selectedEntryId).queryKey,
                }),
              ]
            : []),
        ]),
      refreshSelectedDetail: (entryId: string) =>
        client.invalidateQueries({
          queryKey: entryDetailQueryOptions(origin, entryId).queryKey,
          exact: true,
          refetchType: 'active',
        }),
    }),
    [client, origin],
  );
}
