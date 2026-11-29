import React, { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { useRouterState } from '@tanstack/react-router';
import { bookDetailSessionAtom } from '../detail/book-detail-state.js';
import { activateDetailOrigin } from '../detail/book-detail-actions.js';
import { libraryCurrentFiltersAtom } from './library-browse-state.js';
import { scanObservation, shouldRefreshSelectedOnTabChange } from '../domain/library-state.js';
import type { View } from '../domain/library-state.js';

const emptyScans: Array<{ id: string; status: string; indexed: number }> = [];
import { entriesQueryOptions, entriesQueryPrefix, entryDetailQueryOptions, fetchFreshQuery, scansQueryOptions, tagsQueryKey } from '../domain/query-options.js';

export function LibraryScanRefresh({ serverOrigin, connected }: { serverOrigin: string; connected: boolean }) {
  const queryClient = useQueryClient();
  const store = useStore();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tab: View = pathname === '/roots' ? 'Roots & Scans' : pathname === '/settings' ? 'Settings' : 'Library';
  const scansQuery = useQuery({
    ...scansQueryOptions(serverOrigin),
    enabled: connected && Boolean(serverOrigin),
    refetchInterval: (query) => query.state.data?.some((scan) => scan.status === 'running') ? 1300 : false,
  });
  const scans = scansQuery.data ?? emptyScans;
  const scanStatus = scans.map((scan) => `${scan.id}:${scan.status}`).join(',');
  const wasRunning = useRef(false);
  const previousProgress = useRef('');
  const watcherOrigin = useRef(serverOrigin);
  const previousTab = useRef(tab);

  useEffect(() => {
    if (watcherOrigin.current !== serverOrigin) {
      watcherOrigin.current = serverOrigin;
      wasRunning.current = false;
      previousProgress.current = '';
      activateDetailOrigin(store, serverOrigin);
    }
    if (!scansQuery.isSuccess) { return; }

    const observation = scanObservation(wasRunning.current, previousProgress.current, scans);
    const activeEntryId = store.get(bookDetailSessionAtom).entryId;
    if (observation.settled) {
      const filters = store.get(libraryCurrentFiltersAtom);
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
    previousProgress.current = observation.progress;
  }, [scanStatus, scans, scansQuery.dataUpdatedAt, scansQuery.isSuccess, serverOrigin, pathname, queryClient, store]);

  useEffect(() => {
    const nextTab = tab;
    const selectedEntryId = store.get(bookDetailSessionAtom).entryId;
    if (shouldRefreshSelectedOnTabChange(previousTab.current, nextTab, connected) && selectedEntryId) {
      void queryClient.fetchQuery(entryDetailQueryOptions(serverOrigin, selectedEntryId)).catch(() => undefined);
    }
    previousTab.current = nextTab;
  }, [tab, serverOrigin, connected, queryClient, store]);

  return null;
}
