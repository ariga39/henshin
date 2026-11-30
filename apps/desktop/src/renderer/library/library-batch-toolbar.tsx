import React, { useEffect } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { BatchSummary } from './batch-summary.js';
import { batchSelectedIdsAtom, ehJobProgress, ehBatchSummaryDismissedAtom, ehBatchSummaryJobIdAtom } from './library-batch-state.js';
import { libraryCurrentFiltersAtom } from './library-browse-state.js';
import { Button } from '../../components/ui/button.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { useEntries } from '../api/books.js';
import { rejectedEhJobStartNotice, useCancelEhJob, useEhJob, useStartEhJob } from '../api/eh-jobs.js';

export function LibraryBatchToolbar({ serverOrigin, connected, tokenConfigured }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean }) {
  const [selectedIds, setSelectedIds] = useAtom(batchSelectedIdsAtom);
  const [summaryDismissed, setSummaryDismissed] = useAtom(ehBatchSummaryDismissedAtom);
  const [summaryJobId, setSummaryJobId] = useAtom(ehBatchSummaryJobIdAtom);
  const filters = useAtomValue(libraryCurrentFiltersAtom);
  const entriesQuery = useEntries(serverOrigin, filters, connected, true);
  const jobQuery = useEhJob(serverOrigin, connected);
  const startJob = useStartEhJob(serverOrigin);
  const cancelJob = useCancelEhJob(serverOrigin);
  const job = jobQuery.data?.job ?? null;
  const batchProgress = job ? ehJobProgress(job) : null;
  const entries = entriesQuery.data?.entries ?? [];
  const busy = Boolean(batchProgress?.running);
  const actionError = startJob.error ?? cancelJob.error;
  const rejectedStart = rejectedEhJobStartNotice(startJob.data, job, summaryDismissed);
  useEffect(() => {
    const jobId = job?.id ?? null;
    if (summaryJobId !== jobId) {
      setSummaryDismissed(false);
      setSummaryJobId(jobId);
    }
  }, [job?.id, setSummaryDismissed, setSummaryJobId, summaryJobId]);
  const start = () => {
    const selected = new Set(selectedIds);
    const entryIds = entries.filter((entry) => selected.has(entry.id)).map((entry) => entry.id);
    if (entryIds.length) {
      startJob.reset();
      startJob.mutate(entryIds);
    }
    setSummaryDismissed(false);
  };

  return <>
    <div className="mb-3 flex flex-wrap items-center gap-[10px]">
      <Button type="button" variant="outline" disabled={busy || entries.length === 0 || entriesQuery.isPlaceholderData} onClick={() => setSelectedIds(entries.map((entry) => entry.id))}>Select all on page</Button>
      <Button type="button" variant="outline" disabled={busy || !entries.some((entry) => !entry.ehGid || !entry.ehToken) || entriesQuery.isPlaceholderData} onClick={() => setSelectedIds(entries.filter((entry) => !entry.ehGid || !entry.ehToken).map((entry) => entry.id))}>Select unbound</Button>
      <Button type="button" variant="outline" disabled={busy || selectedIds.length === 0} onClick={() => setSelectedIds([])}>Clear selection</Button>
      <span className="text-xs leading-[normal] text-muted-foreground">{selectedIds.length} selected on this page</span>
      {busy
        ? <Button type="button" variant="destructive" disabled={cancelJob.isPending || !job} onClick={() => job && cancelJob.mutate(job.id)}>Cancel batch</Button>
        : <Button type="button" disabled={!connected || !tokenConfigured || selectedIds.length === 0 || entriesQuery.isPlaceholderData || startJob.isPending} onClick={start}>Look up selected</Button>}
    </div>
    {rejectedStart && <InlineNotice role="alert">{rejectedStart}</InlineNotice>}
    {actionError && <InlineNotice role="alert">Batch request failed: {actionError.message}</InlineNotice>}
    {batchProgress && !summaryDismissed && <BatchSummary progress={batchProgress} onDismiss={() => setSummaryDismissed(true)} />}
  </>;
}
