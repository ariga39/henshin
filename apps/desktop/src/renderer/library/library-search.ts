import { currentLibraryFilters } from '../domain/library-state.js';
import type { LibraryFilters } from '../domain/library-state.js';

export type LibrarySearch = {
  q: string;
  includeTags: Array<string>;
  excludeTags: Array<string>;
  rootId: string;
  status: 'active' | 'missing';
  sort: 'added' | 'title' | 'openCount' | 'lastOpened';
  order: '' | 'asc' | 'desc';
  offset: number;
  ehBindSource: '' | 'auto';
  unbound: boolean;
  hasIndexError: boolean;
  book?: string;
};

type LibrarySearchInput = {
  q?: unknown;
  includeTags?: unknown;
  excludeTags?: unknown;
  rootId?: unknown;
  status?: unknown;
  sort?: unknown;
  order?: unknown;
  offset?: unknown;
  ehBindSource?: unknown;
  unbound?: unknown;
  hasIndexError?: unknown;
  book?: unknown;
};

export const defaultLibrarySearch: LibrarySearch = {
  q: '',
  includeTags: [],
  excludeTags: [],
  rootId: '',
  status: 'active',
  sort: 'added',
  order: '',
  offset: 0,
  ehBindSource: '',
  unbound: false,
  hasIndexError: false,
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
function strings(value: unknown): Array<string> {
  return (Array.isArray(value) ? value : [value]).filter(
    (item): item is string => typeof item === 'string',
  );
}

export function validateLibrarySearch(search: LibrarySearchInput): LibrarySearch {
  const offsetValue = search.offset;
  const offset =
    typeof offsetValue === 'number'
      ? offsetValue
      : typeof offsetValue === 'string' && /^\d+$/.test(offsetValue)
        ? Number(offsetValue)
        : 0;
  const result: LibrarySearch = {
    q: text(search.q),
    includeTags: strings(search.includeTags),
    excludeTags: strings(search.excludeTags),
    rootId: text(search.rootId),
    status: search.status === 'missing' ? 'missing' : 'active',
    sort:
      search.sort === 'title' || search.sort === 'openCount' || search.sort === 'lastOpened'
        ? search.sort
        : 'added',
    order: search.order === 'asc' || search.order === 'desc' ? search.order : '',
    offset: Number.isSafeInteger(offset) && offset >= 0 ? offset : 0,
    ehBindSource: search.ehBindSource === 'auto' ? 'auto' : '',
    unbound:
      search.ehBindSource !== 'auto' && (search.unbound === true || search.unbound === 'true'),
    hasIndexError: search.hasIndexError === true || search.hasIndexError === 'true',
  };
  if (typeof search.book === 'string' && search.book.length > 0) {
    result.book = search.book;
  }
  return result;
}

export function parseLibrarySearch(searchString: string): LibrarySearchInput {
  const params = new URLSearchParams(
    searchString.startsWith('?') ? searchString.slice(1) : searchString,
  );
  return {
    q: params.get('q') ?? undefined,
    book: params.get('book') ?? undefined,
    includeTags: params.getAll('includeTags'),
    excludeTags: params.getAll('excludeTags'),
    rootId: params.get('rootId') ?? undefined,
    status: params.get('status') ?? undefined,
    sort: params.get('sort') ?? undefined,
    order: params.get('order') ?? undefined,
    offset: params.get('offset') ?? undefined,
    ehBindSource: params.get('ehBindSource') ?? undefined,
    unbound: params.get('unbound') ?? undefined,
    hasIndexError: params.get('hasIndexError') ?? undefined,
  };
}

export function libraryFiltersFromSearch(search: LibrarySearch): LibraryFilters {
  return currentLibraryFilters({ ...search, query: search.q });
}

export function sameLibrarySearch(left: LibrarySearch, right: LibrarySearch): boolean {
  return (
    left.q === right.q &&
    left.includeTags.length === right.includeTags.length &&
    left.includeTags.every((tag, index) => tag === right.includeTags[index]) &&
    left.excludeTags.length === right.excludeTags.length &&
    left.excludeTags.every((tag, index) => tag === right.excludeTags[index]) &&
    left.rootId === right.rootId &&
    left.status === right.status &&
    left.sort === right.sort &&
    left.order === right.order &&
    left.offset === right.offset &&
    left.ehBindSource === right.ehBindSource &&
    left.unbound === right.unbound &&
    left.hasIndexError === right.hasIndexError
  );
}

export function sameBookDetailSelection(
  current: { pathname: string; book?: string },
  next: { pathname: string; book?: string },
): boolean {
  // Leaving the library route keeps the origin-scoped draft and its URL, so only a book change
  // within the library requires an unsaved-draft prompt.
  if (current.pathname !== '/library' || next.pathname !== '/library') {
    return true;
  }
  return current.book === next.book;
}

export function stringifyLibrarySearch(search: Partial<LibrarySearch>): string {
  const params = new URLSearchParams();
  const values: Array<
    [keyof LibrarySearch, string | number | boolean | Array<string> | undefined]
  > = [
    ['q', search.q],
    ['includeTags', search.includeTags],
    ['excludeTags', search.excludeTags],
    ['rootId', search.rootId],
    ['status', search.status],
    ['sort', search.sort],
    ['order', search.order],
    ['offset', search.offset],
    ['ehBindSource', search.ehBindSource],
    ['unbound', search.unbound],
    ['hasIndexError', search.hasIndexError],
    ['book', search.book],
  ];
  for (const [key, value] of values) {
    if (value === undefined || value === null || value === '' || value === false) {
      continue;
    }
    if (key === 'offset' && value === 0) {
      continue;
    }
    if ((key === 'status' && value === 'active') || (key === 'sort' && value === 'added')) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') {
          params.append(key, item);
        }
      }
    } else {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}
