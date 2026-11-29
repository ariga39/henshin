import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Decorator } from '@storybook/react';
import { createStore, Provider } from 'jotai';
import { useMemo } from 'react';
import type { PropsWithChildren } from 'react';
import type { Root, Scan } from './queryOptions.js';
import { rootEditDraftAtom } from './rootState.js';

const origin = 'http://roots-scans-story.local';
const sampleRoot: Root = {
  id: 'comics', label: 'Comics', serverPath: '/media/comics', exclusions: ['.incoming', 'extras'],
};
type FixtureResponse = { roots: Array<Root> } | { scans: Array<Scan> } | undefined;

export const withRootsScansFixture: Decorator = (Story, context) => <QueryFixture scenario={context.name}>
  <Story />
</QueryFixture>;

class RootsScansFixture {
  roots: Array<Root>;
  scans: Array<Scan>;

  constructor(scenario: string) {
    this.roots = scenario === 'Empty' ? [] : [sampleRoot];
    this.scans = scenario === 'Failed scan' ? [{
      id: 'scan-failed', rootId: sampleRoot.id, status: 'failed', found: 22, indexed: 18,
      errors: ['/media/comics/locked.zip: permission denied', 'A file could not be read.'],
    }] : [{
      id: 'scan-running', rootId: sampleRoot.id, status: 'running', found: 148, indexed: 93, errors: 0,
    }];
  }

  async request(endpoint: string, method = 'GET', body?: unknown): Promise<FixtureResponse> {
    if (endpoint === '/api/roots' && method === 'GET') { return { roots: [...this.roots] }; }
    if (endpoint === '/api/scans' && method === 'GET') { return { scans: [...this.scans] }; }
    if (endpoint === '/api/roots' && method === 'POST') {
      const root = parseNewRoot(body);
      this.roots = [...this.roots, { ...root, id: `root-${this.roots.length + 1}` }];
      return;
    }
    if (endpoint.startsWith('/api/roots/') && method === 'PATCH') {
      const id = decodeURIComponent(endpoint.split('/').at(-1) ?? '');
      const patch = parseRootPatch(body);
      this.roots = this.roots.map((root) => root.id === id ? { ...root, ...patch } : root);
      return;
    }
    if (endpoint.startsWith('/api/roots/') && method === 'DELETE') {
      throw new Error('Root contains indexed books.');
    }
    if (endpoint.endsWith('/scan') && method === 'POST') {
      const rootId = decodeURIComponent(endpoint.split('/').at(-2) ?? '');
      this.scans = [{ id: `scan-${this.scans.length + 1}`, rootId, status: 'running', found: 0, indexed: 0, errors: 0 }, ...this.scans];
      return;
    }
    throw new Error(`No Storybook fixture for ${method} ${endpoint}`);
  }
}

function parseNewRoot(value: unknown): Omit<Root, 'id'> {
  if (typeof value !== 'object' || value === null || !('label' in value) || !('serverPath' in value)
    || !('exclusions' in value) || typeof value.label !== 'string' || typeof value.serverPath !== 'string'
    || !Array.isArray(value.exclusions) || !value.exclusions.every((item) => typeof item === 'string')) {
    throw new Error('Invalid root fixture request.');
  }
  return { label: value.label, serverPath: value.serverPath, exclusions: value.exclusions };
}

function parseRootPatch(value: unknown): Partial<Root> {
  if (typeof value !== 'object' || value === null) { throw new Error('Invalid root fixture request.'); }
  const patch: Partial<Root> = {};
  if ('label' in value && typeof value.label === 'string') { patch.label = value.label; }
  if ('exclusions' in value && Array.isArray(value.exclusions) && value.exclusions.every((item) => typeof item === 'string')) {
    patch.exclusions = value.exclusions;
  }
  return patch;
}

function QueryFixture({ children, scenario }: PropsWithChildren<{ scenario: string }>) {
  const queryClient = useMemo(() => new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }), []);
  const store = useMemo(() => {
    const nextStore = createStore();
    if (scenario === 'Editing offline root') {
      nextStore.set(rootEditDraftAtom, {
        id: sampleRoot.id, label: 'Comics at home', exclusions: '.incoming, extras',
      });
    }
    return nextStore;
  }, [scenario]);
  const fixture = useMemo(() => new RootsScansFixture(scenario), [scenario]);
  Reflect.set(window, 'henshin', { request: fixture.request.bind(fixture) });

  return <QueryClientProvider client={queryClient}>
    <Provider store={store}>{children}</Provider>
  </QueryClientProvider>;
}

export { origin as rootsScansStoryOrigin };
