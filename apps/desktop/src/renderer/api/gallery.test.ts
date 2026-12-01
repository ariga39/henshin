import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  cacheSavedEhSettings,
  ehSettingsQueryOptions,
  refreshEhSettingsAfterSave,
} from './gallery.js';
import type { EhSettings } from './queries.js';

const settings = (site: EhSettings['site']): EhSettings => ({
  site,
  credentialsConfigured: false,
  language: '',
  useThumbnails: false,
  searchGid: false,
  preferOriginalTitle: false,
  additionalTags: false,
  includeExpunged: false,
  interval: 4,
  sendCookiesToEHentai: false,
});

void test('EH settings save settlement refreshes the canonical same-origin settings', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const origin = 'http://server-a';
  let serverSettings = settings('e-hentai.org');
  const newerSettings = settings('exhentai.org');
  const observer = new QueryObserver(client, {
    ...ehSettingsQueryOptions(origin),
    queryFn: async () => serverSettings,
  });
  const unsubscribe = observer.subscribe(() => {});

  await observer.refetch();
  serverSettings = newerSettings;
  await refreshEhSettingsAfterSave(client, origin);

  assert.deepEqual(observer.getCurrentResult().data, newerSettings);
  unsubscribe();
  client.clear();
});

void test('EH settings invalidation leaves other origins untouched and marks inactive data stale', async () => {
  const client = new QueryClient();
  const origin = 'http://server-a';
  const otherOrigin = 'http://server-b';
  const current = settings('e-hentai.org');
  client.setQueryData(ehSettingsQueryOptions(origin).queryKey, current);
  client.setQueryData(ehSettingsQueryOptions(otherOrigin).queryKey, settings('exhentai.org'));

  await refreshEhSettingsAfterSave(client, origin);

  assert.equal(client.getQueryState(ehSettingsQueryOptions(origin).queryKey)?.isInvalidated, true);
  assert.equal(
    client.getQueryState(ehSettingsQueryOptions(otherOrigin).queryKey)?.isInvalidated,
    false,
  );
  assert.deepEqual(client.getQueryData(ehSettingsQueryOptions(origin).queryKey), current);
  client.clear();
});

void test('successful EH settings response seeds only its origin before invalidation', async () => {
  const client = new QueryClient();
  const origin = 'http://server-a';
  const otherOrigin = 'http://server-b';
  const previous = settings('e-hentai.org');
  const authoritative = { ...previous, language: 'Japanese' };
  const otherSettings = settings('exhentai.org');
  client.setQueryData(ehSettingsQueryOptions(origin).queryKey, previous);
  client.setQueryData(ehSettingsQueryOptions(otherOrigin).queryKey, otherSettings);

  cacheSavedEhSettings(client, origin, authoritative);
  await refreshEhSettingsAfterSave(client, origin);

  assert.deepEqual(client.getQueryData(ehSettingsQueryOptions(origin).queryKey), authoritative);
  assert.equal(client.getQueryState(ehSettingsQueryOptions(origin).queryKey)?.isInvalidated, true);
  assert.deepEqual(
    client.getQueryData(ehSettingsQueryOptions(otherOrigin).queryKey),
    otherSettings,
  );
  assert.equal(
    client.getQueryState(ehSettingsQueryOptions(otherOrigin).queryKey)?.isInvalidated,
    false,
  );
  client.clear();
});
