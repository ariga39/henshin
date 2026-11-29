import type { QueryClient } from '@tanstack/react-query';
import type { createStore } from 'jotai';
import {
  batchSelectedIdsAtom, ehBatchProgressAtom, ehBatchSummaryDismissedAtom, resetLibraryBatchState,
} from './library-batch-state.js';
import { ehBatchResultMessage, ehBatchLookupBody, effectiveTitle, runEhLookupBatch } from '../domain/library-state.js';
import type { LibraryFilters } from '../domain/library-state.js';
import { batchEhLookup, mergeVersionDetails } from '../../shared/versions.js';
import {
  ehSettingsQueryOptions, entriesQueryOptions, entriesQueryPrefix,
  entryDetailQueryOptions, entryDetailsQueryPrefix, tagsQueryKey,
} from '../domain/query-options.js';
import type { LibraryEntry } from '../domain/query-options.js';

type Wait = { timer: ReturnType<typeof setTimeout>; resolve: () => void };
type BatchOptions = {
  origin: string;
  filters: LibraryFilters;
  queryClient: QueryClient;
  store: ReturnType<typeof createStore>;
  tokenConfigured: boolean;
};

const wait = (milliseconds: number) => new Promise<void>((resolve) => {
  const timer = setTimeout(() => {
    if (pendingWait?.timer === timer) { pendingWait = null; }
    resolve();
  }, milliseconds);
  pendingWait = { timer, resolve };
});

let running = false;
let cancelled = false;
let pendingWait: Wait | null = null;
let activeStore: ReturnType<typeof createStore> | null = null;

export function cancelEhLookupBatch(): void {
  if (!running) { return; }
  cancelled = true;
  activeStore?.set(ehBatchProgressAtom, { type: 'cancel-requested' });
  const wait = pendingWait;
  if (!wait) { return; }
  clearTimeout(wait.timer);
  pendingWait = null;
  wait.resolve();
}

export function resetEhLookupBatchForServerSwitch(store: ReturnType<typeof createStore>): void {
  cancelEhLookupBatch();
  resetLibraryBatchState(store);
}

export async function runEhLookupBatchForPage({ origin, filters, queryClient, store, tokenConfigured }: BatchOptions): Promise<void> {
  if (!tokenConfigured || running) { return; }
  const selected = new Set(store.get(batchSelectedIdsAtom));
  const page = queryClient.getQueryData<{ entries: Array<LibraryEntry>; total: number }>(entriesQueryOptions(origin, filters).queryKey);
  const entries = (page?.entries ?? []).filter((entry) => selected.has(entry.id));
  if (!entries.length) { return; }

  running = true;
  cancelled = false;
  activeStore = store;
  store.set(ehBatchSummaryDismissedAtom, false);
  store.set(ehBatchProgressAtom, { type: 'start', total: entries.length });
  try {
    const summary = await runEhLookupBatch(
      entries,
      async () => (await queryClient.fetchQuery(ehSettingsQueryOptions(origin))).interval,
      async (entry) => {
        const detail = await window.henshin.request<LibraryEntry>(`/api/entries/${encodeURIComponent(entry.id)}`);
        const lookup = batchEhLookup(detail.id, detail.versions);
        const response = await window.henshin.request<{
          entry?: LibraryEntry;
          candidates: Array<unknown>;
          autoBound?: boolean;
          refreshedBinding?: boolean;
        }>(lookup.path, 'POST', ehBatchLookupBody());
        if (response.entry) {
          const updated = response.entry;
          queryClient.setQueryData<LibraryEntry>(entryDetailQueryOptions(origin, entry.id).queryKey, (current) =>
            current ? mergeVersionDetails(current, updated, lookup.versionId) : undefined,
          );
        }
        return response;
      },
      wait,
      () => cancelled,
      (entry, index) => store.set(ehBatchProgressAtom, {
        type: 'item-started',
        title: entry.effectiveTitle || effectiveTitle(entry),
        index,
      }),
      (result) => store.set(ehBatchProgressAtom, {
        type: 'item-result',
        result: {
          id: result.item.id,
          title: result.item.effectiveTitle || effectiveTitle(result.item),
          kind: result.kind,
          message: ehBatchResultMessage(result),
        },
      }),
    );
    store.set(ehBatchProgressAtom, { type: 'finish', cancelled: summary.cancelled, blocked: summary.blocked });
    if (summary.processed > 0) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: entriesQueryPrefix(origin) }),
        queryClient.invalidateQueries({ queryKey: entryDetailsQueryPrefix(origin) }),
        queryClient.invalidateQueries({ queryKey: tagsQueryKey(origin) }),
      ]);
    }
  } catch (error) {
    store.set(ehBatchProgressAtom, { type: 'error', message: error instanceof Error ? error.message : String(error) });
  } finally {
    running = false;
    pendingWait = null;
    activeStore = null;
  }
}

