import { atom } from 'jotai';
import type { createStore } from 'jotai';
import type { EhJob } from '../api/eh-jobs.js';

export type EhBatchProgress = {
  running: boolean;
  total: number;
  processed: number;
  currentTitle?: string;
  preparing?: boolean;
  error?: string;
  cancelled?: boolean;
  cancelRequested?: boolean;
  blocked?: boolean;
  results: Array<{ id: string; title: string; kind: string; message?: string }>;
};

export function ehJobProgress(job: EhJob): EhBatchProgress {
  return {
    running: job.status === 'running',
    total: job.total,
    processed: job.processed,
    currentTitle: job.currentTitle ?? undefined,
    preparing: job.status === 'running' && job.processed === 0 && !job.currentTitle,
    cancelRequested: job.cancelRequested,
    cancelled: job.status === 'cancelled',
    blocked: job.status === 'blocked',
    error: job.status === 'failed' ? 'The server could not complete the batch.' : undefined,
    results: job.results.map((result) => ({
      id: result.versionId ?? result.entryId,
      title: result.title,
      kind: result.kind,
      message: result.message ?? undefined,
    })),
  };
}

export const batchSelectedIdsAtom = atom<Array<string>>([]);
export const ehBatchSummaryDismissedAtom = atom(false);
export const ehBatchSummaryJobIdAtom = atom<string | null>(null);

export function resetLibraryBatchState(store: ReturnType<typeof createStore>): void {
  store.set(batchSelectedIdsAtom, []);
  store.set(ehBatchSummaryDismissedAtom, false);
  store.set(ehBatchSummaryJobIdAtom, null);
}
