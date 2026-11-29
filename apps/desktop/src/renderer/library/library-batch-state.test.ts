import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import {
  batchNavigationLockAtom, batchSelectedIdsAtom, ehBatchProgressAtom, ehBatchSummaryDismissedAtom,
} from './library-batch-state.js';

void test('dismissing a completed batch preserves selection and does not unlock running work', () => {
  const store = createStore();
  store.set(batchSelectedIdsAtom, ['book-1']);
  store.set(ehBatchProgressAtom, { type: 'start', total: 1 });
  assert.equal(store.get(batchNavigationLockAtom), true);

  store.set(ehBatchProgressAtom, { type: 'finish', cancelled: false, blocked: false });
  store.set(ehBatchSummaryDismissedAtom, true);

  assert.equal(store.get(ehBatchSummaryDismissedAtom), true);
  assert.deepEqual(store.get(batchSelectedIdsAtom), ['book-1']);
  assert.equal(store.get(batchNavigationLockAtom), false);

  store.set(ehBatchSummaryDismissedAtom, false);
  store.set(ehBatchProgressAtom, { type: 'start', total: 1 });
  assert.equal(store.get(ehBatchSummaryDismissedAtom), false);
  assert.equal(store.get(batchNavigationLockAtom), true);
});
