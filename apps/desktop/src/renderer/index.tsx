import React, { createContext, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Provider as JotaiProvider, createStore, useAtom, useAtomValue } from 'jotai';
import { createHashHistory, createRoute, createRouter, createRootRouteWithContext, Outlet, redirect, RouterProvider, useRouter, useRouterState } from '@tanstack/react-router';
import { errorAtom, noticeAtom } from './shellState.js';
import { batchNavigationLockAtom } from './library-batch-state.js';
import { RootsScansPage } from './roots-scans.js';
import { LibraryScanRefresh } from './library-scan-refresh.js';
import type { DesktopBridge, DesktopConfigView } from '../shared/ipc.js';
import { SettingsPage } from './settings-page.js';
import { desktopConfigQueryOptions } from './queryOptions.js';
import { LibraryPage } from './library.js';
import { confirmBookDetailDraftDiscard } from './book-detail-state.js';


declare global {
  interface Window {
    henshin: DesktopBridge;
  }
}

type Config = DesktopConfigView;
type RootRouteContext = { confirmDraftDiscard: () => boolean };
type ServerConnection = { serverOrigin: string; connected: boolean; tokenConfigured: boolean };
const ServerConnectionContext = createContext<ServerConnection>({ serverOrigin: '', connected: false, tokenConfigured: false });
const emptyConfig: Config = {
  connection: { url: '', tokenConfigured: false },
  mappings: {},
  readers: [],
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});
const shellStore = createStore();
const views = [
  { label: 'Library', path: '/library', routePath: 'library' },
  { label: 'Roots & Scans', path: '/roots', routePath: 'roots' },
  { label: 'Settings', path: '/settings', routePath: 'settings' },
] as const;

function confirmPersonalDraftDiscard(): boolean {
  return confirmBookDetailDraftDiscard(shellStore);
}

function App() {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tab = views.find(({ path }) => path === pathname)?.label ?? 'Library';
  const [notice, setNotice] = useAtom(noticeAtom);
  const [error, setError] = useAtom(errorAtom);
  const batchNavigationLocked = useAtomValue(batchNavigationLockAtom);
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const serverOrigin = (() => {
    try { return new URL(config.connection.url).origin; }
    catch { return ''; }
  })();
  const connection = {
    serverOrigin,
    connected: Boolean(config.connection.url),
    tokenConfigured: Boolean(config.connection.tokenConfigured),
  };
  const navigateToTab = (nextPath: typeof views[number]['path']) => {
    void router.navigate({ to: nextPath });
  };

  return (
    <ServerConnectionContext.Provider value={connection}>
      <div className="shell">
        <LibraryScanRefresh serverOrigin={serverOrigin} connected={connection.connected} />
        <header className="header">
          <div className="brand">Henshin</div>
          <nav className="nav">
            {views.map(({ label, path }) => (
              <button type="button" key={label} className={tab === label ? 'active' : ''} disabled={batchNavigationLocked} onClick={() => navigateToTab(path)}>
                {label}
              </button>
            ))}
          </nav>
        </header>

        {(error || notice) && (
          <div className={`notice ${error ? 'error' : 'success'}`}>
            {error || notice}
            <button type="button" style={{ float: 'right', padding: '2px 7px' }} onClick={() => { setError(''); setNotice(''); }}>Dismiss</button>
          </div>
        )}

        <Outlet />
      </div>
    </ServerConnectionContext.Provider>
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Could not find the renderer root element.');
}

const rootRoute = createRootRouteWithContext<RootRouteContext>()({ component: App });
const guardLockedNavigation = () => shellStore.get(batchNavigationLockAtom)
  ? redirect({ to: '/library' })
  : undefined;
const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: views[0].routePath, component: LibraryRoute });
const rootsRoute = createRoute({ getParentRoute: () => rootRoute, path: views[1].routePath, beforeLoad: guardLockedNavigation, component: RootsScansRoute });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: views[2].routePath, beforeLoad: guardLockedNavigation, component: SettingsPage });
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => redirect({ to: '/library' }),
});
const routeTree = rootRoute.addChildren([libraryRoute, rootsRoute, settingsRoute, indexRoute]);
const router = createRouter({ routeTree, history: createHashHistory(), context: { confirmDraftDiscard: confirmPersonalDraftDiscard } });

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}

createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <JotaiProvider store={shellStore}>
      <RouterProvider router={router} />
    </JotaiProvider>
  </QueryClientProvider>,
);

function RootsScansRoute() {
  const { serverOrigin } = useContext(ServerConnectionContext);
  return <RootsScansPage serverOrigin={serverOrigin} />;
}

function LibraryRoute() {
  const connection = useContext(ServerConnectionContext);
  return <LibraryPage {...connection} />;
}
