import React, { useSyncExternalStore } from 'react';
import { useAtomValue } from 'jotai';
import { BookDetail } from '../detail/book-detail.js';
import { selectedEntryIdAtom } from '../detail/book-detail-state.js';
import { LibraryBatchToolbar } from './library-batch-toolbar.js';
import { LibraryResults } from './library-results.js';
import { LibrarySearchFilters } from './library-search-filters.js';
import type { ReaderProfile } from '../../shared/ipc.js';

export function LibraryPage({ serverOrigin, connected, tokenConfigured, readers }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean; readers: Array<ReaderProfile> }) {
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  const narrow = useSyncExternalStore(subscribeToNarrowWindow, isNarrowWindow, () => false);
  return <main className="pt-6">
    <LibraryBatchToolbar serverOrigin={serverOrigin} connected={connected} tokenConfigured={tokenConfigured} />
    <LibrarySearchFilters serverOrigin={serverOrigin} connected={connected} />
    <div className={selectedEntryId ? 'grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.72fr)]' : undefined}>
      <div className={selectedEntryId ? 'min-w-0 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100vh-2rem)]' : undefined}>
      <BookDetail serverOrigin={serverOrigin} connected={connected} narrow={narrow} readers={readers} />
      </div>
      <div className="min-w-0 lg:col-start-1 lg:row-start-1"><LibraryResults serverOrigin={serverOrigin} connected={connected} /></div>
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
