import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { attachVersionPath, defaultVersionId } from '../../shared/versions.js';
import {
  entriesQueryPrefix,
  entryDetailQueryKey,
  entryDetailQueryOptions,
  entriesQueryOptions,
  attachTargetsQueryOptions,
  tagSuggestionsQueryOptions,
  tagsQueryKey,
} from './queries.js';
import type { LibraryFilters } from '../domain/library-state.js';
import type { EntryPersonalFields } from '../domain/library-state.js';
import type { LibraryEntry } from './queries.js';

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

export function useTagSuggestions(origin: string, query: string, enabled = true) {
  return useQuery({
    ...tagSuggestionsQueryOptions(origin, query),
    enabled: enabled && Boolean(origin && query.trim()),
  });
}

type SavePersonalEntryVariables = {
  origin: string;
  entryId: string;
  patch: Partial<EntryPersonalFields>;
};

export const savePersonalEntryMutationKey = ['entry', 'personal-save'] as const;

export function useSavePersonalEntry() {
  const client = useQueryClient();
  return useMutation<LibraryEntry, Error, SavePersonalEntryVariables>({
    mutationKey: savePersonalEntryMutationKey,
    mutationFn: ({ entryId, patch }) =>
      window.henshin.request<LibraryEntry>(
        `/api/entries/${encodeURIComponent(entryId)}`,
        'PATCH',
        patch,
      ),
    onSuccess: async (updated, { origin, entryId }) => {
      const detailKey = entryDetailQueryKey(origin, entryId);
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      client.setQueryData<LibraryEntry>(detailKey, (current) =>
        current ? { ...updated, versions: current.versions } : updated,
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
        client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
      ]);
    },
  });
}

type AttachEntryVariables = {
  origin: string;
  versionId: string;
  targetId: string;
};

export const attachEntryMutationKey = ['entry', 'attach'] as const;

export function useAttachEntry() {
  const client = useQueryClient();
  return useMutation<LibraryEntry, Error, AttachEntryVariables>({
    mutationKey: attachEntryMutationKey,
    mutationFn: ({ targetId, versionId }) =>
      window.henshin.request<LibraryEntry>(attachVersionPath(targetId), 'POST', { versionId }),
    onSuccess: async (updated, { origin }) => {
      const detailKey = entryDetailQueryKey(origin, updated.id);
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      client.setQueryData(detailKey, updated);
      await Promise.all([
        client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
        client.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
      ]);
    },
  });
}

type OpenableVersion = LibraryEntry & { versionId: string };
export type OpenBookRequest = {
  origin: string;
  bookId: string;
  version?: OpenableVersion;
  readerId?: string;
  isCurrent?: () => boolean;
};

export const openBookMutationKey = (origin: string) => ['server', origin, 'entry', 'open'] as const;

export function useOpenBookMutation(origin: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: openBookMutationKey(origin),
    mutationFn: (request: OpenBookRequest) => openBook(client, request),
  });
}

export async function openBook(
  client: QueryClient,
  { origin, bookId, version, readerId = '', isCurrent }: OpenBookRequest,
): Promise<{ warning?: string }> {
  const file =
    version ??
    resolveActiveVersion(await client.fetchQuery(entryDetailQueryOptions(origin, bookId)));
  if (isCurrent && !isCurrent()) {
    throw new Error('The selected book changed before it could be opened.');
  }
  if (file.status !== 'active') {
    throw new Error('The selected file version is not active.');
  }

  const result = await window.henshin.openEntry({
    id: bookId,
    rootId: file.rootId,
    relativePath: file.relativePath,
    versionId: file.versionId,
    readerId,
  });
  if (result.warning) {
    return { warning: result.warning };
  }

  await Promise.all([
    client.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
    client.invalidateQueries({ queryKey: entryDetailQueryOptions(origin, bookId).queryKey }),
  ]);
  return {};
}

function resolveActiveVersion(book: LibraryEntry): OpenableVersion {
  const versions = (book.versions?.length ? book.versions : [book]).map((item) => ({
    ...item,
    versionId: item.versionId || item.id,
  }));
  const activeVersion = versions.find(
    (item) => item.versionId === defaultVersionId(book.id, versions),
  );
  if (!activeVersion || activeVersion.status !== 'active') {
    throw new Error('No active file version is available to open.');
  }
  return activeVersion;
}
