import type { LibraryEntry } from '../api/queries.js';
import {
  clampLibraryOffset,
  libraryPageSize,
  reconcileUnbindPage,
  shouldRemoveVersionFromAutoFilter,
} from '../domain/library-state.js';
import type { LibraryFilters } from '../domain/library-state.js';
import { libraryFiltersFromSearch, sameLibrarySearch } from '../library/library-search.js';
import type { LibrarySearch } from '../library/library-search.js';

type Page = { entries: Array<{ id: string }>; total: number };
type Version = {
  versionId?: string;
  status?: string;
  ehBindSource?: 'auto' | 'manual' | null;
};
type Action = { entryId: string; versionId: string; isCurrent: () => boolean };
type Outcome = { removedFromAutoFilter: boolean; offset?: number };

export async function reconcileGalleryBind(args: {
  action: Action;
  versions: Array<Version>;
  nextBindSource: LibraryEntry['ehBindSource'];
  getSearch: () => LibrarySearch;
  readPage: (filters: LibraryFilters) => Page | undefined;
  invalidate: () => Promise<void>;
}): Promise<Outcome> {
  const search = args.getSearch();
  const filters = libraryFiltersFromSearch(search);
  const page = args.readPage(filters);
  const removedFromAutoFilter = shouldRemoveVersionFromAutoFilter(
    filters.ehBindSource ?? '',
    page?.entries.map((entry) => entry.id) ?? [],
    args.action.entryId,
    args.versions,
    args.action.versionId,
    args.nextBindSource,
  );
  await args.invalidate();
  if (
    !args.action.isCurrent() ||
    !sameLibrarySearch(args.getSearch(), search) ||
    !removedFromAutoFilter
  ) {
    return { removedFromAutoFilter: false, offset: undefined };
  }
  const refreshedPage = args.readPage(filters);
  return {
    removedFromAutoFilter: true,
    offset: refreshedPage
      ? clampLibraryOffset(search.offset, refreshedPage.total, libraryPageSize)
      : undefined,
  };
}

export async function reconcileGalleryUnbind(args: {
  action: Action;
  versions: Array<Version>;
  getSearch: () => LibrarySearch;
  readPage: (filters: LibraryFilters) => Page | undefined;
  invalidate: () => Promise<void>;
}): Promise<Outcome> {
  const search = args.getSearch();
  const filters = libraryFiltersFromSearch(search);
  await args.invalidate();
  if (!args.action.isCurrent() || !sameLibrarySearch(args.getSearch(), search)) {
    return { removedFromAutoFilter: false, offset: undefined };
  }
  const page = args.readPage(filters);
  const reconciliation = reconcileUnbindPage(
    filters.ehBindSource ?? '',
    search.offset,
    page?.total ?? 0,
    args.versions,
    args.action.versionId,
  );
  return { ...reconciliation, offset: page ? reconciliation.offset : undefined };
}
