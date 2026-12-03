import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rootsQueryOptions, scansQueryOptions } from './queries.js';
import type { Root } from './queries.js';

export const rootsMutationKey = (origin: string) =>
  ['server', origin, 'roots', 'mutation'] as const;

export function useRoots(origin: string, enabled = Boolean(origin)) {
  const client = useQueryClient();
  const query = useQuery({ ...rootsQueryOptions(origin), enabled: enabled && Boolean(origin) });
  return {
    ...query,
    getLatestRoot: (id: string) =>
      client
        .getQueryData<Array<Root>>(rootsQueryOptions(origin).queryKey)
        ?.find((root) => root.id === id),
  };
}

export function useScans(origin: string, enabled = Boolean(origin), pollWhileRunning = false) {
  return useQuery({
    ...scansQueryOptions(origin),
    enabled: enabled && Boolean(origin),
    refetchInterval: pollWhileRunning
      ? (query) => (query.state.data?.some((scan) => scan.status === 'running') ? 1300 : false)
      : false,
  });
}

type RootMutationVariables = {
  id?: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
};

export function useRootMutation(origin: string) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: rootsMutationKey(origin),
    mutationFn: ({ id, method, body }: RootMutationVariables) =>
      window.henshin.request(
        id ? `/api/roots/${encodeURIComponent(id)}` : '/api/roots',
        method,
        body,
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: rootsQueryOptions(origin).queryKey }),
  });
  const activeMutations = useIsMutating({ mutationKey: rootsMutationKey(origin), exact: true }) > 0;
  return { ...mutation, isPending: mutation.isPending || activeMutations };
}

export function useStartScan(origin: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (root: Root) =>
      window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}/scan`, 'POST'),
    onSuccess: () => client.invalidateQueries({ queryKey: scansQueryOptions(origin).queryKey }),
  });
}

export function useRefreshServer(origin: string) {
  const client = useQueryClient();
  return () => refreshActiveServerQueries(client, origin);
}

export function refreshActiveServerQueries(
  client: ReturnType<typeof useQueryClient>,
  origin: string,
) {
  return client.refetchQueries({ queryKey: ['server', origin], type: 'active' });
}
