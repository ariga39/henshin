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

export type EhJobStartResult = { job: EhJob; started: true } | { job: EhJob; started: false; error: string };

export function rejectedEhJobStartNotice(result: EhJobStartResult | undefined, activeJob: EhJob | null, dismissed = false): string {
  if (dismissed || result?.started !== false || result.job.id !== activeJob?.id) { return ''; }
  return `Your selected books did not start because another batch was already running (${result.error}).`;
}

export const ehJobQueryKey = (origin: string) => ['server', origin, 'eh-job'] as const;
export const ehJobQueryOptions = (origin: string) => ({
  queryKey: ehJobQueryKey(origin),
  queryFn: () => window.henshin.request<{ job: EhJob | null }>('/api/eh/jobs'),
  enabled: Boolean(origin),
  refetchInterval: (query: Query<{ job: EhJob | null }>) =>
    query.state.data?.job?.status === 'running' ? 1000 : false,
});

export async function startEhJob(client: QueryClient, origin: string, entryIds: Array<string>): Promise<EhJobStartResult> {
  try {
    const { job } = await window.henshin.request<{ job: EhJob }>('/api/eh/jobs', 'POST', { kind: 'lookup', entryIds });
    client.setQueryData(ehJobQueryKey(origin), { job });
    return { job, started: true };
  } catch (error) {
    const current = await client.fetchQuery(ehJobQueryOptions(origin)).catch(() => null);
    if (current?.job?.status === 'running') {
      return {
        job: current.job,
        started: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    throw error;
  }
}

export function useEhJob(origin: string, enabled = Boolean(origin)) {
  const client = useQueryClient();
  const query = useQuery({ ...ehJobQueryOptions(origin), enabled: enabled && Boolean(origin) });
  useEffect(() => {
    const job = query.data?.job;
    if (!job || job.status === 'running') { return; }
    void invalidateEhJobCachesOnce(client, origin, job);
  }, [client, origin, query.data?.job]);
  return query;
}

const invalidatedTerminalJobs = new Map<string, string>();

export async function invalidateEhJobCachesOnce(client: QueryClient, origin: string, job: EhJob): Promise<void> {
  if (job.status === 'running') { return; }
  if (invalidatedTerminalJobs.get(origin) === job.id) { return; }
  invalidatedTerminalJobs.set(origin, job.id);
  await Promise.all([
    client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
    client.invalidateQueries({ queryKey: entryDetailsQueryPrefix(origin) }),
    client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
  ]);
}

export function useStartEhJob(origin: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (entryIds: Array<string>) => startEhJob(client, origin, entryIds) });
}

export function useCancelEhJob(origin: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (id: string) => cancelEhJob(client, origin, id) });
}

export async function cancelEhJob(client: QueryClient, origin: string, id: string): Promise<EhJob> {
  const { job } = await window.henshin.request<{ job: EhJob }>(`/api/eh/jobs/${encodeURIComponent(id)}/cancel`, 'POST', {});
  client.setQueryData(ehJobQueryKey(origin), { job });
  return job;
}
