import assert from 'node:assert/strict';
import test from 'node:test';
import {
  remainingRootEditOverrides,
  rootEditOverrides,
  rootEditOverridesAfterFailure,
  rootEditPatch,
  rootEditValues,
  sameRootFormValues,
} from './root-state.js';
import type { RootEditValues } from './root-state.js';

const baseline: RootEditValues = {
  label: 'Comics',
  serverPath: '/nas/comics',
  exclusions: '.incoming, extras',
};

void test('only edited fields are merged over refreshed server values', () => {
  const refreshed = { ...baseline, label: 'Renamed elsewhere' };
  assert.deepEqual(rootEditValues(refreshed, { exclusions: 'archive' }, null), {
    ...refreshed,
    exclusions: 'archive',
  });
});

void test('a field returned to its baseline is omitted from the draft and PATCH', () => {
  assert.deepEqual(rootEditOverrides({ ...baseline, label: 'Renamed' }, baseline), {
    label: 'Renamed',
  });
  assert.deepEqual(rootEditOverrides(baseline, baseline), {});
  assert.deepEqual(rootEditPatch({ label: 'Renamed' }), { label: 'Renamed' });
  assert.deepEqual(rootEditPatch({ label: '' }), { label: '' });
  assert.deepEqual(rootEditPatch({ exclusions: 'scans, temp' }), {
    exclusions: ['scans', 'temp'],
  });
});

void test('a pending root save compares edits with its submitted values', () => {
  const pending = { label: 'Renamed', serverPath: '/nas/comics', exclusions: '.incoming' };
  const pendingBaseline = rootEditValues(baseline, {}, pending);

  assert.deepEqual(rootEditOverrides({ ...pendingBaseline, label: 'Comics' }, pendingBaseline), {
    label: 'Comics',
  });
  assert.deepEqual(
    rootEditOverrides({ ...pendingBaseline, label: 'Renamed' }, pendingBaseline),
    {},
  );
});

void test('a late root save clears acknowledged fields and keeps later edits', () => {
  const submitted = { ...baseline, label: 'Renamed' };
  assert.deepEqual(remainingRootEditOverrides({ label: 'Renamed' }, submitted), {});
  assert.deepEqual(remainingRootEditOverrides({ label: 'Comics' }, submitted), {
    label: 'Comics',
  });
  assert.deepEqual(
    remainingRootEditOverrides({ label: 'Comics', serverPath: '/nas/moved' }, submitted),
    { label: 'Comics', serverPath: '/nas/moved' },
  );
});

void test('a failed root save drops a revert and keeps edits made while pending', () => {
  const submitted = { label: 'Renamed' };
  const editedWhilePending = { label: baseline.label, serverPath: '/nas/newer' };
  const failedDraft = rootEditOverridesAfterFailure(submitted, editedWhilePending, baseline);
  const refreshed = { ...baseline, serverPath: '/nas/refreshed', exclusions: 'new, server' };

  assert.deepEqual(failedDraft, { serverPath: '/nas/newer' });
  assert.deepEqual(rootEditPatch(failedDraft), {
    serverPath: '/nas/newer',
  });
  assert.deepEqual(rootEditValues(refreshed, failedDraft, null), {
    ...refreshed,
    label: baseline.label,
    serverPath: '/nas/newer',
  });
});

void test('a failed root save drops a reverted submitted value and keeps newer edits', () => {
  const failedDraft = rootEditOverridesAfterFailure(
    { label: 'Renamed' },
    { label: 'Comics', exclusions: 'archive' },
    baseline,
  );

  assert.deepEqual(failedDraft, { exclusions: 'archive' });
  assert.deepEqual(rootEditPatch(failedDraft), { exclusions: ['archive'] });
  assert.deepEqual(rootEditOverridesAfterFailure({ label: 'Renamed' }, {}, baseline), {
    label: 'Renamed',
  });
  assert.deepEqual(
    rootEditOverridesAfterFailure({ label: 'Renamed' }, {}, { ...baseline, label: 'Renamed' }),
    {},
  );
});

void test('the add form still recognizes a completed submission', () => {
  assert.equal(sameRootFormValues(baseline, { ...baseline }), true);
  assert.equal(sameRootFormValues(baseline, { ...baseline, label: 'Other' }), false);
});
