import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import {
  ehJobProgress,
  ehJobStartFeedbackAtom,
  ehJobStartFeedbackForError,
  ehJobStartFeedbackForResult,
  ehJobStartFeedbackNotice,
} from './library-batch-state.js';
import type { EhJob, EhJobStartResult } from '../api/eh-jobs.js';

void test('job progress preserves blocked state and per-book failures for the existing summary', () => {
  const job: EhJob = {
    id: 'job-1',
    kind: 'lookup',
    status: 'blocked',
    total: 3,
    processed: 2,
    currentEntryId: null,
    currentTitle: null,
    cancelRequested: false,
    startedAt: 1,
    finishedAt: 2,
    results: [
      {
        entryId: 'book-1',
        versionId: 'version-1',
        title: 'Book one',
        kind: 'failed',
        message: 'HTTP 429',
      },
      { entryId: 'book-2', title: 'Book two', kind: 'no-match' },
    ],
  };
  assert.deepEqual(ehJobProgress(job), {
    running: false,
    total: 3,
    processed: 2,
    currentTitle: undefined,
    preparing: false,
    cancelRequested: false,
    cancelled: false,
    blocked: true,
    error: undefined,
    results: [
      { id: 'version-1', title: 'Book one', kind: 'failed', message: 'HTTP 429' },
      { id: 'book-2', title: 'Book two', kind: 'no-match', message: undefined },
    ],
  });
});

const runningJob: EhJob = {
  id: 'job-1',
  kind: 'lookup',
  status: 'running',
  total: 1,
  processed: 0,
  cancelRequested: false,
  startedAt: 1,
  results: [],
};

void test('start conflict feedback stays with its origin and active job across a remount', () => {
  const store = createStore();
  const result: EhJobStartResult = {
    job: runningJob,
    started: false,
    error: 'an E-Hentai job is already running',
  };
  store.set(ehJobStartFeedbackAtom, ehJobStartFeedbackForResult('http://server-a', result));

  assert.equal(
    ehJobStartFeedbackNotice(store.get(ehJobStartFeedbackAtom), 'http://server-a', runningJob),
    'Your selected books did not start because another batch was already running (an E-Hentai job is already running).',
  );
  assert.equal(
    ehJobStartFeedbackNotice(store.get(ehJobStartFeedbackAtom), 'http://server-b', runningJob),
    '',
  );
  assert.equal(
    ehJobStartFeedbackNotice(store.get(ehJobStartFeedbackAtom), 'http://server-a', {
      ...runningJob,
      id: 'next-job',
    }),
    '',
  );
  store.set(ehJobStartFeedbackAtom, null);
  assert.equal(
    ehJobStartFeedbackNotice(store.get(ehJobStartFeedbackAtom), 'http://server-a', runningJob),
    '',
  );
});

void test('a failed start keeps its message even when no job is running', () => {
  const feedback = ehJobStartFeedbackForError(
    'http://server-a',
    new Error('The server rejected the bearer token.'),
  );
  assert.equal(
    ehJobStartFeedbackNotice(feedback, 'http://server-a', null),
    'Batch request failed: The server rejected the bearer token.',
  );
  assert.equal(ehJobStartFeedbackNotice(feedback, 'http://server-b', null), '');
});
