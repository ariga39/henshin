import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rootsQueryOptions, scansQueryOptions } from './queries.js';
import type { Root } from './queries.js';

export { rootsQueryOptions, scansQueryOptions } from './queries.js';

export function useRoots(origin: string, enabled = Boolean(origin)) {
  return useQuery({ ...rootsQueryOptions(origin), enabled: enabled && Boolean(origin) });
}

export function useScans(origin: string, enabled = Boolean(origin), pollWhileRunning = false) {
  return useQuery({
    ...scansQueryOptions(origin),
    enabled: enabled && Boolean(origin),
    refetchInterval: pollWhileRunning ? (query) => query.state.data?.some((scan) => scan.status === 'running') ? 1300 : false : false,
  });
}

export function useRootMutation(origin: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, method, body }: { id?: string; method: 'POST' | 'PATCH' | 'DELETE'; body?: unknown }) =>
      window.henshin.request(id ? `/api/roots/${encodeURIComponent(id)}` : '/api/roots', method, body),
    onSuccess: () => client.invalidateQueries({ queryKey: rootsQueryOptions(origin).queryKey }),
  });
}

export function useStartScan(origin: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (root: Root) => window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}/scan`, 'POST'),
    onSuccess: () => client.invalidateQueries({ queryKey: scansQueryOptions(origin).queryKey }),
  });
}

export function useRefreshServer(origin: string) {
  const client = useQueryClient();
  return () => client.refetchQueries({ queryKey: ['server', origin], type: 'active' });
}
