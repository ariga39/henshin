import assert from 'node:assert/strict';
import test from 'node:test';
import { ehDefaults, rebaseEhDraftForOrigin, resetEhDraftForOrigin } from './eh-settings-state.js';
import type { EhSettingsValues } from '../domain/library-state.js';

const remoteSettings: EhSettingsValues = {
  ...ehDefaults,
  language: 'English',
};

void test('late EH results from another origin leave the active draft unchanged', () => {
  const draft = {
    ehOrigin: 'http://beta.test',
    ehSettings: { ...remoteSettings, language: 'Japanese' },
    ehBaseline: remoteSettings,
  };
  const lateResult = { ...remoteSettings, site: 'exhentai.org' as const, language: 'French' };

  assert.equal(rebaseEhDraftForOrigin(draft, 'http://beta.test', 'http://alpha.test', lateResult), draft);
});

void test('changing origin resets the EH draft before the next settings reply', () => {
  const draft = {
    ehOrigin: 'http://alpha.test',
    ehSettings: { ...remoteSettings, language: 'Japanese' },
    ehBaseline: remoteSettings,
  };
  const next = resetEhDraftForOrigin(draft, 'http://beta.test');

  assert.equal(next.ehOrigin, 'http://beta.test');
  assert.equal(next.ehSettings.language, '');
  assert.equal(next.ehBaseline.language, '');
});

void test('same-origin updates adopt remote changes and preserve local edits', () => {
  const draft = {
    ehOrigin: 'http://alpha.test',
    ehSettings: { ...remoteSettings, language: 'Japanese' },
    ehBaseline: remoteSettings,
  };
  const next = rebaseEhDraftForOrigin(
    draft,
    'http://alpha.test',
    'http://alpha.test',
    { ...remoteSettings, site: 'exhentai.org' },
  );

  assert.equal(next.ehSettings.site, 'exhentai.org');
  assert.equal(next.ehSettings.language, 'Japanese');
  assert.equal(next.ehBaseline.site, 'exhentai.org');
});

