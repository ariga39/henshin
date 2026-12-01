import assert from 'node:assert/strict';
import test from 'node:test';
import { FormApi } from '@tanstack/react-form';
import {
  ehDefaults,
  ehDirtyValues,
  ehDraftAtom,
  ehSettingFields,
  resetEhDraftForOrigin,
  shouldResetEhSettingField,
} from './eh-settings-state.js';
import type { EhSettingsValues } from '../domain/library-state.js';

void test('EH route snapshot stores only preferences that Form marks dirty', () => {
  assert.deepEqual(ehSettingFields, Object.keys(ehDefaults));
  assert.deepEqual(ehDraftAtom.init, {
    ehOrigin: '',
    ehBaseline: ehDefaults,
    ehDirty: {},
  });

  const baseline = { ...ehDefaults, language: 'French' };
  assert.deepEqual(resetEhDraftForOrigin('http://alpha.test', baseline), {
    ehOrigin: 'http://alpha.test',
    ehBaseline: baseline,
    ehDirty: {},
  });
});

void test('a reverted preference is omitted from a later partial save after a remote change', () => {
  const baseline: EhSettingsValues = { ...ehDefaults, language: 'French' };
  const form = new FormApi({ defaultValues: baseline });

  form.setFieldValue('language', 'Japanese');
  assert.equal(form.getFieldMeta('language')?.isDirty, true);
  form.setFieldValue('language', 'French');
  if (
    shouldResetEhSettingField('language', 'French', form.options.defaultValues ?? baseline, false)
  ) {
    form.resetField('language');
  }
  assert.equal(form.getFieldMeta('language')?.isDirty, false);

  // Another client changes the server value, but this form has not refetched.
  form.setFieldValue('interval', 8);
  assert.deepEqual(
    ehDirtyValues(form.state.values, (field) => form.getFieldMeta(field)?.isDirty === true),
    { interval: 8 },
  );
});

void test('a deliberate revert during submit stays dirty across the save response', () => {
  const baseline = { ...ehDefaults };
  const form = new FormApi({ defaultValues: baseline });

  form.setFieldValue('language', 'Japanese');
  const submitted = ehDirtyValues(
    form.state.values,
    (field) => form.getFieldMeta(field)?.isDirty === true,
  );
  assert.deepEqual(submitted, { language: 'Japanese' });

  form.setFieldValue('language', '');
  if (shouldResetEhSettingField('language', '', form.options.defaultValues ?? baseline, true)) {
    form.resetField('language');
  }
  assert.deepEqual(
    ehDirtyValues(form.state.values, (field) => form.getFieldMeta(field)?.isDirty === true),
    { language: '' },
  );
});
