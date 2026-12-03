import type {
  ConnectionInput,
  DesktopBridge,
  DesktopConfigInput,
  EntryToOpen,
  ReaderOpenResult,
  ReaderProfile,
} from '../../shared/ipc.js';
import type { EhSettings, LibraryEntry, LibraryListEntry, Root, Scan } from './queries.js';
import type { EhJob } from './eh-jobs.js';
import type { GalleryLookupResult } from './gallery.js';

export type StoryResponse =
  | { entries: Array<LibraryEntry | LibraryListEntry>; total?: number }
  | { entry: LibraryEntry }
  | { tags: Array<string> }
  | { job: EhJob | null }
  | { roots: Array<Root> }
  | { scans: Array<Scan> }
  | GalleryLookupResult
  | EhSettings
  | Record<string, never>;

export type StoryRequestHandler = (
  path: string,
  method: string,
  body?: unknown,
) => Promise<StoryResponse>;

export function deferredStoryResponse(): Promise<StoryResponse> {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve({}), 60_000);
  });
}

function unsupported(method: string): Error {
  return new Error(`Desktop method ${method} is not configured for this story.`);
}

const defaultDesktopBridge: Omit<DesktopBridge, 'request'> = {
  getConfig: async () => {
    throw unsupported('getConfig');
  },
  saveConfig: async (_config: DesktopConfigInput) => {
    throw unsupported('saveConfig');
  },
  saveConnection: async (_connection: ConnectionInput) => {
    throw unsupported('saveConnection');
  },
  testConnection: async (_connection: ConnectionInput) => {
    throw unsupported('testConnection');
  },
  chooseDirectory: async () => {
    throw unsupported('chooseDirectory');
  },
  chooseExecutable: async () => {
    throw unsupported('chooseExecutable');
  },
  mapRoot: async (_rootId: string, _folder: string) => {
    throw unsupported('mapRoot');
  },
  saveReaders: async (_readers: Array<ReaderProfile>) => {
    throw unsupported('saveReaders');
  },
  openEntry: async (_entry: EntryToOpen): Promise<ReaderOpenResult> => {
    throw unsupported('openEntry');
  },
};

export function createStoryBridge(
  handler: StoryRequestHandler,
  onRequest?: (request: { method: string; path: string }) => void,
  overrides: Partial<Omit<DesktopBridge, 'request'>> = {},
): DesktopBridge {
  return {
    ...defaultDesktopBridge,
    ...overrides,
    request: async <T>(path: string, method = 'GET', body?: unknown) => {
      onRequest?.({ method, path });
      // Story response shapes are selected by the handler for each explicit endpoint.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each story owns the response for its requested endpoint.
      return (await handler(path, method, body)) as T;
    },
  };
}

export function installStoryBridge(bridge: DesktopBridge): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'henshin');
  Object.defineProperty(window, 'henshin', {
    configurable: true,
    enumerable: descriptor?.enumerable ?? true,
    writable: true,
    value: bridge,
  });
  return () => {
    if (descriptor) {
      Object.defineProperty(window, 'henshin', descriptor);
    } else {
      Reflect.deleteProperty(window, 'henshin');
    }
  };
}
