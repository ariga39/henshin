import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoverRequestHandler, parseCoverKey } from './coverProtocol.js';

void test('parses one encoded filename segment on the covers host', () => {
  assert.equal(
    parseCoverKey('henshin-cover://covers/book-123-456-789.jpg'),
    'book-123-456-789.jpg',
  );
  assert.equal(
    parseCoverKey('henshin-cover://covers/%E6%BC%AB%E7%94%BB-%E3%81%82.jpg'),
    '漫画-あ.jpg',
  );
});

void test('rejects malformed or multi-segment cover URLs', () => {
  for (const url of [
    'not a URL',
    'https://covers/book.jpg',
    'henshin-cover://other/book.jpg',
    'henshin-cover://covers/',
    'henshin-cover://covers/a/b.jpg',
    'henshin-cover://covers/a%2Fb.jpg',
    'henshin-cover://covers/a%5Cb.jpg',
    'henshin-cover://covers/%E0%A4%A',
    'henshin-cover://covers/book.jpg?x=1',
  ]) {
    assert.equal(parseCoverKey(url), null, url);
  }
});

void test('fetches the decoded filename through the configured server and returns image bytes', async () => {
  const bytes = Uint8Array.from([0xff, 0xd8, 0xff]);
  const requests: Array<{ url: string; authorization: string | null }> = [];
  const handle = createCoverRequestHandler(
    () => ({ url: 'http://henshin.local:8000/base', token: 'secret' }),
    async (input, init) => {
      requests.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('Authorization'),
      });
      return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    },
  );
  const response = await handle('henshin-cover://covers/book-123-456-789.jpg');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.deepEqual(requests, [
    {
      url: 'http://henshin.local:8000/api/covers/book-123-456-789.jpg',
      authorization: 'Bearer secret',
    },
  ]);
});

void test('preserves upstream errors without adding a cache policy', async () => {
  let requested = false;
  const handle = createCoverRequestHandler(
    () => ({ url: 'http://henshin.local', token: 'secret' }),
    async () => {
      requested = true;
      return new Response('invalid cover key', { status: 400 });
    },
  );
  const response = await handle('henshin-cover://covers/..-123-456.jpg');
  assert.equal(requested, true);
  assert.equal(response.status, 400);
  assert.equal(response.headers.has('Cache-Control'), false);
});

void test('uses a finite timeout and reports cover request timeouts clearly', async () => {
  let signal: AbortSignal | null | undefined;
  const handle = createCoverRequestHandler(
    () => ({ url: 'http://henshin.local', token: 'secret' }),
    async (_input, init) => {
      signal = init?.signal;
      throw new DOMException('The operation timed out.', 'TimeoutError');
    },
  );
  const response = await handle('henshin-cover://covers/book-123-456-789.jpg');
  assert.ok(signal);
  assert.equal(signal.aborted, false);
  assert.equal(response.status, 503);
  assert.equal(
    await response.text(),
    'The cover request timed out. Check the Henshin server and try again.',
  );
});

void test('returns a protocol-level timeout diagnostic when cover response headers arrive before a stalled body', async () => {
  const handle = createCoverRequestHandler(
    () => ({ url: 'http://henshin.local', token: 'secret' }),
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new DOMException('The operation timed out.', 'TimeoutError'));
          },
        }),
      ),
  );
  const response = await handle('henshin-cover://covers/book-123-456-789.jpg');
  assert.equal(response.status, 503);
  assert.equal(
    await response.text(),
    'The cover request timed out. Check the Henshin server and try again.',
  );
});
