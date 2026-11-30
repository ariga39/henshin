import assert from 'node:assert/strict';
import test from 'node:test';
import { adoptEhSettingsQuery, ehDefaults, ehSettingsDraftIsDirty, reconcileEhSaveResult, resetEhDraftForOrigin } from './eh-settings-state.js';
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

void test('save response advances the accepted baseline and preserves edits made while saving', () => {
  const submitted = { ...remoteSettings, language: 'Japanese' };
  const draft = { ehOrigin: 'http://alpha.test', ehSettings: submitted, ehBaseline: remoteSettings };
  const updated = submitted;
  const changedWhileSaving = { ...submitted, interval: 8 };
  const saved = reconcileEhSaveResult(
    { ...draft, ehSettings: changedWhileSaving },
    'http://alpha.test',
    'http://alpha.test',
    submitted,
    updated,
  );
  assert.deepEqual(saved.ehSettings, changedWhileSaving);
  assert.deepEqual(saved.ehBaseline, updated);
  assert.deepEqual(ehSettingsUpdateBody({ ...saved.ehSettings, language: 'English' }, saved.ehBaseline), {
    language: 'English', interval: 8,
  });

  const noLaterEdits = reconcileEhSaveResult(draft, 'http://alpha.test', 'http://alpha.test', submitted, updated);
  assert.deepEqual(noLaterEdits.ehSettings, updated);
  assert.deepEqual(noLaterEdits.ehBaseline, updated);
  assert.equal(reconcileEhSaveResult(draft, 'http://beta.test', 'http://alpha.test', submitted, updated), draft);
});

void test('clearing credentials leaves unsaved preferences and their baseline untouched', () => {
  const draft = {
    ehOrigin: 'http://alpha.test',
    ehSettings: { ...remoteSettings, language: 'Japanese' },
    ehBaseline: remoteSettings,
  };

  assert.equal(reconcileEhSaveResult(
    draft,
    'http://alpha.test',
    'http://alpha.test',
    draft.ehSettings,
    remoteSettings,
    true,
  ), draft);
  assert.deepEqual(ehSettingsUpdateBody(draft.ehSettings, draft.ehBaseline), { language: 'Japanese' });
});

void test('origin reset removes a prior server draft', () => {
  const reset = resetEhDraftForOrigin('http://beta.test');
  assert.equal(reset.ehOrigin, 'http://beta.test');
  assert.deepEqual(reset.ehSettings, ehDefaults);
  assert.deepEqual(reset.ehBaseline, ehDefaults);
});
