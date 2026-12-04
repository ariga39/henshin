import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { useLayoutEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import {
  desktopConfigAtom,
  desktopConfigStatusAtom,
  emptyDesktopConfig,
} from './shell/local-config-state.js';
import { shellStore } from './shell/server-origin-state.js';
import { connectionDraftAtom } from './settings/connection-settings-state.js';
import { noticeAtom, errorAtom } from './shell/shell-state.js';
import { readerSettingsDraftAtom } from './settings/reader-settings-state.js';
import { createStoryBridge, installStoryBridge } from './api/story-bridge.js';
import type { StoryRequestHandler } from './api/story-bridge.js';
import type { DesktopBridge, DesktopConfigView } from '../shared/ipc.js';

export type StoryStore = ReturnType<typeof createStore>;

export function createStoryQueryClient(staleTime = Infinity): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: { retry: false },
    },
  });
}

type ShellStoryState = {
  config?: DesktopConfigView;
  configStatus?: 'loading' | 'ready' | 'error';
  notice?: string;
  error?: string;
  connectionDraft?: { connectionUrl: string; connectionInitialized: boolean; savePending: boolean };
};

type StoryRequestRecord = { method: string; path: string };
const unsupportedStoryRequest: StoryRequestHandler = async (path, method) => {
  throw new Error(`Unexpected story request: ${method} ${path}`);
};

export function AppStoryProvider({
  children,
  request = unsupportedStoryRequest,
  initialStore,
  shellState,
  desktopMethods,
  staleTime,
}: PropsWithChildren<{
  request?: StoryRequestHandler;
  initialStore?: (store: StoryStore) => void;
  shellState?: ShellStoryState;
  desktopMethods?: Partial<Omit<DesktopBridge, 'request'>>;
  staleTime?: number;
}>) {
  const [queryClient] = useState(() => createStoryQueryClient(staleTime));
  const [store] = useState(() => {
    const nextStore = createStore();
    initialStore?.(nextStore);
    return nextStore;
  });
  const [previousShellState] = useState(() => ({
    config: shellStore.get(desktopConfigAtom),
    configStatus: shellStore.get(desktopConfigStatusAtom),
    notice: shellStore.get(noticeAtom),
    error: shellStore.get(errorAtom),
    connectionDraft: shellStore.get(connectionDraftAtom),
    readerSettingsDraft: shellStore.get(readerSettingsDraftAtom),
  }));
  const [requests, setRequests] = useState<Array<StoryRequestRecord>>([]);

  useLayoutEffect(() => {
    shellStore.set(desktopConfigAtom, shellState?.config ?? emptyDesktopConfig);
    shellStore.set(desktopConfigStatusAtom, shellState?.configStatus ?? 'loading');
    shellStore.set(noticeAtom, shellState?.notice ?? '');
    shellStore.set(errorAtom, shellState?.error ?? '');
    shellStore.set(
      connectionDraftAtom,
      shellState?.connectionDraft ?? {
        connectionUrl: '',
        connectionInitialized: false,
        savePending: false,
      },
    );
    shellStore.set(readerSettingsDraftAtom, null);
    const uninstallBridge = installStoryBridge(
      createStoryBridge(
        request,
        (record) => setRequests((current) => [...current, record]),
        desktopMethods,
      ),
    );
    return () => {
      uninstallBridge();
      shellStore.set(desktopConfigAtom, previousShellState.config);
      shellStore.set(desktopConfigStatusAtom, previousShellState.configStatus);
      shellStore.set(noticeAtom, previousShellState.notice);
      shellStore.set(errorAtom, previousShellState.error);
      shellStore.set(connectionDraftAtom, previousShellState.connectionDraft);
      shellStore.set(readerSettingsDraftAtom, previousShellState.readerSettingsDraft);
    };
  }, [desktopMethods, previousShellState, request, shellState]);

  return (
    <QueryClientProvider client={queryClient}>
      <JotaiProvider store={store}>
        {children}
        <details className="mt-3 rounded-md border border-border bg-white px-3 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium">
            Request history ({requests.length})
          </summary>
          <pre aria-label="Request history" className="mt-2 whitespace-pre-wrap">
            {requests.length
              ? requests.map(({ method, path }) => `${method} ${path}`).join('\n')
              : 'No requests'}
          </pre>
        </details>
      </JotaiProvider>
    </QueryClientProvider>
  );
}

export function storyCoverDataUrl(
  label: string,
  options: { width?: number; height?: number; color?: string } = {},
): string {
  const width = options.width ?? 360;
  const height = options.height ?? 500;
  const color = options.color ?? '#6d5a4b';
  const escapedLabel = label.replaceAll(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&apos;';
      default:
        return character;
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${color}"/><path d="M0 ${height * 0.72} Q${width * 0.5} ${height * 0.42} ${width} ${height * 0.68} V${height} H0Z" fill="#c4a47d"/><text x="50%" y="48%" fill="white" font-family="sans-serif" font-size="${Math.max(18, Math.round(width / 12))}" text-anchor="middle">${escapedLabel}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
