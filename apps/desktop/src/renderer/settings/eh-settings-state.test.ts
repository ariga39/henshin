import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ehDefaults,
  ehEdits,
  ehEditsAfterFailure,
  ehSettingFields,
  ehValues,
  remainingEhEdits,
} from './eh-settings-state.js';
import type { EhSettingsValues } from '../domain/library-state.js';

void test('EH draft renders server values merged with only edited fields', () => {
  assert.deepEqual(ehSettingFields, Object.keys(ehDefaults));
  assert.deepEqual(ehValues({ ...ehDefaults, language: 'French' }, null, { interval: 8 }), {
    ...ehDefaults,
    language: 'French',
    interval: 8,
  });
});

void test('a reverted preference is omitted from a later partial save', () => {
  const baseline: EhSettingsValues = { ...ehDefaults, language: 'French' };
  const change = (language: string) => ehEdits({ ...baseline, language }, baseline);

  assert.deepEqual(change('Japanese'), { language: 'Japanese' });
  assert.deepEqual(change('French'), {});
});

void test('a pending save compares edits with the submitted patch, not the old server values', () => {
  const pending = { language: 'Japanese' };
  const baseline = ehValues({ ...ehDefaults, language: 'French' }, pending, {});

  assert.deepEqual(ehEdits({ ...baseline, language: 'French' }, baseline), {
    language: 'French',
  });
  assert.deepEqual(ehEdits({ ...baseline, language: 'Japanese' }, baseline), {});
  assert.deepEqual(ehEdits({ ...baseline, language: 'Italian' }, baseline), {
    language: 'Italian',
  });
});

void test('a completed save clears acknowledged fields and keeps later edits', () => {
  assert.deepEqual(remainingEhEdits({ language: 'Japanese' }, { language: 'Japanese' }), {});
  assert.deepEqual(remainingEhEdits({ language: 'French' }, { language: 'Japanese' }), {
    language: 'French',
  });
  assert.deepEqual(
    remainingEhEdits({ language: 'French', interval: 8 }, { language: 'Japanese', interval: 8 }),
    { language: 'French' },
  );
});

void test('a failed save drops reverts to server data and keeps genuine newer edits', () => {
  const pending = { language: 'Japanese', interval: 8 };
  const server = { ...ehDefaults, language: 'French' };

  assert.deepEqual(ehEditsAfterFailure(pending, { language: 'French' }, server), {
    interval: 8,
  });
  assert.deepEqual(ehEditsAfterFailure(pending, { language: 'Italian', interval: 4 }, server), {
    language: 'Italian',
  });
  assert.deepEqual(
    ehEditsAfterFailure({ language: 'Japanese' }, {}, { ...ehDefaults, language: 'Japanese' }),
    {},
  );
});
