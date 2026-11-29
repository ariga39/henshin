import assert from 'node:assert/strict';
import test from 'node:test';
import { canChangeServer, createInitialSettingsDraft, rebaseEhDraftForOrigin, refreshOptionalEhSettings, resetEhDraftForOrigin } from './settingsState.js';
import type { EhSettingsValues } from './libraryState.js';

const serverSettings: EhSettingsValues = {
  site: 'e-hentai.org', language: 'English', useThumbnails: false, searchGid: false,
  preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
  interval: 4, sendCookiesToEHentai: false,
};

void test('server changes ask the shell to confirm; same-origin URL edits do not', () => {
  let confirmations = 0;
  const confirm = () => { confirmations += 1; return false; };

  assert.equal(canChangeServer('http://server-a.test', 'http://server-a.test/path', confirm), true);
  assert.equal(canChangeServer('http://server-a.test', 'http://server-b.test', confirm), false);
  assert.equal(confirmations, 1);
  assert.equal(canChangeServer('http://server-a.test', 'http://server-b.test', () => true), true);
});

void test('fresh reader drafts have an id before the first save', () => {
  const draft = createInitialSettingsDraft();
  assert.match(draft.reader.id, /^[0-9a-f-]{36}$/i);
});

void test('late EH results from server A do not change the active server B draft', () => {
  const draft = {
    ...createInitialSettingsDraft(),
    ehOrigin: 'http://server-b.test',
    ehSettings: { ...serverSettings, language: 'Japanese' },
    ehBaseline: serverSettings,
  };
  const fromA = { ...serverSettings, site: 'exhentai.org' as const, language: 'French' };

  assert.equal(rebaseEhDraftForOrigin(draft, 'http://server-b.test', 'http://server-a.test', fromA), draft);
});

void test('changing origin clears only EH lookup draft state, even before the new settings load', () => {
  const draft = {
    ...createInitialSettingsDraft(),
    connectionUrl: 'http://server-b.test',
    connectionInitialized: true,
    ehOrigin: 'http://server-a.test',
    ehSettings: { ...serverSettings, language: 'Japanese' },
    ehBaseline: serverSettings,
    reader: { id: 'reader-id', name: 'Draft reader', mode: 'executable' as const, executable: '/reader', args: [], isDefault: true },
    readerArgs: '--draft-argument',
    readerInitialized: true,
  };

  const next = resetEhDraftForOrigin(draft, 'http://server-b.test');

  assert.equal(next.ehOrigin, 'http://server-b.test');
  assert.equal(next.ehSettings.language, '');
  assert.equal(next.ehBaseline.language, '');
  assert.equal(next.connectionUrl, draft.connectionUrl);
  assert.equal(next.reader.name, draft.reader.name);
  assert.equal(next.readerArgs, draft.readerArgs);
  assert.equal(next.readerInitialized, true);
});

void test('same-origin EH results rebase remote changes without dropping local edits', () => {
  const draft = {
    ...createInitialSettingsDraft(),
    ehOrigin: 'http://server-a.test',
    ehSettings: { ...serverSettings, language: 'Japanese' },
    ehBaseline: serverSettings,
  };
  const remote = { ...serverSettings, site: 'exhentai.org' as const };
  const next = rebaseEhDraftForOrigin(draft, 'http://server-a.test', 'http://server-a.test', remote);

  assert.equal(next.ehSettings.site, 'exhentai.org');
  assert.equal(next.ehSettings.language, 'Japanese');
  assert.equal(next.ehBaseline.site, 'exhentai.org');
});

void test('missing optional EH settings do not fail a successful connection test', async () => {
  await assert.doesNotReject(() => refreshOptionalEhSettings(async () => {
    throw new Error('404 Not Found');
  }));
});
