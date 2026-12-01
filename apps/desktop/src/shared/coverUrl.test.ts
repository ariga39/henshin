import assert from 'node:assert/strict';
import test from 'node:test';
import { coverUrl } from './coverUrl.js';

void test('builds a cover URL from the server filename key', () => {
  assert.equal(coverUrl('book-123-456-789.jpg'), 'henshin-cover://covers/book-123-456-789.jpg');
  assert.equal(
    coverUrl('漫画 あ.jpg'),
    'henshin-cover://covers/%E6%BC%AB%E7%94%BB%20%E3%81%82.jpg',
  );
});
