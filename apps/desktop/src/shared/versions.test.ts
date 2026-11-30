import test from 'node:test';
import assert from 'node:assert/strict';
import { attachVersionPath, defaultVersionId, versionPath } from './versions.js';

void test('card opening defaults to an active version, or the first version when all are missing', () => {
  const versions = [
    { versionId: 'missing-old', status: 'missing' },
    { versionId: 'active-copy', status: 'active' },
  ];
  assert.equal(defaultVersionId('book', versions), 'active-copy');
  assert.equal(defaultVersionId('book', versions.slice(0, 1)), 'missing-old');
  assert.equal(defaultVersionId('book'), 'book');
});

void test('selected file routes encode version and book identifiers', () => {
  assert.equal(versionPath('version/2'), '/api/versions/version%2F2');
  assert.equal(attachVersionPath('book/1'), '/api/entries/book%2F1/versions');
});
