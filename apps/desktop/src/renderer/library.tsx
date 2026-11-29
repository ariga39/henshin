import React, { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useRouteContext } from '@tanstack/react-router';
import { BatchSummary } from './batch-summary.js';
import { BookDetailPanel } from './book-detail.js';
import { activateBookSelection } from './book-detail-actions.js';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from './appState.js';
import { bookDetailLookupQueryAtom, entryDraftAtom, selectedEntryIdAtom, selectedVersionIdAtom } from './book-detail.js';
import {
  libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom,
  libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySearchTextAtom,
  librarySortAtom, libraryStatusAtom,
} from './appState.js';
import { Button } from '../components/ui/button.js';
import { Input } from '../components/ui/input.js';
import { rootsQueryOptions, entriesQueryOptions, tagsQueryOptions } from './queryOptions.js';
import type { LibraryListEntry } from './queryOptions.js';
import { currentLibraryFilters, effectiveTitle, isComposingEnter, libraryPageSize } from './libraryState.js';
import { cancelEhLookupBatch, runEhLookupBatchForPage } from './eh-batch-runner.js';

const pageSize = libraryPageSize;

export function LibraryEmptyState({ connected, offset }: { connected: boolean; offset: number }) {
  return <div className="empty">
    {!connected ? 'Connect to your Henshin server in Settings to load your library.'
      : offset > 0 ? 'No books on this page.'
      : 'No entries found. Try another search or filter, or add and scan a root under Roots & Scans.'}
  </div>;
}

export function LibraryBookCard({ entry, selected, disabled, onToggle, onSelect, coverSrc }: {
  entry: LibraryListEntry; selected: boolean; disabled: boolean;
  onToggle: () => void; onSelect: () => void;
  coverSrc?: string;
}) {
  return <article className="card" onClick={onSelect}>
    <label className="card-selection" onClick={(event) => event.stopPropagation()}>
      <input type="checkbox" aria-label={`Select ${entry.effectiveTitle || effectiveTitle(entry)}`} checked={selected} disabled={disabled} onChange={onToggle} /> Select
    </label>
    {entry.coverKey ? <img src={coverSrc ?? `henshin-cover://${encodeURIComponent(entry.coverKey)}`} alt="" /> : <div className="cover-placeholder" aria-hidden="true">No cover</div>}
    <div className="meta">
      <h3>{entry.effectiveTitle || effectiveTitle(entry)}</h3>
      {entry.ehBindSource === 'auto' && <span className="status">Auto-matched</span>}
      {entry.indexError && <span className="status">Index failed</span>}
      {entry.status === 'missing' && <span className="status">Missing</span>}
      {!!entry.tags?.length && <div className="muted">{entry.tags.slice(0, 4).join(' · ')}{entry.tags.length > 4 ? ` · +${entry.tags.length - 4}` : ''}</div>}
      <div className="muted">{!entry.coverKey && entry.pageCount === 0 && entry.indexError ? 'Indexing failed' : `${entry.pageCount} pages`} · Opened {entry.openCount}×</div>
    </div>
  </article>;
}

export function LibraryPage({ serverOrigin, connected, tokenConfigured }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean }) {
  const queryClient = useQueryClient();
  const store = useStore();
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  const setSelectedEntryId = useSetAtom(selectedEntryIdAtom);
  const setSelectedVersionId = useSetAtom(selectedVersionIdAtom);
  const setDetailLookupQuery = useSetAtom(bookDetailLookupQueryAtom);
  const setEntryDraft = useSetAtom(entryDraftAtom);
  const [selectedIds, onSelectedIdsChange] = useAtom(batchSelectedIdsAtom);
  const [batchProgress] = useAtom(ehBatchProgressAtom);
  const [searchText, setSearchText] = useAtom(librarySearchTextAtom);
  const [query, setQuery] = useAtom(libraryQueryAtom);
  const [includeTags, setIncludeTags] = useAtom(libraryIncludeTagsAtom);
  const [excludeTags, setExcludeTags] = useAtom(libraryExcludeTagsAtom);
  const [rootId, setRootId] = useAtom(libraryRootIdAtom);
  const [status, setStatus] = useAtom(libraryStatusAtom);
  const [sort, setSort] = useAtom(librarySortAtom);
  const [offset, setOffset] = useAtom(libraryOffsetAtom);
  const [ehBindSource, setEhBindSource] = useAtom(libraryEhBindSourceAtom);
  const [composing, setComposing] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [tagMode, setTagMode] = useState<'include' | 'exclude'>('include');
  const filters = currentLibraryFilters({ query, includeTags, excludeTags, rootId, status, sort, offset, ehBindSource });
  const entriesQuery = useQuery({
    ...entriesQueryOptions(serverOrigin, filters),
    enabled: connected && Boolean(serverOrigin),
    placeholderData: keepPreviousData,
  });
  const tagsQuery = useQuery({ ...tagsQueryOptions(serverOrigin), enabled: connected && Boolean(serverOrigin) });
  const rootsQuery = useQuery({ ...rootsQueryOptions(serverOrigin), enabled: connected && Boolean(serverOrigin) });
  const entries = entriesQuery.data?.entries ?? [];
  const total = entriesQuery.data?.total ?? 0;

  useEffect(() => {
    if (!entriesQuery.isPlaceholderData && entriesQuery.data) {
      const pageIds = new Set(entriesQuery.data.entries.map((entry) => entry.id));
      const nextIds = selectedIds.filter((id) => pageIds.has(id));
      if (nextIds.length !== selectedIds.length) { onSelectedIdsChange(nextIds); }
    }
  }, [entriesQuery.data, entriesQuery.isPlaceholderData, selectedIds, onSelectedIdsChange]);
  useEffect(() => {
    if (composing) { return; }
    const timer = setTimeout(() => {
      if (query !== searchText.trim()) { setQuery(searchText.trim()); setOffset(0); }
    }, 200);
    return () => clearTimeout(timer);
  }, [query, searchText, composing, setOffset, setQuery]);

  const applySearch = (value = searchText) => { setQuery(value.trim()); setOffset(0); };
  const addFilterTag = () => {
    const tag = tagInput.trim();
    if (!tag) { return; }
    const target = tagMode === 'include' ? includeTags : excludeTags;
    const setter = tagMode === 'include' ? setIncludeTags : setExcludeTags;
    if (!target.includes(tag)) { setter([...target, tag]); }
    setTagInput('');
    setOffset(0);
  };
  const toggleSelected = (entryId: string) => onSelectedIdsChange(
    selectedIds.includes(entryId) ? selectedIds.filter((id) => id !== entryId) : [...selectedIds, entryId],
  );
  const batchBusy = Boolean(batchProgress?.running);

  const selectEntry = (entry: LibraryListEntry) => {
    if (entry.id === selectedEntryId || !confirmDraftDiscard()) { return; }
    activateBookSelection(serverOrigin, entry.id);
    setSelectedEntryId(entry.id);
    setSelectedVersionId('');
    setDetailLookupQuery('');
    setEntryDraft(null);
  };

  const runBatch = () => void runEhLookupBatchForPage({ origin: serverOrigin, filters, queryClient, store, tokenConfigured });

  return <main className="content">
    <div className="row batch-toolbar">
      <Button type="button" variant="outline" disabled={batchBusy || entries.length === 0 || entriesQuery.isPlaceholderData} onClick={() => onSelectedIdsChange(entries.map((entry) => entry.id))}>Select all on page</Button>
      <Button type="button" variant="outline" disabled={batchBusy || !entries.some((entry) => !entry.ehGid || !entry.ehToken) || entriesQuery.isPlaceholderData} onClick={() => onSelectedIdsChange(entries.filter((entry) => !entry.ehGid || !entry.ehToken).map((entry) => entry.id))}>Select unbound</Button>
      <Button type="button" variant="outline" disabled={batchBusy || selectedIds.length === 0} onClick={() => onSelectedIdsChange([])}>Clear selection</Button>
      <span className="muted">{selectedIds.length} selected on this page</span>
      {batchBusy
        ? <Button type="button" variant="destructive" onClick={cancelEhLookupBatch}>Cancel batch</Button>
        : <Button type="button" disabled={!connected || !tokenConfigured || selectedIds.length === 0 || entriesQuery.isPlaceholderData} onClick={runBatch}>Look up selected</Button>}
    </div>
    {batchProgress && <BatchSummary progress={batchProgress} />}
    <div className="toolbar search-toolbar">
      <form className="search-form" onSubmit={(event) => { event.preventDefault(); applySearch(); }}>
        <Input aria-label="Search titles and filenames" placeholder="Search titles and filenames" value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={(event) => { const value = event.currentTarget.value; setComposing(false); setSearchText(value); applySearch(value); }}
          onKeyDown={(event) => { if (event.key === 'Enter' && (composing || event.nativeEvent.isComposing)) { event.preventDefault(); return; } if (event.key === 'Enter') { event.preventDefault(); applySearch(); } }} />
        <Button type="submit">Search</Button>
        {searchText && <Button type="button" variant="outline" onClick={() => { setSearchText(''); applySearch(''); }}>Clear</Button>}
      </form>
      <div className="tag-filter">
        <select aria-label="Tag filter mode" value={tagMode} onChange={(event) => setTagMode(event.target.value === 'exclude' ? 'exclude' : 'include')}>
          <option value="include">Include all</option><option value="exclude">Exclude</option>
        </select>
        <Input list="tag-suggestions" aria-label="Filter by tag" placeholder="Type a tag and press Enter" value={tagInput}
          onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) { return; } if (event.key === 'Enter') { event.preventDefault(); addFilterTag(); } }} />
        <datalist id="tag-suggestions">{(tagsQuery.data ?? []).map((tag) => <option key={tag} value={tag} />)}</datalist>
        <Button type="button" variant="outline" onClick={addFilterTag}>Add tag</Button>
      </div>
      <div className="chips">
        {[...includeTags.map((tag) => ({ tag, mode: 'include' as const })), ...excludeTags.map((tag) => ({ tag, mode: 'exclude' as const }))].map(({ tag, mode }) => (
          <button type="button" key={`${mode}:${tag}`} className="filter-chip" onClick={() => { (mode === 'include' ? setIncludeTags : setExcludeTags)((tags) => tags.filter((item) => item !== tag)); setOffset(0); }}>
            {mode === 'include' ? '＋' : '−'} {tag} ×
          </button>
        ))}
      </div>
      <select aria-label="Root" value={rootId} onChange={(event) => { setRootId(event.target.value); setOffset(0); }}>
        <option value="">All roots</option>
        {(rootsQuery.data ?? []).map((root) => <option key={root.id} value={root.id}>{root.label}</option>)}
      </select>
      <select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }}>
        <option value="active">Active</option><option value="missing">Missing</option>
      </select>
      <select aria-label="Gallery binding source" value={ehBindSource} onChange={(event) => { setEhBindSource(event.target.value === 'auto' ? 'auto' : ''); setOffset(0); }}>
        <option value="">All gallery bindings</option><option value="auto">Auto-matched only</option>
      </select>
      <select aria-label="Sort entries" value={sort} onChange={(event) => { setSort(event.target.value); setOffset(0); }}>
        <option value="added">Date added</option><option value="title">Title</option><option value="openCount">Open count</option><option value="lastOpened">Last opened</option>
      </select>
      <Button type="button" variant="outline" onClick={() => void queryClient.refetchQueries({ queryKey: ['server', serverOrigin], type: 'active' })}>Refresh</Button>
    </div>

    {entriesQuery.isError ? <div className="empty notice error" role="alert">Could not load library: {entriesQuery.error instanceof Error ? entriesQuery.error.message : String(entriesQuery.error)}</div>
      : !connected || entries.length === 0 ? <LibraryEmptyState connected={connected} offset={offset} />
      : <div className="book-grid" aria-busy={entriesQuery.isFetching}>
        {entries.map((entry) => <LibraryBookCard key={entry.id} entry={entry} selected={selectedIds.includes(entry.id)} disabled={batchBusy || entriesQuery.isPlaceholderData} onToggle={() => toggleSelected(entry.id)} onSelect={() => selectEntry(entry)} />)}
      </div>}

    {(total > 0 || offset > 0) && <div className="pagination">
      {entries.length > 0 && <span className="muted">Showing {offset + 1}–{Math.min(offset + entries.length, total)} of {total}</span>}
      <Button type="button" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</Button>
      <Button type="button" variant="outline" disabled={offset + entries.length >= total} onClick={() => setOffset(offset + pageSize)}>Next</Button>
    </div>}
    <BookDetailPanel serverOrigin={serverOrigin} />
  </main>;
}
