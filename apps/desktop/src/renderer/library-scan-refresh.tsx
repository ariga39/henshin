import React, { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { useRouterState } from '@tanstack/react-router';
import { bookDetailSessionAtom } from './book-detail-state.js';
import { activateDetailOrigin } from './book-detail-actions.js';
import { libraryEhBindSourceAtom, libraryExcludeTagsAtom, libraryIncludeTagsAtom, libraryOffsetAtom, libraryQueryAtom, libraryRootIdAtom, librarySortAtom, libraryStatusAtom } from './library-browse-state.js';
import { currentLibraryFilters, scanObservation, shouldRefreshSelectedOnTabChange } from './libraryState.js';
import type { View } from './libraryState.js';

const emptyScans: Array<{ id: string; status: string }> = [];
import { entriesQueryOptions, entriesQueryPrefix, entryDetailQueryOptions, fetchFreshQuery, scansQueryOptions, tagsQueryKey } from './queryOptions.js';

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
  const watcherOrigin = useRef(serverOrigin);
  const previousTab = useRef(tab);

  useEffect(() => {
    if (watcherOrigin.current !== serverOrigin) {
      watcherOrigin.current = serverOrigin;
      wasRunning.current = false;
      activateDetailOrigin(store, serverOrigin);
    }
    if (!scansQuery.isSuccess) { return; }

    const observation = scanObservation(wasRunning.current, scans);
    const activeEntryId = store.get(bookDetailSessionAtom).entryId;
    if (observation.settled) {
      const filters = currentLibraryFilters({
        query: store.get(libraryQueryAtom),
        includeTags: store.get(libraryIncludeTagsAtom),
        excludeTags: store.get(libraryExcludeTagsAtom),
        rootId: store.get(libraryRootIdAtom),
        status: store.get(libraryStatusAtom),
        sort: store.get(librarySortAtom),
        offset: store.get(libraryOffsetAtom),
        ehBindSource: store.get(libraryEhBindSourceAtom),
      });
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
