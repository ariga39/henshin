import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { Card } from '../components/ui/card.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom, errorAtom, libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom, noticeAtom } from './appState.js';
import { bookDetailLookupQueryAtom, entryDraftAtom, lookupSessionAtom, selectedEntryIdAtom, selectedVersionIdAtom } from './book-detail-state.js';
import { activateBookSelection, activateBookVersion, captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { BookDetailPanelView } from './book-detail-panel.js';
import type { DetailAttachCandidate, DetailGalleryCandidate, DetailVersionView } from './book-detail-panel.js';
import { canAttachSingleVersionSource, clampLibraryOffset, effectiveTitle, ehLookupBody, ehLookupMessage, entryDraft, entryPatch, entryPath, refreshEntryDraft, shouldRemoveVersionFromAutoFilter, updateEntryDraft } from './libraryState.js';
import { attachVersionBody, attachVersionPath, defaultVersionId, versionPath } from '../shared/versions.js';
import { attachTargetsQueryOptions, desktopConfigQueryOptions, ehSettingsQueryOptions, entriesQueryOptions, entriesQueryPrefix, entryDetailQueryOptions, entryDetailQueryKey, tagsQueryKey } from './queryOptions.js';
import type { LibraryEntry } from './queryOptions.js';
import { currentLibraryFilters } from './libraryState.js';

type LookupResult = {
  entry?: LibraryEntry;
  candidates: Array<DetailGalleryCandidate>;
  autoBound?: boolean;
};
type Binding = { url: string } | { gid: string; token: string; domain: string };

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const call = <T,>(path: string, method = 'GET', body?: unknown) => window.henshin.request<T>(path, method, body);

function detailVersions(entry: LibraryEntry): Array<LibraryEntry & { versionId: string }> {
  const versions = entry.versions?.length ? entry.versions : [entry];
  return versions.map((version) => ({ ...version, versionId: version.versionId || version.id }));
}

function versionView(version: LibraryEntry & { versionId: string }): DetailVersionView {
  return {
    ...version,
    ehTags: version.ehTags ?? [],
  };
}

function toAttachCandidate(entry: LibraryEntry): DetailAttachCandidate {
  return { id: entry.id, title: entry.effectiveTitle || effectiveTitle(entry), status: entry.status, relativePath: entry.relativePath };
}

export { bookDetailLookupQueryAtom, entryDraftAtom, lookupSessionAtom, selectedEntryIdAtom, selectedVersionIdAtom } from './book-detail-state.js';

export function BookDetailPanel({ serverOrigin }: { serverOrigin: string }) {
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  if (!selectedEntryId) { return null; }
  return <SelectedBookDetailPanel serverOrigin={serverOrigin} selectedEntryId={selectedEntryId} />;
}

function SelectedBookDetailPanel({ serverOrigin, selectedEntryId }: { serverOrigin: string; selectedEntryId: string }) {
  const queryClient = useQueryClient();
  const store = useStore();
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const [selectedVersionId, setSelectedVersionId] = useAtom(selectedVersionIdAtom);
  const [draft, setDraft] = useAtom(entryDraftAtom);
  const setBatchSelectedIds = useSetAtom(batchSelectedIdsAtom);
  const [notice, setNotice] = useAtom(noticeAtom);
  const [, setError] = useAtom(errorAtom);
  const setOffset = useSetAtom(libraryOffsetAtom);
  const saveMutationKey = ['book-detail-save', serverOrigin, selectedEntryId] as const;
  const attachMutationKey = ['book-detail-attach', serverOrigin, selectedEntryId] as const;
  const saving = useIsMutating({ mutationKey: saveMutationKey, exact: true }) > 0;
  const attaching = useIsMutating({ mutationKey: attachMutationKey, exact: true }) > 0;
  const personalActionPending = saving || attaching;
  const detailQuery = useQuery({ ...entryDetailQueryOptions(serverOrigin, selectedEntryId ?? ''), enabled: Boolean(serverOrigin && selectedEntryId) });
  const configQuery = useQuery(desktopConfigQueryOptions());
  const ehSettingsQuery = useQuery(ehSettingsQueryOptions(serverOrigin));
  const defaultSite = ehSettingsQuery.data?.site ?? 'e-hentai.org';
  const [readerId, setReaderId] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [lookupQuery, setLookupQuery] = useAtom(bookDetailLookupQueryAtom);
  const [lookupSite, setLookupSite] = useState<'' | 'e-hentai.org' | 'exhentai.org'>('');
  const [bindUrl, setBindUrl] = useState('');
  const [lookupSession, setLookupSession] = useAtom(lookupSessionAtom);
  const [attachQuery, setAttachQuery] = useState('');
  const [submittedAttachQuery, setSubmittedAttachQuery] = useState('');
  const previousScope = useRef('');

  const detail = detailQuery.data;
  const versions = detail ? detailVersions(detail) : [];
  const resolvedVersionId = detail
    ? versions.some((version) => version.versionId === selectedVersionId)
      ? selectedVersionId
      : defaultVersionId(detail.id, versions)
    : '';
  const selectedVersion = versions.find((version) => version.versionId === resolvedVersionId);
  const lookupMatchesSelection = lookupSession.scope?.origin === serverOrigin
    && lookupSession.scope.entryId === selectedEntryId && lookupSession.scope.versionId === resolvedVersionId;
  const candidates = lookupMatchesSelection ? lookupSession.candidates : [];
  const lookupMessage = lookupMatchesSelection ? lookupSession.message : '';

  useEffect(() => {
    const nextScope = `${serverOrigin}\u0000${selectedEntryId}\u0000${resolvedVersionId}`;
    if (previousScope.current && previousScope.current !== nextScope) {
      setTagInput('');
      setLookupSite('');
      setBindUrl('');
      setLookupSession({ scope: null, pending: false, candidates: [], message: '' });
      setAttachQuery('');
      setSubmittedAttachQuery('');
    }
    previousScope.current = nextScope;
  }, [resolvedVersionId, selectedEntryId, serverOrigin, setLookupSession]);

  useEffect(() => {
    if (!detail || !selectedEntryId || detail.id !== selectedEntryId) { return; }
    setDraft((current) => current?.entryId === detail.id
      ? refreshEntryDraft(current, detail)
      : entryDraft(detail));
  }, [detail, selectedEntryId, setDraft]);

  useEffect(() => {
    if (!detail || !selectedVersion || !selectedEntryId) { return; }
    if (selectedVersionId !== selectedVersion.versionId) {
      activateBookVersion(serverOrigin, selectedEntryId, selectedVersion.versionId);
      setSelectedVersionId(selectedVersion.versionId);
    }
  }, [detail, selectedEntryId, selectedVersion, selectedVersionId, serverOrigin, setSelectedVersionId]);

  const attachEnabled = Boolean(detail && selectedVersion && versions.length === 1 && submittedAttachQuery);
  const activeAttachQuery = useQuery({
    ...attachTargetsQueryOptions(serverOrigin, submittedAttachQuery, 'active'),
    enabled: attachEnabled,
  });
  const missingAttachQuery = useQuery({
    ...attachTargetsQueryOptions(serverOrigin, submittedAttachQuery, 'missing'),
    enabled: attachEnabled,
  });
  const attachBusy = activeAttachQuery.isFetching || missingAttachQuery.isFetching;
  const attachCandidates = [...(activeAttachQuery.data ?? []), ...(missingAttachQuery.data ?? [])]
    .flatMap((entry, index, all) => entry.id !== selectedEntryId && all.findIndex((candidate) => candidate.id === entry.id) === index
      ? [toAttachCandidate(entry)]
      : []);
  const attachError = activeAttachQuery.error ?? missingAttachQuery.error;

  const refetchSelectedDetail = async (scope: ReturnType<typeof captureBookDetailAction>) => {
    const detailKey = entryDetailQueryKey(scope.origin, scope.entryId);
    await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
    if (!isCurrentBookDetailAction(scope)) { return false; }
    await queryClient.fetchQuery(entryDetailQueryOptions(scope.origin, scope.entryId)).catch(() => undefined);
    return isCurrentBookDetailAction(scope);
  };
  const invalidateLibrary = (origin: string) => queryClient.invalidateQueries({ queryKey: entriesQueryPrefix(origin) });
  const invalidateTags = (origin: string) => queryClient.invalidateQueries({ queryKey: tagsQueryKey(origin) });
  const invalidateDetail = (origin: string, entryId: string) =>
    queryClient.invalidateQueries({ queryKey: entryDetailQueryKey(origin, entryId), exact: true });

  const saveMutation = useMutation({
    mutationKey: saveMutationKey,
    mutationFn: ({ scope, patch }: { scope: ReturnType<typeof captureBookDetailAction>; patch: ReturnType<typeof entryPatch> }) => {
      if (!isCurrentBookDetailAction(scope)) { throw new Error('The selected book changed before its details were saved.'); }
      return call<LibraryEntry>(entryPath(scope.entryId), 'PATCH', patch);
    },
    onSuccess: async (updated, variables) => {
      const detailKey = entryDetailQueryKey(variables.scope.origin, variables.scope.entryId);
      await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
      if (!isCurrentBookDetailAction(variables.scope)) {
        await Promise.all([
          invalidateLibrary(variables.scope.origin),
          invalidateTags(variables.scope.origin),
          invalidateDetail(variables.scope.origin, variables.scope.entryId),
        ]);
        return;
      }
      queryClient.setQueryData(detailKey, (current: LibraryEntry | undefined) =>
        current ? { ...updated, versions: current.versions } : updated,
      );
      setDraft(entryDraft(updated));
      setNotice('Personal details saved.');
      void invalidateLibrary(variables.scope.origin);
      void invalidateTags(variables.scope.origin);
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(variables.scope)) { setError(errorMessage(cause)); }
    },
  });

  const openMutation = useMutation({
    mutationFn: ({ scope, version, reader }: { scope: ReturnType<typeof captureBookDetailAction>; version: LibraryEntry; reader: string }) => {
      if (!isCurrentBookDetailAction(scope)) { throw new Error('The selected book changed before it could be opened.'); }
      return window.henshin.openEntry({
        id: scope.entryId,
        rootId: version.rootId,
        relativePath: version.relativePath,
        versionId: version.versionId || version.id,
        readerId: reader,
      });
    },
    onSuccess: async (result, variables) => {
      if (result.warning) {
        if (isCurrentBookDetailAction(variables.scope)) { setNotice(result.warning); }
        return;
      }
      await queryClient.cancelQueries({
        queryKey: entryDetailQueryKey(variables.scope.origin, variables.scope.entryId),
        exact: true,
      });
      await Promise.all([
        invalidateLibrary(variables.scope.origin),
        invalidateDetail(variables.scope.origin, variables.scope.entryId),
      ]);
      if (isCurrentBookDetailAction(variables.scope)) { setNotice('Reader launched. Open count updated.'); }
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(variables.scope)) { setError(errorMessage(cause)); }
    },
  });

  const lookupMutation = useMutation({
    mutationFn: async (variables: {
      scope: ReturnType<typeof captureBookDetailAction>;
      mode: 'auto' | 'title' | 'cover';
      query: string;
      site: '' | 'e-hentai.org' | 'exhentai.org';
      hasBinding: boolean;
    }) => {
      if (!isCurrentBookDetailAction(variables.scope) || !selectedVersion) { throw new Error('The selected file version changed before lookup started.'); }
      const includeExpunged = variables.mode === 'title'
        ? (await queryClient.fetchQuery(ehSettingsQueryOptions(variables.scope.origin))).includeExpunged
        : undefined;
      const versionId = variables.scope.versionId;
      if (!isCurrentBookDetailAction(variables.scope) || !versionId) { throw new Error('The selected file version changed before lookup started.'); }
      return call<LookupResult>(`${versionPath(versionId)}/eh-lookup`, 'POST', ehLookupBody(
        variables.mode, variables.query, variables.mode === 'auto' ? '' : variables.site, variables.hasBinding, includeExpunged,
      ));
    },
    onSuccess: async (result, variables) => {
      if (!isCurrentBookDetailAction(variables.scope)) { return; }
      if (result.entry && !await refetchSelectedDetail(variables.scope)) { return; }
      if (!isCurrentBookDetailAction(variables.scope)) { return; }
      setLookupSession({ scope: { origin: variables.scope.origin, entryId: variables.scope.entryId, versionId: variables.scope.versionId ?? '' }, pending: false, candidates: result.candidates, message: ehLookupMessage(result.autoBound, result.candidates.length) });
      if (result.entry) { await Promise.all([invalidateLibrary(variables.scope.origin), invalidateTags(variables.scope.origin)]); }
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(variables.scope)) { setLookupSession({ scope: { origin: variables.scope.origin, entryId: variables.scope.entryId, versionId: variables.scope.versionId ?? '' }, pending: false, candidates: [], message: errorMessage(cause) }); }
    },
  });

  const bindMutation = useMutation({
    mutationFn: ({ scope, binding }: { scope: ReturnType<typeof captureBookDetailAction>; binding: Binding }) => {
      const versionId = scope.versionId;
      if (!isCurrentBookDetailAction(scope) || !versionId) { throw new Error('The selected file version changed before it could be bound.'); }
      return call<LibraryEntry>(`${versionPath(versionId)}/eh-bind`, 'POST', binding);
    },
    onSuccess: async (updated, variables) => {
      const versionId = variables.scope.versionId;
      if (!isCurrentBookDetailAction(variables.scope) || !detail || !versionId) { return; }
      if (!await refetchSelectedDetail(variables.scope)) { return; }
      const activeFilters = currentLibraryFilters({
        query: store.get(libraryQueryAtom),
        includeTags: store.get(libraryIncludeTagsAtom),
        excludeTags: store.get(libraryExcludeTagsAtom),
        rootId: store.get(libraryRootIdAtom),
        status: store.get(libraryStatusAtom),
        sort: store.get(librarySortAtom),
        offset: store.get(libraryOffsetAtom),
        ehBindSource: store.get(libraryEhBindSourceAtom),
      });
      const page = queryClient.getQueryData<{ entries: Array<LibraryEntry>; total: number }>(entriesQueryOptions(variables.scope.origin, activeFilters).queryKey);
      const removedFromAutoFilter = shouldRemoveVersionFromAutoFilter(
        activeFilters.ehBindSource ?? '',
        (page?.entries ?? []).map((entry) => entry.id),
        variables.scope.entryId,
        versions,
        versionId,
        updated.ehBindSource,
      );
      setBindUrl('');
      setLookupSession({ scope: null, pending: false, candidates: [], message: updated.ehError || (removedFromAutoFilter
        ? 'Manual match saved; this entry no longer matches the auto-matched filter.'
        : 'Gallery binding saved.') });
      if (removedFromAutoFilter) {
        setBatchSelectedIds((ids) => ids.filter((id) => id !== variables.scope.entryId));
        const activeOffset = store.get(libraryOffsetAtom);
        setOffset(clampLibraryOffset(activeOffset, Math.max(0, (page?.total ?? 0) - 1), 100));
      }
      await Promise.all([invalidateLibrary(variables.scope.origin), invalidateTags(variables.scope.origin)]);
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(variables.scope)) { setLookupSession((current) => ({ ...current, pending: false, message: errorMessage(cause) })); }
    },
  });

  const refreshMutation = useMutation({
    mutationFn: (scope: ReturnType<typeof captureBookDetailAction>) => {
      const versionId = scope.versionId;
      if (!isCurrentBookDetailAction(scope) || !versionId) { throw new Error('The selected file version changed before metadata refresh started.'); }
      return call<LibraryEntry>(`${versionPath(versionId)}/eh-refresh`, 'POST', {});
    },
    onSuccess: async (updated, scope) => {
      const versionId = scope.versionId;
      if (!isCurrentBookDetailAction(scope) || !versionId) { return; }
      if (!await refetchSelectedDetail(scope)) { return; }
      setLookupSession((current) => ({ ...current, message: updated.ehError || 'Metadata refreshed.' }));
      await Promise.all([invalidateLibrary(scope.origin), invalidateTags(scope.origin)]);
    },
    onError: (cause, scope) => { if (isCurrentBookDetailAction(scope)) { setLookupSession((current) => ({ ...current, pending: false, message: errorMessage(cause) })); } },
  });

  const attachMutation = useMutation({
    mutationKey: attachMutationKey,
    mutationFn: ({ scope, targetId }: { scope: ReturnType<typeof captureBookDetailAction>; targetId: string }) => {
      const versionId = scope.versionId;
      if (!isCurrentBookDetailAction(scope) || !versionId) { throw new Error('The selected file version changed before attachment started.'); }
      return call<LibraryEntry>(attachVersionPath(targetId), 'POST', attachVersionBody(versionId));
    },
    onSuccess: async (updated, variables) => {
      const detailKey = entryDetailQueryKey(variables.scope.origin, updated.id);
      const versionId = variables.scope.versionId;
      if (versionId && isCurrentBookDetailAction(variables.scope)) {
        await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
        if (isCurrentBookDetailAction(variables.scope)) {
          queryClient.setQueryData(detailKey, updated);
        } else {
          await invalidateDetail(variables.scope.origin, updated.id);
        }
      } else {
        await invalidateDetail(variables.scope.origin, updated.id);
      }
      await Promise.all([
        invalidateLibrary(variables.scope.origin),
        invalidateTags(variables.scope.origin),
      ]);
      if (!versionId || !isCurrentBookDetailAction(variables.scope)) { return; }
      activateBookSelection(variables.scope.origin, updated.id);
      activateBookVersion(variables.scope.origin, updated.id, versionId);
      setSelectedEntryIdAtom(updated.id);
      setSelectedVersionId(versionId);
      setLookupQuery('');
      setDraft(entryDraft(updated));
      setNotice('Version attached. Its file and gallery details are now on the existing book.');
    },
    onError: (cause, variables) => { if (isCurrentBookDetailAction(variables.scope)) { setError(errorMessage(cause)); } },
  });

  const setSelectedEntryIdAtom = useSetAtom(selectedEntryIdAtom);
  const lookupBusy = Boolean(batchProgress?.running) || (lookupMatchesSelection && lookupSession.pending) || lookupMutation.isPending || bindMutation.isPending || refreshMutation.isPending;
  if (!selectedEntryId) { return null; }
  if (detailQuery.isPending && !detail) { return <Card className="my-3 p-5" role="status">Loading book details…</Card>; }
  if (!detail || !selectedVersion) {
    return <Card className="my-3 p-5 text-destructive" role="alert">Could not load book details: {errorMessage(detailQuery.error ?? 'No detail data returned.')}</Card>;
  }
  if (!draft || draft.entryId !== detail.id) { return null; }

  const scopeForVersion = () => captureBookDetailAction(serverOrigin, detail.id, selectedVersion.versionId);
  const addTag = (tag: string) => {
    if (!draft.localTags.includes(tag)) { setDraft(updateEntryDraft(draft, { localTags: [...draft.localTags, tag] })); }
  };
  const selectVersion = (versionId: string) => {
    activateBookVersion(serverOrigin, detail.id, versionId);
    setSelectedVersionId(versionId);
    setLookupSession({ scope: null, pending: false, candidates: [], message: '' });
    setBindUrl('');
    setLookupQuery('');
    setLookupSite('');
  };
  const close = () => {
    if (!confirmDraftDiscard()) { return; }
    activateBookSelection(serverOrigin, null);
    setSelectedEntryIdAtom(null);
    setSelectedVersionId('');
    setLookupQuery('');
    setDraft(null);
  };
  const save = () => {
    const patch = entryPatch(draft);
    if (!Object.keys(patch).length) { return; }
    saveMutation.mutate({ scope: captureBookDetailAction(serverOrigin, detail.id), patch });
  };
  const attach = (targetId: string) => {
    if (!confirmDraftDiscard()) { return; }
    attachMutation.mutate({ scope: scopeForVersion(), targetId });
  };

  return <BookDetailPanelView
    book={{
      ...detail,
      effectiveTitle: detail.effectiveTitle || effectiveTitle(detail),
      versions: versions.map((version) => versionView(version)),
      localTags: draft.localTags,
      hiddenTags: draft.hiddenTags,
    }}
    versions={versions.map(versionView)}
    versionId={selectedVersion.versionId}
    draft={draft}
    tagInput={tagInput}
    defaultSite={defaultSite}
    personalDetailsDisabled={personalActionPending}
    saving={saving}
    opening={openMutation.isPending}
    readerId={readerId}
    readers={configQuery.data?.readers ?? []}
    candidates={candidates}
    lookupBusy={lookupBusy}
    detailError={detailQuery.isError ? errorMessage(detailQuery.error) : undefined}
    lookupMessage={lookupMessage}
    lookupQuery={lookupQuery}
    lookupSite={lookupSite}
    bindUrl={bindUrl}
    attachQuery={attachQuery}
    attachBusy={attachBusy || attachMutation.isPending}
    attachSearched={Boolean(submittedAttachQuery)}
    attachCandidates={attachCandidates}
    attachError={attachError ? errorMessage(attachError) : undefined}
    attachAllowed={canAttachSingleVersionSource(detail)}
    notice={notice}
    onVersionChange={selectVersion}
    onReaderChange={setReaderId}
    onOpen={() => openMutation.mutate({ scope: scopeForVersion(), version: selectedVersion, reader: readerId })}
    onClose={close}
    onDraftChange={(changes) => setDraft(updateEntryDraft(draft, changes))}
    onTagInputChange={setTagInput}
    onAddTag={addTag}
    onSaveDraft={save}
    onDiscardDraft={() => setDraft(entryDraft(detail))}
    onLookupQueryChange={setLookupQuery}
    onLookupSiteChange={setLookupSite}
    onLookup={(mode) => {
      setLookupSession({ scope: { origin: serverOrigin, entryId: detail.id, versionId: selectedVersion.versionId }, pending: true, candidates: [], message: '' });
      lookupMutation.mutate({ scope: scopeForVersion(), mode, query: lookupQuery, site: lookupSite, hasBinding: Boolean(selectedVersion.ehGid && selectedVersion.ehToken) });
      setLookupSite('');
    }}
    onConfirmMatch={() => {
      if (selectedVersion.ehGid && selectedVersion.ehToken) {
        bindMutation.mutate({ scope: scopeForVersion(), binding: { gid: selectedVersion.ehGid, token: selectedVersion.ehToken, domain: selectedVersion.ehDomain || 'e-hentai.org' } });
      }
    }}
    onRefreshMetadata={() => refreshMutation.mutate(scopeForVersion())}
    onChooseGallery={(candidate) => bindMutation.mutate({ scope: scopeForVersion(), binding: { gid: candidate.gid, token: candidate.token, domain: candidate.domain } })}
    onBindUrlChange={setBindUrl}
    onBindUrl={() => bindMutation.mutate({ scope: scopeForVersion(), binding: { url: bindUrl.trim() } })}
    onAttachQueryChange={(value) => { setAttachQuery(value); setSubmittedAttachQuery(''); }}
    onFindAttachCandidates={() => {
      const nextQuery = attachQuery.trim();
      if (!nextQuery) { return; }
      if (nextQuery === submittedAttachQuery) {
        void Promise.all([activeAttachQuery.refetch(), missingAttachQuery.refetch()]);
      } else { setSubmittedAttachQuery(nextQuery); }
    }}
    onAttach={attach}
  />;
}

