import test from 'node:test';
import assert from 'node:assert/strict';
import { ehJobProgress } from './library-batch-state.js';
import type { EhJob } from '../api/eh-jobs.js';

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
