import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  cancelEhJob,
  clearEhJobStartFeedback,
  ehJobQueryKey,
  ehJobStartFeedbackNotice,
  ehJobStartFeedbackQueryKey,
  invalidateEhJobCachesOnce,
  startEhJob,
} from './eh-jobs.js';
import { ehJobQueryOptions } from './eh-jobs.js';
import { refreshActiveServerQueries } from './roots.js';
import { entriesQueryPrefix, entryDetailsQueryPrefix, tagsQueryKey } from './queries.js';
import type { EhJob, EhJobStartFeedback } from './eh-jobs.js';

const job: EhJob = {
  id: 'existing-job',
  kind: 'lookup',
  status: 'running',
  total: 2,
  processed: 0,
  cancelRequested: false,
  startedAt: 1,
  results: [],
};
type DeferredPost = { reject?: (error: Error) => void };

void test('starts one server job with exactly the selected book IDs', async () => {
  const client = new QueryClient();
  const calls: Array<[string, string?, unknown?]> = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string, method?: string, body?: unknown) => {
          calls.push([path, method, body]);
          return { job };
        },
      },
    },
  });
  try {
    client.setQueryData(ehJobStartFeedbackQueryKey('http://server-a'), {
      jobId: null,
      message: 'stale feedback',
    });
    assert.deepEqual(await startEhJob(client, 'http://server-a', ['book-1', 'book-2']), {
      job,
      started: true,
    });
    assert.deepEqual(calls, [
      ['/api/eh/jobs', 'POST', { kind: 'lookup', entryIds: ['book-1', 'book-2'] }],
    ]);
    assert.deepEqual(client.getQueryData(ehJobQueryKey('http://server-a')), { job });
    assert.equal(client.getQueryData(ehJobStartFeedbackQueryKey('http://server-a')), null);
    assert.notDeepEqual(ehJobQueryKey('http://server-a'), ehJobQueryKey('http://server-b'));
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    client.clear();
  }
});

void test('a fresh renderer hydrates the running job with GET only', async () => {
  const client = new QueryClient();
  const calls: Array<string> = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string) => {
          calls.push(path);
          return { job };
        },
      },
    },
  });
  try {
    assert.deepEqual(await client.fetchQuery(ehJobQueryOptions('http://server-a')), { job });
    assert.deepEqual(calls, ['/api/eh/jobs']);
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    client.clear();
  }
});

void test('start and cancel writes cancel older exact job GETs before updating the cache', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const origin = 'http://server-a';
  const startedJob = { ...job, id: 'new-job' };
  const cancelledJob = { ...startedJob, status: 'cancelled', cancelRequested: true };
  const olderGets: Array<{ resolve: (value: { job: EhJob | null }) => void }> = [];
  const calls: Array<string> = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string, method?: string) => {
          calls.push(`${method ?? 'GET'} ${path}`);
          if (method === 'POST' && path === '/api/eh/jobs') {
            return { job: startedJob };
          }
          if (method === 'POST' && path.endsWith('/cancel')) {
            return { job: cancelledJob };
          }
          throw new Error(`Unexpected request: ${method ?? 'GET'} ${path}`);
        },
      },
    },
  });
  const observer = new QueryObserver(client, {
    ...ehJobQueryOptions(origin),
    refetchInterval: false,
    queryFn: () =>
      new Promise((resolve) => {
        olderGets.push({ resolve });
      }),
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    const olderStartGet = observer.refetch();
    assert.equal(olderGets.length, 1);
    await startEhJob(client, origin, ['book-1']);
    olderGets[0].resolve({ job: null });
    await olderStartGet.catch(() => {});
    assert.deepEqual(client.getQueryData(ehJobQueryKey(origin)), { job: startedJob });

    const olderCancelGet = observer.refetch();
    assert.equal(olderGets.length, 2);
    await cancelEhJob(client, origin, startedJob.id);
    olderGets[1].resolve({ job: startedJob });
    await olderCancelGet.catch(() => {});
    assert.deepEqual(client.getQueryData(ehJobQueryKey(origin)), { job: cancelledJob });
    assert.deepEqual(calls, ['POST /api/eh/jobs', 'POST /api/eh/jobs/new-job/cancel']);
  } finally {
    for (const request of olderGets) {
      request.resolve({ job: null });
    }
    unsubscribe();
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    client.clear();
  }
});

void test('recovers from a status-stripped 409 by fetching and attaching to the current job', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const calls: Array<string> = [];
  const origin = 'http://server-a';
  const pendingPost: DeferredPost = {};
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string, method?: string) => {
          calls.push(`${method ?? 'GET'} ${path}`);
          if (method === 'POST') {
            return new Promise<never>((_resolve, reject) => {
              pendingPost.reject = reject;
            });
          }
          return { job };
        },
      },
    },
  });
  const feedbackObserver = new QueryObserver(client, {
    queryKey: ehJobStartFeedbackQueryKey(origin),
    queryFn: async () => null,
    enabled: false,
  });
  const unsubscribe = feedbackObserver.subscribe(() => {});
  try {
    const pendingStart = startEhJob(client, origin, ['book-1']);
    unsubscribe();
    pendingPost.reject?.(new Error('an E-Hentai job is already running'));
    const result = await pendingStart;
    assert.deepEqual(result, { job, started: false, error: 'an E-Hentai job is already running' });
    const feedback = client.getQueryData<EhJobStartFeedback | null>(
      ehJobStartFeedbackQueryKey(origin),
    );
    assert.equal(
      ehJobStartFeedbackNotice(feedback, job),
      'Your selected books did not start because another batch was already running (an E-Hentai job is already running).',
    );
    assert.equal(
      ehJobStartFeedbackNotice(feedback, { ...job, status: 'completed' }),
      'Your selected books did not start because another batch was already running (an E-Hentai job is already running).',
    );
    assert.equal(ehJobStartFeedbackNotice(feedback, { ...job, id: 'next-job' }), '');
    assert.equal(client.getQueryData(ehJobStartFeedbackQueryKey('http://server-b')), undefined);
    const returnedLibrary = new QueryObserver(client, {
      queryKey: ehJobStartFeedbackQueryKey(origin),
      queryFn: async () => null,
      enabled: false,
    });
    const unsubscribeReturnedLibrary = returnedLibrary.subscribe(() => {});
    assert.deepEqual(returnedLibrary.getCurrentResult().data, feedback);
    unsubscribeReturnedLibrary();
    clearEhJobStartFeedback(client, origin);
    assert.equal(
      ehJobStartFeedbackNotice(
        client.getQueryData<EhJobStartFeedback | null>(ehJobStartFeedbackQueryKey(origin)),
        job,
      ),
      '',
    );
    assert.deepEqual(calls, ['POST /api/eh/jobs', 'GET /api/eh/jobs']);
    assert.deepEqual(client.getQueryData(ehJobQueryKey(origin)), { job });
  } finally {
    unsubscribe();
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    client.clear();
  }
});

void test('Library Refresh refetches the active EH job for the selected origin', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const origin = 'http://server-a';
  let currentJob: EhJob | null = job;
  let requests = 0;
  const observer = new QueryObserver(client, {
    ...ehJobQueryOptions(origin),
    queryFn: async () => {
      requests += 1;
      return { job: currentJob };
    },
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    await observer.refetch();
    currentJob = { ...job, processed: 1 };
    await refreshActiveServerQueries(client, origin);
    assert.equal(requests, 2);
    assert.deepEqual(observer.getCurrentResult().data, { job: currentJob });
  } finally {
    unsubscribe();
    client.clear();
  }
});

void test('preserves a rejected start error when GET finds no active job', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const calls: Array<string> = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string, method?: string) => {
          calls.push(`${method ?? 'GET'} ${path}`);
          if (method === 'POST') {
            throw new Error('The server rejected the bearer token.');
          }
          return { job: null };
        },
      },
    },
  });
  try {
    await assert.rejects(
      startEhJob(client, 'http://server-a', ['book-1']),
      /The server rejected the bearer token/,
    );
    assert.deepEqual(calls, ['POST /api/eh/jobs', 'GET /api/eh/jobs']);
    assert.equal(
      client.getQueryData<EhJobStartFeedback | null>(ehJobStartFeedbackQueryKey('http://server-a'))
        ?.message,
      'Batch request failed: The server rejected the bearer token.',
    );
    assert.equal(
      ehJobStartFeedbackNotice(
        client.getQueryData<EhJobStartFeedback | null>(
          ehJobStartFeedbackQueryKey('http://server-a'),
        ),
        null,
      ),
      'Batch request failed: The server rejected the bearer token.',
    );
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    client.clear();
  }
});

void test('cancels by job ID and seeds that origin cache with the returned job', async () => {
  const client = new QueryClient();
  const calls: Array<[string, string?, unknown?]> = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      henshin: {
        request: async (path: string, method?: string, body?: unknown) => {
          calls.push([path, method, body]);
          return { job: { ...job, cancelRequested: true } };
        },
      },
    },
  });
  try {
    const cancelled = await cancelEhJob(client, 'http://server-a', job.id);
    assert.equal(cancelled.cancelRequested, true);
    assert.deepEqual(calls, [['/api/eh/jobs/existing-job/cancel', 'POST', {}]]);
    assert.deepEqual(client.getQueryData(ehJobQueryKey('http://server-a')), { job: cancelled });
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
    client.clear();
  }
});

void test('invalidates entries, detail, and tags once per terminal job and origin', async () => {
  const client = new QueryClient();
  const terminal = { ...job, id: 'terminal-cache-test', status: 'completed' };
  const keys = [
    [...entriesQueryPrefix('http://server-a'), { status: 'active' }],
    [...entryDetailsQueryPrefix('http://server-a'), 'book-1'],
    tagsQueryKey('http://server-a'),
  ];
  for (const queryKey of keys) {
    client.setQueryData(queryKey, {});
  }
  try {
    await invalidateEhJobCachesOnce(client, 'http://server-a', terminal);
    for (const queryKey of keys) {
      assert.equal(client.getQueryState(queryKey)?.isInvalidated, true);
    }
    for (const queryKey of keys) {
      await client.resetQueries({ queryKey, exact: true });
    }
    await invalidateEhJobCachesOnce(client, 'http://server-a', terminal);
    for (const queryKey of keys) {
      assert.equal(client.getQueryState(queryKey)?.isInvalidated, false);
    }
  } finally {
    client.clear();
  }
});
