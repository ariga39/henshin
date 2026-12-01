export type Connection = { url: string; token: string };
export const API_REQUEST_TIMEOUT_MS = 15_000;
export const EH_OPERATION_TIMEOUT_MS = 240_000;

export function requestTimeoutMs(pathname: string): number {
  // Auto lookup may run cover, GID, and title searches (20s each plus up to 50s
  // matched-warning delay), followed by one 20s metadata request: 230s worst case.
  return /^\/api\/(?:entries|versions)\/[^/]+\/eh-(?:lookup|bind|refresh)$/.test(pathname)
    ? EH_OPERATION_TIMEOUT_MS
    : API_REQUEST_TIMEOUT_MS;
}

function isNamedTimeout(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'TimeoutError'
  );
}

function isTimeout(error: unknown, signal: AbortSignal | null): boolean {
  return isNamedTimeout(error) || (signal?.aborted === true && isNamedTimeout(signal.reason));
}

function timeoutError(): ApiError {
  return new ApiError('The Henshin server request timed out. Check the server and try again.');
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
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

export async function request<T>(
  connection: Connection,
  endpoint: string,
  init: RequestInit = {},
): Promise<T> {
  if (!connection.url || !connection.token) {
    throw new ApiError('Set the server URL and bearer token in Settings first.');
  }
  const url = serverApiUrl(connection.url, endpoint);
  const credentialWrite =
    url.pathname === '/api/settings/eh' && init.method?.toUpperCase() === 'PUT';
  const signal = init.signal ?? AbortSignal.timeout(requestTimeoutMs(url.pathname));
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('Authorization', `Bearer ${connection.token}`);
    const requestInit: RequestInit = { ...init, headers, signal };
    if (credentialWrite) {
      requestInit.redirect = 'error';
    }
    response = await fetch(url, requestInit);
  } catch (error) {
    if (isTimeout(error, signal)) {
      throw timeoutError();
    }
    throw new ApiError(
      'Could not reach the Henshin server. Check that it is running and the URL is correct.',
    );
  }
  if (!response.ok) {
    let detail = '';
    try {
      // The server error response follows the API's existing { error?: string } contract.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preserve the existing trusted API shape
      detail = ((await response.json()) as { error?: string }).error ?? '';
    } catch (error) {
      if (isTimeout(error, signal)) {
        throw timeoutError();
      }
    }
    const message =
      response.status === 401
        ? `HTTP 401: ${detail || 'The server rejected the bearer token. Check it in Settings.'}`
        : detail ||
          (response.status === 404
            ? 'The requested server item was not found.'
            : response.status === 409
              ? 'The server reported a conflict.'
              : `The server returned HTTP ${response.status}.`);
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) {
    // Endpoint callers define T from the API response contract; 204 endpoints have no body.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preserve the existing caller contract
    return undefined as T;
  }
  try {
    // Endpoint callers define T from the server API contract; decoding remains at this boundary.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preserve the existing caller contract
    return (await response.json()) as T;
  } catch (error) {
    if (isTimeout(error, signal)) {
      throw timeoutError();
    }
    throw error;
  }
}
