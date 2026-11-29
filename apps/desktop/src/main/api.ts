export type Connection = { url: string; token: string };
export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export function serverApiUrl(serverUrl: string, endpoint: string): URL {
  let server: URL;
  try {
    server = new URL(serverUrl);
  } catch {
    throw new ApiError('The configured server URL is invalid. Check it in Settings.');
  }
  if (server.protocol !== 'http:' && server.protocol !== 'https:') {
    throw new ApiError('The server URL must use HTTP or HTTPS.');
  }
  if (!endpoint.startsWith('/api/') || endpoint.startsWith('//')) {
    throw new ApiError('API requests must use a path on the configured server.');
  }

  const url = new URL(endpoint, `${server.origin}/`);
  if (url.origin !== server.origin) {
    throw new ApiError('API requests must stay on the configured server origin.');
  }
  return url;
}

export async function request<T>(connection: Connection, endpoint: string, init: RequestInit = {}): Promise<T> {
  if (!connection.url || !connection.token) {
    throw new ApiError('Set the server URL and bearer token in Settings first.');
  }
  const url = serverApiUrl(connection.url, endpoint);
  const credentialWrite = url.pathname === '/api/settings/eh' && init.method?.toUpperCase() === 'PUT';
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('Authorization', `Bearer ${connection.token}`);
    const requestInit: RequestInit = { ...init, headers };
    if (credentialWrite) {
      requestInit.redirect = 'error';
    }
    response = await fetch(url, { ...requestInit, signal: requestInit.signal ?? AbortSignal.timeout(15_000) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError('The Henshin server request timed out. Check the server and try again.');
    }
    throw new ApiError('Could not reach the Henshin server. Check that it is running and the URL is correct.');
  }
  if (!response.ok) {
    let detail = '';
    try {
      // The server error response follows the API's existing { error?: string } contract.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preserve the existing trusted API shape
      detail = (await response.json() as { error?: string }).error ?? '';
    } catch { /* use status message */ }
    const message = response.status === 401
      ? `HTTP 401: ${detail || 'The server rejected the bearer token. Check it in Settings.'}`
      : detail || (
        response.status === 404 ? 'The requested server item was not found.'
          : response.status === 409 ? 'The server reported a conflict.'
          : `The server returned HTTP ${response.status}.`
      );
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) {
    // Endpoint callers define T from the API response contract; 204 endpoints have no body.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preserve the existing caller contract
    return undefined as T;
  }
  // Endpoint callers define T from the server API contract; decoding remains at this boundary.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preserve the existing caller contract
  return await response.json() as T;
}
