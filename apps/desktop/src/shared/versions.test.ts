import test from 'node:test';
import assert from 'node:assert/strict';
import { attachVersionBody, attachVersionPath, defaultVersionId, versionOpenBody, versionPath } from './versions.js';

void test('card opening defaults to an active version, or the first version when all are missing', () => {
  const versions = [
    { versionId: 'missing-old', status: 'missing' },
    { versionId: 'active-copy', status: 'active' },
  ];
  assert.equal(defaultVersionId('book', versions), 'active-copy');
  assert.equal(defaultVersionId('book', versions.slice(0, 1)), 'missing-old');
  assert.equal(defaultVersionId('book'), 'book');
});

void test('selected file requests use the encoded version routes and open body', () => {
  assert.equal(versionPath('version/2'), '/api/versions/version%2F2');
  assert.equal(attachVersionPath('book/1'), '/api/entries/book%2F1/versions');
  assert.deepEqual(attachVersionBody('v-2'), { versionId: 'v-2' });
  assert.deepEqual(versionOpenBody('v-2', 'event-1', 123), {
    eventId: 'event-1', openedAt: 123, versionId: 'v-2',
  });
});
