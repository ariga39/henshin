import React, { createContext, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Provider as JotaiProvider, createStore, useAtom, useAtomValue } from 'jotai';
import { createHashHistory, createRoute, createRouter, createRootRoute, Outlet, redirect, RouterProvider, useRouter, useRouterState } from '@tanstack/react-router';
import { errorAtom, noticeAtom } from './shell-state.js';
import { batchNavigationLockAtom } from '../library/library-batch-state.js';
import { RootsScansPage } from '../roots-scans/roots-scans.js';
import { LibraryScanRefresh } from '../library/library-scan-refresh.js';
import type { DesktopBridge, DesktopConfigView } from '../../shared/ipc.js';
import { SettingsPage } from '../settings/settings-page.js';
import { desktopConfigQueryOptions } from '../domain/query-options.js';
import { LibraryPage } from '../library/library.js';
declare global {
  interface Window {
    henshin: DesktopBridge;
  }
}

type Config = DesktopConfigView;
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
      <div className="mx-auto max-w-[1440px] px-8 py-6 [@media(max-width:720px)]:p-4">
        <LibraryScanRefresh serverOrigin={serverOrigin} connected={connection.connected} />
        <header className="flex items-center justify-between border-b border-[#e3dfd8] pb-[18px]">
          <div className="text-[21px] font-bold tracking-[-.04em]">Henshin</div>
          <nav className="flex gap-[7px]">
            {views.map(({ label, path }) => (
              <button type="button" key={label} aria-current={tab === label ? 'page' : undefined} className={`cursor-pointer rounded-lg border border-transparent px-[13px] py-[9px] text-base font-normal leading-[normal] [font-family:inherit] focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50 ${tab === label ? 'bg-[#e9e5dd] text-[#23211f]' : 'bg-transparent text-[#69655f]'}`} disabled={batchNavigationLocked} onClick={() => navigateToTab(path)}>
                {label}
              </button>
            ))}
          </nav>
        </header>

        {(error || notice) && (
          <div className={`my-3 flex items-start justify-between gap-3 rounded-lg px-[14px] py-3 ${error ? 'bg-[#f8e8e5] text-[#812c26]' : 'bg-[#e6f1e8] text-[#285c35]'}`}>
            <span>{error || notice}</span>
            <button type="button" className="shrink-0 cursor-pointer rounded-lg border border-input bg-white px-[7px] py-[2px] text-inherit [font:inherit] focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { setError(''); setNotice(''); }}>Dismiss</button>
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

const rootRoute = createRootRoute({ component: App });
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
const router = createRouter({ routeTree, history: createHashHistory() });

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
