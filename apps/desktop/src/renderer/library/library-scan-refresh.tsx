import React, { useContext, useEffect, useRef } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { bookDetailSessionAtom } from '../detail/book-detail-state.js';
import { activateDetailOrigin } from '../detail/book-detail-actions.js';
import type { LibraryFilters } from '../domain/library-state.js';
import { scanObservation, shouldRefreshSelectedOnTabChange } from '../domain/library-state.js';
import type { View } from '../domain/library-state.js';
import { ServerOriginStoreContext } from '../shell/server-origin-state.js';
import { useScans } from '../api/roots.js';
import { useScanRefresh } from '../api/scans.js';

const emptyScans: Array<{ id: string; status: string; indexed: number }> = [];

export function LibraryScanRefresh({
  serverOrigin,
  connected,
  filters,
}: {
  serverOrigin: string;
  connected: boolean;
  filters: LibraryFilters;
}) {
  const store = useContext(ServerOriginStoreContext);
  if (!store) {
    throw new Error('Library scan refresh must be rendered inside the server-origin provider.');
  }
  const refresh = useScanRefresh(serverOrigin);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tab: View =
    pathname === '/roots' ? 'Roots & Scans' : pathname === '/settings' ? 'Settings' : 'Library';
  const scansQuery = useScans(serverOrigin, connected, true);
  const scans = scansQuery.data ?? emptyScans;
  const scanStatus = scans.map((scan) => `${scan.id}:${scan.status}`).join(',');
  const wasRunning = useRef(false);
  const previousProgress = useRef('');
  const watcherOrigin = useRef('');
  const previousTab = useRef(tab);

  useEffect(() => {
    if (watcherOrigin.current !== serverOrigin) {
      watcherOrigin.current = serverOrigin;
      wasRunning.current = false;
      previousProgress.current = '';
      activateDetailOrigin(store, serverOrigin);
    }
    if (!scansQuery.isSuccess) {
      return;
    }

    const observation = scanObservation(wasRunning.current, previousProgress.current, scans);
    const activeEntryId = store.get(bookDetailSessionAtom).entryId;
    if (observation.settled) {
      void refresh.refreshAfterScanSettle(filters, activeEntryId).catch(() => undefined);
    } else if (observation.tick) {
      void refresh.refreshWhileScanRuns(pathname === '/library' ? activeEntryId : null);
    }
    wasRunning.current = observation.running;
    previousProgress.current = observation.progress;
  }, [
    scanStatus,
    scans,
    scansQuery.dataUpdatedAt,
    scansQuery.isSuccess,
    serverOrigin,
    pathname,
    refresh,
    store,
    filters,
  ]);

  useEffect(() => {
    const nextTab = tab;
    const selectedEntryId = store.get(bookDetailSessionAtom).entryId;
    if (
      shouldRefreshSelectedOnTabChange(previousTab.current, nextTab, connected) &&
      selectedEntryId
    ) {
      void refresh.refreshSelectedDetail(selectedEntryId).catch(() => undefined);
    }
    previousTab.current = nextTab;
  }, [tab, serverOrigin, connected, refresh, store]);

  return null;
}
