import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router';
import type { LibraryEntry, LibraryListEntry } from '../api/queries.js';
import type { StoryRequestHandler } from '../api/story-bridge.js';
import { AppStoryProvider, storyCoverDataUrl } from '../story-harness.js';
import { LibraryPage } from './library.js';
import {
  parseLibrarySearch,
  stringifyLibrarySearch,
  validateLibrarySearch,
} from './library-search.js';
import { ehDefaults } from '../settings/eh-settings-state.js';

const origin = 'http://library-page-story.local';
const book: LibraryEntry = {
  id: 'library-page-book',
  rootId: 'comics',
  relativePath: 'Fantasy/The Lantern Archive.zip',
  status: 'active',
  title: 'The Lantern Archive',
  pageCount: 184,
  coverKey: 'lantern-cover',
  openCount: 2,
  note: 'A story about a travelling archive.',
  ehTitle: 'The Lantern Archive',
  ehTags: ['artist:sample circle', 'language:english'],
  tags: ['artist:sample circle', 'language:english'],
  ehGid: '123456',
  ehToken: 'sampletoken',
  ehBindSource: 'auto',
};
const entries: Array<LibraryListEntry> = [
  book,
  {
    ...book,
    id: 'library-page-book-two',
    relativePath: 'Fantasy/Amber Atlas.zip',
    title: 'Amber Atlas',
    ehTitle: undefined,
    ehTags: ['artist:amber studio'],
    tags: ['artist:amber studio'],
    coverKey: 'amber-cover',
    ehGid: undefined,
    ehToken: undefined,
    ehBindSource: null,
  },
  {
    ...book,
    id: 'library-page-book-three',
    relativePath: 'Mystery/Quiet Observatory.zip',
    title: 'The Quiet Observatory',
    ehTitle: undefined,
    ehTags: ['language:english'],
    tags: ['language:english'],
    coverKey: undefined,
    ehGid: undefined,
    ehToken: undefined,
    ehBindSource: null,
  },
];
const covers = {
  'lantern-cover': storyCoverDataUrl('Lantern Archive', { color: '#516b68' }),
  'amber-cover': storyCoverDataUrl('Amber Atlas', { color: '#aa7745' }),
};
const request: StoryRequestHandler = async (path, method) => {
  if (method === 'GET' && path.startsWith('/api/entries?')) {
    return { entries, total: entries.length };
  }
  if (method === 'GET' && path === '/api/roots') {
    return {
      roots: [{ id: 'comics', label: 'Comics', serverPath: '/srv/comics', exclusions: [] }],
    };
  }
  if (method === 'GET' && path.startsWith('/api/entries/')) {
    const entryId = path.slice('/api/entries/'.length);
    const entry = entries.find((item) => item.id === entryId);
    if (entry) {
      const version = { ...entry, versionId: entry.id };
      return { ...version, versions: [version] };
    }
  }
  if (method === 'GET' && path === '/api/eh/jobs') {
    return { job: null };
  }
  if (method === 'GET' && path === '/api/settings/eh') {
    return { ...ehDefaults, credentialsConfigured: false };
  }
  throw new Error(`Unexpected story request: ${method} ${path}`);
};

const rootRoute = createRootRoute();
const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  validateSearch: validateLibrarySearch,
  component: LibraryStoryRoute,
});
const routeTree = rootRoute.addChildren([libraryRoute]);

function LibraryStoryRoute() {
  const search = useSearch({ from: '/library' });
  return (
    <LibraryPage
      serverOrigin={origin}
      connected
      tokenConfigured
      readers={[]}
      search={search}
      resolveCoverUrl={(key) => {
        if (key === 'lantern-cover') {
          return covers['lantern-cover'];
        }
        if (key === 'amber-cover') {
          return covers['amber-cover'];
        }
        return '';
      }}
    />
  );
}

function MemoryLibrary({ drawer }: { drawer: boolean }) {
  const [router] = useState(() =>
    createRouter({
      routeTree,
      history: createMemoryHistory({
        initialEntries: [drawer ? '/library?book=library-page-book' : '/library'],
      }),
      parseSearch: parseLibrarySearch,
      stringifySearch: stringifyLibrarySearch,
    }),
  );
  return <RouterProvider router={router} />;
}

function LibraryFixture({ children }: { children: ReactNode }) {
  return <AppStoryProvider request={request}>{children}</AppStoryProvider>;
}

const meta = {
  title: 'Library/Page layout',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const WideSplitWithDetail: Story = {
  render: () => (
    <LibraryFixture>
      <MemoryLibrary drawer />
    </LibraryFixture>
  ),
  globals: { viewport: { value: 'desktopWide' } },
};
export const NarrowWithDrawer: Story = {
  render: () => (
    <LibraryFixture>
      <MemoryLibrary drawer />
    </LibraryFixture>
  ),
  globals: { viewport: { value: 'drawerNarrow' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'The Lantern Archive' })).toBeVisible();
    await expect(canvas.getByRole('dialog')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(
      canvas.getByRole('button', { name: 'Show details for The Lantern Archive' }),
    ).toHaveFocus();
    await expect(canvas.getByRole('heading', { name: 'The Lantern Archive' })).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Show details for The Lantern Archive' }),
    );
    await expect(canvas.getByRole('dialog')).toBeVisible();
    await expect(
      within(canvas.getByRole('dialog')).getByRole('heading', {
        name: 'The Lantern Archive',
      }),
    ).toBeVisible();
  },
};
