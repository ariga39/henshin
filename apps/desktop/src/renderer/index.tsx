import React, { useEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Provider as JotaiProvider, createStore, useAtom, useAtomValue, useStore } from 'jotai';
import { createHashHistory, createRoute, createRouter, createRootRouteWithContext, Outlet, redirect, RouterProvider, useRouter, useRouterState } from '@tanstack/react-router';
import { batchNavigationLockAtom, errorAtom, libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom, noticeAtom } from './appState.js';
import { RootsScansPage } from './roots-scans.js';
import { currentLibraryFilters, scanObservation, shouldRefreshSelectedOnTabChange } from './libraryState.js';
import type { View } from './libraryState.js';
import type { DesktopBridge, DesktopConfigView } from '../shared/ipc.js';
import { SettingsPage } from './settings-page.js';
import { desktopConfigQueryOptions, entriesQueryOptions, entriesQueryPrefix, entryDetailQueryOptions, fetchFreshQuery, scansQueryOptions, tagsQueryKey } from './queryOptions.js';
import { LibraryPage } from './library.js';
import { activateDetailOrigin } from './book-detail-actions.js';
import { entryDraftAtom, selectedEntryIdAtom } from './book-detail.js';

declare global {
  interface Window {
    henshin: DesktopBridge;
  }
}

type Config = DesktopConfigView;
type RootRouteContext = { confirmDraftDiscard: () => boolean };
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
const appStateStore = createStore();

const routeByView: Record<View, '/library' | '/roots' | '/settings'> = {
  Library: '/library',
  'Roots & Scans': '/roots',
  Settings: '/settings',
};

const viewByPath = new Map<string, View>([
  ['/library', 'Library'],
  ['/roots', 'Roots & Scans'],
  ['/settings', 'Settings'],
]);

function confirmPersonalDraftDiscard(): boolean {
  return !appStateStore.get(entryDraftAtom)?.dirty || window.confirm('Discard unsaved personal changes?');
}

function App() {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tab = viewByPath.get(pathname) ?? 'Library';
  const queryClient = useQueryClient();
  const store = useStore();
  const [notice, setNotice] = useAtom(noticeAtom);
  const [error, setError] = useAtom(errorAtom);
  const batchNavigationLocked = useAtomValue(batchNavigationLockAtom);
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  const configQuery = useQuery(desktopConfigQueryOptions());
  const config = configQuery.data ?? emptyConfig;
  const serverOrigin = (() => {
    try { return new URL(config.connection.url).origin; }
    catch { return ''; }
  })();
  const scansQuery = useQuery({
    ...scansQueryOptions(serverOrigin),
    refetchInterval: (query) => query.state.data?.some((scan) => scan.status === 'running') ? 1300 : false,
  });
  const scans = useMemo(() => scansQuery.data ?? [], [scansQuery.data]);
  const scanStatus = scans.map((scan) => `${scan.id}:${scan.status}`).join(',');

  const query = useAtomValue(libraryQueryAtom);
  const includeTags = useAtomValue(libraryIncludeTagsAtom);
  const excludeTags = useAtomValue(libraryExcludeTagsAtom);
  const rootId = useAtomValue(libraryRootIdAtom);
  const status = useAtomValue(libraryStatusAtom);
  const sort = useAtomValue(librarySortAtom);
  const offset = useAtomValue(libraryOffsetAtom);
  const ehBindSource = useAtomValue(libraryEhBindSourceAtom);
  const filters = useMemo(
    () => currentLibraryFilters({ query, includeTags, excludeTags, rootId, status, sort, offset, ehBindSource }),
    [query, includeTags, excludeTags, rootId, status, sort, offset, ehBindSource],
  );

  const wasRunning = useRef(false);
  const watcherOrigin = useRef(serverOrigin);
  useEffect(() => {
    if (watcherOrigin.current !== serverOrigin) {
      watcherOrigin.current = serverOrigin;
      wasRunning.current = false;
      activateDetailOrigin(store, serverOrigin);
    }
    if (!scansQuery.isSuccess) { return; }

    const observation = scanObservation(wasRunning.current, scans);
    const activeEntryId = appStateStore.get(selectedEntryIdAtom);
    if (observation.settled) {
      void fetchFreshQuery(queryClient, entriesQueryOptions(serverOrigin, filters)).catch(() => undefined);
      if (activeEntryId) {
        void fetchFreshQuery(queryClient, entryDetailQueryOptions(serverOrigin, activeEntryId)).catch(() => undefined);
      }
      void queryClient.invalidateQueries({ queryKey: tagsQueryKey(serverOrigin) });
    } else if (observation.tick) {
      void queryClient.invalidateQueries({ queryKey: entriesQueryPrefix(serverOrigin) });
      if (pathname === '/library' && activeEntryId) {
        void queryClient.invalidateQueries({ queryKey: entryDetailQueryOptions(serverOrigin, activeEntryId).queryKey });
      }
    }
    wasRunning.current = observation.running;
  }, [scanStatus, scans, scansQuery.dataUpdatedAt, scansQuery.isSuccess, serverOrigin, pathname, queryClient, filters, store]);

  const navigateToTab = (nextTab: View) => {
    if (shouldRefreshSelectedOnTabChange(tab, nextTab, Boolean(config.connection.url)) && selectedEntryId) {
      void queryClient.fetchQuery(entryDetailQueryOptions(serverOrigin, selectedEntryId)).catch(() => undefined);
    }
    void router.navigate({ to: routeByView[nextTab] });
  };

  return (
    <div className="shell">
      <header className="header">
        <div className="brand">Henshin</div>
        <nav className="nav">
          {(['Library', 'Roots & Scans', 'Settings'] as const).map((view) => (
            <button type="button" key={view} className={tab === view ? 'active' : ''} disabled={batchNavigationLocked} onClick={() => navigateToTab(view)}>
              {view}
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
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Could not find the renderer root element.');
}

const rootRoute = createRootRouteWithContext<RootRouteContext>()({ component: App });
const guardLockedNavigation = () => appStateStore.get(batchNavigationLockAtom)
  ? redirect({ to: '/library' })
  : undefined;
const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: 'library', component: LibraryRoute });
const rootsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'roots', beforeLoad: guardLockedNavigation, component: RootsScansRoute });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'settings', beforeLoad: guardLockedNavigation, component: SettingsPage });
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
    <JotaiProvider store={appStateStore}>
      <RouterProvider router={router} />
    </JotaiProvider>
  </QueryClientProvider>,
);

function RootsScansRoute() {
  const config = useQuery(desktopConfigQueryOptions());
  let serverOrigin = '';
  try { serverOrigin = new URL(config.data?.connection.url ?? '').origin; }
  catch { /* No server URL is configured yet. */ }
  return <RootsScansPage serverOrigin={serverOrigin} />;
}

function LibraryRoute() {
  const config = useQuery(desktopConfigQueryOptions());
  let serverOrigin = '';
  try { serverOrigin = new URL(config.data?.connection.url ?? '').origin; }
  catch { /* No server URL is configured yet. */ }
  return <LibraryPage serverOrigin={serverOrigin} connected={Boolean(config.data?.connection.url)} tokenConfigured={Boolean(config.data?.connection.tokenConfigured)} />;
}
