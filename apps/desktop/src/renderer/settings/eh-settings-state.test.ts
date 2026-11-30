import assert from 'node:assert/strict';
import test from 'node:test';
import { ehDefaults, ehDraftAtom, ehSettingFields, resetEhDraftForOrigin } from './eh-settings-state.js';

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
