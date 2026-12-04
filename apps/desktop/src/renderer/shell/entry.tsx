import '../styles.css';
import React, { useCallback, useContext, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider as JotaiProvider, useAtomValue, useSetAtom, useStore } from 'jotai';
import {
  createHashHistory,
  createRoute,
  createRouter,
  createRootRoute,
  Outlet,
  redirect,
  RouterProvider,
  useBlocker,
  useRouter,
  useRouterState,
  useSearch,
} from '@tanstack/react-router';
import { errorAtom } from './shell-state.js';
import { ShellFeedback } from './shell-feedback.js';
import { AppShell, appViews } from './app-shell.js';
import { ServerOriginStateProvider, shellStore } from './server-origin-state.js';
import { serverOriginFromUrl } from './server-origin-store.js';
import { bookDetailDirtyAtom, selectedEntryIdAtom } from '../detail/book-detail-state.js';
import {
  desktopConfigAtom,
  desktopConfigStatusAtom,
  loadDesktopConfig,
} from './local-config-state.js';
import { RootsScansPage } from '../roots-scans/roots-scans.js';
import { LibraryScanRefresh } from '../library/library-scan-refresh.js';
import type { DesktopBridge, ReaderProfile } from '../../shared/ipc.js';
import { SettingsPage } from '../settings/settings-page.js';
import { LibraryPage } from '../library/library.js';
import {
  defaultLibrarySearch,
  libraryFiltersFromSearch,
  parseLibrarySearch,
  stringifyLibrarySearch,
  validateLibrarySearch,
} from '../library/library-search.js';
declare global {
  interface Window {
    henshin: DesktopBridge;
  }
}

type ServerConnection = {
  serverOrigin: string;
  connected: boolean;
  tokenConfigured: boolean;
  readers: Array<ReaderProfile>;
};
const ServerConnectionContext = React.createContext<ServerConnection>({
  serverOrigin: '',
  connected: false,
  tokenConfigured: false,
  readers: [],
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});
function App() {
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.location });
  const pathname = location.pathname;
  const currentView = appViews.find(({ path }) => path === pathname) ?? appViews[0];
  const tab = currentView.label;
  const setError = useSetAtom(errorAtom);
  const config = useAtomValue(desktopConfigAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const setConfigStatus = useSetAtom(desktopConfigStatusAtom);
  useEffect(() => {
    let active = true;
    void loadDesktopConfig()
      .then((loaded) => {
        if (!active) {
          return;
        }
        setConfig(loaded);
        setConfigStatus('ready');
      })
      .catch((error_: unknown) => {
        if (!active) {
          return;
        }
        setConfigStatus('error');
        setError(error_ instanceof Error ? error_.message : String(error_));
      });
    return () => {
      active = false;
    };
  }, [setConfig, setConfigStatus, setError]);
  const serverOrigin = serverOriginFromUrl(config.connection.url);
  const previousServerOrigin = useRef(serverOrigin);
  const lastLibrarySearch = useRef(defaultLibrarySearch);
  const resetLibrarySearchOnReturn = useRef(false);
  const connection = {
    serverOrigin,
    connected: Boolean(serverOrigin && config.connection.tokenConfigured),
    tokenConfigured: Boolean(config.connection.tokenConfigured),
    readers: config.readers,
  };
  const navigateToTab = (nextPath: (typeof appViews)[number]['path']) => {
    if (nextPath === '/library') {
      void router.navigate({ to: nextPath, search: lastLibrarySearch.current });
    } else {
      void router.navigate({ to: nextPath });
    }
  };
  useEffect(() => {
    if (pathname === '/library') {
      lastLibrarySearch.current = validateLibrarySearch(location.search);
    }
  }, [location.search, pathname]);
  useEffect(() => {
    if (previousServerOrigin.current && previousServerOrigin.current !== serverOrigin) {
      previousServerOrigin.current = serverOrigin;
      lastLibrarySearch.current = defaultLibrarySearch;
      if (pathname === '/library') {
        void router.navigate({ to: '/library', search: defaultLibrarySearch, replace: true });
      } else {
        resetLibrarySearchOnReturn.current = true;
      }
    } else if (!previousServerOrigin.current && serverOrigin) {
      previousServerOrigin.current = serverOrigin;
    }
  }, [pathname, router, serverOrigin]);
  useEffect(() => {
    if (pathname === '/library' && resetLibrarySearchOnReturn.current) {
      resetLibrarySearchOnReturn.current = false;
      void router.navigate({ to: '/library', search: defaultLibrarySearch, replace: true });
    }
  }, [pathname, router]);

  return (
    <ServerConnectionContext.Provider value={connection}>
      <AppShell activeTab={tab} onSelectTab={(view) => navigateToTab(view.path)}>
        <ServerOriginStateProvider key={serverOrigin}>
          <DirtyDraftUnloadGuard />
          <ServerOriginFeedback />
          <LibraryScanRefresh
            serverOrigin={serverOrigin}
            connected={connection.connected}
            filters={libraryFiltersFromSearch(
              pathname === '/library'
                ? validateLibrarySearch(location.search)
                : defaultLibrarySearch,
            )}
          />
          <Outlet />
        </ServerOriginStateProvider>
      </AppShell>
    </ServerConnectionContext.Provider>
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Could not find the renderer root element.');
}

const rootRoute = createRootRoute({ component: App });
const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: appViews[0].routePath,
  validateSearch: validateLibrarySearch,
  component: LibraryRoute,
});
const rootsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: appViews[1].routePath,
  component: RootsScansRoute,
});
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: appViews[2].routePath,
  component: SettingsRoute,
});
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => redirect({ to: '/library' }),
});
const routeTree = rootRoute.addChildren([libraryRoute, rootsRoute, settingsRoute, indexRoute]);
const router = createRouter({
  routeTree,
  history: createHashHistory(),
  parseSearch: parseLibrarySearch,
  stringifySearch: stringifyLibrarySearch,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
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
  const search = useSearch({ from: '/library' });
  return <LibraryPage {...connection} search={search} />;
}

function SettingsRoute() {
  const { serverOrigin, connected } = useContext(ServerConnectionContext);
  return <SettingsPage serverOrigin={serverOrigin} connected={connected} />;
}

function ServerOriginFeedback() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  if (pathname === '/library' && selectedEntryId) {
    return null;
  }
  return (
    <>
      <JotaiProvider store={shellStore}>
        <ShellFeedback />
      </JotaiProvider>
      <ShellFeedback />
    </>
  );
}

const allowNavigation = () => false;

function DirtyDraftUnloadGuard() {
  const store = useStore();
  const hasDirtyDraft = useCallback(() => store.get(bookDetailDirtyAtom), [store]);
  useBlocker({ shouldBlockFn: allowNavigation, enableBeforeUnload: hasDirtyDraft });
  return null;
}
