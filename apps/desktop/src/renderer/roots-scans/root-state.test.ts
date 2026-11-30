import assert from 'node:assert/strict';
import test from 'node:test';
import { rootEditPatch, sameNewRootDraft, sameRootEditDraft } from './root-state.js';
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

void test('root draft comparisons preserve newer edits after a late response', () => {
  const submitted: RootEditDraft = { id: 'root', baseline, values: { ...baseline, label: 'Edited' } };
  assert.equal(sameRootEditDraft(submitted, submitted), true);
  assert.equal(sameRootEditDraft({ ...submitted, values: { ...submitted.values, exclusions: 'newer' } }, submitted), false);
  assert.equal(sameRootEditDraft(null, submitted), false);
  assert.equal(sameNewRootDraft({ label: 'newer', serverPath: '', exclusions: '' }, { label: '', serverPath: '', exclusions: '' }), false);
});
