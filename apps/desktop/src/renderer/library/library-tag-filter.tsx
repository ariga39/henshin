import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { addLibraryTagFilter } from './library-browse-state.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { Popover, PopoverAnchor, PopoverContent } from '../../components/ui/popover.js';
import { tagSuggestionsQueryOptions } from '../domain/query-options.js';
import { isComposingEnter } from '../domain/library-state.js';
import { displayedSuggestions, keepSuggestionVisible, nextSuggestionIndex } from './library-tag-filter-state.js';

const noSuggestions: Array<string> = [];

export function LibraryTagFilter({ serverOrigin, connected }: { serverOrigin: string; connected: boolean }) {
  const store = useStore();
  const [tagInput, setTagInput] = useState('');
  const [tagMode, setTagMode] = useState<'include' | 'exclude'>('include');
  const [debouncedTagInput, setDebouncedTagInput] = useState('');
  const [composing, setComposing] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const suggestionListId = useId();
  const suggestionListRef = useRef<HTMLDivElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const normalizedInput = tagInput.trim();
  const suggestionsReady = !composing && normalizedInput.length > 0 && normalizedInput === debouncedTagInput;
  const popupOpen = popoverOpen && !composing;
  const suggestionsQuery = useQuery({
    ...tagSuggestionsQueryOptions(serverOrigin, suggestionsReady ? debouncedTagInput : ''),
    enabled: connected && Boolean(serverOrigin) && popupOpen && suggestionsReady,
  });
  const suggestions = suggestionsQuery.data ?? noSuggestions;
  const visibleSuggestions = displayedSuggestions(
    popupOpen,
    suggestionsReady,
    suggestionsQuery.isFetching,
    suggestionsQuery.isError,
    suggestions,
  );

  useEffect(() => {
    if (composing || !normalizedInput) { return; }
    const timer = setTimeout(() => setDebouncedTagInput(normalizedInput), 200);
    return () => clearTimeout(timer);
  }, [normalizedInput, composing]);

  useLayoutEffect(() => {
    const list = suggestionListRef.current;
    const option = activeOptionRef.current;
    if (list && option) { keepSuggestionVisible(list, option); }
  }, [activeSuggestion]);

  const changePopoverOpen = (open: boolean) => {
    setPopoverOpen(open);
    if (!open) { setActiveSuggestion(-1); }
  };

  const addTag = (value = tagInput) => {
    const tag = value.trim();
    if (tag) { addLibraryTagFilter(store, tag, tagMode); }
    setTagInput('');
    setDebouncedTagInput('');
    changePopoverOpen(false);
    setActiveSuggestion(-1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposingEnter(event.key, composing || event.nativeEvent.isComposing, event.nativeEvent.keyCode)) { return; }
    if (composing || event.nativeEvent.isComposing) { return; }
    if (event.key === 'ArrowDown' && visibleSuggestions.length) {
      event.preventDefault();
      setPopoverOpen(true);
      setActiveSuggestion((index) => nextSuggestionIndex(index, 'ArrowDown', visibleSuggestions.length));
    } else if (event.key === 'ArrowUp' && visibleSuggestions.length) {
      event.preventDefault();
      setPopoverOpen(true);
      setActiveSuggestion((index) => nextSuggestionIndex(index, 'ArrowUp', visibleSuggestions.length));
    } else if (event.key === 'Escape') {
      changePopoverOpen(false);
    } else if (event.key === 'Tab') {
      changePopoverOpen(false);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (visibleSuggestions[activeSuggestion]) {
        addTag(visibleSuggestions[activeSuggestion]);
      } else {
        addTag();
      }
    }
  };

  return <div className="mb-[10px] flex items-center gap-2">
    <select className="[font:inherit]" aria-label="Tag filter mode" value={tagMode} onChange={(event) => setTagMode(event.target.value === 'exclude' ? 'exclude' : 'include')}>
      <option value="include">Include all</option><option value="exclude">Exclude</option>
    </select>
    <Popover open={popupOpen} onOpenChange={changePopoverOpen}>
      <PopoverAnchor asChild>
        <Input className="min-w-[180px] flex-1" role="combobox" aria-autocomplete="list" aria-expanded={popoverOpen && !composing}
          aria-controls={suggestionListId} aria-activedescendant={visibleSuggestions[activeSuggestion] ? `${suggestionListId}-option-${activeSuggestion}` : undefined}
          aria-label="Filter by tag" placeholder="Type a tag and press Enter" value={tagInput}
          onFocus={() => setPopoverOpen(true)}
          onChange={(event) => { setTagInput(event.target.value); setActiveSuggestion(-1); if (event.target.value.trim()) { setPopoverOpen(true); } else { changePopoverOpen(false); setDebouncedTagInput(''); } }}
          onCompositionStart={() => { setComposing(true); setActiveSuggestion(-1); setDebouncedTagInput(''); }}
          onCompositionEnd={(event) => { setTagInput(event.currentTarget.value); setComposing(false); setPopoverOpen(true); }}
          onKeyDown={handleKeyDown} />
      </PopoverAnchor>
      <PopoverContent role="listbox" id={suggestionListId} aria-label="Tag suggestions" className="w-[var(--radix-popover-trigger-width)] min-w-[240px] bg-card text-card-foreground"
        ref={suggestionListRef} onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}>
        {!normalizedInput ? <div className="px-3 py-2 text-sm text-muted-foreground">Type to search tags</div>
          : !suggestionsReady || suggestionsQuery.isFetching ? <div className="px-3 py-2 text-sm text-muted-foreground">Searching tags…</div>
            : suggestionsQuery.isError ? <div className="px-3 py-2 text-sm text-destructive">Could not load suggestions. Your typed tag can still be added.</div>
              : visibleSuggestions.length ? visibleSuggestions.map((tag, index) => <button type="button" role="option" aria-selected={activeSuggestion === index}
                id={`${suggestionListId}-option-${index}`} key={tag} className={`block w-full rounded-sm px-3 py-2 text-left text-sm hover:bg-accent ${activeSuggestion === index ? 'bg-accent' : ''}`}
                ref={activeSuggestion === index ? activeOptionRef : undefined}
                onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveSuggestion(index)} onClick={() => addTag(tag)}>{tag}</button>)
                : <div className="px-3 py-2 text-sm text-muted-foreground">No matching tags</div>}
      </PopoverContent>
    </Popover>
    <Button type="button" variant="outline" onClick={() => addTag()}>Add tag</Button>
  </div>;
}
