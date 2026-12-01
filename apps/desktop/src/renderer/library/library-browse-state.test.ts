import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { entriesQueryKey } from '../domain/query-options.js';
import { libraryQuery } from '../domain/library-state.js';
import { addLibraryTagFilter } from './library-browse-state.js';
import {
  defaultLibrarySearch,
  libraryFiltersFromSearch,
  parseLibrarySearch,
  sameBookDetailSelection,
  sameLibrarySearch,
  stringifyLibrarySearch,
  validateLibrarySearch,
} from './library-search.js';

void test('library search validates typed values and preserves repeated tag choices', () => {
  const search = validateLibrarySearch({
    q: '猫',
    includeTags: ['artist:foo', 'language:中文'],
    excludeTags: 'language:english',
    rootId: 'root/1',
    status: 'missing',
    sort: 'title',
    order: 'asc',
    offset: '100',
    ehBindSource: '',
    unbound: 'true',
    hasIndexError: 'true',
    book: 'book-1',
  });
  assert.deepEqual(search, {
    q: '猫',
    includeTags: ['artist:foo', 'language:中文'],
    excludeTags: ['language:english'],
    rootId: 'root/1',
    status: 'missing',
    sort: 'title',
    order: 'asc',
    offset: 100,
    ehBindSource: '',
    unbound: true,
    hasIndexError: true,
    book: 'book-1',
  });
  const params = new URLSearchParams(libraryQuery(libraryFiltersFromSearch(search)));
  assert.deepEqual(params.getAll('includeTags'), ['artist:foo', 'language:中文']);
  assert.deepEqual(params.getAll('excludeTags'), ['language:english']);
  assert.equal(params.get('limit'), '100');
  assert.equal(params.get('offset'), '100');
  const urlParams = new URLSearchParams(stringifyLibrarySearch(search).slice(1));
  assert.deepEqual(urlParams.getAll('includeTags'), ['artist:foo', 'language:中文']);
  assert.deepEqual(urlParams.getAll('excludeTags'), ['language:english']);
  assert.equal(urlParams.get('offset'), '100');
  assert.equal(urlParams.get('book'), 'book-1');
});
void test('invalid library search values fall back to defaults', () => {
  assert.deepEqual(
    validateLibrarySearch({ status: 'unknown', sort: 'bad', order: 'sideways', offset: '-1' }),
    defaultLibrarySearch,
  );
  assert.equal(validateLibrarySearch({ offset: 'not-a-number' }).offset, 0);
  assert.equal(validateLibrarySearch({ offset: '2.5' }).offset, 0);
  assert.equal(validateLibrarySearch({ ehBindSource: 'auto', unbound: 'true' }).unbound, false);
  assert.equal(validateLibrarySearch({ book: '' }).book, undefined);
});

void test('library search parsing preserves numeric text, boolean text, repeats, and encoded plus signs', () => {
  assert.deepEqual(
    validateLibrarySearch(
      parseLibrarySearch('?q=12345&includeTags=true&includeTags=literal%2Bplus'),
    ),
    {
      ...defaultLibrarySearch,
      q: '12345',
      includeTags: ['true', 'literal+plus'],
    },
  );
});

void test('book selection is typed route search and leaves the library filters intact', () => {
  const search = validateLibrarySearch({
    q: 'cat',
    includeTags: ['artist:one'],
    offset: '100',
    book: 'book-1',
  });
  assert.deepEqual(search, {
    ...defaultLibrarySearch,
    q: 'cat',
    includeTags: ['artist:one'],
    offset: 100,
    book: 'book-1',
  });
  const params = new URLSearchParams(stringifyLibrarySearch(search).slice(1));
  assert.equal(params.get('book'), 'book-1');
  assert.equal(params.get('q'), 'cat');
  assert.deepEqual(params.getAll('includeTags'), ['artist:one']);
  const closed = { ...search, book: undefined };
  const closedParams = new URLSearchParams(stringifyLibrarySearch(closed).slice(1));
  assert.equal(closedParams.has('book'), false);
  assert.equal(closedParams.get('q'), 'cat');
  assert.deepEqual(closedParams.getAll('includeTags'), ['artist:one']);
  assert.equal(closedParams.get('offset'), '100');
});

void test('library deep links load and browser history restores the selected page', async () => {
  const rootRoute = createRootRoute();
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library',
    validateSearch: validateLibrarySearch,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([libraryRoute]),
    history: createMemoryHistory({
      initialEntries: [
        '/library?q=12345&includeTags=true&includeTags=artist%3Atwo&offset=100&book=book-0',
      ],
    }),
    parseSearch: parseLibrarySearch,
    stringifySearch: stringifyLibrarySearch,
  });
  await router.load();
  const librarySearch = () =>
    router.state.matches.find((match) => match.routeId === '/library')?.search;
  assert.deepEqual(librarySearch(), {
    ...defaultLibrarySearch,
    q: '12345',
    includeTags: ['true', 'artist:two'],
    offset: 100,
    book: 'book-0',
  });
  assert.deepEqual(new URLSearchParams(router.state.location.searchStr).getAll('includeTags'), [
    'true',
    'artist:two',
  ]);

  const pageTwo = router.buildLocation({
    to: '/library',
    search: (previous) => ({ ...defaultLibrarySearch, ...previous, offset: 200 }),
  });
  router.history.push(pageTwo.href);
  await router.load();
  assert.equal(librarySearch()?.offset, 200);
  router.history.back();
  await router.load();
  assert.equal(librarySearch()?.offset, 100);
  assert.equal(librarySearch()?.book, 'book-0');
  router.history.push(
    router.buildLocation({
      to: '/library',
      search: (previous) => ({ ...defaultLibrarySearch, ...previous, book: 'book-1' }),
    }).href,
  );
  await router.load();
  assert.equal(librarySearch()?.book, 'book-1');
  assert.equal(librarySearch()?.offset, 100);
  router.history.back();
  await router.load();
  assert.equal(librarySearch()?.offset, 100);
  assert.equal(librarySearch()?.book, 'book-0');
  router.history.forward();
  await router.load();
  assert.equal(librarySearch()?.book, 'book-1');
  assert.equal(librarySearch()?.offset, 100);
});

void test('same library search recognizes equivalent clones and rejects changed filters', () => {
  const current = { ...defaultLibrarySearch, q: '12345', includeTags: ['true', 'artist:two'] };
  assert.equal(
    sameLibrarySearch(current, { ...current, includeTags: [...current.includeTags] }),
    true,
  );
  assert.equal(sameLibrarySearch(current, { ...current, q: 'another query' }), false);
  assert.equal(sameLibrarySearch(current, { ...current, includeTags: ['true'] }), false);
});

void test('dirty detail navigation prompts only for library book changes', () => {
  const current = {
    pathname: '/library',
    search: {
      ...defaultLibrarySearch,
      q: 'one',
      sort: 'title' as const,
      offset: 100,
      book: 'book-1',
    },
  };
  const filterAndPageChange = {
    pathname: '/library',
    search: { ...current.search, q: 'two', sort: 'openCount' as const, offset: 200 },
  };
  assert.equal(
    sameBookDetailSelection(
      { pathname: current.pathname, book: current.search.book },
      { pathname: filterAndPageChange.pathname, book: current.search.book },
    ),
    true,
  );
  assert.equal(
    sameBookDetailSelection(
      { pathname: current.pathname, book: current.search.book },
      { pathname: current.pathname, book: 'book-2' },
    ),
    false,
  );
  assert.equal(
    sameBookDetailSelection(
      { pathname: current.pathname, book: current.search.book },
      { pathname: current.pathname, book: undefined },
    ),
    false,
  );
  assert.equal(
    sameBookDetailSelection(
      { pathname: current.pathname, book: current.search.book },
      { pathname: '/settings', book: undefined },
    ),
    true,
  );
});

void test('URL filter changes retain existing list query contract', () => {
  const filters = libraryFiltersFromSearch({
    ...defaultLibrarySearch,
    offset: 200,
    unbound: true,
    hasIndexError: true,
    order: 'asc',
  });
  const previousPage = entriesQueryKey('server', filters);
  const params = new URLSearchParams(libraryQuery(filters));
  assert.equal(params.get('unbound'), 'true');
  assert.equal(params.get('hasIndexError'), 'true');
  assert.equal(params.get('order'), 'asc');
  assert.equal(params.get('offset'), '200');
  const next = libraryFiltersFromSearch({ ...defaultLibrarySearch, hasIndexError: true });
  assert.notDeepEqual(entriesQueryKey('server', next), previousPage);
  const changed = new URLSearchParams(libraryQuery(next));
  assert.equal(changed.has('unbound'), false);
  assert.equal(changed.get('hasIndexError'), 'true');
  assert.equal(changed.get('offset'), '0');
});

void test('tag filter identity preserves repeated choices and moves an opposing choice', () => {
  const selected = ['artist:sample'];
  const excluded = ['Artist:Ｆoo', 'Artist : Foo', 'language:english'];
  const search = {
    ...defaultLibrarySearch,
    includeTags: selected,
    excludeTags: excluded,
    offset: 200,
  };
  const next = addLibraryTagFilter(search, 'artist:foo');
  assert.deepEqual(next.includeTags, ['artist:sample', 'artist:foo']);
  assert.deepEqual(next.excludeTags, ['language:english']);
  assert.equal(next.offset, 0);
  assert.deepEqual(selected, ['artist:sample']);
  assert.deepEqual(
    addLibraryTagFilter({ ...defaultLibrarySearch, ...next, offset: 50 }, 'Artist:Ｆoo')
      .includeTags,
    next.includeTags,
  );

  const excludedNext = addLibraryTagFilter(
    { ...defaultLibrarySearch, includeTags: ['artist:sample'], offset: 100 },
    'artist:sample',
    'exclude',
  );
  assert.deepEqual(excludedNext.includeTags, []);
  assert.deepEqual(excludedNext.excludeTags, ['artist:sample']);
  assert.equal(excludedNext.offset, 0);
});
