import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { Card } from '../components/ui/card.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom, errorAtom, libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom, noticeAtom } from './appState.js';
import { bookDetailLookupQueryAtom, entryDraftAtom, lookupSessionAtom, selectedEntryIdAtom, selectedVersionIdAtom } from './book-detail-state.js';
import { activateBookSelection, activateBookVersion, captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { BookDetailPanelView } from './book-detail-panel.js';
import type { DetailAttachCandidate, DetailVersionView } from './book-detail-panel.js';
import { canAttachSingleVersionSource, effectiveTitle, entryDraft, entryPatch, entryPath, refreshEntryDraft, updateEntryDraft } from './libraryState.js';
import { attachVersionBody, attachVersionPath, defaultVersionId } from '../shared/versions.js';
import { attachTargetsQueryOptions, desktopConfigQueryOptions, entriesQueryOptions, entriesQueryPrefix, entryDetailQueryOptions, entryDetailQueryKey, tagsQueryKey } from './queryOptions.js';
import type { LibraryEntry } from './queryOptions.js';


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
  const [readerId, setReaderId] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [lookupQuery, setLookupQuery] = useAtom(bookDetailLookupQueryAtom);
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

  useEffect(() => {
    const nextScope = `${serverOrigin}\u0000${selectedEntryId}\u0000${resolvedVersionId}`;
    if (previousScope.current && previousScope.current !== nextScope) {
      setTagInput('');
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
    setLookupQuery('');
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
    personalDetailsDisabled={personalActionPending}
    saving={saving}
    opening={openMutation.isPending}
    readerId={readerId}
    readers={configQuery.data?.readers ?? []}
    detailError={detailQuery.isError ? errorMessage(detailQuery.error) : undefined}
    gallery={{ origin: serverOrigin, book: detail, version: selectedVersion, versions }}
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

