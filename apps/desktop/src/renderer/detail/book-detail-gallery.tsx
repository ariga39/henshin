import { useAtom, useAtomValue, useStore } from 'jotai';
import { useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { InlineNotice } from '../../components/ui/inline-notice.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select.js';
import { useEhJob } from '../api/eh-jobs.js';
import {
  detailBusyAtom,
  detailBusyScope,
  bookDetailLookupQueryAtom,
  lookupSessionAtom,
} from './book-detail-state.js';
import { captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { useEhSettings, useGalleryRequests } from '../api/gallery.js';
import type { LibraryEntry } from '../api/queries.js';
import type { LibrarySearch } from '../library/library-search.js';

type Binding = { url: string } | { gid: string; token: string; domain: string };
type Version = LibraryEntry & { versionId: string };
export function BookDetailGallery({
  origin,
  connected,
  book,
  version,
  versions,
  getSearch,
  setOffset,
}: {
  origin: string;
  connected: boolean;
  book: LibraryEntry;
  version: Version;
  versions: Array<Version>;
  getSearch: () => LibrarySearch;
  setOffset: (offset: number) => void;
}) {
  const store = useStore();
  const jobQuery = useEhJob(origin, connected);
  const [lookupQuery, setLookupQuery] = useAtom(bookDetailLookupQueryAtom);
  const [session, setSession] = useAtom(lookupSessionAtom);
  const [site, setSite] = useState<'' | 'e-hentai.org' | 'exhentai.org'>('');
  const [bindUrl, setBindUrl] = useState('');
  const scope = { origin, entryId: book.id, versionId: version.versionId };
  const busyScope = detailBusyScope(origin, book.id, version.versionId);
  const galleryBusy = Boolean(useAtomValue(detailBusyAtom)[busyScope]?.gallery);
  const resultIsCurrent =
    session.scope?.origin === origin &&
    session.scope.entryId === book.id &&
    session.scope.versionId === version.versionId;
  const candidates = resultIsCurrent ? session.candidates : [];
  const message = resultIsCurrent ? session.message : '';
  const settings = useEhSettings(origin);

  const { lookup, bind, unbind, refresh } = useGalleryRequests(getSearch, setOffset);
  const busy =
    jobQuery.data?.job?.status === 'running' || (resultIsCurrent && session.pending) || galleryBusy;
  const captureAction = () => {
    const action = captureBookDetailAction(store, origin, book.id, version.versionId);
    return { ...action, isCurrent: () => isCurrentBookDetailAction(store, action) };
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
    });
    setSite('');
  };
  const bindAction = (value: Binding) => {
    const action = captureAction();
    bind.mutate({ action, binding: value, versions }, { onSuccess: () => setBindUrl('') });
  };
  const confirmCurrentMatch = () => {
    const gid = version.ehGid;
    const token = version.ehToken;
    if (!gid || !token) {
      return;
    }
    bindAction({ gid, token, domain: version.ehDomain || 'e-hentai.org' });
  };
  const galleryTitle =
    version.ehDisplayTitle || version.ehTitle || version.ehTitleJpn || version.title;

  return (
    <section
      className="my-4 grid gap-3 border-t border-stone-200 pt-4"
      aria-labelledby="gallery-heading"
    >
      <h3 id="gallery-heading" className="m-0 text-base font-semibold">
        E-Hentai gallery
      </h3>
      {version.ehGid && version.ehToken ? (
        <>
          <a
            href={`https://${version.ehDomain || 'e-hentai.org'}/g/${version.ehGid}/${version.ehToken}/`}
            target="_blank"
            rel="noreferrer"
          >
            https://{version.ehDomain || 'e-hentai.org'}/g/{version.ehGid}/{version.ehToken}/
          </a>
          <div className="flex flex-wrap items-center gap-2">
            {version.ehBindSource === 'auto' ? (
              <Badge>Auto-matched</Badge>
            ) : (
              <span className="text-xs text-muted-foreground">
                {version.ehBindSource === 'manual' ? 'Manual match' : 'Source not recorded'}
              </span>
            )}
            <span className="text-xs text-muted-foreground">
              {galleryTitle} · Refreshed{' '}
              {version.ehRefreshedAt
                ? new Date(version.ehRefreshedAt * 1000).toLocaleString()
                : 'Never'}
            </span>
          </div>
          {version.ehBindSource === 'auto' && (
            <Button type="button" variant="outline" disabled={busy} onClick={confirmCurrentMatch}>
              Confirm this match
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              const action = captureAction();
              refresh.mutate(action);
            }}
          >
            Refresh metadata
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  'Unbind the gallery from this file version and remove its imported tags?',
                )
              ) {
                const action = captureAction();
                unbind.mutate({ ...action, versions });
              }
            }}
          >
            Unbind gallery
          </Button>
        </>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">No gallery bound.</p>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor="detail-lookup-query">Optional search query</Label>
        <Input
          id="detail-lookup-query"
          value={lookupQuery}
          onChange={(event) => setLookupQuery(event.target.value)}
          placeholder={version.title}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="detail-lookup-site">Site for this search</Label>
        <Select
          value={site || 'server-default'}
          onValueChange={(value) =>
            setSite(
              value === 'server-default'
                ? ''
                : value === 'exhentai.org'
                  ? 'exhentai.org'
                  : 'e-hentai.org',
            )
          }
        >
          <SelectTrigger id="detail-lookup-site" aria-label="Site for this search">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="server-default">
              Use server preference ({settings.data?.site ?? 'e-hentai.org'})
            </SelectItem>
            <SelectItem value="e-hentai.org">e-hentai.org</SelectItem>
            <SelectItem value="exhentai.org">exhentai.org</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => search('auto')}>
          Search with server preferences
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !lookupQuery.trim()}
          onClick={() => search('title')}
        >
          Search explicit query
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !version.coverSha1}
          onClick={() => search('cover')}
        >
          Search by cover
        </Button>
      </div>
      {busy && (
        <p className="m-0 text-xs text-muted-foreground" role="status">
          Contacting E-Hentai…
        </p>
      )}
      {!!candidates.length && (
        <div className="my-3 grid gap-2" aria-label="E-Hentai search candidates">
          {candidates.map((candidate) => (
            <div
              className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3"
              key={`${candidate.gid}/${candidate.token}`}
            >
              <a href={candidate.url} target="_blank" rel="noreferrer">
                {candidate.title}
              </a>
              <span className="text-xs text-muted-foreground">Gallery {candidate.gid}</span>
              {version.ehGid === candidate.gid &&
              version.ehToken === candidate.token &&
              version.ehDomain === candidate.domain ? (
                <span className="text-xs text-muted-foreground">Currently bound</span>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    bindAction({
                      gid: candidate.gid,
                      token: candidate.token,
                      domain: candidate.domain,
                    })
                  }
                >
                  Choose this gallery
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="detail-bind-url">Bind or correct with a gallery URL</Label>
        <Input
          id="detail-bind-url"
          value={bindUrl}
          onChange={(event) => setBindUrl(event.target.value)}
          placeholder="https://e-hentai.org/g/618395/0439fa3666/"
        />
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={busy || !bindUrl.trim()}
        onClick={() => bindAction({ url: bindUrl.trim() })}
      >
        {version.ehGid ? 'Bind / rebind URL' : 'Bind gallery URL'}
      </Button>
      {message && (
        <p className="m-0 text-xs text-muted-foreground" role="status">
          {message}
        </p>
      )}
      {version.ehError && <InlineNotice role="status">{version.ehError}</InlineNotice>}
    </section>
  );
}
