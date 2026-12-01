import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Decorator } from '@storybook/react';
import { createStore, Provider } from 'jotai';
import { useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import { deferredStoryResponse, installStoryRequest } from '../api/story-bridge.js';
import type { Root, Scan } from '../api/queries.js';
import { newRootDraftAtom, rootEditDraftAtom } from './root-state.js';

const origin = 'http://roots-scans-story.local';
const sampleRoot: Root = {
  id: 'comics',
  label: 'Comics',
  serverPath: '/media/comics',
  exclusions: ['.incoming', 'extras'],
};
const runningScan: Scan = {
  id: 'scan-running',
  rootId: sampleRoot.id,
  status: 'running',
  phase: 'hashing',
  found: 148,
  hashingCompleted: 93,
  hashingTotal: 148,
  indexed: 0,
  errors: 0,
};
const failedScan: Scan = {
  id: 'scan-failed',
  rootId: sampleRoot.id,
  status: 'failed',
  phase: 'failed',
  found: 22,
  hashingCompleted: 22,
  hashingTotal: 22,
  indexed: 18,
  errors: ['/media/comics/locked.zip: permission denied', 'A file could not be read.'],
};

export const withRootsScansFixture: Decorator = (Story, context) => (
  <QueryFixture scenario={context.name}>
    <Story />
  </QueryFixture>
);

function QueryFixture({ children, scenario }: PropsWithChildren<{ scenario: string }>) {
  const { queryClient, store } = useMemo(() => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: Infinity,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
        mutations: { retry: false },
      },
    });
    const store = createStore();
    store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
    store.set(
      rootEditDraftAtom,
      scenario === 'Editing offline root'
        ? {
            id: sampleRoot.id,
            baseline: {
              label: sampleRoot.label,
              serverPath: sampleRoot.serverPath,
              exclusions: '.incoming, extras',
            },
            values: {
              label: 'Comics at home',
              serverPath: sampleRoot.serverPath,
              exclusions: '.incoming, extras',
            },
          }
        : null,
    );
    const roots = scenario === 'Empty' ? [] : [sampleRoot];
    const scans = scenario === 'Failed scan' ? [failedScan] : [runningScan];
    installStoryRequest(async (path, method) => {
      if (path === '/api/roots' && method === 'GET') {
        if (scenario === 'Loading roots') {
          return deferredStoryResponse();
        }
        if (scenario === 'Root request failed') {
          throw new Error('HTTP 401: Check the bearer token.');
        }
        return { roots };
      }
      if (path === '/api/scans' && method === 'GET') {
        if (scenario === 'Loading scans') {
          return deferredStoryResponse();
        }
        if (scenario === 'Scan request failed') {
          throw new Error('Could not reach the Henshin server.');
        }
        return { scans };
      }
      return {};
    });
    return { queryClient, store };
  }, [scenario]);

  return (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>{children}</Provider>
    </QueryClientProvider>
  );
}

export { origin as rootsScansStoryOrigin };
