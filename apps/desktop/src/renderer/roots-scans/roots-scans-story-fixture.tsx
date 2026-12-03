import type { Decorator } from '@storybook/react';
import { useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import { deferredStoryResponse } from '../api/story-bridge.js';
import type { StoryRequestHandler } from '../api/story-bridge.js';
import type { Root, Scan } from '../api/queries.js';
import { newRootDraftAtom, rootEditDraftAtom } from './root-state.js';
import { AppStoryProvider } from '../story-harness.js';
import type { StoryStore } from '../story-harness.js';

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
  const fixture = useMemo(() => {
    const roots = scenario === 'Empty' ? [] : [sampleRoot];
    const scans = scenario === 'Failed scan' ? [failedScan] : [runningScan];
    const initialStore = (store: StoryStore) => {
      store.set(newRootDraftAtom, { label: '', serverPath: '', exclusions: '' });
      store.set(
        rootEditDraftAtom,
        scenario === 'Editing offline root'
          ? { id: sampleRoot.id, overrides: { label: 'Comics at home' } }
          : null,
      );
    };
    const request: StoryRequestHandler = async (path, method) => {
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
      throw new Error(`Unexpected story request: ${method} ${path}`);
    };
    return { initialStore, request };
  }, [scenario]);

  return (
    <AppStoryProvider request={fixture.request} initialStore={fixture.initialStore}>
      {children}
    </AppStoryProvider>
  );
}

export { origin as rootsScansStoryOrigin };
