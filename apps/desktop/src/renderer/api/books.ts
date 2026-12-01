import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { attachVersionPath } from '../../shared/versions.js';
import {
  entriesQueryOptions,
  entriesQueryPrefix,
  entryDetailQueryOptions,
  entryDetailQueryKey,
  attachTargetsQueryOptions,
  tagSuggestionsQueryOptions,
  tagsQueryKey,
} from './queries.js';
import type { LibraryFilters } from '../domain/library-state.js';
import type { LibraryEntry } from './queries.js';
import {
  bookDetailDirtyAtom,
  bookDetailPersonalDraftAtom,
  detailBusyScope,
  setDetailBusy,
} from '../detail/book-detail-state.js';
import type { EntryPersonalFields } from '../domain/library-state.js';
import { activateBookSelection, activateBookVersion } from '../detail/book-detail-actions.js';
import { errorAtom, noticeAtom } from '../shell/shell-state.js';

export {
  entriesQueryOptions,
  entriesQueryPrefix,
  entryDetailQueryOptions,
  entryDetailQueryKey,
} from './queries.js';

export function useEntries(
  origin: string,
  filters: LibraryFilters,
  enabled = Boolean(origin),
  keepPrevious = false,
) {
  return useQuery({
    ...entriesQueryOptions(origin, filters),
    enabled: enabled && Boolean(origin),
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  });
}

export function useEntryDetail(
  origin: string,
  entryId: string,
  enabled = Boolean(origin && entryId),
) {
  return useQuery({
    ...entryDetailQueryOptions(origin, entryId),
    enabled: enabled && Boolean(origin && entryId),
  });
}

export function useAttachTargets(
  origin: string,
  query: string,
  status: 'active' | 'missing',
  enabled = true,
) {
  return useQuery({
    ...attachTargetsQueryOptions(origin, query, status),
    enabled: enabled && Boolean(origin && query.trim()),
  });
}

export function useSavePersonalEntry() {
  const client = useQueryClient();
  const store = useStore();
  type Variables = {
    action: { origin: string; entryId: string; isCurrent: () => boolean };
    patch: Partial<EntryPersonalFields>;
  };
  return useMutation<LibraryEntry, Error, Variables>({
    onMutate: ({ action }) =>
      setDetailBusy(store, detailBusyScope(action.origin, action.entryId), 'save', true),
    mutationFn: ({ action, patch }: Variables) => {
      if (!action.isCurrent()) {
        throw new Error('The selected book changed before its details were saved.');
      }
      return window.henshin.request<LibraryEntry>(
        `/api/entries/${encodeURIComponent(action.entryId)}`,
        'PATCH',
        patch,
      );
    },
    onSuccess: async (updated, { action }) => {
      const detailKey = entryDetailQueryKey(action.origin, action.entryId);
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      if (action.isCurrent()) {
        client.setQueryData<LibraryEntry>(detailKey, (current) =>
          current ? { ...updated, versions: current.versions } : updated,
        );
      } else {
        await client.invalidateQueries({ queryKey: detailKey, exact: true });
      }
      if (action.isCurrent()) {
        const saved: EntryPersonalFields = {
          customTitle: updated.customTitle ?? '',
          note: updated.note ?? '',
          localTags: [...(updated.localTags ?? [])],
          hiddenTags: [...(updated.hiddenTags ?? [])],
        };
        store.set(bookDetailPersonalDraftAtom, {
          origin: action.origin,
          entryId: action.entryId,
          values: saved,
          dirtyFields: [],
        });
        const dirty = store.get(bookDetailDirtyAtom);
        if (dirty?.origin === action.origin && dirty.entryId === action.entryId) {
          store.set(bookDetailDirtyAtom, { ...dirty, dirty: false });
        }
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(action.origin) }),
        client.invalidateQueries({ queryKey: tagsQueryKey(action.origin) }),
      ]);
      if (!action.isCurrent()) {
        return;
      }
      store.set(errorAtom, '');
      store.set(noticeAtom, 'Personal details saved.');
    },
    onError: (cause, { action }) => {
      if (action.isCurrent()) {
        store.set(errorAtom, cause instanceof Error ? cause.message : String(cause));
      }
    },
    onSettled: (_data, _error, { action }) =>
      setDetailBusy(store, detailBusyScope(action.origin, action.entryId), 'save', false),
  });
}

export function useAttachEntry() {
  const client = useQueryClient();
  const store = useStore();
  type Variables = {
    origin: string;
    action: { entryId: string; versionId?: string; isCurrent: () => boolean };
    targetId: string;
    onAttached?: (sourceId: string, targetId: string) => void;
  };
  return useMutation<LibraryEntry, Error, Variables>({
    onMutate: ({ origin, action }) =>
      setDetailBusy(store, detailBusyScope(origin, action.entryId), 'attach', true),
    mutationFn: ({ action, targetId }: Variables) => {
      if (!action.isCurrent() || !action.versionId) {
        throw new Error('The selected file version changed before attachment started.');
      }
      return window.henshin.request<LibraryEntry>(attachVersionPath(targetId), 'POST', {
        versionId: action.versionId,
      });
    },
    onSuccess: async (updated, variables) => {
      const detailKey = entryDetailQueryKey(variables.origin, updated.id);
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      if (variables.action.isCurrent()) {
        client.setQueryData(detailKey, updated);
      } else {
        await client.invalidateQueries({ queryKey: detailKey, exact: true });
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(variables.origin) }),
        client.invalidateQueries({ queryKey: tagsQueryKey(variables.origin) }),
      ]);
      if (!variables.action.isCurrent() || !variables.action.versionId) {
        return;
      }
      activateBookSelection(store, variables.origin, updated.id);
      activateBookVersion(store, variables.origin, updated.id, variables.action.versionId);
      variables.onAttached?.(variables.action.entryId, updated.id);
      store.set(errorAtom, '');
      store.set(
        noticeAtom,
        'Version attached. Its file and gallery details are now on the existing book.',
      );
    },
    onError: (cause, variables) => {
      if (variables.action.isCurrent()) {
        store.set(errorAtom, cause instanceof Error ? cause.message : String(cause));
      }
    },
    onSettled: (_data, _error, variables) =>
      setDetailBusy(
        store,
        detailBusyScope(variables.origin, variables.action.entryId),
        'attach',
        false,
      ),
  });
}

export function useTagSuggestions(origin: string, query: string, enabled = true) {
  return useQuery({
    ...tagSuggestionsQueryOptions(origin, query),
    enabled: enabled && Boolean(origin && query.trim()),
  });
}
