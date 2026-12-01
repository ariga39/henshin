import type { DesktopBridge } from '../../shared/ipc.js';
import type { Root, Scan, EhSettings } from './queries.js';

export type StoryResponse =
  | { roots: Array<Root> }
  | { scans: Array<Scan> }
  | EhSettings
  | Record<string, never>;
export function deferredStoryResponse(): Promise<StoryResponse> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve({}), 60_000);
  });
}

export function installStoryRequest(
  handler: (path: string, method: string, body?: unknown) => Promise<StoryResponse>,
) {
  window.henshin = {
    ...window.henshin,
    request: async <T>(path: string, method = 'GET', body?: unknown) => {
      // Story responses are selected by the request path, matching the corresponding renderer API type.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Runtime values are controlled by the matching story endpoint.
      return (await handler(path, method, body)) as T;
    },
  } satisfies DesktopBridge;
}
