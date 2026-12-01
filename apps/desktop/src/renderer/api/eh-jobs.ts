import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Query, QueryClient } from '@tanstack/react-query';
import { entryDetailsQueryPrefix, entriesQueryPrefix, tagsQueryKey } from './queries.js';

export type EhJobResult = {
  entryId: string;
  versionId?: string | null;
  title: string;
  kind: string;
  message?: string | null;
};

export type EhJob = {
  id: string;
  kind: string;
  status: string;
  total: number;
  processed: number;
  currentEntryId?: string | null;
  currentTitle?: string | null;
  results: Array<EhJobResult>;
  cancelRequested: boolean;
  startedAt: number;
  finishedAt?: number | null;
};

export type EhJobStartResult =
  | { job: EhJob; started: true }
  | { job: EhJob; started: false; error: string };

export type EhJobStartFeedback = { jobId: string | null; message: string };

export const ehJobStartFeedbackQueryKey = (origin: string) =>
  ['server', origin, 'eh-job-start-feedback'] as const;

export function ehJobStartFeedbackNotice(
  feedback: EhJobStartFeedback | null | undefined,
  activeJob: EhJob | null,
): string {
  if (!feedback || (feedback.jobId !== null && feedback.jobId !== activeJob?.id)) {
    return '';
  }
  return feedback.message;
}

export function useEhJobStartFeedback(origin: string) {
  return useQuery<EhJobStartFeedback | null>({
    queryKey: ehJobStartFeedbackQueryKey(origin),
    queryFn: async () => null,
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export function clearEhJobStartFeedback(client: QueryClient, origin: string): void {
  client.setQueryData(ehJobStartFeedbackQueryKey(origin), null);
}

export const ehJobQueryKey = (origin: string) => ['server', origin, 'eh-job'] as const;
export const ehJobQueryOptions = (origin: string) => ({
  queryKey: ehJobQueryKey(origin),
  queryFn: () => window.henshin.request<{ job: EhJob | null }>('/api/eh/jobs'),
  enabled: Boolean(origin),
  refetchInterval: (query: Query<{ job: EhJob | null }>) =>
    query.state.data?.job?.status === 'running' ? 1000 : false,
});

async function writeEhJobMutationResult(
  client: QueryClient,
  origin: string,
  job: EhJob,
): Promise<void> {
  const queryKey = ehJobQueryKey(origin);
  await client.cancelQueries({ queryKey, exact: true });
  client.setQueryData(queryKey, { job });
}

export async function startEhJob(
  client: QueryClient,
  origin: string,
  entryIds: Array<string>,
): Promise<EhJobStartResult> {
  clearEhJobStartFeedback(client, origin);
  try {
    const { job } = await window.henshin.request<{ job: EhJob }>('/api/eh/jobs', 'POST', {
      kind: 'lookup',
      entryIds,
    });
    await writeEhJobMutationResult(client, origin, job);
    return { job, started: true };
  } catch (error) {
    const current = await client.fetchQuery(ehJobQueryOptions(origin)).catch(() => null);
    const message = error instanceof Error ? error.message : String(error);
    if (current?.job?.status === 'running') {
      client.setQueryData(ehJobStartFeedbackQueryKey(origin), {
        jobId: current.job.id,
        message: `Your selected books did not start because another batch was already running (${message}).`,
      });
      return {
        job: current.job,
        started: false,
        error: message,
      };
    }
    client.setQueryData(ehJobStartFeedbackQueryKey(origin), {
      jobId: null,
      message: `Batch request failed: ${message}`,
    });
    throw error;
  }
}

export function useEhJob(origin: string, enabled = Boolean(origin)) {
  const client = useQueryClient();
  const query = useQuery({ ...ehJobQueryOptions(origin), enabled: enabled && Boolean(origin) });
  useEffect(() => {
    const job = query.data?.job;
    if (!job || job.status === 'running') {
      return;
    }
    void invalidateEhJobCachesOnce(client, origin, job);
  }, [client, origin, query.data?.job]);
  return query;
}

const invalidatedTerminalJobs = new Map<string, string>();

export async function invalidateEhJobCachesOnce(
  client: QueryClient,
  origin: string,
  job: EhJob,
): Promise<void> {
  if (job.status === 'running') {
    return;
  }
  if (invalidatedTerminalJobs.get(origin) === job.id) {
    return;
  }
  invalidatedTerminalJobs.set(origin, job.id);
  await Promise.all([
    client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
    client.invalidateQueries({ queryKey: entryDetailsQueryPrefix(origin) }),
    client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
  ]);
}

export function useStartEhJob(origin: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (entryIds: Array<string>) => startEhJob(client, origin, entryIds),
  });
}

export function useCancelEhJob(origin: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (id: string) => cancelEhJob(client, origin, id) });
}

export async function cancelEhJob(client: QueryClient, origin: string, id: string): Promise<EhJob> {
  const { job } = await window.henshin.request<{ job: EhJob }>(
    `/api/eh/jobs/${encodeURIComponent(id)}/cancel`,
    'POST',
    {},
  );
  await writeEhJobMutationResult(client, origin, job);
  return job;
}
