import React from 'react';
import { BookDetail } from '../detail/book-detail..js';
import { LibraryBatchToolbar } from './library-batch-toolbar..js';
import { LibraryResults } from './library-results..js';
import { LibrarySearchFilters } from './library-search-filters..js';

export function LibraryPage({ serverOrigin, connected, tokenConfigured }: { serverOrigin: string; connected: boolean; tokenConfigured: boolean }) {
  return <main className="content">
    <LibraryBatchToolbar serverOrigin={serverOrigin} connected={connected} tokenConfigured={tokenConfigured} />
    <LibrarySearchFilters serverOrigin={serverOrigin} connected={connected} />
    <LibraryResults serverOrigin={serverOrigin} connected={connected} />
    <BookDetail serverOrigin={serverOrigin} />
  </main>;
}

export { LibraryBookCard, LibraryEmptyState } from './library-results..js';
