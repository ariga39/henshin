import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { versionPath } from '../../shared/versions.js';
import {
  ehSettingsQueryOptions,
  entriesQueryPrefix,
  entryDetailsQueryPrefix,
  entryDetailQueryOptions,
  tagsQueryKey,
  entriesQueryOptions,
} from './queries.js';
import type { EhSettingsValues, LibraryFilters } from '../domain/library-state.js';
import type { LibraryEntry } from './queries.js';
import type { EhSettings } from './queries.js';
import type { LookupCandidate } from '../detail/book-detail-state.js';
import {
  clampLibraryOffset,
  ehLookupBody,
  ehLookupMessage,
  libraryPageSize,
  reconcileUnbindPage,
  shouldRemoveVersionFromAutoFilter,
} from '../domain/library-state.js';
import { libraryFiltersFromSearch, sameLibrarySearch } from '../library/library-search.js';
import type { LibrarySearch } from '../library/library-search.js';
import { batchSelectedIdsAtom } from '../library/library-batch-state.js';
import {
  detailBusyScope,
  lookupSessionAtom,
  recordLookupFeedback,
  setDetailBusy,
} from '../detail/book-detail-state.js';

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

export { ehSettingsQueryOptions } from './queries.js';

export function useEhSettings(origin: string, enabled = Boolean(origin)) {
  return useQuery({ ...ehSettingsQueryOptions(origin), enabled: enabled && Boolean(origin) });
}

type GalleryAction = {
  origin: string;
  entryId: string;
  versionId?: string;
  isCurrent: () => boolean;
};
type LookupResult = {
  entry?: LibraryEntry;
  candidates: Array<LookupCandidate>;
  autoBound?: boolean;
};
type Binding = { url: string } | { gid: string; token: string; domain: string };
type GalleryVersion = LibraryEntry & { versionId: string };
type LookupVariables = {
  action: GalleryAction;
  mode: 'auto' | 'title' | 'cover';
  query: string;
  requestedSite: '' | 'e-hentai.org' | 'exhentai.org';
  hasBinding: boolean;
};
type BindOutcome = {
  updated: LibraryEntry;
  outcome: { removedFromAutoFilter: boolean; offset?: number };
};
type UnbindOutcome = { outcome: { removedFromAutoFilter: boolean; offset?: number } };
type BindVariables = { action: GalleryAction; binding: Binding; versions: Array<GalleryVersion> };
type UnbindVariables = GalleryAction & { versions: Array<GalleryVersion> };

export function useGalleryRequests(
  getSearch: () => LibrarySearch,
  setOffset: (offset: number) => void,
) {
  const client = useQueryClient();
  const store = useStore();
  const refreshDetail = async (action: GalleryAction) => {
    const options = entryDetailQueryOptions(action.origin, action.entryId);
    await client.cancelQueries({ queryKey: options.queryKey, exact: true });
    if (!action.isCurrent()) {
      return false;
    }
    await client.invalidateQueries({
      queryKey: options.queryKey,
      exact: true,
      refetchType: 'active',
    });
    return action.isCurrent();
  };
  const invalidateFacts = (origin: string) =>
    Promise.all([
      client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
      client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
    ]);
  const currentPage = (origin: string, filters: LibraryFilters) => {
    const options = entriesQueryOptions(origin, filters);
    return client.getQueryData<Awaited<ReturnType<typeof options.queryFn>>>(options.queryKey);
  };
  const reportLookupError = (action: GalleryAction, cause: Error) => {
    if (!action.isCurrent()) {
      return;
    }
    store.set(lookupSessionAtom, (current) =>
      recordLookupFeedback(
        current,
        {
          origin: action.origin,
          entryId: action.entryId,
          versionId: action.versionId ?? '',
        },
        cause.message,
      ),
    );
  };
  const reportLookupSuccess = (action: GalleryAction, result: LookupResult) => {
    if (!action.isCurrent()) {
      return;
    }
    store.set(lookupSessionAtom, {
      scope: { origin: action.origin, entryId: action.entryId, versionId: action.versionId ?? '' },
      pending: false,
      candidates: result.candidates,
      message: ehLookupMessage(result.autoBound, result.candidates.length),
    });
  };
  const reportGalleryError = (action: GalleryAction, cause: Error) =>
    reportLookupError(action, cause);
  const applyBindingOutcome = (
    updated: LibraryEntry,
    action: GalleryAction,
    outcome: BindOutcome['outcome'],
  ) => {
    if (!action.isCurrent()) {
      return;
    }
    if (outcome.removedFromAutoFilter) {
      store.set(batchSelectedIdsAtom, (ids) => ids.filter((id) => id !== action.entryId));
    }
    if (outcome.offset !== undefined) {
      setOffset(outcome.offset);
    }
    store.set(lookupSessionAtom, {
      scope: { origin: action.origin, entryId: action.entryId, versionId: action.versionId ?? '' },
      pending: false,
      candidates: [],
      message:
        updated.ehError ||
        (outcome.removedFromAutoFilter
          ? 'Manual match saved; this entry no longer matches the auto-matched filter.'
          : 'Gallery binding saved.'),
    });
  };
  const applyUnbindOutcome = (action: GalleryAction, outcome: UnbindOutcome['outcome']) => {
    if (!action.isCurrent()) {
      return;
    }
    if (outcome.removedFromAutoFilter) {
      store.set(batchSelectedIdsAtom, (ids) => ids.filter((id) => id !== action.entryId));
    }
    if (outcome.offset !== undefined) {
      setOffset(outcome.offset);
    }
    store.set(lookupSessionAtom, {
      scope: { origin: action.origin, entryId: action.entryId, versionId: action.versionId ?? '' },
      pending: false,
      candidates: [],
      message: outcome.removedFromAutoFilter
        ? 'Gallery unbound; this entry no longer matches the auto-matched filter.'
        : 'Gallery unbound.',
    });
  };
  const reconcileBind = async (
    action: GalleryAction,
    versions: Array<GalleryVersion>,
    nextBindSource: LibraryEntry['ehBindSource'],
  ) => {
    const current = getSearch();
    const filters = libraryFiltersFromSearch(current);
    const page = currentPage(action.origin, filters);
    const removedFromAutoFilter = shouldRemoveVersionFromAutoFilter(
      filters.ehBindSource ?? '',
      page?.entries.map((entry) => entry.id) ?? [],
      action.entryId,
      versions,
      action.versionId ?? '',
      nextBindSource,
    );
    await invalidateFacts(action.origin);
    if (!action.isCurrent() || !sameLibrarySearch(getSearch(), current) || !removedFromAutoFilter) {
      return { removedFromAutoFilter: false, offset: undefined };
    }
    const refreshedPage = currentPage(action.origin, filters);
    return {
      removedFromAutoFilter: true,
      offset: refreshedPage
        ? clampLibraryOffset(current.offset, refreshedPage.total, libraryPageSize)
        : undefined,
    };
  };
  const reconcileUnbind = async (action: GalleryAction, versions: Array<GalleryVersion>) => {
    const current = getSearch();
    const filters = libraryFiltersFromSearch(current);
    await invalidateFacts(action.origin);
    if (!action.isCurrent() || !sameLibrarySearch(getSearch(), current)) {
      return { removedFromAutoFilter: false, offset: undefined };
    }
    const page = currentPage(action.origin, filters);
    const reconciliation = reconcileUnbindPage(
      filters.ehBindSource ?? '',
      current.offset,
      page?.total ?? 0,
      versions,
      action.versionId ?? '',
    );
    return { ...reconciliation, offset: page ? reconciliation.offset : undefined };
  };
  const lookup = useMutation<LookupResult, Error, LookupVariables>({
    onMutate: ({ action }) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        true,
      ),
    mutationFn: async ({ action, mode, query, requestedSite, hasBinding }) => {
      if (!action.isCurrent() || !action.versionId) {
        throw new Error('The selected file version changed before lookup started.');
      }
      const includeExpunged =
        mode === 'title'
          ? (await client.fetchQuery(ehSettingsQueryOptions(action.origin))).includeExpunged
          : undefined;
      if (!action.isCurrent()) {
        throw new Error('The selected file version changed before lookup started.');
      }
      const result = await window.henshin.request<LookupResult>(
        `${versionPath(action.versionId)}/eh-lookup`,
        'POST',
        ehLookupBody(
          mode,
          query,
          mode === 'auto' ? '' : requestedSite,
          hasBinding,
          includeExpunged,
        ),
      );
      if (result.entry && (await refreshDetail(action)) && action.isCurrent()) {
        await invalidateFacts(action.origin);
      }
      return result;
    },
    onSuccess: (result, { action }) => reportLookupSuccess(action, result),
    onError: (cause, { action }) => reportLookupError(action, cause),
    onSettled: (_data, _error, { action }) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        false,
      ),
  });
  const bind = useMutation<BindOutcome, Error, BindVariables>({
    onMutate: ({ action }) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        true,
      ),
    mutationFn: async ({ action, binding, versions }) => {
      if (!action.isCurrent() || !action.versionId) {
        throw new Error('The selected file version changed before it could be bound.');
      }
      const updated = await window.henshin.request<LibraryEntry>(
        `${versionPath(action.versionId)}/eh-bind`,
        'POST',
        binding,
      );
      if (!(await refreshDetail(action)) || !action.isCurrent()) {
        return { updated, outcome: { removedFromAutoFilter: false, offset: undefined } };
      }
      return { updated, outcome: await reconcileBind(action, versions, updated.ehBindSource) };
    },
    onSuccess: ({ updated, outcome }, { action }) => applyBindingOutcome(updated, action, outcome),
    onError: (cause, { action }) => reportGalleryError(action, cause),
    onSettled: (_data, _error, { action }) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        false,
      ),
  });
  const unbind = useMutation<UnbindOutcome, Error, UnbindVariables>({
    onMutate: (action) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        true,
      ),
    mutationFn: async (action) => {
      if (!action.isCurrent() || !action.versionId) {
        throw new Error('The selected file version changed before it could be unbound.');
      }
      await window.henshin.request<void>(`${versionPath(action.versionId)}/eh-bind`, 'DELETE');
      if (!(await refreshDetail(action)) || !action.isCurrent()) {
        return { outcome: { removedFromAutoFilter: false, offset: undefined } };
      }
      return { outcome: await reconcileUnbind(action, action.versions) };
    },
    onSuccess: ({ outcome }, action) => applyUnbindOutcome(action, outcome),
    onError: (cause, action) => reportGalleryError(action, cause),
    onSettled: (_data, _error, action) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        false,
      ),
  });
  const refresh = useMutation<LibraryEntry, Error, GalleryAction>({
    onMutate: (action) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        true,
      ),
    mutationFn: async (action: GalleryAction) => {
      if (!action.isCurrent() || !action.versionId) {
        throw new Error('The selected file version changed before metadata refresh started.');
      }
      const updated = await window.henshin.request<LibraryEntry>(
        `${versionPath(action.versionId)}/eh-refresh`,
        'POST',
        {},
      );
      if ((await refreshDetail(action)) && action.isCurrent()) {
        await invalidateFacts(action.origin);
      }
      return updated;
    },
    onSuccess: (updated, action) => {
      if (!action.isCurrent()) {
        return;
      }
      store.set(lookupSessionAtom, (current) =>
        recordLookupFeedback(
          current,
          {
            origin: action.origin,
            entryId: action.entryId,
            versionId: action.versionId ?? '',
          },
          updated.ehError || 'Metadata refreshed.',
        ),
      );
    },
    onError: (cause, action) => reportGalleryError(action, cause),
    onSettled: (_data, _error, action) =>
      setDetailBusy(
        store,
        detailBusyScope(action.origin, action.entryId, action.versionId ?? ''),
        'gallery',
        false,
      ),
  });
  return { lookup, bind, unbind, refresh };
}

type EhSettingsSaveBody = Partial<EhSettingsValues> & { clearCredentials?: true };

export function useSaveEhSettings(origin: string, cookieRef: { current: string | null }) {
  const client = useQueryClient();
  return useMutation<EhSettings, Error, { origin: string; body: EhSettingsSaveBody }>({
    mutationKey: ehSettingsSaveMutationKey(origin),
    mutationFn: ({ body }) => {
      const cookieHeader = cookieRef.current;
      cookieRef.current = null;
      return window.henshin.request(
        '/api/settings/eh',
        'PUT',
        cookieHeader ? { ...body, cookieHeader } : body,
      );
    },
    onSuccess: (updated, { origin: requestOrigin }) =>
      cacheSavedEhSettings(client, requestOrigin, updated),
    onSettled: async (_updated, error, { origin: requestOrigin, body }) => {
      await refreshEhSettingsAfterSave(client, requestOrigin);
      if (!error && body && typeof body === 'object' && 'preferOriginalTitle' in body) {
        await Promise.all([
          client.invalidateQueries({ queryKey: entriesQueryPrefix(requestOrigin) }),
          client.invalidateQueries({ queryKey: entryDetailsQueryPrefix(requestOrigin) }),
        ]);
      }
    },
  });
}
