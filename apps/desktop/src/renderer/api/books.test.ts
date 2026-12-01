import test from 'node:test';
import assert from 'node:assert/strict';
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query';
import { attachEntryMutationOptions, savePersonalEntryMutationOptions } from './books.js';
import { entryDetailQueryKey } from './queries.js';
import type { LibraryEntry } from './queries.js';

const entry = (id: string, note: string): LibraryEntry => ({
  id,
  rootId: 'comics',
  relativePath: `${id}.zip`,
  status: 'active',
  title: id,
  pageCount: 1,
  openCount: 0,
  note,
});

function mockWindow(request: (path: string, method?: string, body?: unknown) => object) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { henshin: { request } },
  });
  return () => {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  };
}

void test('an older personal save response cannot replace newer detail data', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const origin = 'http://server-a';
  const targetKey = entryDetailQueryKey(origin, 'book-a');
  const canonical = entry('book-a', 'Newer edit');
  let detailFetches = 0;
  const observer = new QueryObserver(client, {
    queryKey: targetKey,
    queryFn: async () => {
      detailFetches += 1;
      return canonical;
    },
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  const restore = mockWindow(async (_path, method) => {
    assert.equal(method, 'PATCH');
    return entry('book-a', 'Older save response');
  });
  try {
    await observer.refetch();
    const mutation = new MutationObserver(client, savePersonalEntryMutationOptions(client));
    await mutation.mutate({ origin, entryId: 'book-a', patch: { note: 'Older save response' } });

    assert.equal(client.getQueryData<LibraryEntry>(targetKey)?.note, 'Newer edit');
    assert.equal(detailFetches, 2);
  } finally {
    unsubscribe();
    restore();
    client.clear();
  }
});

void test('a delayed attach response cannot replace a newer target edit or touch other scopes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const origin = 'http://server-a';
  const sourceId = 'book-source';
  const targetId = 'book-target';
  const targetKey = entryDetailQueryKey(origin, targetId);
  const sourceKey = entryDetailQueryKey(origin, sourceId);
  const otherOriginKey = entryDetailQueryKey('http://server-b', targetId);
  const sourceSnapshot = entry(sourceId, 'Source');
  const otherOriginSnapshot = entry(targetId, 'Other server');
  let targetSnapshot = entry(targetId, 'Before edits');
  let detailFetches = 0;
  const observer = new QueryObserver(client, {
    queryKey: targetKey,
    queryFn: async () => {
      detailFetches += 1;
      return targetSnapshot;
    },
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  client.setQueryData(sourceKey, sourceSnapshot);
  client.setQueryData(otherOriginKey, otherOriginSnapshot);
  let finishAttach!: (value: LibraryEntry) => void;
  const restore = mockWindow((_path, method) => {
    if (method === 'PATCH') {
      targetSnapshot = entry(targetId, 'Newer edit');
      return targetSnapshot;
    }
    if (method === 'POST') {
      return new Promise<LibraryEntry>((resolve) => {
        finishAttach = resolve;
      });
    }
    throw new Error(`Unexpected request: ${method ?? 'GET'}`);
  });
  try {
    await observer.refetch();
    const attach = new MutationObserver(client, attachEntryMutationOptions(client));
    const attachDone = attach.mutate({
      origin,
      sourceId,
      versionId: 'version-source',
      targetId,
    });
    const save = new MutationObserver(client, savePersonalEntryMutationOptions(client));
    await save.mutate({ origin, entryId: targetId, patch: { note: 'Newer edit' } });
    assert.equal(client.getQueryData<LibraryEntry>(targetKey)?.note, 'Newer edit');

    finishAttach(entry(targetId, 'Delayed attach response'));
    await attachDone;

    assert.equal(client.getQueryData<LibraryEntry>(targetKey)?.note, 'Newer edit');
    assert.equal(detailFetches, 3);
    assert.deepEqual(client.getQueryData(sourceKey), sourceSnapshot);
    assert.equal(client.getQueryState(sourceKey)?.isInvalidated, true);
    assert.deepEqual(client.getQueryData(otherOriginKey), otherOriginSnapshot);
    assert.equal(client.getQueryState(otherOriginKey)?.isInvalidated, false);
  } finally {
    unsubscribe();
    restore();
    client.clear();
  }
});
