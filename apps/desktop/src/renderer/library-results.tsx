import React, { useEffect } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useRouteContext } from '@tanstack/react-router';
import { batchSelectedIdsAtom, ehBatchProgressAtom } from './library-batch-state.js';
import { bookDetailSessionAtom, entryDraftAtom } from './book-detail-state.js';
import { activateBookSelection } from './book-detail-actions.js';
import { libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom } from './library-browse-state.js';
import { Button } from '../components/ui/button.js';
import { entriesQueryOptions } from './queryOptions.js';
import type { LibraryListEntry } from './queryOptions.js';
import { currentLibraryFilters, effectiveTitle, libraryPageSize } from './libraryState.js';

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

export function LibraryResults({ serverOrigin, connected }: { serverOrigin: string; connected: boolean }) {
  const { confirmDraftDiscard } = useRouteContext({ from: '__root__' });
  const store = useStore();
  const setEntryDraft = useSetAtom(entryDraftAtom);
  const [selectedIds, setSelectedIds] = useAtom(batchSelectedIdsAtom);
  const batchProgress = useAtomValue(ehBatchProgressAtom);
  const query = useAtomValue(libraryQueryAtom);
  const includeTags = useAtomValue(libraryIncludeTagsAtom);
  const excludeTags = useAtomValue(libraryExcludeTagsAtom);
  const rootId = useAtomValue(libraryRootIdAtom);
  const status = useAtomValue(libraryStatusAtom);
  const sort = useAtomValue(librarySortAtom);
  const [offset, setOffset] = useAtom(libraryOffsetAtom);
  const ehBindSource = useAtomValue(libraryEhBindSourceAtom);
  const filters = currentLibraryFilters({ query, includeTags, excludeTags, rootId, status, sort, offset, ehBindSource });
  const entriesQuery = useQuery({ ...entriesQueryOptions(serverOrigin, filters), enabled: connected && Boolean(serverOrigin), placeholderData: keepPreviousData });
  const entries = entriesQuery.data?.entries ?? [];
  const total = entriesQuery.data?.total ?? 0;

  useEffect(() => {
    if (!entriesQuery.isPlaceholderData && entriesQuery.data) {
      const pageIds = new Set(entriesQuery.data.entries.map((entry) => entry.id));
      const nextIds = selectedIds.filter((id) => pageIds.has(id));
      if (nextIds.length !== selectedIds.length) { setSelectedIds(nextIds); }
    }
  }, [entriesQuery.data, entriesQuery.isPlaceholderData, selectedIds, setSelectedIds]);

  const toggleSelected = (entryId: string) => setSelectedIds(
    selectedIds.includes(entryId) ? selectedIds.filter((id) => id !== entryId) : [...selectedIds, entryId],
  );
  const batchBusy = Boolean(batchProgress?.running);
  const selectEntry = (entry: LibraryListEntry) => {
    if (entry.id === store.get(bookDetailSessionAtom).entryId || !confirmDraftDiscard()) { return; }
    activateBookSelection(store, serverOrigin, entry.id);
    setEntryDraft(null);
  };

  return <>
    {entriesQuery.isError ? <div className="empty notice error" role="alert">Could not load library: {entriesQuery.error instanceof Error ? entriesQuery.error.message : String(entriesQuery.error)}</div>
      : !connected || entries.length === 0 ? <LibraryEmptyState connected={connected} offset={offset} />
      : <div className="book-grid" aria-busy={entriesQuery.isFetching}>
        {entries.map((entry) => <LibraryBookCard key={entry.id} entry={entry} selected={selectedIds.includes(entry.id)} disabled={batchBusy || entriesQuery.isPlaceholderData} onToggle={() => toggleSelected(entry.id)} onSelect={() => selectEntry(entry)} />)}
      </div>}

    {(total > 0 || offset > 0) && <div className="pagination">
      {entries.length > 0 && <span className="muted">Showing {offset + 1}–{Math.min(offset + entries.length, total)} of {total}</span>}
      <Button type="button" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - libraryPageSize))}>Previous</Button>
      <Button type="button" variant="outline" disabled={offset + entries.length >= total} onClick={() => setOffset(offset + libraryPageSize)}>Next</Button>
    </div>}
  </>;
}
