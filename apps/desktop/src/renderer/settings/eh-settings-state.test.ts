import assert from 'node:assert/strict';
import test from 'node:test';
import { adoptEhSaveResult, adoptEhSettingsQuery, ehDefaults, ehSettingsDraftIsDirty, resetEhDraftForOrigin } from './eh-settings-state.js';
import { ehSettingsUpdateBody } from '../domain/library-state.js';
import type { EhSettingsValues } from '../domain/library-state.js';

const remoteSettings: EhSettingsValues = {
  ...ehDefaults,
  language: 'English',
};

void test('clean forms adopt initial and background query values as the new baseline', () => {
  const initial = resetEhDraftForOrigin('', ehDefaults);
  const loaded = adoptEhSettingsQuery(initial, 'http://alpha.test', remoteSettings);

  assert.equal(loaded.ehOrigin, 'http://alpha.test');
  assert.deepEqual(loaded.ehSettings, remoteSettings);
  assert.deepEqual(loaded.ehBaseline, remoteSettings);

  const refreshedValues = { ...remoteSettings, site: 'exhentai.org' as const };
  const refreshed = adoptEhSettingsQuery(loaded, 'http://alpha.test', refreshedValues);
  assert.deepEqual(refreshed.ehSettings, refreshedValues);
  assert.deepEqual(refreshed.ehBaseline, refreshedValues);
});

void test('dirty forms preserve the complete local draft on background query updates', () => {
  const localDraft = { ...remoteSettings, language: 'Japanese' };
  const draft = { ehOrigin: 'http://alpha.test', ehSettings: localDraft, ehBaseline: remoteSettings };
  const updated = adoptEhSettingsQuery(
    draft,
    'http://alpha.test',
    { ...remoteSettings, site: 'exhentai.org', interval: 9 },
  );

  assert.equal(ehSettingsDraftIsDirty(draft), true);
  assert.equal(updated, draft);
  assert.deepEqual(updated.ehSettings, localDraft);
  assert.deepEqual(updated.ehBaseline, remoteSettings);
});

void test('restored dirty snapshot remains protected before form fields register', () => {
  const restored = {
    ehOrigin: 'http://alpha.test',
    ehSettings: { ...remoteSettings, language: 'Japanese' },
    ehBaseline: remoteSettings,
  };

  assert.equal(ehSettingsDraftIsDirty(restored), true);
  assert.equal(adoptEhSettingsQuery(restored, 'http://alpha.test', ehDefaults), restored);
});

void test('submits only fields changed from the form baseline', () => {
  const draft = { ...remoteSettings, language: 'Japanese', includeExpunged: true };

  assert.deepEqual(ehSettingsUpdateBody(draft, remoteSettings), {
    language: 'Japanese',
    includeExpunged: true,
  });
});

void test('save response resets only the unchanged submitted draft on the same origin', () => {
  const submitted = { ...remoteSettings, language: 'Japanese' };
  const draft = { ehOrigin: 'http://alpha.test', ehSettings: submitted, ehBaseline: remoteSettings };
  const updated = { ...submitted, site: 'exhentai.org' as const };
  const saved = adoptEhSaveResult(draft, 'http://alpha.test', 'http://alpha.test', submitted, updated);
  assert.deepEqual(saved.ehSettings, updated);
  assert.deepEqual(saved.ehBaseline, updated);

  const laterEdit = { ...draft, ehSettings: { ...submitted, interval: 8 } };
  assert.equal(adoptEhSaveResult(laterEdit, 'http://alpha.test', 'http://alpha.test', submitted, updated), laterEdit);
  assert.equal(adoptEhSaveResult(draft, 'http://beta.test', 'http://alpha.test', submitted, updated), draft);
});

void test('origin reset removes a prior server draft', () => {
  const reset = resetEhDraftForOrigin('http://beta.test');
  assert.equal(reset.ehOrigin, 'http://beta.test');
  assert.deepEqual(reset.ehSettings, ehDefaults);
  assert.deepEqual(reset.ehBaseline, ehDefaults);
});
