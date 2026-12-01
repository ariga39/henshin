import { atom } from 'jotai';
import type { EhJob, EhJobStartResult } from '../api/eh-jobs.js';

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

export type EhJobStartFeedback = {
  origin: string;
  jobId: string | null;
  message: string;
};
export const ehJobStartFeedbackAtom = atom<EhJobStartFeedback | null>(null);

export function ehJobStartFeedbackNotice(
  feedback: EhJobStartFeedback | null,
  origin: string,
  activeJob: EhJob | null,
): string {
  if (
    !feedback ||
    feedback.origin !== origin ||
    (feedback.jobId !== null && feedback.jobId !== activeJob?.id)
  ) {
    return '';
  }
  return feedback.message;
}

export function ehJobStartFeedbackForResult(
  origin: string,
  result: Extract<EhJobStartResult, { started: false }>,
): EhJobStartFeedback {
  return {
    origin,
    jobId: result.job.id,
    message: `Your selected books did not start because another batch was already running (${result.error}).`,
  };
}

export function ehJobStartFeedbackForError(origin: string, error: unknown): EhJobStartFeedback {
  return {
    origin,
    jobId: null,
    message: `Batch request failed: ${error instanceof Error ? error.message : String(error)}`,
  };
}
