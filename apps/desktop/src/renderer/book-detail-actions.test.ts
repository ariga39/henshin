import test from 'node:test';
import assert from 'node:assert/strict';
import { activateBookSelection, activateBookVersion, activateDetailOrigin, captureBookDetailAction, isCurrentBookDetailAction } from './book-detail-actions.js';

void test('late book and version replies are rejected after selection, version, or server changes', () => {
  activateDetailOrigin('http://server-a');
  activateBookSelection('http://server-a', 'book-a');
  activateBookVersion('http://server-a', 'book-a', 'version-1');
  const oldVersion = captureBookDetailAction('http://server-a', 'book-a', 'version-1');
  const selectionOnly = captureBookDetailAction('http://server-a', 'book-a');

  activateBookVersion('http://server-a', 'book-a', 'version-2');
  assert.equal(isCurrentBookDetailAction(oldVersion), false);
  assert.equal(isCurrentBookDetailAction(selectionOnly), true);

  activateBookSelection('http://server-a', 'book-b');
  assert.equal(isCurrentBookDetailAction(selectionOnly), false);
  activateBookVersion('http://server-a', 'book-b', 'version-b');
  const otherBook = captureBookDetailAction('http://server-a', 'book-b', 'version-b');
  assert.equal(isCurrentBookDetailAction(otherBook), true);
  activateDetailOrigin('http://server-b');
  assert.equal(isCurrentBookDetailAction(otherBook), false);
});

