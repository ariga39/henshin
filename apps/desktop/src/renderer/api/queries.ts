import type { FetchQueryOptions, QueryClient, QueryKey } from '@tanstack/react-query';
import { entryPath, libraryQuery } from '../domain/library-state.js';
import type { LibraryFilters } from '../domain/library-state.js';

export async function fetchFreshQuery<
  TQueryFnData,
  TError = Error,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(queryClient: QueryClient, options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey>) {
  await queryClient.cancelQueries({ queryKey: options.queryKey, exact: true });
  return queryClient.fetchQuery(options);
}

export type Root = { id: string; label: string; serverPath: string; exclusions: Array<string> };
export type Scan = {
  id: string;
  rootId: string;
  status: string;
  phase: string;
  found: number;
  hashingCompleted: number;
  hashingTotal: number;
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

export const rootsQueryKey = (serverOrigin: string) => ['server', serverOrigin, 'roots'] as const;
export const ehSettingsQueryKey = (serverOrigin: string) =>
  ['server', serverOrigin, 'settings', 'eh'] as const;
export const entriesQueryKey = (serverOrigin: string, filters: LibraryFilters) =>
  ['server', serverOrigin, 'entries', filters] as const;
export const entriesQueryPrefix = (serverOrigin: string) =>
  ['server', serverOrigin, 'entries'] as const;
export const tagsQueryKey = (serverOrigin: string) => ['server', serverOrigin, 'tags'] as const;
export const entryDetailQueryKey = (serverOrigin: string, entryId: string) =>
  ['server', serverOrigin, 'entry', entryId] as const;
export const entryDetailsQueryPrefix = (serverOrigin: string) =>
  ['server', serverOrigin, 'entry'] as const;
export const entryDetailQueryOptions = (serverOrigin: string, entryId: string) => ({
  queryKey: entryDetailQueryKey(serverOrigin, entryId),
  queryFn: (): Promise<LibraryEntry> => window.henshin.request<LibraryEntry>(entryPath(entryId)),
  enabled: Boolean(serverOrigin && entryId),
});
export const attachTargetsQueryKey = (
  serverOrigin: string,
  query: string,
  status: 'active' | 'missing',
) => ['server', serverOrigin, 'attach-targets', query, status] as const;
export const attachTargetsQueryOptions = (
  serverOrigin: string,
  query: string,
  status: 'active' | 'missing',
) => {
  const filters: LibraryFilters = {
    q: query,
    includeTags: [],
    excludeTags: [],
    rootId: '',
    status,
    sort: 'title',
    limit: 100,
    offset: 0,
  };
  return {
    queryKey: attachTargetsQueryKey(serverOrigin, query, status),
    queryFn: async () =>
      (
        await window.henshin.request<{ entries: Array<LibraryEntry> }>(
          `/api/entries?${libraryQuery(filters)}`,
        )
      ).entries,
    enabled: Boolean(serverOrigin && query.trim()),
  };
};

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
export const entriesQueryOptions = (serverOrigin: string, filters: LibraryFilters) => ({
  queryKey: entriesQueryKey(serverOrigin, filters),
  queryFn: async () =>
    window.henshin.request<{ entries: Array<LibraryListEntry>; total: number }>(
      `/api/entries?${libraryQuery(filters)}`,
    ),
});
export type LibraryEntry = {
  id: string;
  rootId: string;
  relativePath: string;
  status: string;
  title: string;
  customTitle?: string;
  ehTitle?: string;
  ehTitleJpn?: string;
  pageCount: number;
  coverKey?: string;
  openCount: number;
  lastOpenedAt?: number | null;
  note?: string;
  effectiveTitle?: string;
  ehTags?: Array<string>;
  tags?: Array<string>;
  ehGid?: string;
  ehToken?: string;
  ehDomain?: string;
  ehDisplayTitle?: string;
  ehBindSource?: 'auto' | 'manual' | null;
  ehRefreshedAt?: number | null;
  ehError?: string | null;
  coverSha1?: string | null;
  indexError?: string | null;
  localTags?: Array<string>;
  hiddenTags?: Array<string>;
  versionId?: string;
  versions?: Array<LibraryEntry>;
};
export type LibraryListEntry = Omit<LibraryEntry, 'versionId' | 'versions'>;
export const tagsQueryOptions = (serverOrigin: string) => ({
  queryKey: tagsQueryKey(serverOrigin),
  queryFn: async () => (await window.henshin.request<{ tags: Array<string> }>('/api/tags')).tags,
});

export const tagSuggestionsQueryOptions = (serverOrigin: string, query: string, limit = 50) => ({
  queryKey: [...tagsQueryKey(serverOrigin), query.trim(), limit] as const,
  queryFn: async () => {
    const params = new URLSearchParams({ q: query.trim(), limit: String(limit) });
    return (await window.henshin.request<{ tags: Array<string> }>(`/api/tags?${params}`)).tags;
  },
  enabled: Boolean(serverOrigin && query.trim()),
});

export const ehSettingsQueryOptions = (serverOrigin: string) => ({
  queryKey: ehSettingsQueryKey(serverOrigin),
  queryFn: (): Promise<EhSettings> => window.henshin.request<EhSettings>('/api/settings/eh'),
  enabled: Boolean(serverOrigin),
  retry: false as const,
});
