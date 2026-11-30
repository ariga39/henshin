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
};

export const defaultLibrarySearch: LibrarySearch = {
  q: '', includeTags: [], excludeTags: [], rootId: '', status: 'active', sort: 'added',
  order: '', offset: 0, ehBindSource: '', unbound: false, hasIndexError: false,
};

function text(value: unknown): string { return typeof value === 'string' ? value : ''; }
function strings(value: unknown): Array<string> {
  return (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string');
}

export function validateLibrarySearch(search: Record<string, unknown>): LibrarySearch {
  const offsetValue = search.offset;
  const offset = typeof offsetValue === 'number' ? offsetValue
    : typeof offsetValue === 'string' && /^\d+$/.test(offsetValue) ? Number(offsetValue) : 0;
  return {
    q: text(search.q),
    includeTags: strings(search.includeTags),
    excludeTags: strings(search.excludeTags),
    rootId: text(search.rootId),
    status: search.status === 'missing' ? 'missing' : 'active',
    sort: search.sort === 'title' || search.sort === 'openCount' || search.sort === 'lastOpened' ? search.sort : 'added',
    order: search.order === 'asc' || search.order === 'desc' ? search.order : '',
    offset: Number.isSafeInteger(offset) && offset >= 0 ? offset : 0,
    ehBindSource: search.ehBindSource === 'auto' ? 'auto' : '',
    unbound: search.ehBindSource !== 'auto' && (search.unbound === true || search.unbound === 'true'),
    hasIndexError: search.hasIndexError === true || search.hasIndexError === 'true',
  };
}

export function libraryFiltersFromSearch(search: LibrarySearch): LibraryFilters {
  return currentLibraryFilters({ ...search, query: search.q });
}

export function stringifyLibrarySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '' || value === false) { continue; }
    if (key === 'offset' && value === 0) { continue; }
    if (key === 'status' && value === 'active' || key === 'sort' && value === 'added') { continue; }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') { params.append(key, item); }
      }
    } else {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}
