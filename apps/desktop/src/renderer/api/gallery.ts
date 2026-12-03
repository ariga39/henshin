import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { versionPath } from '../../shared/versions.js';
import {
  ehSettingsQueryOptions,
  entriesQueryOptions,
  entriesQueryPrefix,
  entryDetailQueryKey,
  entryDetailsQueryPrefix,
  tagsQueryKey,
} from './queries.js';
import type { LibraryFilters, EhSettingsValues } from '../domain/library-state.js';
import { ehLookupBody } from '../domain/library-state.js';
import type { LibraryEntry, LibraryListEntry } from './queries.js';
import type { EhSettings } from './queries.js';

export type LookupCandidate = {
  gid: string;
  token: string;
  domain: string;
  url: string;
  title: string;
};

export function refreshEhSettingsAfterSave(
  client: ReturnType<typeof useQueryClient>,
  origin: string,
) {
  return client.invalidateQueries({
    queryKey: ehSettingsQueryOptions(origin).queryKey,
    exact: true,
  });
}

export function cacheSavedEhSettings(
  client: ReturnType<typeof useQueryClient>,
  origin: string,
  settings: EhSettings,
) {
  client.setQueryData(ehSettingsQueryOptions(origin).queryKey, settings);
}

export const ehSettingsSaveMutationKey = (origin: string) =>
  ['server', origin, 'settings', 'eh', 'save'] as const;

export function useEhSettings(origin: string, enabled = Boolean(origin)) {
  const client = useQueryClient();
  const query = useQuery({
    ...ehSettingsQueryOptions(origin),
    enabled: enabled && Boolean(origin),
  });
  return {
    ...query,
    getLatest: () => client.getQueryData<EhSettings>(ehSettingsQueryOptions(origin).queryKey),
  };
}

export type GalleryAction = { origin: string; entryId: string; versionId: string };
type LookupVariables = GalleryAction & {
  mode: 'auto' | 'title' | 'cover';
  query: string;
  requestedSite: '' | 'e-hentai.org' | 'exhentai.org';
  hasBinding: boolean;
};
type Binding = { url: string } | { gid: string; token: string; domain: string };
type BindVariables = GalleryAction & { binding: Binding };
export type GalleryLookupResult = {
  entry?: LibraryEntry;
  candidates: Array<LookupCandidate>;
  autoBound?: boolean;
};

export function useGalleryRequests(origin: string) {
  const client = useQueryClient();
  const refreshEntry = async (entryId: string) => {
    const queryKey = entryDetailQueryKey(origin, entryId);
    await client.cancelQueries({ queryKey, exact: true });
    await client.invalidateQueries({ queryKey, exact: true, refetchType: 'active' });
  };
  const invalidateFacts = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
      client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
    ]);
  };
  const readEntriesPage = (filters: LibraryFilters) =>
    client.getQueryData<{ entries: Array<LibraryListEntry>; total: number }>(
      entriesQueryOptions(origin, filters).queryKey,
    );

  const lookup = useMutation<GalleryLookupResult, Error, LookupVariables>({
    mutationFn: async ({
      origin: actionOrigin,
      versionId,
      mode,
      query,
      requestedSite,
      hasBinding,
    }) => {
      const includeExpunged =
        mode === 'title'
          ? (await client.fetchQuery(ehSettingsQueryOptions(actionOrigin))).includeExpunged
          : undefined;
      return window.henshin.request<GalleryLookupResult>(
        `${versionPath(versionId)}/eh-lookup`,
        'POST',
        ehLookupBody(
          mode,
          query,
          mode === 'auto' ? '' : requestedSite,
          hasBinding,
          includeExpunged,
        ),
      );
    },
  });
  const bind = useMutation<LibraryEntry, Error, BindVariables>({
    mutationFn: ({ versionId, binding }) =>
      window.henshin.request<LibraryEntry>(`${versionPath(versionId)}/eh-bind`, 'POST', binding),
  });
  const unbind = useMutation<void, Error, GalleryAction>({
    mutationFn: ({ versionId }) =>
      window.henshin.request<void>(`${versionPath(versionId)}/eh-bind`, 'DELETE'),
  });
  const refresh = useMutation<LibraryEntry, Error, GalleryAction>({
    mutationFn: ({ versionId }) =>
      window.henshin.request<LibraryEntry>(`${versionPath(versionId)}/eh-refresh`, 'POST', {}),
  });

  return { lookup, bind, unbind, refresh, refreshEntry, invalidateFacts, readEntriesPage };
}

type EhSettingsSaveBody = Partial<EhSettingsValues> & { clearCredentials?: true };
type EhSettingsSaveVariables = { origin: string; body: EhSettingsSaveBody };

export function ehSettingsSaveMutationOptions(
  client: ReturnType<typeof useQueryClient>,
  origin: string,
  cookieRef: { current: string | null },
) {
  return {
    mutationKey: ehSettingsSaveMutationKey(origin),
    mutationFn: ({ body }: EhSettingsSaveVariables) => {
      const cookieHeader = cookieRef.current;
      cookieRef.current = null;
      return window.henshin.request<EhSettings>(
        '/api/settings/eh',
        'PUT',
        cookieHeader ? { ...body, cookieHeader } : body,
      );
    },
    onSuccess: (updated: EhSettings, { origin: requestOrigin }: EhSettingsSaveVariables) =>
      cacheSavedEhSettings(client, requestOrigin, updated),
    onSettled: async (
      _updated: EhSettings | undefined,
      error: Error | null,
      { origin: requestOrigin, body }: EhSettingsSaveVariables,
    ) => {
      await refreshEhSettingsAfterSave(client, requestOrigin);
      if (!error && body && typeof body === 'object' && 'preferOriginalTitle' in body) {
        await Promise.all([
          client.invalidateQueries({ queryKey: entriesQueryPrefix(requestOrigin) }),
          client.invalidateQueries({ queryKey: entryDetailsQueryPrefix(requestOrigin) }),
        ]);
      }
    },
  };
}

export function useSaveEhSettings(origin: string, cookieRef: { current: string | null }) {
  const client = useQueryClient();
  const mutation = useMutation(ehSettingsSaveMutationOptions(client, origin, cookieRef));
  const activeMutations =
    useIsMutating({ mutationKey: ehSettingsSaveMutationKey(origin), exact: true }) > 0;
  return { ...mutation, isPending: mutation.isPending || activeMutations };
}
