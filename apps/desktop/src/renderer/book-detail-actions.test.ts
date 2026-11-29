import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'jotai';
import { activateBookSelection, activateBookVersion, activateDetailOrigin, captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';
import { recordLookupFeedback } from './book-detail-state.js';

void test('late book and version replies are rejected after selection, version, or server changes', () => {
  const store = createStore();
  activateDetailOrigin(store, 'http://server-a');
  activateBookSelection(store, 'http://server-a', 'book-a');
  activateBookVersion(store, 'http://server-a', 'book-a', 'version-1');
  const oldVersion = captureBookDetailAction(store, 'http://server-a', 'book-a', 'version-1');
  const selectionOnly = captureBookDetailAction(store, 'http://server-a', 'book-a');

  activateBookVersion(store, 'http://server-a', 'book-a', 'version-2');
  assert.equal(isCurrentBookDetailAction(store, oldVersion), false);
  assert.equal(isCurrentBookDetailAction(store, selectionOnly), true);

  activateBookSelection(store, 'http://server-a', 'book-b');
  assert.equal(isCurrentBookDetailAction(store, selectionOnly), false);
  activateBookVersion(store, 'http://server-a', 'book-b', 'version-b');
  const otherBook = captureBookDetailAction(store, 'http://server-a', 'book-b', 'version-b');
  assert.equal(isCurrentBookDetailAction(store, otherBook), true);
  activateDetailOrigin(store, 'http://server-b');
  assert.equal(isCurrentBookDetailAction(store, otherBook), false);
});

void test('gallery feedback scopes a fresh refresh and preserves same-scope preview candidates', () => {
  const scope = { origin: 'http://server-a', entryId: 'book-a', versionId: 'version-1' };
  const message = 'Metadata refreshed.';
  const refreshed = recordLookupFeedback({ scope: null, pending: false, candidates: [], message: '' }, scope, message);
  assert.deepEqual(refreshed, { scope, pending: false, candidates: [], message });

  const preview = [{ gid: '123', token: 'token', domain: 'e-hentai.org', url: 'https://e-hentai.org/g/123/token/', title: 'Preview' }];
  const withPreview = recordLookupFeedback({ scope, pending: false, candidates: preview, message: '' }, scope, message);
  assert.deepEqual(withPreview.candidates, preview);
  const otherScope = recordLookupFeedback({ scope, pending: false, candidates: preview, message: '' },
    { ...scope, versionId: 'version-2' }, message);
  assert.deepEqual(otherScope.candidates, []);
});

