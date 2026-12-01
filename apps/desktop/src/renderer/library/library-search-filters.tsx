import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select.js';
import { useRefreshServer, useRoots } from '../api/roots.js';
import { galleryBindingFilters } from '../domain/library-state.js';
import type { GalleryBindingFilter } from '../domain/library-state.js';
import { LibraryTagFilter } from './library-tag-filter.js';
import type { LibrarySearch } from './library-search.js';

export function LibrarySearchFilters({
  serverOrigin,
  connected,
  search,
  locationKey,
  historyTraversalKey,
  onChange,
}: {
  serverOrigin: string;
  connected: boolean;
  search: LibrarySearch;
  locationKey?: string;
  historyTraversalKey?: string;
  onChange: (next: Partial<LibrarySearch>, replace?: boolean) => void;
}) {
  const currentLocationKey = locationKey ?? '';
  const searchEdit = useRef<{ committed: boolean } | null>(null);
  const [draftSearch, setDraftSearch] = useState({
    appliedQuery: search.q,
    value: search.q,
    locationKey: currentLocationKey,
  });
  if (draftSearch.locationKey !== currentLocationKey || draftSearch.appliedQuery !== search.q) {
    const historyTraversal = historyTraversalKey === currentLocationKey;
    const queryChanged = draftSearch.appliedQuery !== search.q;
    const ownNavigation =
      !historyTraversal && queryChanged && draftSearch.value.trim() === search.q;
    if (historyTraversal || queryChanged) {
      setDraftSearch(
        ownNavigation
          ? { ...draftSearch, appliedQuery: search.q, locationKey: currentLocationKey }
          : { appliedQuery: search.q, value: search.q, locationKey: currentLocationKey },
      );
    } else {
      setDraftSearch({ ...draftSearch, locationKey: currentLocationKey });
    }
  }
  const searchText = draftSearch.appliedQuery === search.q ? draftSearch.value : search.q;
  const setSearchText = (value: string) => {
    searchEdit.current ??= { committed: false };
    setDraftSearch({ appliedQuery: search.q, value, locationKey: currentLocationKey });
  };
  const [composing, setComposing] = useState(false);
  const rootsQuery = useRoots(serverOrigin, connected);
  const refreshServer = useRefreshServer(serverOrigin);
  const applyQuery = useCallback(
    (value: string) => {
      const q = value.trim();
      if (q === search.q) {
        return;
      }
      const replace = searchEdit.current?.committed ?? false;
      if (searchEdit.current) {
        searchEdit.current.committed = true;
      }
      onChange({ q, offset: 0 }, replace);
    },
    [onChange, search.q],
  );

  useEffect(() => {
    if (historyTraversalKey === currentLocationKey) {
      searchEdit.current = null;
    }
  }, [currentLocationKey, historyTraversalKey]);

  useEffect(() => {
    if (composing) {
      return;
    }
    const timer = setTimeout(() => {
      applyQuery(searchText);
    }, 200);
    return () => clearTimeout(timer);
  }, [applyQuery, searchText, composing]);

  const applyGalleryBindingFilter = (selection: GalleryBindingFilter) => {
    onChange({ ...galleryBindingFilters(selection), offset: 0 });
  };
  const applySearch = (value = searchText) => {
    const q = value.trim();
    if (q === search.q) {
      if (search.offset !== 0) {
        onChange({ q, offset: 0 });
      }
    } else {
      applyQuery(q);
    }
    searchEdit.current = null;
  };

  return (
    <div className="mb-4">
      <form
        className="mb-2.5 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          applySearch();
        }}
      >
        <Input
          className="min-w-[180px] flex-1"
          aria-label="Search titles and filenames"
          placeholder="Search titles and filenames"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          onBlur={() => {
            searchEdit.current = null;
          }}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={(event) => {
            const value = event.currentTarget.value;
            setComposing(false);
            setSearchText(value);
            applySearch(value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (composing || event.nativeEvent.isComposing)) {
              event.preventDefault();
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              applySearch();
            }
          }}
        />
        <Button type="submit">Search</Button>
        {searchText && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchText('');
              applySearch('');
            }}
          >
            Clear
          </Button>
        )}
      </form>
      <LibraryTagFilter
        serverOrigin={serverOrigin}
        connected={connected}
        search={search}
        onChange={onChange}
      />
      <div className="my-2 flex flex-wrap gap-2">
        {[
          ...search.includeTags.map((tag) => ({ tag, mode: 'include' as const })),
          ...search.excludeTags.map((tag) => ({ tag, mode: 'exclude' as const })),
        ].map(({ tag, mode }) => (
          <Button
            type="button"
            key={`${mode}:${tag}`}
            variant="outline"
            className="h-auto shrink whitespace-normal cursor-pointer gap-1.5 rounded-lg border-border bg-card px-3 py-2 text-base leading-[normal] font-normal text-card-foreground [font-family:inherit] shadow-none hover:bg-card hover:text-card-foreground"
            onClick={() =>
              onChange({
                [mode === 'include' ? 'includeTags' : 'excludeTags']: (mode === 'include'
                  ? search.includeTags
                  : search.excludeTags
                ).filter((item) => item !== tag),
                offset: 0,
              })
            }
          >
            {mode === 'include' ? '＋' : '−'} {tag} ×
          </Button>
        ))}
      </div>
      <div className="my-2 flex flex-wrap items-center gap-2">
        <Select
          value={search.rootId || 'all'}
          onValueChange={(value) => onChange({ rootId: value === 'all' ? '' : value, offset: 0 })}
        >
          <SelectTrigger aria-label="Root" className="h-8 w-auto min-w-32 px-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roots</SelectItem>
            {(rootsQuery.data ?? []).map((root) => (
              <SelectItem key={root.id} value={root.id}>
                {root.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={search.status}
          onValueChange={(value) =>
            onChange({ status: value === 'missing' ? 'missing' : 'active', offset: 0 })
          }
        >
          <SelectTrigger aria-label="Status" className="h-8 w-auto min-w-24 px-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="missing">Missing</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={search.ehBindSource || 'all'}
          onValueChange={(value) => applyGalleryBindingFilter(value === 'auto' ? 'auto' : 'all')}
        >
          <SelectTrigger aria-label="Gallery binding source" className="h-8 w-auto min-w-40 px-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All gallery bindings</SelectItem>
            <SelectItem value="auto">Auto-matched only</SelectItem>
          </SelectContent>
        </Select>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={search.unbound}
            onChange={(event) => {
              applyGalleryBindingFilter(event.target.checked ? 'unbound' : 'all');
            }}
          />{' '}
          Unbound gallery
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={search.hasIndexError}
            onChange={(event) => onChange({ hasIndexError: event.target.checked, offset: 0 })}
          />{' '}
          Indexing errors
        </label>
        <Select
          value={search.sort}
          onValueChange={(value) => {
            const sort =
              value === 'title' || value === 'openCount' || value === 'lastOpened'
                ? value
                : 'added';
            onChange({ sort, offset: 0 });
          }}
        >
          <SelectTrigger aria-label="Sort entries" className="h-8 w-auto min-w-32 px-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="added">Date added</SelectItem>
            <SelectItem value="title">Title</SelectItem>
            <SelectItem value="openCount">Open count</SelectItem>
            <SelectItem value="lastOpened">Last opened</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={search.order || 'default'}
          onValueChange={(value) => {
            onChange({ order: value === 'asc' || value === 'desc' ? value : '', offset: 0 });
          }}
        >
          <SelectTrigger aria-label="Sort order" className="h-8 w-auto min-w-32 px-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Default order</SelectItem>
            <SelectItem value="asc">Ascending</SelectItem>
            <SelectItem value="desc">Descending</SelectItem>
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" onClick={() => void refreshServer()}>
          Refresh
        </Button>
      </div>
    </div>
  );
}
