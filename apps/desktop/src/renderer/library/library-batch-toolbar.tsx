import React from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue, useStore } from 'jotai';
import { BatchSummary } from './batch-summary.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom, ehBatchSummaryDismissedAtom } from './library-batch-state.js';
import { libraryCurrentFiltersAtom } from './library-browse-state.js';
import { Button } from '../../components/ui/button.js';
import { entriesQueryOptions } from '../domain/query-options.js';
import { cancelEhLookupBatch, runEhLookupBatchForPage } from './eh-batch-runner.js';

export function LibraryBatchToolbar({ serverOrigin, connected, tokenConfigured }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean }) {
  const queryClient = useQueryClient();
  const store = useStore();
  const [selectedIds, setSelectedIds] = useAtom(batchSelectedIdsAtom);
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const [summaryDismissed, setSummaryDismissed] = useAtom(ehBatchSummaryDismissedAtom);
  const filters = useAtomValue(libraryCurrentFiltersAtom);
  const entriesQuery = useQuery({ ...entriesQueryOptions(serverOrigin, filters), enabled: connected && Boolean(serverOrigin), placeholderData: keepPreviousData });
  const entries = entriesQuery.data?.entries ?? [];
  const busy = Boolean(batchProgress?.running);

  return <>
    <div className="mb-3 flex flex-wrap items-center gap-[10px]">
      <Button type="button" variant="outline" disabled={busy || entries.length === 0 || entriesQuery.isPlaceholderData} onClick={() => setSelectedIds(entries.map((entry) => entry.id))}>Select all on page</Button>
      <Button type="button" variant="outline" disabled={busy || !entries.some((entry) => !entry.ehGid || !entry.ehToken) || entriesQuery.isPlaceholderData} onClick={() => setSelectedIds(entries.filter((entry) => !entry.ehGid || !entry.ehToken).map((entry) => entry.id))}>Select unbound</Button>
      <Button type="button" variant="outline" disabled={busy || selectedIds.length === 0} onClick={() => setSelectedIds([])}>Clear selection</Button>
      <span className="text-xs leading-[normal] text-muted-foreground">{selectedIds.length} selected on this page</span>
      {busy
        ? <Button type="button" variant="destructive" onClick={cancelEhLookupBatch}>Cancel batch</Button>
        : <Button type="button" disabled={!connected || !tokenConfigured || selectedIds.length === 0 || entriesQuery.isPlaceholderData} onClick={() => void runEhLookupBatchForPage({ origin: serverOrigin, filters, queryClient, store, tokenConfigured })}>Look up selected</Button>}
    </div>
    {batchProgress && !summaryDismissed && <BatchSummary progress={batchProgress} onDismiss={() => setSummaryDismissed(true)} />}
  </>;
}
