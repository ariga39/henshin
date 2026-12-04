import React, { useEffect } from 'react';
import { useAtom, useStore } from 'jotai';
import { batchSelectedIdsAtom } from './library-batch-state.js';
import { useEhJob } from '../api/eh-jobs.js';
import {
  captureBookDetailOriginAction,
  isCurrentBookDetailAction,
} from '../detail/book-detail-actions.js';
import { addLibraryTagFilter } from './library-browse-state.js';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { useEntries } from '../api/books.js';
import type { LibraryListEntry } from '../api/queries.js';
import { effectiveTitle, libraryPageSize } from '../domain/library-state.js';
import { coverUrl } from '../../shared/coverUrl.js';
import { useOpenBook } from '../detail/use-open-book.js';
import { libraryFiltersFromSearch } from './library-search.js';
import type { LibrarySearch } from './library-search.js';

export function LibraryEmptyState({ connected, offset }: { connected: boolean; offset: number }) {
  return (
    <div className="p-12 text-center text-muted-foreground">
      {!connected
        ? 'Connect to your Henshin server in Settings to load your library.'
        : offset > 0
          ? 'No books on this page.'
          : 'No entries found. Try another search or filter, or add and scan a root under Roots & Scans.'}
    </div>
  );
}

export function LibraryBookCard({
  entry,
  selected,
  active,
  disabled,
  opening,
  onToggle,
  onSelect,
  onTagClick,
  onOpen,
  coverSrc,
}: {
  entry: LibraryListEntry;
  selected: boolean;
  active?: boolean;
  disabled: boolean;
  opening?: boolean;
  onToggle: () => void;
  onSelect: () => void;
  onTagClick: (tag: string) => void;
  onOpen: () => void;
  coverSrc?: string;
}) {
  return (
    <article
      className={`overflow-hidden rounded-xl border bg-white ${active ? 'border-primary ring-2 ring-primary' : 'border-border'}`}
    >
      <label
        className="flex items-center gap-1.5 px-[10px] py-2 text-xs leading-[normal] text-muted-foreground"
        onClick={(event) => event.stopPropagation()}
      >
        <input
          type="checkbox"
          aria-label={`Select ${entry.effectiveTitle || effectiveTitle(entry)}`}
          checked={selected}
          disabled={disabled}
          onChange={onToggle}
        />{' '}
        Select
      </label>
      <button
        type="button"
        id={`library-detail-trigger-${entry.id}`}
        aria-pressed={active}
        aria-label={`Show details for ${entry.effectiveTitle || effectiveTitle(entry)}`}
        onClick={onSelect}
        className="block w-full appearance-none cursor-pointer rounded-none border-0 bg-transparent p-0 text-left font-[inherit] text-inherit shadow-none focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-primary"
      >
        {entry.coverKey ? (
          <img
            className="h-[220px] w-full bg-muted object-cover"
            src={coverSrc ?? coverUrl(entry.coverKey)}
            alt=""
          />
        ) : (
          <div
            className="grid h-[220px] place-items-center bg-muted text-xs leading-[normal] text-muted-foreground"
            aria-hidden="true"
          >
            No cover
          </div>
        )}
        <div className="p-[11px]">
          <h3 className="m-0 mb-2 text-sm leading-[1.35]">
            {entry.effectiveTitle || effectiveTitle(entry)}
          </h3>
          {entry.ehBindSource === 'auto' && <Badge>Auto-matched</Badge>}
          {entry.indexError && <Badge>Index failed</Badge>}
          {entry.status === 'missing' && <Badge>Missing</Badge>}
          <div className="text-xs leading-[normal] text-muted-foreground">
            {!entry.coverKey && entry.pageCount === 0 && entry.indexError
              ? 'Indexing failed'
              : `${entry.pageCount} pages`}{' '}
            · Opened {entry.openCount}×
          </div>
        </div>
      </button>
      {!!entry.tags?.length && (
        <div
          className="flex flex-wrap items-center gap-1 px-[11px] pb-[11px]"
          aria-label="Filter by tag"
        >
          {entry.tags.slice(0, 4).map((tag) => (
            <Button
              key={tag}
              type="button"
              variant="outline"
              size="xs"
              className="h-auto max-w-full whitespace-normal rounded-full px-2 py-1 text-[11px] leading-tight"
              aria-label={`Filter by ${tag}`}
              onClick={(event) => {
                event.stopPropagation();
                onTagClick(tag);
              }}
            >
              {tag}
            </Button>
          ))}
          {entry.tags.length > 4 && (
            <span className="text-xs text-muted-foreground">+{entry.tags.length - 4}</span>
          )}
        </div>
      )}
      <div className="px-[11px] pb-[11px]">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full"
          aria-label={`Open ${entry.effectiveTitle || effectiveTitle(entry)} in default reader`}
          disabled={disabled || opening}
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          {opening ? 'Opening…' : 'Open'}
        </Button>
      </div>
    </article>
  );
}

export function LibraryResults({
  serverOrigin,
  connected,
  search,
  onChange,
  resolveCoverUrl,
}: {
  serverOrigin: string;
  connected: boolean;
  search: LibrarySearch;
  onChange: (next: Partial<LibrarySearch>) => void;
  resolveCoverUrl?: (key: string) => string;
}) {
  const store = useStore();
  const [selectedIds, setSelectedIds] = useAtom(batchSelectedIdsAtom);
  const jobQuery = useEhJob(serverOrigin, connected);
  const filters = libraryFiltersFromSearch(search);
  const offset = search.offset;
  const entriesQuery = useEntries(serverOrigin, filters, connected, true);
  const entries = entriesQuery.data?.entries ?? [];
  const total = entriesQuery.data?.total ?? 0;

  useEffect(() => {
    if (!entriesQuery.isPlaceholderData && entriesQuery.data) {
      const pageIds = new Set(entriesQuery.data.entries.map((entry) => entry.id));
      const nextIds = selectedIds.filter((id) => pageIds.has(id));
      if (nextIds.length !== selectedIds.length) {
        setSelectedIds(nextIds);
      }
    }
  }, [entriesQuery.data, entriesQuery.isPlaceholderData, selectedIds, setSelectedIds]);

  const toggleSelected = (entryId: string) =>
    setSelectedIds(
      selectedIds.includes(entryId)
        ? selectedIds.filter((id) => id !== entryId)
        : [...selectedIds, entryId],
    );
  const batchBusy = jobQuery.data?.job?.status === 'running';
  const opening = useOpenBook();
  const selectEntry = (entry: LibraryListEntry) => {
    if (entry.id !== search.book) {
      onChange({ book: entry.id });
    }
  };

  return (
    <>
      {entriesQuery.isError ? (
        <div
          className="my-3 rounded-lg bg-destructive-surface p-12 text-center text-destructive"
          role="alert"
        >
          Could not load library:{' '}
          {entriesQuery.error instanceof Error
            ? entriesQuery.error.message
            : String(entriesQuery.error)}
        </div>
      ) : entriesQuery.isPending && connected ? (
        <div className="p-12 text-center text-muted-foreground" role="status">
          Loading library…
        </div>
      ) : !connected || entries.length === 0 ? (
        <LibraryEmptyState connected={connected} offset={offset} />
      ) : (
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-[17px]"
          aria-busy={entriesQuery.isFetching}
        >
          {entries.map((entry) => (
            <LibraryBookCard
              key={entry.id}
              entry={entry}
              coverSrc={entry.coverKey ? resolveCoverUrl?.(entry.coverKey) : undefined}
              selected={selectedIds.includes(entry.id)}
              active={search.book === entry.id}
              disabled={batchBusy || entriesQuery.isPlaceholderData}
              opening={opening.isPending && opening.variables?.bookId === entry.id}
              onToggle={() => toggleSelected(entry.id)}
              onSelect={() => selectEntry(entry)}
              onTagClick={(tag) => onChange(addLibraryTagFilter(search, tag))}
              onOpen={() => {
                const scope = captureBookDetailOriginAction(serverOrigin);
                void opening.open({
                  origin: serverOrigin,
                  bookId: entry.id,
                  isCurrent: () => isCurrentBookDetailAction(store, scope),
                });
              }}
            />
          ))}
        </div>
      )}

      {(total > 0 || offset > 0) && (
        <div className="flex items-center justify-end gap-[10px] py-4">
          {entries.length > 0 && (
            <span className="text-xs leading-[normal] text-muted-foreground">
              Showing {offset + 1}–{Math.min(offset + entries.length, total)} of {total}
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={offset === 0}
            onClick={() => onChange({ offset: Math.max(0, offset - libraryPageSize) })}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={offset + entries.length >= total}
            onClick={() => onChange({ offset: offset + libraryPageSize })}
          >
            Next
          </Button>
        </div>
      )}
    </>
  );
}
