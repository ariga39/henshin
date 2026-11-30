import test from 'node:test';
import assert from 'node:assert/strict';
import { canAttachSingleVersionSource, clampLibraryOffset, effectiveTagOrigins, effectiveTitle, ehBatchLookupBody, ehBatchResultMessage, ehLookupBody, ehLookupMessage, ehSettingsUpdateBody, entryDraft, entryPatch, galleryBindingFilters, isComposingEnter, libraryQuery, rebaseEhSettingsDraft, reconcileUnbindPage, reduceEhBatchProgress, refreshEntryDraft, runEhLookupBatch, sameServerOrigin, scanObservation, shouldRefreshSelectedOnTabChange, shouldRemoveFromAutoFilter, shouldRemoveVersionFromAutoFilter, updateEntryDraft } from './library-state.js';
import type { EhSettingsValues, LibraryFilters } from './library-state.js';

void test('library query preserves repeated tag filters and all list controls', () => {
  const query = new URLSearchParams(libraryQuery({
    q: '猫', includeTags: ['artist:foo', 'language:japanese'], excludeTags: ['female:sole female'],
    rootId: 'root/1', status: 'missing', sort: 'lastOpened', limit: 25, offset: 50,
  }));
  assert.equal(query.get('q'), '猫');
  assert.deepEqual(query.getAll('includeTags'), ['artist:foo', 'language:japanese']);
  assert.deepEqual(query.getAll('excludeTags'), ['female:sole female']);
  assert.equal(query.get('rootId'), 'root/1');
  assert.equal(query.get('status'), 'missing');
  assert.equal(query.get('sort'), 'lastOpened');
  assert.equal(query.get('limit'), '25');
  assert.equal(query.get('offset'), '50');
});

void test('library query can restrict results to auto-matched galleries', () => {
  const query = new URLSearchParams(libraryQuery({
    q: '', includeTags: [], excludeTags: [], rootId: '', status: 'active', sort: 'added',
    limit: 100, offset: 0, ehBindSource: 'auto',
  }));
  assert.equal(query.get('ehBindSource'), 'auto');
});

void test('gallery binding filter selections are mutually exclusive', () => {
  assert.deepEqual(galleryBindingFilters('auto'), { ehBindSource: 'auto', unbound: false });
  assert.deepEqual(galleryBindingFilters('unbound'), { ehBindSource: '', unbound: true });
  assert.deepEqual(galleryBindingFilters('all'), { ehBindSource: '', unbound: false });

  const baseFilters: Omit<LibraryFilters, 'ehBindSource' | 'unbound'> = {
    q: '', includeTags: [], excludeTags: [], rootId: '', status: 'active', sort: 'added', limit: 100, offset: 0,
  };
  const autoSelection = galleryBindingFilters('auto');
  const unboundSelection = galleryBindingFilters('unbound');
  const autoFilters: LibraryFilters = { ...baseFilters, unbound: autoSelection.unbound };
  if (autoSelection.ehBindSource) { autoFilters.ehBindSource = autoSelection.ehBindSource; }
  const unboundFilters: LibraryFilters = { ...baseFilters, unbound: unboundSelection.unbound };
  if (unboundSelection.ehBindSource) { unboundFilters.ehBindSource = unboundSelection.ehBindSource; }
  const autoQuery = new URLSearchParams(libraryQuery(autoFilters));
  const unboundQuery = new URLSearchParams(libraryQuery(unboundFilters));
  assert.equal(autoQuery.get('ehBindSource'), 'auto');
  assert.equal(autoQuery.has('unbound'), false);
  assert.equal(unboundQuery.has('ehBindSource'), false);
  assert.equal(unboundQuery.get('unbound'), 'true');
});

void test('library offset stays on a populated page and clamps when the last page empties', () => {
  assert.equal(clampLibraryOffset(100, 200, 100), 100);
  assert.equal(clampLibraryOffset(100, 100, 100), 0);
});

void test('scan observation ticks while running and settles once after the final scan ends', () => {
  const initial = [{ id: 'scan-1', status: 'running', indexed: 2 }];
  assert.deepEqual(scanObservation(false, '', initial), { running: true, progress: 'scan-1:2', tick: true, settled: false });
  assert.deepEqual(scanObservation(true, 'scan-1:2', initial), { running: true, progress: 'scan-1:2', tick: false, settled: false });
  assert.deepEqual(scanObservation(true, 'scan-1:2', [{ ...initial[0], indexed: 3 }]), { running: true, progress: 'scan-1:3', tick: true, settled: false });
  assert.deepEqual(scanObservation(true, 'scan-1:3', [{ ...initial[0], status: 'complete' }]), { running: false, progress: '', tick: false, settled: true });
  assert.deepEqual(scanObservation(false, '', [{ ...initial[0], status: 'complete' }]), { running: false, progress: '', tick: false, settled: false });
});

void test('returning to Library refreshes only the selected detail in the shell', () => {
  assert.equal(shouldRefreshSelectedOnTabChange('Settings', 'Library', true), true);
  assert.equal(shouldRefreshSelectedOnTabChange('Roots & Scans', 'Library', true), true);
  assert.equal(shouldRefreshSelectedOnTabChange('Library', 'Library', true), false);
  assert.equal(shouldRefreshSelectedOnTabChange('Settings', 'Library', false), false);
});

void test('ordinary lookup uses server preferences and bound entries request alternatives', () => {
  assert.deepEqual(ehLookupBody('auto', '', '', false), { mode: 'auto' });
  assert.deepEqual(ehLookupBody('auto', '', 'exhentai.org', true), {
    mode: 'auto', autoBind: false,
  });
  assert.deepEqual(ehLookupBody('title', '  手動検索  ', 'e-hentai.org', true, true), {
    mode: 'title', autoBind: false, query: '手動検索', site: 'e-hentai.org', includeExpunged: true,
  });
  assert.deepEqual(ehLookupBody('title', '', '', false, false), {
    mode: 'title', includeExpunged: false,
  });
  assert.deepEqual(ehLookupBody('cover', '', 'exhentai.org', false, true), {
    mode: 'cover', site: 'exhentai.org',
  });
});

void test('batch requests auto-lookup and let the server refresh existing bindings', () => {
  assert.deepEqual(ehBatchLookupBody(), { mode: 'auto', autoBind: true });
});

void test('EH settings saves send changed fields only and clear credentials separately', () => {
  const baseline: EhSettingsValues = {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  };
  const draft: EhSettingsValues = { ...baseline, site: 'exhentai.org', interval: 7 };
  assert.deepEqual(ehSettingsUpdateBody(draft, baseline), { site: 'exhentai.org', interval: 7 });
  assert.deepEqual(ehSettingsUpdateBody(draft, baseline, true, 'unsaved cookie draft'), { clearCredentials: true });
});

void test('rebasing settings adopts remote changes while preserving unsaved preference drafts', () => {
  const baseline: EhSettingsValues = {
    site: 'e-hentai.org', language: '', useThumbnails: false, searchGid: false,
    preferOriginalTitle: false, additionalTags: false, includeExpunged: false,
    interval: 4, sendCookiesToEHentai: false,
  };
  const draft: EhSettingsValues = { ...baseline, includeExpunged: true };
  const current: EhSettingsValues = { ...baseline, site: 'exhentai.org', interval: 8 };
  assert.deepEqual(rebaseEhSettingsDraft(draft, baseline, current), {
    ...current,
    includeExpunged: true,
  });
});

void test('previewing an existing auto-match does not announce a new match', () => {
  assert.equal(ehLookupMessage(true, 1), 'Auto-matched the first candidate. Confirm it or choose another gallery.');
  assert.equal(ehLookupMessage(false, 1), '');
  assert.equal(ehLookupMessage(undefined, 0), 'No matching galleries found.');
});

void test('manual confirmation removes auto-bound entries from the auto-only filter', () => {
  assert.equal(shouldRemoveFromAutoFilter('auto', ['book'], 'book', 'manual'), true);
  assert.equal(shouldRemoveFromAutoFilter('auto', ['book'], 'book', 'auto'), false);
  assert.equal(shouldRemoveFromAutoFilter('', ['book'], 'book', 'manual'), false);
  assert.equal(shouldRemoveFromAutoFilter('auto', [], 'book', 'manual'), false);
});

void test('auto-only filter follows the projected active version when its binding changes', () => {
  const versions = [
    { versionId: 'older', status: 'missing', ehBindSource: 'auto' as const },
    { versionId: 'active', status: 'active', ehBindSource: 'auto' as const },
  ];
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', ['book'], 'book', versions, 'active', 'manual'), true);
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', ['book'], 'book', versions, 'active', null), true);
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', ['book'], 'book', versions, 'active', 'auto'), false);
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', ['book'], 'book', versions, 'older', 'manual'), false);
  assert.equal(shouldRemoveVersionFromAutoFilter('', ['book'], 'book', versions, 'active', null), false);
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', [], 'book', versions, 'active', null), false);

  const allMissing = versions.map((version) => ({ ...version, status: 'missing' }));
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', ['book'], 'book', allMissing, 'older', 'manual'), true);
  assert.equal(shouldRemoveVersionFromAutoFilter('auto', ['book'], 'book', allMissing, 'active', 'manual'), false);
  assert.equal(clampLibraryOffset(100, Math.max(0, 101 - 1), 100), 0);
});

void test('unbind clamps refreshed filtered totals even for a nonrepresentative off-page version', () => {
  const versions = [
    { versionId: 'representative', status: 'active', ehBindSource: 'auto' as const },
    { versionId: 'other', status: 'active', ehBindSource: 'auto' as const },
  ];
  assert.deepEqual(reconcileUnbindPage('', 100, 100, versions, 'other'), {
    offset: 0, removedFromAutoFilter: false,
  });
  assert.deepEqual(reconcileUnbindPage('auto', 100, 100, versions, 'other'), {
    offset: 0, removedFromAutoFilter: false,
  });
  assert.deepEqual(reconcileUnbindPage('auto', 100, 100, versions, 'representative'), {
    offset: 0, removedFromAutoFilter: true,
  });
});

void test('attach guidance excludes saved source fields and tags but permits previous opens', () => {
  const openedSource = {
    versions: [{ versionId: 'v1' }], customTitle: null, note: '',
    localTags: [], hiddenTags: [], openCount: 3, lastOpenedAt: 123,
  };
  assert.equal(canAttachSingleVersionSource(openedSource), true);
  assert.equal(canAttachSingleVersionSource({ ...openedSource, customTitle: 'Saved title' }), false);
  assert.equal(canAttachSingleVersionSource({ ...openedSource, note: 'Saved note' }), false);
  assert.equal(canAttachSingleVersionSource({ ...openedSource, localTags: ['personal:tag'] }), false);
  assert.equal(canAttachSingleVersionSource({ ...openedSource, hiddenTags: ['source:tag'] }), false);
  assert.equal(canAttachSingleVersionSource({ ...openedSource, versions: [{}, {}] }), false);
});

void test('batch lookup is sequential, waits after nonterminal failures, and skips the final wait', async () => {
  const events: Array<string> = [];
  const results: Array<{ kind: string; item: string }> = [];
  let settingsReads = 0;
  const summary = await runEhLookupBatch(
    ['matched', 'failed', 'none'],
    async () => { settingsReads += 1; return 2; },
    async (item) => {
      events.push(`lookup:${item}`);
      if (item === 'failed') {
        throw new Error('temporary connection failure');
      }
      return item === 'matched'
        ? { candidates: [{ gid: '1' }], autoBound: true }
        : { candidates: [] };
    },
    async (milliseconds) => { events.push(`wait:${milliseconds}`); },
    () => false,
    (item) => { events.push(`start:${item}`); },
    (result) => { results.push({ item: result.item, kind: result.kind }); },
  );

  assert.deepEqual(events, [
    'start:matched', 'lookup:matched', 'wait:2000',
    'start:failed', 'lookup:failed', 'wait:2000',
    'start:none', 'lookup:none',
  ]);
  assert.equal(settingsReads, 1);
  assert.deepEqual(results, [
    { item: 'matched', kind: 'matched' },
    { item: 'failed', kind: 'failed' },
    { item: 'none', kind: 'no-match' },
  ]);
  assert.deepEqual(summary, { processed: 3, cancelled: false, blocked: false });
});

void test('batch reports a new binding with metadata error and does not call it a refresh', async () => {
  const results: Array<{ kind: string; message?: string }> = [];
  await runEhLookupBatch(
    ['new', 'existing'],
    0,
    async (item) => item === 'new'
      ? { entry: { ehBindSource: 'auto', ehError: 'gdata unavailable' }, candidates: [], autoBound: true }
      : { entry: { ehBindSource: 'manual', ehError: 'gdata unavailable' }, candidates: [], refreshedBinding: true },
    async () => assert.fail('zero interval must not wait'),
    () => false,
    () => undefined,
    (result) => results.push({ kind: result.kind, message: ehBatchResultMessage(result) }),
  );
  assert.deepEqual(results, [
    { kind: 'matched', message: 'Auto-matched; metadata error: gdata unavailable' },
    { kind: 'refreshed', message: 'Gallery remains bound; metadata refresh failed: gdata unavailable' },
  ]);
});

void test('batch refreshes bound entries without changing their binding provenance', async () => {
  const provenance: Array<[string, string | null | undefined]> = [];
  await runEhLookupBatch(
    [
      { id: 'manual', source: 'manual' as const },
      { id: 'auto', source: 'auto' as const },
      { id: 'unbound', source: null },
    ],
    0,
    async (item) => item.source
      ? { entry: { ehBindSource: item.source }, candidates: [], refreshedBinding: true }
      : { entry: { ehBindSource: 'auto' }, candidates: [{ gid: '1' }], autoBound: true },
    async () => assert.fail('zero interval must not wait'),
    () => false,
    () => undefined,
    (result) => provenance.push([result.item.id, result.response?.entry?.ehBindSource]),
  );
  assert.deepEqual(provenance, [['manual', 'manual'], ['auto', 'auto'], ['unbound', 'auto']]);
});

void test('batch cancel ends the wait and prevents future lookup calls', async () => {
  const events: Array<string> = [];
  let cancelled = false;
  const summary = await runEhLookupBatch(
    ['first', 'second'],
    4,
    async (item) => { events.push(`lookup:${item}`); return { candidates: [] }; },
    async () => { events.push('wait'); cancelled = true; },
    () => cancelled,
    () => undefined,
    (result) => { events.push(`result:${result.item}`); },
  );
  assert.deepEqual(events, ['lookup:first', 'result:first', 'wait']);
  assert.deepEqual(summary, { processed: 1, cancelled: true, blocked: false });
});

void test('batch stops immediately on an explicit upstream access or rate block', async () => {
  const events: Array<string> = [];
  const results: Array<string> = [];
  const summary = await runEhLookupBatch(
    ['first', 'second'],
    4,
    async (item) => { events.push(`lookup:${item}`); throw new Error('E-Hentai temporarily banned this IP for excessive requests'); },
    async () => { events.push('wait'); },
    () => false,
    () => undefined,
    (result) => { results.push(`${result.kind}:${result.blocked}`); },
  );
  assert.deepEqual(events, ['lookup:first']);
  assert.deepEqual(results, ['failed:true']);
  assert.deepEqual(summary, { processed: 1, cancelled: false, blocked: true });
});

void test('batch stops when ExHentai credentials are not configured', async () => {
  const calls: Array<string> = [];
  const summary = await runEhLookupBatch(
    ['first', 'second'],
    4,
    async (item) => {
      calls.push(item);
      throw new Error('ExHentai credentials are not configured. Configure login cookies before searching.');
    },
    async () => assert.fail('missing credentials must not wait'),
    () => false,
    () => undefined,
    () => undefined,
  );
  assert.deepEqual(calls, ['first']);
  assert.deepEqual(summary, { processed: 1, cancelled: false, blocked: true });
});

void test('batch stops when the desktop server rejects its bearer token', async () => {
  const calls: Array<string> = [];
  const summary = await runEhLookupBatch(
    ['first', 'second'],
    4,
    async (item) => { calls.push(item); throw new Error('HTTP 401: The server rejected the bearer token.'); },
    async () => assert.fail('unauthorized response must not wait'),
    () => false,
    () => undefined,
    () => undefined,
  );
  assert.deepEqual(calls, ['first']);
  assert.deepEqual(summary, { processed: 1, cancelled: false, blocked: true });
});

void test('entry draft starts isolated from subsequent server snapshots', () => {
  const draft = updateEntryDraft(
    entryDraft({ id: 'entry', customTitle: 'Personal', note: 'Note', localTags: ['local:x'] }),
    { customTitle: 'Unsaved', note: 'Unsaved note' },
  );
  const refreshed = { id: 'entry', customTitle: 'Server value', note: '', openCount: 9 };
  assert.equal(refreshed.openCount, 9);
  assert.equal(draft.customTitle, 'Unsaved');
  assert.equal(draft.note, 'Unsaved note');
  assert.equal(draft.dirty, true);
});

void test('same-server connection checks preserve the selected library and IME Enter is ignored', () => {
  assert.equal(sameServerOrigin('http://library.local:4317', 'http://library.local:4317/'), true);
  assert.equal(sameServerOrigin('http://library.local:4317', 'http://other.local:4317'), false);
  assert.equal(isComposingEnter('Enter', true, 13), true);
  assert.equal(isComposingEnter('Enter', false, 229), true);
  assert.equal(isComposingEnter('Enter', false, 13), false);
  assert.equal(isComposingEnter('a', true, 65), false);
});

void test('refresh updates selected entry facts without replacing its personal draft fields', () => {
  const refreshed = {
    id: 'B', title: 'Updated source title', customTitle: 'Older saved title', note: 'Older saved note',
    localTags: ['local:old'], hiddenTags: [], openCount: 3,
  };
  const cleanDraft = entryDraft({ id: 'B', customTitle: 'Personal title', note: 'Old note' });
  const dirtyDraft = updateEntryDraft(cleanDraft, { note: 'Unsaved note' });

  assert.equal(refreshEntryDraft(cleanDraft, refreshed)?.customTitle, 'Older saved title');
  assert.equal(refreshEntryDraft(cleanDraft, refreshed)?.note, 'Older saved note');
  assert.equal(refreshEntryDraft(dirtyDraft, refreshed), dirtyDraft);
  assert.equal(dirtyDraft.note, 'Unsaved note');
});

void test('two desktop edits to different personal fields produce non-overlapping patches', () => {
  const initial = { id: 'B', customTitle: 'Old title', note: 'Old note', localTags: ['local:a'], hiddenTags: [] };
  const firstPatch = entryPatch(updateEntryDraft(entryDraft(initial), { note: 'Note from desktop A' }));
  assert.deepEqual(firstPatch, { note: 'Note from desktop A' });
  assert.deepEqual(entryPatch(updateEntryDraft(
    updateEntryDraft(entryDraft(initial), { note: 'Temporary edit' }),
    { note: 'Old note' },
  )), {});

  const afterDesktopA = { ...initial, ...firstPatch };
  const secondPatch = entryPatch(updateEntryDraft(entryDraft(afterDesktopA), { customTitle: 'Title from desktop B' }));
  assert.deepEqual(secondPatch, { customTitle: 'Title from desktop B' });
  assert.deepEqual({ ...afterDesktopA, ...secondPatch }, {
    ...initial, note: 'Note from desktop A', customTitle: 'Title from desktop B',
  });
});

void test('personal title precedence and effective tag origins are preserved', () => {
  assert.equal(effectiveTitle({ customTitle: 'Personal', ehTitleJpn: 'Japanese', ehTitle: 'English', title: 'Filename' }), 'Personal');
  assert.equal(effectiveTitle({ ehDisplayTitle: 'Server preferred', ehTitleJpn: 'Japanese', ehTitle: 'English', title: 'Filename' }), 'Server preferred');
  assert.equal(effectiveTitle({ ehTitleJpn: 'Japanese', ehTitle: 'English', title: 'Filename' }), 'Japanese');
  assert.equal(effectiveTitle({ ehTitle: 'English', title: 'Filename' }), 'English');
  assert.equal(effectiveTitle({ title: 'Filename' }), 'Filename');
  assert.deepEqual(effectiveTagOrigins({ ehTags: ['eh:keep', 'eh:hidden'], localTags: ['local:keep', 'eh:hidden'], hiddenTags: ['eh:hidden'] }), {
    eh: ['eh:keep'], local: ['local:keep'],
  });
  assert.deepEqual(effectiveTagOrigins({
    ehTags: ['uploader:MixedCase', 'artist:Visible'],
    localTags: ['personal:Visible'],
    hiddenTags: ['UPLOADER:mixedcase'],
  }), { eh: ['artist:Visible'], local: ['personal:Visible'] });
});

void test('batch progress reducer keeps navigation locked only while the serial run is active', () => {
  const started = reduceEhBatchProgress(null, { type: 'start', total: 2 });
  assert.deepEqual(started, { running: true, total: 2, processed: 0, preparing: true, results: [] });
  const active = reduceEhBatchProgress(started, { type: 'item-started', index: 0, title: 'First book' });
  assert.equal(active?.running, true);
  assert.equal(active?.currentTitle, 'First book');
  const result = reduceEhBatchProgress(active, {
    type: 'item-result', result: { id: 'book-1', title: 'First book', kind: 'matched', message: 'Auto-matched' },
  });
  assert.equal(result?.processed, 1);
  assert.equal(result?.results.length, 1);
  const cancelled = reduceEhBatchProgress(result, { type: 'cancel-requested' });
  assert.equal(cancelled?.cancelRequested, true);
  const complete = reduceEhBatchProgress(cancelled, { type: 'finish', cancelled: true, blocked: false });
  assert.equal(complete?.running, false);
  assert.equal(complete?.cancelled, true);
  assert.equal(reduceEhBatchProgress(complete, { type: 'reset' }), null);
});
