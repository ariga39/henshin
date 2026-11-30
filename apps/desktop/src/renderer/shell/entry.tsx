import React, { createContext, useContext, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider as JotaiProvider, createStore, useAtomValue, useSetAtom } from 'jotai';
import { createHashHistory, createRoute, createRouter, createRootRoute, Outlet, redirect, RouterProvider, useRouter, useRouterState } from '@tanstack/react-router';
import { errorAtom, noticeAtom } from './shell-state.js';
import { ShellFeedback } from './shell-feedback.js';
import { selectedEntryIdAtom } from '../detail/book-detail-state.js';
import { batchNavigationLockAtom } from '../library/library-batch-state.js';
import { desktopConfigAtom, desktopConfigStatusAtom, loadDesktopConfig } from './local-config-state.js';
import { RootsScansPage } from '../roots-scans/roots-scans.js';
import { LibraryScanRefresh } from '../library/library-scan-refresh.js';
import type { DesktopBridge } from '../../shared/ipc.js';
import { SettingsPage } from '../settings/settings-page.js';
import { LibraryPage } from '../library/library.js';
declare global {
  interface Window {
    henshin: DesktopBridge;
  }
}

type ServerConnection = { serverOrigin: string; connected: boolean; tokenConfigured: boolean };
const ServerConnectionContext = createContext<ServerConnection>({ serverOrigin: '', connected: false, tokenConfigured: false });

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
  const notice = useAtomValue(noticeAtom);
  const error = useAtomValue(errorAtom);
  const setError = useSetAtom(errorAtom);
  const config = useAtomValue(desktopConfigAtom);
  const setConfig = useSetAtom(desktopConfigAtom);
  const setConfigStatus = useSetAtom(desktopConfigStatusAtom);
  const selectedEntryId = useAtomValue(selectedEntryIdAtom);
  const batchNavigationLocked = useAtomValue(batchNavigationLockAtom);
  useEffect(() => {
    let active = true;
    void loadDesktopConfig().then((loaded) => {
      if (!active) { return; }
      setConfig(loaded);
      setConfigStatus('ready');
    }).catch((error_: unknown) => {
      if (!active) { return; }
      setConfigStatus('error');
      setError(error_ instanceof Error ? error_.message : String(error_));
    });
    return () => { active = false; };
  }, [setConfig, setConfigStatus, setError]);
  const serverOrigin = (() => {
    try { return new URL(config.connection.url).origin; }
    catch { return ''; }
  })();
  const connection = {
    serverOrigin,
    connected: Boolean(serverOrigin && config.connection.tokenConfigured),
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

        {(error || notice) && !(tab === 'Library' && selectedEntryId) && <ShellFeedback />}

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
