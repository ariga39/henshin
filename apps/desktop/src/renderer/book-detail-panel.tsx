import { Button } from '../components/ui/button.js';
import { Card } from '../components/ui/card.js';
import { Input } from '../components/ui/input.js';
import { Label } from '../components/ui/label.js';
import { Textarea } from '../components/ui/textarea.js';
import { effectiveTagOrigins, isComposingEnter } from './libraryState.js';

export type DetailVersionView = {
  versionId: string;
  title: string;
  relativePath: string;
  status: string;
  pageCount: number;
  coverKey?: string;
  coverUrl?: string;
  indexError?: string | null;
  ehGid?: string | null;
  ehToken?: string | null;
  ehDomain?: string | null;
  ehBindSource?: 'auto' | 'manual' | null;
  ehDisplayTitle?: string | null;
  ehTitle?: string | null;
  ehTitleJpn?: string | null;
  ehRefreshedAt?: number | null;
  ehError?: string | null;
  coverSha1?: string | null;
  ehTags: Array<string>;
};

export type DetailBookView = {
  id: string;
  title: string;
  effectiveTitle: string;
  customTitle?: string;
  relativePath: string;
  status: string;
  versions: Array<DetailVersionView>;
  openCount: number;
  lastOpenedAt?: number | null;
  note?: string;
  localTags: Array<string>;
  hiddenTags: Array<string>;
};

export type DetailDraftView = {
  customTitle: string;
  note: string;
  localTags: Array<string>;
  hiddenTags: Array<string>;
  dirty: boolean;
};

export type DetailGalleryCandidate = {
  gid: string;
  token: string;
  domain: string;
  url: string;
  title: string;
};

export type DetailAttachCandidate = {
  id: string;
  title: string;
  status: string;
  relativePath: string;
};

export type BookDetailPanelProps = {
  book: DetailBookView;
  versionId: string;
  draft: DetailDraftView;
  tagInput: string;
  versions: Array<DetailVersionView>;
  personalDetailsDisabled: boolean;
  saving: boolean;
  opening: boolean;
  readerId: string;
  readers: Array<{ id: string; name: string }>;
  candidates: Array<DetailGalleryCandidate>;
  lookupBusy: boolean;
  lookupMessage: string;
  defaultSite: 'e-hentai.org' | 'exhentai.org';
  lookupQuery: string;
  lookupSite: '' | 'e-hentai.org' | 'exhentai.org';
  bindUrl: string;
  attachQuery: string;
  attachBusy: boolean;
  attachSearched: boolean;
  attachCandidates: Array<DetailAttachCandidate>;
  attachError?: string;
  detailError?: string;
  attachAllowed: boolean;
  notice?: string;
  onVersionChange: (versionId: string) => void;
  onReaderChange: (readerId: string) => void;
  onOpen: () => void;
  onClose: () => void;
  onDraftChange: (changes: Partial<Pick<DetailDraftView, 'customTitle' | 'note' | 'localTags' | 'hiddenTags'>>) => void;
  onTagInputChange: (value: string) => void;
  onAddTag: (tag: string) => void;
  onSaveDraft: () => void;
  onDiscardDraft: () => void;
  onLookupQueryChange: (value: string) => void;
  onLookupSiteChange: (value: '' | 'e-hentai.org' | 'exhentai.org') => void;
  onLookup: (mode: 'auto' | 'title' | 'cover') => void;
  onConfirmMatch: () => void;
  onRefreshMetadata: () => void;
  onChooseGallery: (candidate: DetailGalleryCandidate) => void;
  onBindUrlChange: (value: string) => void;
  onBindUrl: () => void;
  onAttachQueryChange: (value: string) => void;
  onFindAttachCandidates: () => void;
  onAttach: (entryId: string) => void;
};

const timestamp = (value?: number | null) => value
  ? new Date(value * 1000).toLocaleString()
  : 'Never';

const galleryTitle = (version: DetailVersionView) =>
  version.ehDisplayTitle || version.ehTitle || version.ehTitleJpn || version.title;

export function BookDetailPanelView(props: BookDetailPanelProps) {
  const version = props.versions.find((item) => item.versionId === props.versionId) ?? props.versions[0];
  if (!version) { return null; }
  const tags = effectiveTagOrigins({ ehTags: version.ehTags, localTags: props.draft.localTags, hiddenTags: props.draft.hiddenTags });
  const coverSrc = version.coverUrl ?? (version.coverKey ? `henshin-cover://${encodeURIComponent(version.coverKey)}` : undefined);

  return <Card className="my-3 grid gap-5 rounded-xl border bg-card p-5 text-card-foreground shadow-sm md:grid-cols-[180px_minmax(0,1fr)]" aria-label={`Details for ${props.book.effectiveTitle}`}>
    <div>
      {coverSrc && <img className="w-full max-w-44 rounded-lg object-cover" src={coverSrc} alt="" />}
    </div>
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-xl font-semibold">{props.book.effectiveTitle}</h2>
        <Button type="button" variant="outline" onClick={props.onClose}>Close</Button>
      </div>
      {props.detailError && <p className="notice error" role="alert">Could not refresh book details: {props.detailError}</p>}
      {props.versions.length > 1 && <div className="my-3 grid min-w-0 gap-1.5">
        <Label htmlFor="detail-version">File version</Label>
        <select id="detail-version" aria-label="File version" value={version.versionId} disabled={props.lookupBusy} onChange={(event) => props.onVersionChange(event.target.value)}>
          {props.versions.map((item) => <option key={item.versionId} value={item.versionId}>{item.title} · {item.status}{item.indexError ? ' · index failed' : ''} · {item.relativePath}</option>)}
        </select>
      </div>}
      <div className="break-all text-xs text-muted-foreground">{version.relativePath}</div>
      <div className="text-xs text-muted-foreground">{galleryTitle(version)}</div>
      {version.indexError && <p className="notice error" role="status">Indexing failed for {version.relativePath}: {version.indexError}</p>}
      {!version.indexError && props.versions.some((item) => item.indexError) && <p className="notice error" role="status">Indexing failed for {props.versions.filter((item) => item.indexError).map((item) => item.relativePath).join(', ')}</p>}
      <p>{version.indexError && version.pageCount === 0 ? 'Indexing failed' : `${version.pageCount} pages`} · Opened {props.book.openCount}× · Last opened {timestamp(props.book.lastOpenedAt)}</p>

      <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="gallery-heading">
        <h3 id="gallery-heading" className="m-0 text-base font-semibold">E-Hentai gallery</h3>
        {version.ehGid && version.ehToken ? <>
          <a href={`https://${version.ehDomain || 'e-hentai.org'}/g/${version.ehGid}/${version.ehToken}/`} target="_blank" rel="noreferrer">
            https://{version.ehDomain || 'e-hentai.org'}/g/{version.ehGid}/{version.ehToken}/
          </a>
          <div className="flex flex-wrap items-center gap-2">
            <span className={version.ehBindSource === 'auto' ? 'status' : 'text-xs text-muted-foreground'}>{version.ehBindSource === 'auto' ? 'Auto-matched' : version.ehBindSource === 'manual' ? 'Manual match' : 'Source not recorded'}</span>
            <span className="text-xs text-muted-foreground">{galleryTitle(version)} · Refreshed {timestamp(version.ehRefreshedAt)}</span>
          </div>
          {version.ehBindSource === 'auto' && <Button type="button" variant="outline" disabled={props.lookupBusy} onClick={props.onConfirmMatch}>Confirm this match</Button>}
          <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" disabled={props.lookupBusy} onClick={props.onRefreshMetadata}>Refresh metadata</Button></div>
        </> : <p className="m-0 text-sm text-muted-foreground">No gallery bound.</p>}

        <div className="grid gap-1.5">
          <Label htmlFor="detail-lookup-query">Optional search query</Label>
          <Input id="detail-lookup-query" value={props.lookupQuery} onChange={(event) => props.onLookupQueryChange(event.target.value)} placeholder={version.title} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="detail-lookup-site">Site for this search</Label>
          <select id="detail-lookup-site" value={props.lookupSite} onChange={(event) => props.onLookupSiteChange(event.target.value === 'e-hentai.org' || event.target.value === 'exhentai.org' ? event.target.value : '')}>
            <option value="">Use server preference ({props.defaultSite})</option><option value="e-hentai.org">e-hentai.org</option><option value="exhentai.org">exhentai.org</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" disabled={props.lookupBusy} onClick={() => props.onLookup('auto')}>Search with server preferences</Button>
          <Button type="button" variant="outline" disabled={props.lookupBusy || !props.lookupQuery.trim()} onClick={() => props.onLookup('title')}>Search explicit query</Button>
          <Button type="button" variant="outline" disabled={props.lookupBusy || !version.coverSha1} onClick={() => props.onLookup('cover')}>Search by cover</Button>
        </div>
        {props.lookupBusy && <p className="m-0 text-xs text-muted-foreground" role="status">Contacting E-Hentai…</p>}
        {!!props.candidates.length && <div className="my-3 grid gap-2" aria-label="E-Hentai search candidates">
          {props.candidates.map((candidate) => <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3" key={`${candidate.gid}/${candidate.token}`}>
            <a href={candidate.url} target="_blank" rel="noreferrer">{candidate.title}</a>
            <span className="text-xs text-muted-foreground">Gallery {candidate.gid}</span>
            {version.ehGid === candidate.gid && version.ehToken === candidate.token && version.ehDomain === candidate.domain
              ? <span className="text-xs text-muted-foreground">Currently bound</span>
              : <Button type="button" variant="outline" disabled={props.lookupBusy} onClick={() => props.onChooseGallery(candidate)}>Choose this gallery</Button>}
          </div>)}
        </div>}
        <div className="grid gap-1.5">
          <Label htmlFor="detail-bind-url">Bind or correct with a gallery URL</Label>
          <Input id="detail-bind-url" value={props.bindUrl} onChange={(event) => props.onBindUrlChange(event.target.value)} placeholder="https://e-hentai.org/g/618395/0439fa3666/" />
        </div>
        <Button type="button" variant="outline" disabled={props.lookupBusy || !props.bindUrl.trim()} onClick={props.onBindUrl}>{version.ehGid ? 'Bind / rebind URL' : 'Bind gallery URL'}</Button>
        {props.lookupMessage && <p className="m-0 text-xs text-muted-foreground" role="status">{props.lookupMessage}</p>}
        {version.ehError && <p className="notice error" role="status">{version.ehError}</p>}
      </section>

      <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="personal-heading">
        <h3 id="personal-heading" className="m-0 text-base font-semibold">Personal details {props.draft.dirty && <span className="status">Unsaved changes</span>}</h3>
        <div className="grid gap-1.5"><Label htmlFor="detail-custom-title">Custom title</Label><Input id="detail-custom-title" value={props.draft.customTitle} disabled={props.personalDetailsDisabled} onChange={(event) => props.onDraftChange({ customTitle: event.target.value })} placeholder="Use source title when empty" /></div>
        <div className="grid gap-1.5"><Label htmlFor="detail-note">Note</Label><Textarea id="detail-note" rows={4} value={props.draft.note} disabled={props.personalDetailsDisabled} onChange={(event) => props.onDraftChange({ note: event.target.value })} /></div>
        <div className="grid gap-2"><span>Tags</span><div className="flex flex-wrap gap-2">
          {tags.eh.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs" key={`eh:${tag}`}>{tag}<Button type="button" variant="outline" size="xs" disabled={props.personalDetailsDisabled} onClick={() => props.onDraftChange({ hiddenTags: [...props.draft.hiddenTags, tag] })}>Hide</Button></span>)}
          {tags.local.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs" key={`local:${tag}`}>{tag}<Button type="button" variant="outline" size="xs" aria-label={`Remove ${tag}`} disabled={props.personalDetailsDisabled} onClick={() => props.onDraftChange({ localTags: props.draft.localTags.filter((item) => item !== tag) })}>×</Button></span>)}
          {props.draft.hiddenTags.map((tag) => <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-1 text-xs text-stone-600" key={`hidden:${tag}`}>{tag}<Button type="button" variant="outline" size="xs" disabled={props.personalDetailsDisabled} onClick={() => props.onDraftChange({ hiddenTags: props.draft.hiddenTags.filter((item) => item !== tag) })}>Restore</Button></span>)}
        </div></div>
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Add personal tag" placeholder="Add personal tag" value={props.tagInput} disabled={props.personalDetailsDisabled} onChange={(event) => props.onTagInputChange(event.target.value)} onKeyDown={(event) => { if (isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) { return; } if (event.key === 'Enter' && props.tagInput.trim()) { event.preventDefault(); props.onAddTag(props.tagInput.trim()); props.onTagInputChange(''); } }} />
          <Button type="button" variant="outline" disabled={props.personalDetailsDisabled || !props.tagInput.trim()} onClick={() => { props.onAddTag(props.tagInput.trim()); props.onTagInputChange(''); }}>Add local tag</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={!props.draft.dirty || props.personalDetailsDisabled || props.saving} onClick={props.onSaveDraft}>{props.saving ? 'Saving…' : 'Save'}</Button>
          <Button type="button" variant="outline" disabled={!props.draft.dirty || props.personalDetailsDisabled || props.saving} onClick={props.onDiscardDraft}>Discard</Button>
        </div>
      </section>

      <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-label="Reader and file actions">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Reader" value={props.readerId} onChange={(event) => props.onReaderChange(event.target.value)}>
            <option value="">Default reader</option>{props.readers.map((reader) => <option key={reader.id} value={reader.id}>{reader.name}</option>)}
          </select>
          <Button type="button" disabled={version.status !== 'active' || props.opening} onClick={props.onOpen}>{props.opening ? 'Opening…' : 'Open'}</Button>
        </div>
        {props.notice && <p className="notice" role="status">{props.notice}</p>}
      </section>

      {props.versions.length === 1 && <section className="my-4 grid gap-3 border-t border-stone-200 pt-4" aria-labelledby="attach-heading">
        <h3 id="attach-heading" className="m-0 text-base font-semibold">Attach this file to another book</h3>
        {props.attachAllowed ? <>
          <p className="m-0 text-xs text-muted-foreground">Find an active or missing book to add this file as another version. Previous opens are retained.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Find a book to attach to" placeholder="Search books by title or filename" value={props.attachQuery} onChange={(event) => props.onAttachQueryChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); props.onFindAttachCandidates(); } }} />
            <Button type="button" variant="outline" disabled={props.attachBusy || !props.attachQuery.trim()} onClick={props.onFindAttachCandidates}>{props.attachBusy ? 'Searching…' : 'Find books'}</Button>
          </div>
          {props.attachSearched && !props.attachBusy && !props.attachCandidates.length && <p className="m-0 text-xs text-muted-foreground" role="status">No matching active or missing books found.</p>}
          {!!props.attachCandidates.length && <div className="my-3 grid gap-2" aria-label="Books to attach this file to">{props.attachCandidates.map((candidate) => <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3" key={candidate.id}>
            <strong>{candidate.title}</strong><span className="text-xs text-muted-foreground">{candidate.status} · {candidate.relativePath}</span>
            <Button type="button" variant="outline" disabled={props.attachBusy || props.lookupBusy || props.saving} onClick={() => props.onAttach(candidate.id)}>Attach this version</Button>
          </div>)}</div>}
          {props.attachError && <p className="notice error" role="alert">Could not search books: {props.attachError}</p>}
        </> : <p className="m-0 text-xs text-muted-foreground">Clear this book’s saved custom title, note, and personal tags before attaching its file to another book. Previous opens are retained.</p>}
      </section>}
    </div>
  </Card>;
}
