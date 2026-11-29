import React from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue, useStore } from 'jotai';
import { BatchSummary } from './batch-summary.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from './library-batch-state.js';
import { libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom } from './library-browse-state.js';
import { Button } from '../components/ui/button.js';
import { entriesQueryOptions } from './queryOptions.js';
import { currentLibraryFilters } from './libraryState.js';
import { cancelEhLookupBatch, runEhLookupBatchForPage } from './eh-batch-runner.js';

export function LibraryBatchToolbar({ serverOrigin, connected, tokenConfigured }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean }) {
  const queryClient = useQueryClient();
  const store = useStore();
  const [selectedIds, setSelectedIds] = useAtom(batchSelectedIdsAtom);
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const query = useAtomValue(libraryQueryAtom);
  const includeTags = useAtomValue(libraryIncludeTagsAtom);
  const excludeTags = useAtomValue(libraryExcludeTagsAtom);
  const rootId = useAtomValue(libraryRootIdAtom);
  const status = useAtomValue(libraryStatusAtom);
  const sort = useAtomValue(librarySortAtom);
  const offset = useAtomValue(libraryOffsetAtom);
  const ehBindSource = useAtomValue(libraryEhBindSourceAtom);
  const filters = currentLibraryFilters({ query, includeTags, excludeTags, rootId, status, sort, offset, ehBindSource });
  const entriesQuery = useQuery({ ...entriesQueryOptions(serverOrigin, filters), enabled: connected && Boolean(serverOrigin), placeholderData: keepPreviousData });
  const entries = entriesQuery.data?.entries ?? [];
  const busy = Boolean(batchProgress?.running);

  return <>
    <div className="row batch-toolbar">
      <Button type="button" variant="outline" disabled={busy || entries.length === 0 || entriesQuery.isPlaceholderData} onClick={() => setSelectedIds(entries.map((entry) => entry.id))}>Select all on page</Button>
      <Button type="button" variant="outline" disabled={busy || !entries.some((entry) => !entry.ehGid || !entry.ehToken) || entriesQuery.isPlaceholderData} onClick={() => setSelectedIds(entries.filter((entry) => !entry.ehGid || !entry.ehToken).map((entry) => entry.id))}>Select unbound</Button>
      <Button type="button" variant="outline" disabled={busy || selectedIds.length === 0} onClick={() => setSelectedIds([])}>Clear selection</Button>
      <span className="muted">{selectedIds.length} selected on this page</span>
      {busy
        ? <Button type="button" variant="destructive" onClick={cancelEhLookupBatch}>Cancel batch</Button>
        : <Button type="button" disabled={!connected || !tokenConfigured || selectedIds.length === 0 || entriesQuery.isPlaceholderData} onClick={() => void runEhLookupBatchForPage({ origin: serverOrigin, filters, queryClient, store, tokenConfigured })}>Look up selected</Button>}
    </div>
    {batchProgress && <BatchSummary progress={batchProgress} />}
  </>;
}
