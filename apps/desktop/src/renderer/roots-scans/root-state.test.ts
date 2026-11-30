import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceRootEditDraft, rootEditPatch, sameNewRootDraft } from './root-state.js';
import type { RootEditDraft, RootEditValues } from './root-state.js';

const baseline: RootEditValues = { label: 'Comics', serverPath: '/nas/comics', exclusions: '.incoming, extras' };

void test('label-only PATCH preserves a blank label and omits path and exclusions', () => {
  assert.deepEqual(rootEditPatch({ ...baseline, label: '' }, baseline), { label: '' });
});

void test('exclusions-only PATCH omits label and path', () => {
  assert.deepEqual(rootEditPatch({ ...baseline, exclusions: 'scans, temp' }, baseline), { exclusions: ['scans', 'temp'] });
});

void test('path-only PATCH keeps the unchanged-path relocation behavior', () => {
  assert.deepEqual(rootEditPatch({ ...baseline, serverPath: '/nas/moved-comics' }, baseline), { serverPath: '/nas/moved-comics' });
  assert.deepEqual(rootEditPatch(baseline, baseline), {});
});

void test('add completion matches its snapshot but keeps newer input after a late response', () => {
  const submitted = { label: 'Comics', serverPath: '/nas/comics', exclusions: '' };
  assert.equal(sameNewRootDraft(submitted, submitted), true);
  assert.equal(sameNewRootDraft({ ...submitted, label: 'newer' }, submitted), false);
});

void test('successful edit advances its baseline and keeps later changes, including a deliberate revert', () => {
  const submitted: RootEditDraft = { id: 'root', baseline, values: { ...baseline, label: 'Renamed' } };
  const current: RootEditDraft = {
    id: 'root',
    baseline,
    values: { ...submitted.values, exclusions: 'archive' },
  };
  const advanced = advanceRootEditDraft(current, submitted);

  assert.ok(advanced);
  assert.deepEqual(advanced, {
    id: 'root',
    baseline: submitted.values,
    values: current.values,
  });
  assert.deepEqual(rootEditPatch(advanced.values, advanced.baseline), { exclusions: ['archive'] });

  const reverted = { ...advanced, values: { ...advanced.values, label: baseline.label } };
  assert.deepEqual(rootEditPatch(reverted.values, reverted.baseline), { label: 'Comics', exclusions: ['archive'] });
});
