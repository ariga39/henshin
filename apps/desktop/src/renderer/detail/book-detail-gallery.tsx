import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { clampLibraryOffset, ehLookupBody, ehLookupMessage, libraryPageSize, reconcileUnbindPage, shouldRemoveVersionFromAutoFilter } from '../domain/library-state.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from '../library/library-batch-state.js';
import { libraryCurrentFiltersAtom, libraryOffsetAtom } from '../library/library-browse-state.js';
import { bookDetailGalleryMutationKeyAtom, bookDetailLookupQueryAtom, lookupSessionAtom, recordLookupFeedback } from './book-detail-state.js';
import type { LookupCandidate } from './book-detail-state.js';
import { captureBookDetailAction, continueBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { ehSettingsQueryOptions, entriesQueryOptions, entriesQueryPrefix, entryDetailQueryOptions, entryDetailQueryKey, tagsQueryKey } from '../domain/query-options.js';
import type { LibraryEntry } from '../domain/query-options.js';
import { versionPath } from '../../shared/versions.js';

type LookupResult = { entry?: LibraryEntry; candidates: Array<LookupCandidate>; autoBound?: boolean };
type Binding = { url: string } | { gid: string; token: string; domain: string };
type Version = LibraryEntry & { versionId: string };
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const call = <T,>(path: string, method = 'GET', body?: unknown) => window.henshin.request<T>(path, method, body);
const sessionScope = (action: ReturnType<typeof captureBookDetailAction>) => ({
  origin: action.origin,
  entryId: action.entryId,
  versionId: action.versionId ?? '',
});

export function BookDetailGallery({ origin, book, version, versions }: {
  origin: string;
  book: LibraryEntry;
  version: Version;
  versions: Array<Version>;
}) {
  const client = useQueryClient();
  const store = useStore();
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const setBatchIds = useSetAtom(batchSelectedIdsAtom);
  const setOffset = useSetAtom(libraryOffsetAtom);
  const [lookupQuery, setLookupQuery] = useAtom(bookDetailLookupQueryAtom);
  const [session, setSession] = useAtom(lookupSessionAtom);
  const [site, setSite] = useState<'' | 'e-hentai.org' | 'exhentai.org'>('');
  const [bindUrl, setBindUrl] = useState('');
  const scope = { origin, entryId: book.id, versionId: version.versionId };
  const galleryMutationKey = useAtomValue(bookDetailGalleryMutationKeyAtom);
  const pendingGalleryMutations = useIsMutating({ mutationKey: galleryMutationKey });
  const resultIsCurrent = session.scope?.origin === origin && session.scope.entryId === book.id && session.scope.versionId === version.versionId;
  const candidates = resultIsCurrent ? session.candidates : [];
  const message = resultIsCurrent ? session.message : '';
  const settings = useQuery(ehSettingsQueryOptions(origin));

  const refreshDetail = async (action: ReturnType<typeof captureBookDetailAction>) => {
    const key = entryDetailQueryKey(action.origin, action.entryId);
    await client.cancelQueries({ queryKey: key, exact: true });
    if (!isCurrentBookDetailAction(store, action)) { return false; }
    await client.fetchQuery(entryDetailQueryOptions(action.origin, action.entryId)).catch(() => undefined);
    return isCurrentBookDetailAction(store, action);
  };
  const invalidateGalleryFacts = async (action: ReturnType<typeof captureBookDetailAction>) => Promise.all([
    client.invalidateQueries({ queryKey: entriesQueryPrefix(action.origin) }),
    client.invalidateQueries({ queryKey: tagsQueryKey(action.origin) }),
  ]);
  const reconcileAutoFilterPage = async (
    action: ReturnType<typeof captureBookDetailAction>,
    nextBindSource: 'auto' | 'manual' | null | undefined,
  ) => {
    const filters = store.get(libraryCurrentFiltersAtom);
    const query = entriesQueryOptions(action.origin, filters);
    const page = client.getQueryData<{ entries: Array<LibraryEntry>; total: number }>(query.queryKey);
    const removedFromAutoFilter = shouldRemoveVersionFromAutoFilter(
      filters.ehBindSource ?? '', (page?.entries ?? []).map((entry) => entry.id), action.entryId,
      versions, action.versionId ?? '', nextBindSource,
    );
    return continueBookDetailAction(store, action, invalidateGalleryFacts(action), () => {
      if (store.get(libraryCurrentFiltersAtom) !== filters || !removedFromAutoFilter) { return false; }
      setBatchIds((ids) => ids.filter((id) => id !== action.entryId));
      const refreshedPage = client.getQueryData<{ entries: Array<LibraryEntry>; total: number }>(query.queryKey);
      if (refreshedPage) {
        setOffset(clampLibraryOffset(store.get(libraryOffsetAtom), refreshedPage.total, libraryPageSize));
      }
      return true;
    });
  };
  const reconcileUnboundPage = async (action: ReturnType<typeof captureBookDetailAction>) => {
    const filters = store.get(libraryCurrentFiltersAtom);
    const query = entriesQueryOptions(action.origin, filters);
    return continueBookDetailAction(store, action, invalidateGalleryFacts(action), () => {
      if (store.get(libraryCurrentFiltersAtom) !== filters) { return false; }
      const refreshedPage = client.getQueryData<{ entries: Array<LibraryEntry>; total: number }>(query.queryKey);
      const reconciliation = reconcileUnbindPage(
        filters.ehBindSource ?? '', store.get(libraryOffsetAtom), refreshedPage?.total ?? 0,
        versions, action.versionId ?? '',
      );
      if (reconciliation.removedFromAutoFilter) {
        setBatchIds((ids) => ids.filter((id) => id !== action.entryId));
      }
      if (refreshedPage) { setOffset(reconciliation.offset); }
      return reconciliation.removedFromAutoFilter;
    });
  };
  const recordMessage = (action: ReturnType<typeof captureBookDetailAction>, message: string) => {
    setSession((current) => recordLookupFeedback(current, sessionScope(action), message));
  };
  const lookup = useMutation({
    mutationKey: [...galleryMutationKey, 'lookup'],
    mutationFn: async ({ action, mode, query, requestedSite, hasBinding }: {
      action: ReturnType<typeof captureBookDetailAction>; mode: 'auto' | 'title' | 'cover'; query: string;
      requestedSite: '' | 'e-hentai.org' | 'exhentai.org'; hasBinding: boolean;
    }) => {
      if (!isCurrentBookDetailAction(store, action)) { throw new Error('The selected file version changed before lookup started.'); }
      const includeExpunged = mode === 'title' ? (await client.fetchQuery(ehSettingsQueryOptions(action.origin))).includeExpunged : undefined;
      const versionId = action.versionId;
      if (!isCurrentBookDetailAction(store, action) || !versionId) { throw new Error('The selected file version changed before lookup started.'); }
      return call<LookupResult>(`${versionPath(versionId)}/eh-lookup`, 'POST', ehLookupBody(
        mode, query, mode === 'auto' ? '' : requestedSite, hasBinding, includeExpunged,
      ));
    },
    onSuccess: async (result, variables) => {
      if (!isCurrentBookDetailAction(store, variables.action)) { return; }
      if (result.entry && !await refreshDetail(variables.action)) { return; }
      if (!isCurrentBookDetailAction(store, variables.action)) { return; }
      setSession({
        scope: sessionScope(variables.action),
        pending: false,
        candidates: result.candidates,
        message: ehLookupMessage(result.autoBound, result.candidates.length),
      });
      if (result.entry) { await invalidateGalleryFacts(variables.action); }
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(store, variables.action)) {
        setSession({
          scope: sessionScope(variables.action),
          pending: false,
          candidates: [],
          message: errorMessage(cause),
        });
      }
    },
  });
  const bind = useMutation({
    mutationKey: [...galleryMutationKey, 'bind'],
    mutationFn: ({ action, binding }: { action: ReturnType<typeof captureBookDetailAction>; binding: Binding }) => {
      if (!isCurrentBookDetailAction(store, action) || !action.versionId) { throw new Error('The selected file version changed before it could be bound.'); }
      return call<LibraryEntry>(`${versionPath(action.versionId)}/eh-bind`, 'POST', binding);
    },
    onSuccess: async (updated, variables) => {
      if (!isCurrentBookDetailAction(store, variables.action) || !await refreshDetail(variables.action)) { return; }
      setBindUrl('');
      const removedFromAutoFilter = await reconcileAutoFilterPage(variables.action, updated.ehBindSource);
      if (!isCurrentBookDetailAction(store, variables.action)) { return; }
      setSession({
        scope: sessionScope(variables.action),
        pending: false,
        candidates: [],
        message: updated.ehError || (removedFromAutoFilter
          ? 'Manual match saved; this entry no longer matches the auto-matched filter.'
          : 'Gallery binding saved.'),
      });
    },
    onError: (cause, variables) => {
      if (isCurrentBookDetailAction(store, variables.action)) { recordMessage(variables.action, errorMessage(cause)); }
    },
  });
  const unbind = useMutation({
    mutationKey: [...galleryMutationKey, 'unbind'],
    mutationFn: (action: ReturnType<typeof captureBookDetailAction>) => {
      if (!isCurrentBookDetailAction(store, action) || !action.versionId) { throw new Error('The selected file version changed before it could be unbound.'); }
      return call<void>(`${versionPath(action.versionId)}/eh-bind`, 'DELETE');
    },
    onSuccess: async (_result, action) => {
      if (!isCurrentBookDetailAction(store, action) || !await refreshDetail(action)) { return; }
      const removedFromAutoFilter = await reconcileUnboundPage(action);
      if (!isCurrentBookDetailAction(store, action)) { return; }
      setSession({
        scope: sessionScope(action), pending: false, candidates: [],
        message: removedFromAutoFilter
          ? 'Gallery unbound; this entry no longer matches the auto-matched filter.'
          : 'Gallery unbound.',
      });
    },
    onError: (cause, action) => { if (isCurrentBookDetailAction(store, action)) { recordMessage(action, errorMessage(cause)); } },
  });
  const refresh = useMutation({
    mutationKey: [...galleryMutationKey, 'refresh'],
    mutationFn: (action: ReturnType<typeof captureBookDetailAction>) => {
      if (!isCurrentBookDetailAction(store, action) || !action.versionId) { throw new Error('The selected file version changed before metadata refresh started.'); }
      return call<LibraryEntry>(`${versionPath(action.versionId)}/eh-refresh`, 'POST', {});
    },
    onSuccess: async (updated, action) => {
      if (!isCurrentBookDetailAction(store, action) || !await refreshDetail(action)) { return; }
      recordMessage(action, updated.ehError || 'Metadata refreshed.');
      await invalidateGalleryFacts(action);
    },
    onError: (cause, action) => { if (isCurrentBookDetailAction(store, action)) { recordMessage(action, errorMessage(cause)); } },
  });
  const busy = Boolean(batchProgress?.running) || (resultIsCurrent && session.pending) || pendingGalleryMutations > 0;
  const search = (mode: 'auto' | 'title' | 'cover') => {
    setSession({ scope, pending: true, candidates: [], message: '' });
    lookup.mutate({
      action: captureBookDetailAction(store, origin, book.id, version.versionId),
      mode,
      query: lookupQuery,
      requestedSite: site,
      hasBinding: Boolean(version.ehGid && version.ehToken),
    });
    setSite('');
  };
  const bindAction = (value: Binding) => bind.mutate({ action: captureBookDetailAction(store, origin, book.id, version.versionId), binding: value });
  const confirmCurrentMatch = () => {
    const gid = version.ehGid;
    const token = version.ehToken;
    if (!gid || !token) { return; }
    bindAction({ gid, token, domain: version.ehDomain || 'e-hentai.org' });
  };
  const galleryTitle = version.ehDisplayTitle || version.ehTitle || version.ehTitleJpn || version.title;

  return (
    <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="gallery-heading">
      <h3 id="gallery-heading" className="m-0 text-base font-semibold">E-Hentai gallery</h3>
      {version.ehGid && version.ehToken ? <>
        <a href={`https://${version.ehDomain || 'e-hentai.org'}/g/${version.ehGid}/${version.ehToken}/`}
          target="_blank" rel="noreferrer">
          https://{version.ehDomain || 'e-hentai.org'}/g/{version.ehGid}/{version.ehToken}/
        </a>
        <div className="flex flex-wrap items-center gap-2">
          {version.ehBindSource === 'auto' ? <Badge>
            Auto-matched
          </Badge> : <span className="text-xs text-muted-foreground">
            {version.ehBindSource === 'manual' ? 'Manual match' : 'Source not recorded'}
          </span>}
          <span className="text-xs text-muted-foreground">
            {galleryTitle} · Refreshed {version.ehRefreshedAt ? new Date(version.ehRefreshedAt * 1000).toLocaleString() : 'Never'}
          </span>
        </div>
        {version.ehBindSource === 'auto' && <Button type="button" variant="outline" disabled={busy}
          onClick={confirmCurrentMatch}>Confirm this match</Button>}
        <Button type="button" variant="outline" disabled={busy}
          onClick={() => refresh.mutate(captureBookDetailAction(store, origin, book.id, version.versionId))}>
          Refresh metadata
        </Button>
        <Button type="button" variant="outline" disabled={busy}
          onClick={() => {
            if (window.confirm('Unbind the gallery from this file version and remove its imported tags?')) {
              unbind.mutate(captureBookDetailAction(store, origin, book.id, version.versionId));
            }
          }}>
          Unbind gallery
        </Button>
      </> : <p className="m-0 text-sm text-muted-foreground">No gallery bound.</p>}

      <div className="grid gap-1.5">
        <Label htmlFor="detail-lookup-query">Optional search query</Label>
        <Input id="detail-lookup-query" value={lookupQuery} onChange={(event) => setLookupQuery(event.target.value)}
          placeholder={version.title} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="detail-lookup-site">Site for this search</Label>
        <select id="detail-lookup-site" className="[font:inherit]" value={site}
          onChange={(event) => setSite(event.target.value === 'e-hentai.org' || event.target.value === 'exhentai.org' ? event.target.value : '')}>
          <option value="">Use server preference ({settings.data?.site ?? 'e-hentai.org'})</option>
          <option value="e-hentai.org">e-hentai.org</option>
          <option value="exhentai.org">exhentai.org</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => search('auto')}>
          Search with server preferences
        </Button>
        <Button type="button" variant="outline" disabled={busy || !lookupQuery.trim()}
          onClick={() => search('title')}>Search explicit query</Button>
        <Button type="button" variant="outline" disabled={busy || !version.coverSha1}
          onClick={() => search('cover')}>Search by cover</Button>
      </div>
      {busy && <p className="m-0 text-xs text-muted-foreground" role="status">Contacting E-Hentai…</p>}
      {!!candidates.length && <div className="my-3 grid gap-2" aria-label="E-Hentai search candidates">
        {candidates.map((candidate) => <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3"
          key={`${candidate.gid}/${candidate.token}`}>
          <a href={candidate.url} target="_blank" rel="noreferrer">{candidate.title}</a>
          <span className="text-xs text-muted-foreground">Gallery {candidate.gid}</span>
          {version.ehGid === candidate.gid && version.ehToken === candidate.token && version.ehDomain === candidate.domain
            ? <span className="text-xs text-muted-foreground">Currently bound</span>
            : <Button type="button" variant="outline" disabled={busy} onClick={() => bindAction({
              gid: candidate.gid,
              token: candidate.token,
              domain: candidate.domain,
            })}>Choose this gallery</Button>}
        </div>)}
      </div>}
      <div className="grid gap-1.5">
        <Label htmlFor="detail-bind-url">Bind or correct with a gallery URL</Label>
        <Input id="detail-bind-url" value={bindUrl} onChange={(event) => setBindUrl(event.target.value)}
          placeholder="https://e-hentai.org/g/618395/0439fa3666/" />
      </div>
      <Button type="button" variant="outline" disabled={busy || !bindUrl.trim()}
        onClick={() => bindAction({ url: bindUrl.trim() })}>
        {version.ehGid ? 'Bind / rebind URL' : 'Bind gallery URL'}
      </Button>
      {message && <p className="m-0 text-xs text-muted-foreground" role="status">{message}</p>}
      {version.ehError && <InlineNotice role="status">{version.ehError}</InlineNotice>}
    </section>
  );
}
