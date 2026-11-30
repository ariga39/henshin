import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { rootsQueryOptions, scansQueryOptions } from './queries.js';
import type { Root } from './queries.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';
import { newRootDraftAtom, rootEditDraftAtom } from '../roots-scans/root-state.js';
import type { NewRootDraft, RootEditDraft } from '../roots-scans/root-state.js';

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
  const store = useStore();
  type Variables = {
    id?: string;
    method: 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    completion: { kind: 'add'; draft: NewRootDraft } | { kind: 'edit'; draft: RootEditDraft } | { kind: 'remove' };
  };
  return useMutation({
    mutationFn: ({ id, method, body }: Variables) =>
      window.henshin.request(id ? `/api/roots/${encodeURIComponent(id)}` : '/api/roots', method, body),
    onSuccess: async (_result, variables) => {
      await client.invalidateQueries({ queryKey: rootsQueryOptions(origin).queryKey });
      if (variables.completion.kind === 'add') {
        const current = store.get(newRootDraftAtom);
        if (current.label === variables.completion.draft.label
          && current.serverPath === variables.completion.draft.serverPath
          && current.exclusions === variables.completion.draft.exclusions) {
          store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
        }
        store.set(noticeAtom, 'Root added.');
      } else if (variables.completion.kind === 'edit') {
        const current = store.get(rootEditDraftAtom);
        const submitted = variables.completion.draft;
        if (current?.id === submitted.id && current.label === submitted.label && current.serverPath === submitted.serverPath
          && current.originalServerPath === submitted.originalServerPath && current.exclusions === submitted.exclusions) {
          store.set(rootEditDraftAtom, null);
        }
        store.set(noticeAtom, 'Root updated.');
      }
    },
    onError: (cause) => store.set(errorAtom, cause instanceof Error ? cause.message : String(cause)),
  });
}

export function useStartScan(origin: string) {
  const client = useQueryClient();
  const store = useStore();
  return useMutation({
    mutationFn: (root: Root) => window.henshin.request(`/api/roots/${encodeURIComponent(root.id)}/scan`, 'POST'),
    onSuccess: () => client.invalidateQueries({ queryKey: scansQueryOptions(origin).queryKey }),
    onError: (cause) => store.set(errorAtom, cause instanceof Error ? cause.message : String(cause)),
  });
}

export function useRefreshServer(origin: string) {
  const client = useQueryClient();
  return () => refreshActiveServerQueries(client, origin);
}

export function refreshActiveServerQueries(client: ReturnType<typeof useQueryClient>, origin: string) {
  return client.refetchQueries({ queryKey: ['server', origin], type: 'active' });
}
