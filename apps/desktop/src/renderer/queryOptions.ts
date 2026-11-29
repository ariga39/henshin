import type { DesktopConfigView } from '../shared/ipc.js';

export type Root = { id: string; label: string; serverPath: string; exclusions: Array<string> };
export type Scan = {
  id: string;
  rootId: string;
  status: string;
  found: number;
  indexed: number;
  errors: number | Array<string>;
};
export type EhSettings = {
  site: 'e-hentai.org' | 'exhentai.org';
  credentialsConfigured: boolean;
  language: string;
  useThumbnails: boolean;
  searchGid: boolean;
  preferOriginalTitle: boolean;
  additionalTags: boolean;
  includeExpunged: boolean;
  interval: number;
  sendCookiesToEHentai: boolean;
};

export const desktopConfigQueryKey = ['desktop', 'config'] as const;
export const rootsQueryKey = (serverOrigin: string) => ['server', serverOrigin, 'roots'] as const;
export const ehSettingsQueryKey = (serverOrigin: string) => ['server', serverOrigin, 'settings', 'eh'] as const;

export const desktopConfigQueryOptions = () => ({
  queryKey: desktopConfigQueryKey,
  queryFn: (): Promise<DesktopConfigView> => window.henshin.getConfig(),
  staleTime: Infinity,
});

export const rootsQueryOptions = (serverOrigin: string) => ({
  queryKey: rootsQueryKey(serverOrigin),
  queryFn: async () => (await window.henshin.request<{ roots: Array<Root> }>('/api/roots')).roots,
  enabled: Boolean(serverOrigin),
});

export const scansQueryOptions = (serverOrigin: string) => ({
  queryKey: ['server', serverOrigin, 'scans'] as const,
  queryFn: async () => (await window.henshin.request<{ scans: Array<Scan> }>('/api/scans')).scans,
  enabled: Boolean(serverOrigin),
});

export const ehSettingsQueryOptions = (serverOrigin: string) => ({
  queryKey: ehSettingsQueryKey(serverOrigin),
  queryFn: (): Promise<EhSettings> => window.henshin.request<EhSettings>('/api/settings/eh'),
  enabled: Boolean(serverOrigin),
  retry: false as const,
});
