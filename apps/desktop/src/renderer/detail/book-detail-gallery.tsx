import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { ehLookupMessage } from '../domain/library-state.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from '../library/library-batch-state.js';
import { libraryOffsetAtom } from '../library/library-browse-state.js';
import { detailBusyAtom, detailBusyScope, bookDetailLookupQueryAtom, lookupSessionAtom, recordLookupFeedback } from './book-detail-state.js';
import type { LookupCandidate } from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { useEhSettings, useGalleryRequests } from '../api/gallery.js';
import type { LibraryEntry } from '../api/queries.js';

type Binding = { url: string } | { gid: string; token: string; domain: string };
type Version = LibraryEntry & { versionId: string };
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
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
  const store = useStore();
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const setBatchIds = useSetAtom(batchSelectedIdsAtom);
  const setOffset = useSetAtom(libraryOffsetAtom);
  const [lookupQuery, setLookupQuery] = useAtom(bookDetailLookupQueryAtom);
  const [session, setSession] = useAtom(lookupSessionAtom);
  const [site, setSite] = useState<'' | 'e-hentai.org' | 'exhentai.org'>('');
  const [bindUrl, setBindUrl] = useState('');
  const scope = { origin, entryId: book.id, versionId: version.versionId };
  const busyScope = detailBusyScope(origin, book.id, version.versionId);
  const galleryBusy = Boolean(useAtomValue(detailBusyAtom)[busyScope]?.gallery);
  const resultIsCurrent = session.scope?.origin === origin && session.scope.entryId === book.id && session.scope.versionId === version.versionId;
  const candidates = resultIsCurrent ? session.candidates : [];
  const message = resultIsCurrent ? session.message : '';
  const settings = useEhSettings(origin);

  const recordMessage = (action: ReturnType<typeof captureBookDetailAction>, message: string) => {
    setSession((current) => recordLookupFeedback(current, sessionScope(action), message));
  };
  const { lookup, bind, unbind, refresh } = useGalleryRequests();
  const busy = Boolean(batchProgress?.running) || (resultIsCurrent && session.pending) || galleryBusy;
  const captureAction = () => {
    const action = captureBookDetailAction(store, origin, book.id, version.versionId);
    return { ...action, isCurrent: () => isCurrentBookDetailAction(store, action) };
  };
  const lookupSucceeded = (result: { entry?: LibraryEntry; candidates: Array<LookupCandidate>; autoBound?: boolean }, action: ReturnType<typeof captureBookDetailAction>) => {
    if (!isCurrentBookDetailAction(store, action)) { return; }
    setSession({ scope: sessionScope(action), pending: false, candidates: result.candidates, message: ehLookupMessage(result.autoBound, result.candidates.length) });
  };
  const bindingSucceeded = (result: { updated: LibraryEntry; outcome: { removedFromAutoFilter: boolean; offset?: number } }, action: ReturnType<typeof captureBookDetailAction>) => {
    if (!isCurrentBookDetailAction(store, action)) { return; }
    setBindUrl('');
    if (result.outcome.removedFromAutoFilter) { setBatchIds((ids) => ids.filter((id) => id !== action.entryId)); }
    if (result.outcome.offset !== undefined) { setOffset(result.outcome.offset); }
    setSession({ scope: sessionScope(action), pending: false, candidates: [], message: result.updated.ehError || (result.outcome.removedFromAutoFilter
      ? 'Manual match saved; this entry no longer matches the auto-matched filter.' : 'Gallery binding saved.') });
  };
  const unbindingSucceeded = (result: { outcome: { removedFromAutoFilter: boolean; offset?: number } }, action: ReturnType<typeof captureBookDetailAction>) => {
    if (!isCurrentBookDetailAction(store, action)) { return; }
    if (result.outcome.removedFromAutoFilter) { setBatchIds((ids) => ids.filter((id) => id !== action.entryId)); }
    if (result.outcome.offset !== undefined) { setOffset(result.outcome.offset); }
    setSession({ scope: sessionScope(action), pending: false, candidates: [], message: result.outcome.removedFromAutoFilter
      ? 'Gallery unbound; this entry no longer matches the auto-matched filter.' : 'Gallery unbound.' });
  };
  const refreshSucceeded = (updated: LibraryEntry, action: ReturnType<typeof captureBookDetailAction>) => {
    if (!isCurrentBookDetailAction(store, action)) { return; }
    recordMessage(action, updated.ehError || 'Metadata refreshed.');
  };
  const search = (mode: 'auto' | 'title' | 'cover') => {
    setSession({ scope, pending: true, candidates: [], message: '' });
    const action = captureAction();
    lookup.mutate({
      action,
      mode,
      query: lookupQuery,
      requestedSite: site,
      hasBinding: Boolean(version.ehGid && version.ehToken),
    }, {
      onSuccess: (result) => { void lookupSucceeded(result, action); },
      onError: (cause) => {
        if (isCurrentBookDetailAction(store, action)) {
          setSession({ scope: sessionScope(action), pending: false, candidates: [], message: errorMessage(cause) });
        }
      },
    });
    setSite('');
  };
  const bindAction = (value: Binding) => {
    const action = captureAction();
    bind.mutate({ action, binding: value, versions }, {
      onSuccess: (updated) => { void bindingSucceeded(updated, action); },
      onError: (cause) => { if (isCurrentBookDetailAction(store, action)) { recordMessage(action, errorMessage(cause)); } },
    });
  };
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
          onClick={() => {
            const action = captureAction();
            refresh.mutate(action, {
              onSuccess: (updated) => { void refreshSucceeded(updated, action); },
              onError: (cause) => { if (isCurrentBookDetailAction(store, action)) { recordMessage(action, errorMessage(cause)); } },
            });
          }}>
          Refresh metadata
        </Button>
        <Button type="button" variant="outline" disabled={busy}
          onClick={() => {
            if (window.confirm('Unbind the gallery from this file version and remove its imported tags?')) {
              const action = captureAction();
              unbind.mutate({ ...action, versions }, {
                onSuccess: (result) => { unbindingSucceeded(result, action); },
                onError: (cause) => { if (isCurrentBookDetailAction(store, action)) { recordMessage(action, errorMessage(cause)); } },
              });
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
