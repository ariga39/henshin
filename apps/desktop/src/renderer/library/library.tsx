import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useAtomValue } from 'jotai';
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { BookDetail } from '../detail/book-detail.js';
import { selectedEntryIdAtom } from '../detail/book-detail-state.js';
import { LibraryBatchToolbar } from './library-batch-toolbar.js';
import { LibraryResults } from './library-results.js';
import { LibrarySearchFilters } from './library-search-filters.js';
import type { ReaderProfile } from '../../shared/ipc.js';
import { validateLibrarySearch } from './library-search.js';
import type { LibrarySearch } from './library-search.js';
import { addLibraryTagFilter } from './library-browse-state.js';

export function LibraryPage({ serverOrigin, connected, tokenConfigured, readers, search }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean; readers: Array<ReaderProfile>; search: LibrarySearch }) {
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  const navigate = useNavigate({ from: '/library' });
  const router = useRouter();
  const locationKey = useRouterState({ select: (state) => state.location.state.key });
  const [historyTraversalKey, setHistoryTraversalKey] = useState<string>();
  const narrow = useSyncExternalStore(subscribeToNarrowWindow, isNarrowWindow, () => false);
  useEffect(() => router.history.subscribe(({ location, action }) => {
    setHistoryTraversalKey(action.type === 'BACK' || action.type === 'FORWARD' || action.type === 'GO' ? location.state.key : undefined);
  }), [router]);
  const changeSearch = useCallback((next: Partial<LibrarySearch>, replace = false) => {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace });
  }, [navigate]);
  const setOffset = useCallback((offset: number) => {
    const location = router.state.location;
    if (location.pathname !== '/library' || validateLibrarySearch(location.search).offset === offset) { return; }
    changeSearch({ offset }, true);
  }, [changeSearch, router]);
  return <main className="pt-6">
    <LibraryBatchToolbar serverOrigin={serverOrigin} connected={connected} tokenConfigured={tokenConfigured} search={search} />
    <LibrarySearchFilters serverOrigin={serverOrigin} connected={connected} search={search} locationKey={locationKey} historyTraversalKey={historyTraversalKey} onChange={changeSearch} />
    <div className={selectedEntryId ? 'grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.72fr)]' : undefined}>
      <div className={selectedEntryId ? 'min-w-0 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100vh-2rem)]' : undefined}>
      <BookDetail serverOrigin={serverOrigin} connected={connected} narrow={narrow} readers={readers} onFilterTag={(tag) => changeSearch(addLibraryTagFilter(search, tag))} getSearch={() => validateLibrarySearch(router.state.location.search)} setOffset={setOffset} />
      </div>
      <div className="min-w-0 lg:col-start-1 lg:row-start-1"><LibraryResults serverOrigin={serverOrigin} connected={connected} search={search} onChange={changeSearch} /></div>
    </div>
  </main>;
}

const narrowWindowQuery = '(max-width: 63.999rem)';
function subscribeToNarrowWindow(onChange: () => void): () => void {
  const media = window.matchMedia(narrowWindowQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
function isNarrowWindow(): boolean { return window.matchMedia(narrowWindowQuery).matches; }

export { LibraryBookCard, LibraryEmptyState } from './library-results.js';
