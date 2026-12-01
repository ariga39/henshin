import assert from 'node:assert/strict';
import test from 'node:test';
import { FieldApi, FormApi } from '@tanstack/react-form';
import { advanceRootEditDraft, rootEditPatch, sameRootFormValues } from './root-state.js';
import type { RootEditDraft, RootEditFieldMeta, RootEditValues } from './root-state.js';

const baseline: RootEditValues = {
  label: 'Comics',
  serverPath: '/nas/comics',
  exclusions: '.incoming, extras',
};

void test('label-only PATCH preserves a blank label and omits path and exclusions', () => {
  const fieldMeta: RootEditFieldMeta = {
    label: { isDefaultValue: false },
    serverPath: { isDefaultValue: true },
    exclusions: { isDefaultValue: true },
  };
  assert.deepEqual(rootEditPatch({ ...baseline, label: '' }, fieldMeta), { label: '' });
});

void test('exclusions-only PATCH omits label and path and converts the field value', () => {
  const fieldMeta: RootEditFieldMeta = {
    label: { isDefaultValue: true },
    serverPath: { isDefaultValue: true },
    exclusions: { isDefaultValue: false },
  };
  assert.deepEqual(rootEditPatch({ ...baseline, exclusions: 'scans, temp' }, fieldMeta), {
    exclusions: ['scans', 'temp'],
  });
});

void test('TanStack field metadata selects changed fields and recognizes a return to baseline', () => {
  const form = new FormApi({ defaultValues: baseline });
  const label = new FieldApi({ form, name: 'label' });
  const serverPath = new FieldApi({ form, name: 'serverPath' });
  const exclusions = new FieldApi({ form, name: 'exclusions' });
  const unmount = [label.mount(), serverPath.mount(), exclusions.mount()];

  label.setValue('Renamed');
  assert.deepEqual(rootEditPatch(form.state.values, form.state.fieldMeta), { label: 'Renamed' });

  const savedBaseline = { ...baseline, label: 'Renamed' };
  form.reset(savedBaseline);
  exclusions.setValue('archive');
  assert.deepEqual(rootEditPatch(form.state.values, form.state.fieldMeta), {
    exclusions: ['archive'],
  });

  label.setValue(baseline.label);
  assert.deepEqual(rootEditPatch(form.state.values, form.state.fieldMeta), {
    label: baseline.label,
    exclusions: ['archive'],
  });

  serverPath.setValue('/nas/new-comics');
  assert.deepEqual(rootEditPatch(form.state.values, form.state.fieldMeta), {
    label: baseline.label,
    serverPath: '/nas/new-comics',
    exclusions: ['archive'],
  });
  serverPath.setValue(savedBaseline.serverPath);
  assert.deepEqual(rootEditPatch(form.state.values, form.state.fieldMeta), {
    label: baseline.label,
    exclusions: ['archive'],
  });
  unmount.forEach((release) => release());
});

void test('successful edit advances its baseline and keeps later snapshot values', () => {
  const submitted: RootEditDraft = {
    id: 'root',
    baseline,
    values: { ...baseline, label: 'Renamed' },
  };
  const current: RootEditDraft = {
    id: 'root',
    baseline,
    values: { ...submitted.values, exclusions: 'archive' },
  };
  const advanced = advanceRootEditDraft(current, submitted);

  assert.ok(advanced);
  assert.deepEqual(advanced, { id: 'root', baseline: submitted.values, values: current.values });
  assert.equal(sameRootFormValues(advanced.baseline, submitted.values), true);
});
