import React from 'react';
import { useAtomValue } from 'jotai';
import { BookDetail } from '../detail/book-detail.js';
import { selectedEntryIdAtom } from '../detail/book-detail-state.js';
import { LibraryBatchToolbar } from './library-batch-toolbar.js';
import { LibraryResults } from './library-results.js';
import { LibrarySearchFilters } from './library-search-filters.js';

export function LibraryPage({ serverOrigin, connected, tokenConfigured }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean }) {
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  return <main className="pt-6">
    <LibraryBatchToolbar serverOrigin={serverOrigin} connected={connected} tokenConfigured={tokenConfigured} />
    <LibrarySearchFilters serverOrigin={serverOrigin} connected={connected} />
    <div className={selectedEntryId ? 'grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.72fr)]' : undefined}>
      {selectedEntryId && <div className="fixed inset-x-2 top-2 bottom-2 z-50 min-w-0 overflow-auto rounded-xl bg-background shadow-xl lg:sticky lg:top-4 lg:bottom-auto lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100vh-2rem)] lg:overflow-auto lg:rounded-none lg:bg-transparent lg:shadow-none"><BookDetail serverOrigin={serverOrigin} /></div>}
      <div className="min-w-0 lg:col-start-1 lg:row-start-1"><LibraryResults serverOrigin={serverOrigin} connected={connected} /></div>
    </div>
  </main>;
}

export { LibraryBookCard, LibraryEmptyState } from './library-results.js';
