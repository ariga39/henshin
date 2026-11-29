import { serverApiUrl } from './api.js';

export function parseCoverKey(requestUrl: string): string | null {
  let url: URL;
  try { url = new URL(requestUrl); }
  catch { return null; }
  if (url.protocol !== 'henshin-cover:' || url.hostname !== 'covers' || url.port || url.username || url.password || url.search || url.hash) {
    return null;
  }
  const match = /^\/([^/]+)$/.exec(url.pathname);
  if (!match) { return null; }
  let key: string;
  try { key = decodeURIComponent(match[1]); }
  catch { return null; }
  if (!key || key.includes('/') || key.includes('\\')) { return null; }
  return key;
}

export function createCoverRequestHandler(
  getConnection: () => { url: string; token: string },
  fetchCover: typeof fetch = fetch,
) {
  return async (requestUrl: string): Promise<Response> => {
    const key = parseCoverKey(requestUrl);
    if (!key) { return new Response('Invalid cover key', { status: 400 }); }
    const connection = getConnection();
    if (!connection.url || !connection.token) { return new Response('Not configured', { status: 401 }); }
    try {
      const coverUrl = serverApiUrl(connection.url, `/api/covers/${encodeURIComponent(key)}`);
      const response = await fetchCover(coverUrl, { headers: { Authorization: `Bearer ${connection.token}` } });
      return new Response(response.body, { status: response.status, headers: { 'Content-Type': response.headers.get('content-type') ?? 'image/jpeg' } });
    } catch { return new Response('Could not reach the Henshin server', { status: 503 }); }
  };
}
