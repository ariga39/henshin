import test from 'node:test';
import assert from 'node:assert/strict';
import { attachVersionBody, attachVersionPath, mergeVersionDetails, versionOpenBody, versionPath } from './versions.js';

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
