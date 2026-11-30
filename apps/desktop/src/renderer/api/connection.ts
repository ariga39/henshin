import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ehSettingsQueryOptions } from './queries.js';
import { rootsQueryOptions } from './queries.js';

export function useServerCache() {
  const client = useQueryClient();
  return {
    reset: () => client.removeQueries({ queryKey: ['server'] }),
    refreshRoots: (origin: string) => client.invalidateQueries({ queryKey: rootsQueryOptions(origin).queryKey }),
    refreshEhSettings: (origin: string) => client.invalidateQueries({ queryKey: ehSettingsQueryOptions(origin).queryKey }),
  };
}

export function useServerHealth() {
  return useMutation({
    mutationFn: () => window.henshin.request<{ serverId: string; version: string }>('/api/health'),
  });
}
