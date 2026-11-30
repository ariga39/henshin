import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom, useSetAtom } from 'jotai';
import { libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryHasIndexErrorAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryOrderAtom, libraryQueryAtom, libraryRootIdAtom, librarySearchTextAtom, librarySortAtom, libraryStatusAtom, libraryUnboundAtom } from './library-browse-state.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { rootsQueryOptions, tagsQueryOptions } from '../domain/query-options.js';
import { galleryBindingFilters, isComposingEnter } from '../domain/library-state.js';
import type { GalleryBindingFilter } from '../domain/library-state.js';

export function LibrarySearchFilters({ serverOrigin, connected }: { serverOrigin: string; connected: boolean }) {
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useAtom(librarySearchTextAtom);
  const [query, setQuery] = useAtom(libraryQueryAtom);
  const [includeTags, setIncludeTags] = useAtom(libraryIncludeTagsAtom);
  const [excludeTags, setExcludeTags] = useAtom(libraryExcludeTagsAtom);
  const [rootId, setRootId] = useAtom(libraryRootIdAtom);
  const [status, setStatus] = useAtom(libraryStatusAtom);
  const [sort, setSort] = useAtom(librarySortAtom);
  const [order, setOrder] = useAtom(libraryOrderAtom);
  const setOffset = useSetAtom(libraryOffsetAtom);
  const [ehBindSource, setEhBindSource] = useAtom(libraryEhBindSourceAtom);
  const [unbound, setUnbound] = useAtom(libraryUnboundAtom);
  const [hasIndexError, setHasIndexError] = useAtom(libraryHasIndexErrorAtom);
  const [composing, setComposing] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [tagMode, setTagMode] = useState<'include' | 'exclude'>('include');
  const tagsQuery = useQuery({ ...tagsQueryOptions(serverOrigin), enabled: connected && Boolean(serverOrigin) });
  const rootsQuery = useQuery({ ...rootsQueryOptions(serverOrigin), enabled: connected && Boolean(serverOrigin) });

  const applyGalleryBindingFilter = (selection: GalleryBindingFilter) => {
    const next = galleryBindingFilters(selection);
    setEhBindSource(next.ehBindSource);
    setUnbound(next.unbound);
    setOffset(0);
  };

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

  return <div className="mb-[18px]">
    <form className="mb-[10px] flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); applySearch(); }}>
      <Input className="min-w-[180px] flex-1" aria-label="Search titles and filenames" placeholder="Search titles and filenames" value={searchText}
        onChange={(event) => setSearchText(event.target.value)}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={(event) => { const value = event.currentTarget.value; setComposing(false); setSearchText(value); applySearch(value); }}
        onKeyDown={(event) => { if (event.key === 'Enter' && (composing || event.nativeEvent.isComposing)) { event.preventDefault(); return; } if (event.key === 'Enter') { event.preventDefault(); applySearch(); } }} />
      <Button type="submit">Search</Button>
      {searchText && <Button type="button" variant="outline" onClick={() => { setSearchText(''); applySearch(''); }}>Clear</Button>}
    </form>
    <div className="mb-[10px] flex items-center gap-2">
      <select className="[font:inherit]" aria-label="Tag filter mode" value={tagMode} onChange={(event) => setTagMode(event.target.value === 'exclude' ? 'exclude' : 'include')}>
        <option value="include">Include all</option><option value="exclude">Exclude</option>
      </select>
      <Input className="min-w-[180px] flex-1" list="tag-suggestions" aria-label="Filter by tag" placeholder="Type a tag and press Enter" value={tagInput}
        onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (isComposingEnter(event.key, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) { return; } if (event.key === 'Enter') { event.preventDefault(); addFilterTag(); } }} />
      <datalist id="tag-suggestions">{(tagsQuery.data ?? []).map((tag) => <option key={tag} value={tag} />)}</datalist>
      <Button type="button" variant="outline" onClick={addFilterTag}>Add tag</Button>
    </div>
    <div className="my-2 flex flex-wrap gap-[7px]">
      {[...includeTags.map((tag) => ({ tag, mode: 'include' as const })), ...excludeTags.map((tag) => ({ tag, mode: 'exclude' as const }))].map(({ tag, mode }) => (
        <Button type="button" key={`${mode}:${tag}`} variant="outline" className="h-auto shrink whitespace-normal cursor-pointer gap-[6px] rounded-lg border-[#d8d4cd] bg-white px-[13px] py-[9px] text-base leading-[normal] font-normal text-[#23211f] [font-family:inherit] shadow-none hover:bg-white hover:text-[#23211f]" onClick={() => { (mode === 'include' ? setIncludeTags : setExcludeTags)((tags) => tags.filter((item) => item !== tag)); setOffset(0); }}>
          {mode === 'include' ? '＋' : '−'} {tag} ×
        </Button>
      ))}
    </div>
    <select className="[font:inherit]" aria-label="Root" value={rootId} onChange={(event) => { setRootId(event.target.value); setOffset(0); }}>
      <option value="">All roots</option>{(rootsQuery.data ?? []).map((root) => <option key={root.id} value={root.id}>{root.label}</option>)}
    </select>
    <select className="[font:inherit]" aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }}>
      <option value="active">Active</option><option value="missing">Missing</option>
    </select>
    <select className="[font:inherit]" aria-label="Gallery binding source" value={ehBindSource} onChange={(event) => { applyGalleryBindingFilter(event.target.value === 'auto' ? 'auto' : 'all'); }}>
      <option value="">All gallery bindings</option><option value="auto">Auto-matched only</option>
    </select>
    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={unbound} onChange={(event) => { applyGalleryBindingFilter(event.target.checked ? 'unbound' : 'all'); }} /> Unbound gallery</label>
    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={hasIndexError} onChange={(event) => { setHasIndexError(event.target.checked); setOffset(0); }} /> Indexing errors</label>
    <select className="[font:inherit]" aria-label="Sort entries" value={sort} onChange={(event) => { setSort(event.target.value); setOffset(0); }}>
      <option value="added">Date added</option><option value="title">Title</option><option value="openCount">Open count</option><option value="lastOpened">Last opened</option>
    </select>
    <select className="[font:inherit]" aria-label="Sort order" value={order} onChange={(event) => { const value = event.target.value; setOrder(value === 'asc' || value === 'desc' ? value : ''); setOffset(0); }}>
      <option value="">Default order</option><option value="asc">Ascending</option><option value="desc">Descending</option>
    </select>
    <Button type="button" variant="outline" onClick={() => void queryClient.refetchQueries({ queryKey: ['server', serverOrigin], type: 'active' })}>Refresh</Button>
  </div>;
}
