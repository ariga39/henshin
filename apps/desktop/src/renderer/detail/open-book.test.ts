import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { createStore } from 'jotai';
import type { EntryToOpen, ReaderOpenResult } from '../../shared/ipc.js';
import {
  activateBookSelection,
  activateDetailOrigin,
  captureBookDetailOriginAction,
  isCurrentBookDetailAction,
} from './book-detail-actions.js';
import { entryDetailQueryKey, entriesQueryPrefix } from '../domain/query-options.js';
import type { LibraryEntry } from '../domain/query-options.js';
import { openBook } from './open-book.js';

type OpenableVersion = LibraryEntry & { versionId: string };
const missingVersion: OpenableVersion = {
  id: 'book',
  versionId: 'missing-copy',
  rootId: 'old-root',
  relativePath: 'old.zip',
  status: 'missing',
  title: 'Book',
  pageCount: 10,
  openCount: 0,
};
const activeVersion: OpenableVersion = {
  id: 'book',
  versionId: 'active-copy',
  rootId: 'comic-root',
  relativePath: 'active.zip',
  status: 'active',
  title: 'Book',
  pageCount: 10,
  openCount: 0,
};
const book: LibraryEntry = {
  id: 'book',
  rootId: 'old-root',
  relativePath: 'old.zip',
  status: 'active',
  title: 'Book',
  pageCount: 10,
  openCount: 0,
  versions: [missingVersion, activeVersion],
};

function harness(detail: LibraryEntry, result: ReaderOpenResult = {}, origin = 'http://server') {
  const opened: Array<EntryToOpen> = [];
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const listKey = [...entriesQueryPrefix(origin), 'test'];
  const detailKey = entryDetailQueryKey(origin, detail.id);
  client.setQueryData(detailKey, detail);
  client.setQueryData(listKey, { entries: [detail], total: 1 });

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        openEntry: async (entry: EntryToOpen): Promise<ReaderOpenResult> => {
          opened.push(entry);
          return result;
        },
      },
    },
  });
  return {
    client,
    opened,
    listKey,
    detailKey,
    restore() {
      client.clear();
      if (originalWindow) {
        Object.defineProperty(globalThis, 'window', originalWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    },
  };
}

void test('card open resolves and launches the active-first version once through the default reader', async () => {
  const state = harness(book);
  try {
    await openBook(state.client, { origin: 'http://server', bookId: 'book' });
    assert.deepEqual(state.opened, [
      {
        id: 'book',
        rootId: 'comic-root',
        relativePath: 'active.zip',
        versionId: 'active-copy',
        readerId: '',
      },
    ]);
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, true);
    assert.equal(state.client.getQueryState(state.detailKey)?.isInvalidated, true);
  } finally {
    state.restore();
  }
});

void test('card open refuses books without an active version and does not launch or invalidate', async () => {
  const state = harness({ ...book, versions: [missingVersion] });
  try {
    await assert.rejects(
      openBook(state.client, { origin: 'http://server', bookId: 'book' }),
      /No active file version/,
    );
    assert.deepEqual(state.opened, []);
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, false);
    assert.equal(state.client.getQueryState(state.detailKey)?.isInvalidated, false);
  } finally {
    state.restore();
  }
});

void test('a server change while the card awaits its detail prevents an old launch', async () => {
  const state = harness(book, {}, 'http://old-server');
  const store = createStore();
  activateDetailOrigin(store, 'http://old-server');
  const action = captureBookDetailOriginAction('http://old-server');
  try {
    const opening = openBook(state.client, {
      origin: 'http://old-server',
      bookId: 'book',
      isCurrent: () => isCurrentBookDetailAction(store, action),
    });
    activateDetailOrigin(store, 'http://new-server');
    await assert.rejects(opening, /selected book changed/);
    assert.deepEqual(state.opened, []);
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, false);
  } finally {
    state.restore();
  }
});

void test('card open continues while an unrelated detail is selected and closed', async () => {
  const state = harness(book);
  const store = createStore();
  activateDetailOrigin(store, 'http://server');
  const action = captureBookDetailOriginAction('http://server');
  try {
    const opening = openBook(state.client, {
      origin: 'http://server',
      bookId: 'book',
      isCurrent: () => isCurrentBookDetailAction(store, action),
    });
    activateBookSelection(store, 'http://server', 'unrelated-book');
    activateBookSelection(store, 'http://server', null);
    await opening;
    assert.deepEqual(state.opened, [
      {
        id: 'book',
        rootId: 'comic-root',
        relativePath: 'active.zip',
        versionId: 'active-copy',
        readerId: '',
      },
    ]);
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, true);
    assert.equal(state.client.getQueryState(state.detailKey)?.isInvalidated, true);
  } finally {
    state.restore();
  }
});

void test('detail open preserves an explicitly selected version and named reader', async () => {
  const state = harness(book);
  try {
    await openBook(state.client, {
      origin: 'http://server',
      bookId: 'book',
      version: activeVersion,
      readerId: 'reader-2',
    });
    assert.deepEqual(state.opened, [
      {
        id: 'book',
        rootId: 'comic-root',
        relativePath: 'active.zip',
        versionId: 'active-copy',
        readerId: 'reader-2',
      },
    ]);
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, true);
    assert.equal(state.client.getQueryState(state.detailKey)?.isInvalidated, true);
  } finally {
    state.restore();
  }
});

void test('reader launch warnings remain notices and do not refresh open history', async () => {
  const state = harness(book, { warning: 'Reader launched, but history could not be updated.' });
  try {
    const result = await openBook(state.client, { origin: 'http://server', bookId: 'book' });
    assert.deepEqual(result, { warning: 'Reader launched, but history could not be updated.' });
    assert.equal(state.opened.length, 1);
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, false);
    assert.equal(state.client.getQueryState(state.detailKey)?.isInvalidated, false);
  } finally {
    state.restore();
  }
});

void test('reader launch and path failures do not refresh open history', async () => {
  const state = harness(book);
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        openEntry: async () => {
          throw new Error('Mapped file is unavailable.');
        },
      },
    },
  });
  try {
    await assert.rejects(
      openBook(state.client, { origin: 'http://server', bookId: 'book' }),
      /Mapped file is unavailable/,
    );
    assert.equal(state.client.getQueryState(state.listKey)?.isInvalidated, false);
    assert.equal(state.client.getQueryState(state.detailKey)?.isInvalidated, false);
  } finally {
    state.restore();
  }
});
