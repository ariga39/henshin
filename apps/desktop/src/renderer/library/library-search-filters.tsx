import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { useRefreshServer, useRoots } from '../api/roots.js';
import { galleryBindingFilters } from '../domain/library-state.js';
import type { GalleryBindingFilter } from '../domain/library-state.js';
import { LibraryTagFilter } from './library-tag-filter.js';
import type { LibrarySearch } from './library-search.js';

export function LibrarySearchFilters({ serverOrigin, connected, search, locationKey, historyTraversalKey, onChange }: {
  serverOrigin: string; connected: boolean; search: LibrarySearch; locationKey?: string; historyTraversalKey?: string; onChange: (next: Partial<LibrarySearch>, replace?: boolean) => void;
}) {
  const currentLocationKey = locationKey ?? '';
  const searchEdit = useRef<{ committed: boolean } | null>(null);
  const pendingDraftQuery = useRef<string | null>(null);
  const [draftSearch, setDraftSearch] = useState({ appliedQuery: search.q, value: search.q, locationKey: currentLocationKey });
  if (draftSearch.locationKey !== currentLocationKey || draftSearch.appliedQuery !== search.q) {
    const historyTraversal = historyTraversalKey === currentLocationKey;
    const queryChanged = draftSearch.appliedQuery !== search.q;
    const ownNavigation = !historyTraversal && queryChanged && pendingDraftQuery.current === search.q;
    if (historyTraversal || queryChanged) {
      pendingDraftQuery.current = null;
      setDraftSearch(ownNavigation
        ? { ...draftSearch, appliedQuery: search.q, locationKey: currentLocationKey }
        : { appliedQuery: search.q, value: search.q, locationKey: currentLocationKey });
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
  const applyQuery = useCallback((value: string) => {
    const q = value.trim();
    if (q === search.q) { return; }
    const replace = searchEdit.current?.committed ?? false;
    if (searchEdit.current) { searchEdit.current.committed = true; }
    pendingDraftQuery.current = q;
    onChange({ q, offset: 0 }, replace);
  }, [onChange, search.q]);

  useEffect(() => {
    if (historyTraversalKey === currentLocationKey) { searchEdit.current = null; }
  }, [currentLocationKey, historyTraversalKey]);

  useEffect(() => {
    if (composing) { return; }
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
      if (search.offset !== 0) { onChange({ q, offset: 0 }); }
    } else {
      applyQuery(q);
    }
    searchEdit.current = null;
  };

  return <div className="mb-[18px]">
    <form className="mb-[10px] flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); applySearch(); }}>
      <Input className="min-w-[180px] flex-1" aria-label="Search titles and filenames" placeholder="Search titles and filenames" value={searchText}
        onChange={(event) => setSearchText(event.target.value)}
        onBlur={() => { searchEdit.current = null; }}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={(event) => { const value = event.currentTarget.value; setComposing(false); setSearchText(value); applySearch(value); }}
        onKeyDown={(event) => { if (event.key === 'Enter' && (composing || event.nativeEvent.isComposing)) { event.preventDefault(); return; } if (event.key === 'Enter') { event.preventDefault(); applySearch(); } }} />
      <Button type="submit">Search</Button>
      {searchText && <Button type="button" variant="outline" onClick={() => { setSearchText(''); applySearch(''); }}>Clear</Button>}
    </form>
    <LibraryTagFilter serverOrigin={serverOrigin} connected={connected} search={search} onChange={onChange} />
    <div className="my-2 flex flex-wrap gap-[7px]">
      {[...search.includeTags.map((tag) => ({ tag, mode: 'include' as const })), ...search.excludeTags.map((tag) => ({ tag, mode: 'exclude' as const }))].map(({ tag, mode }) => (
        <Button type="button" key={`${mode}:${tag}`} variant="outline" className="h-auto shrink whitespace-normal cursor-pointer gap-[6px] rounded-lg border-[#d8d4cd] bg-white px-[13px] py-[9px] text-base leading-[normal] font-normal text-[#23211f] [font-family:inherit] shadow-none hover:bg-white hover:text-[#23211f]" onClick={() => onChange({ [mode === 'include' ? 'includeTags' : 'excludeTags']: (mode === 'include' ? search.includeTags : search.excludeTags).filter((item) => item !== tag), offset: 0 })}>
          {mode === 'include' ? '＋' : '−'} {tag} ×
        </Button>
      ))}
    </div>
    <select className="[font:inherit]" aria-label="Root" value={search.rootId} onChange={(event) => onChange({ rootId: event.target.value, offset: 0 })}>
      <option value="">All roots</option>{(rootsQuery.data ?? []).map((root) => <option key={root.id} value={root.id}>{root.label}</option>)}
    </select>
    <select className="[font:inherit]" aria-label="Status" value={search.status} onChange={(event) => onChange({ status: event.target.value === 'missing' ? 'missing' : 'active', offset: 0 })}>
      <option value="active">Active</option><option value="missing">Missing</option>
    </select>
    <select className="[font:inherit]" aria-label="Gallery binding source" value={search.ehBindSource} onChange={(event) => applyGalleryBindingFilter(event.target.value === 'auto' ? 'auto' : 'all')}>
      <option value="">All gallery bindings</option><option value="auto">Auto-matched only</option>
    </select>
    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={search.unbound} onChange={(event) => { applyGalleryBindingFilter(event.target.checked ? 'unbound' : 'all'); }} /> Unbound gallery</label>
    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={search.hasIndexError} onChange={(event) => onChange({ hasIndexError: event.target.checked, offset: 0 })} /> Indexing errors</label>
    <select className="[font:inherit]" aria-label="Sort entries" value={search.sort} onChange={(event) => {
      const value = event.target.value;
      const sort = value === 'title' || value === 'openCount' || value === 'lastOpened' ? value : 'added';
      onChange({ sort, offset: 0 });
    }}>
      <option value="added">Date added</option><option value="title">Title</option><option value="openCount">Open count</option><option value="lastOpened">Last opened</option>
    </select>
    <select className="[font:inherit]" aria-label="Sort order" value={search.order} onChange={(event) => {
      const value = event.target.value;
      onChange({ order: value === 'asc' || value === 'desc' ? value : '', offset: 0 });
    }}>
      <option value="">Default order</option><option value="asc">Ascending</option><option value="desc">Descending</option>
    </select>
    <Button type="button" variant="outline" onClick={() => void refreshServer()}>Refresh</Button>
  </div>;
}
