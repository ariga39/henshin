import test from 'node:test';
import assert from 'node:assert/strict';
import { attachVersionBody, attachVersionPath, batchEhLookup, defaultVersionId, isCurrentVersionAction, mergeVersionDetails, versionOpenBody, versionPath } from './versions.js';

test('card opening defaults to an active version, or the first version when all are missing', () => {
  const versions = [
    { versionId: 'missing-old', status: 'missing' },
    { versionId: 'active-copy', status: 'active' },
  ];
  assert.equal(defaultVersionId('book', versions), 'active-copy');
  assert.equal(defaultVersionId('book', versions.slice(0, 1)), 'missing-old');
  assert.equal(defaultVersionId('book'), 'book');
});

test('card opening prefers a healthy active version when another active version failed indexing', () => {
  const versions = [
    { versionId: 'failed-copy', status: 'active', indexError: 'invalid zip' },
    { versionId: 'healthy-copy', status: 'active', indexError: null },
  ];
  assert.equal(defaultVersionId('book', versions), 'healthy-copy');
  assert.equal(defaultVersionId('book', versions.slice(0, 1)), 'failed-copy');
});

test('batch EH lookup targets the active version when an older version is missing', () => {
  const lookup = batchEhLookup('book', [
    { versionId: 'old-missing', status: 'missing' },
    { versionId: 'new-active', status: 'active' },
  ]);
  assert.deepEqual(lookup, {
    versionId: 'new-active',
    path: '/api/versions/new-active/eh-lookup',
  });
});

test('EH results are current only for the same selected version generation', () => {
  assert.equal(isCurrentVersionAction('version-a', 'version-a', 3, 3), true);
  assert.equal(isCurrentVersionAction('version-a', 'version-b', 3, 4), false);
  assert.equal(isCurrentVersionAction('version-a', 'version-a', 3, 4), false);
});

test('selected file requests use the encoded version routes and open body', () => {
  assert.equal(versionPath('version/2'), '/api/versions/version%2F2');
  assert.equal(attachVersionPath('book/1'), '/api/entries/book%2F1/versions');
  assert.deepEqual(attachVersionBody('v-2'), { versionId: 'v-2' });
  assert.deepEqual(versionOpenBody('v-2', 'event-1', 123), {
    eventId: 'event-1', openedAt: 123, versionId: 'v-2',
  });
});

test('version updates preserve the book editor and other file versions', () => {
  const book = {
    id: 'book', customTitle: 'Personal title', note: 'Shared note', openCount: 4,
    versions: [
      { id: 'book', versionId: 'v1', title: 'Original', ehGid: undefined },
      { id: 'book', versionId: 'v2', title: 'Second', ehGid: undefined },
    ],
  };

  const updated = mergeVersionDetails(book, { title: 'Server returned title', ehGid: '42' }, 'v2');

  assert.equal(updated.customTitle, 'Personal title');
  assert.equal(updated.note, 'Shared note');
  assert.equal(updated.openCount, 4);
  assert.equal(updated.versions?.[0].title, 'Original');
  assert.equal(updated.versions?.[1].title, 'Server returned title');
  assert.equal(updated.versions?.[1].ehGid, '42');
});
