import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { BookDetail } from './book-detail.js';
import type { LibraryEntry } from '../api/queries.js';
import { ehDefaults } from '../settings/eh-settings-state.js';
import { defaultLibrarySearch } from '../library/library-search.js';
import { deferredStoryResponse } from '../api/story-bridge.js';
import type { StoryRequestHandler } from '../api/story-bridge.js';
import { AppStoryProvider, storyCoverDataUrl } from '../story-harness.js';
import type { StoryStore } from '../story-harness.js';
import { bookDetailPersonalDraftAtom } from './book-detail-state.js';

const origin = 'http://book-detail-story.local';
const cover = storyCoverDataUrl('The Lantern Archive', { color: '#516b68' });
const firstVersion: LibraryEntry = {
  id: 'lantern-volume-one',
  versionId: 'version-lantern-one',
  rootId: 'comics',
  relativePath: 'Fantasy/The Lantern Archive.zip',
  status: 'active',
  title: 'The Lantern Archive',
  customTitle: 'The Lantern Archive',
  pageCount: 184,
  coverKey: 'lantern-cover',
  openCount: 3,
  lastOpenedAt: 1_764_000_000,
  note: 'A quiet story about a travelling archive.',
  ehTitle: 'The Lantern Archive [Sample Circle]',
  ehTags: ['artist:sample circle', 'language:english'],
  tags: ['artist:sample circle', 'language:english'],
  localTags: ['read-later'],
  ehGid: '123456',
  ehToken: 'sampletoken',
  ehDomain: 'e-hentai.org',
  ehBindSource: 'auto',
  ehRefreshedAt: 1_764_000_000,
};
const secondVersion: LibraryEntry = {
  ...firstVersion,
  versionId: 'version-lantern-two',
  relativePath: 'Fantasy/The Lantern Archive - bonus.zip',
  title: 'The Lantern Archive · bonus edition',
  status: 'missing',
  pageCount: 28,
  indexError: 'This file is currently unavailable.',
  ehGid: undefined,
  ehToken: undefined,
  ehBindSource: null,
};
const book: LibraryEntry = { ...firstVersion, versions: [firstVersion, secondVersion] };
const singleVersionVersion: LibraryEntry = {
  ...firstVersion,
  customTitle: undefined,
  note: undefined,
  localTags: [],
  hiddenTags: [],
};
const singleVersionBook: LibraryEntry = {
  ...singleVersionVersion,
  ehTitle: 'The Lantern Archive',
  versions: [singleVersionVersion],
};
const readers = [
  {
    id: 'reader-demo',
    name: 'Demo Reader',
    mode: 'executable' as const,
    executable: '/usr/bin/demo-reader',
    args: ['--open'],
    isDefault: true,
  },
];

const meta = {
  title: 'Library/Book detail/Panel and drawer',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function DetailFixture({ children, scenario }: PropsWithChildren<{ scenario: string }>) {
  const fixture = useMemo(() => {
    const detailReads = { count: 0 };
    const request: StoryRequestHandler = async (path, method) => {
      if (path === '/api/entries/lantern-volume-one' && method === 'GET') {
        detailReads.count += 1;
        if (scenario === 'Loading') {
          return deferredStoryResponse();
        }
        if (scenario === 'Load error') {
          throw new Error('Could not reach the Henshin server.');
        }
        if (scenario === 'Refresh error with stale data' && detailReads.count > 1) {
          throw new Error('The server timed out while refreshing details.');
        }
        return scenario === 'Multi version book' ? book : singleVersionBook;
      }
      if (path === '/api/settings/eh' && method === 'GET') {
        return { ...ehDefaults, credentialsConfigured: false };
      }
      if (path === '/api/eh/jobs' && method === 'GET') {
        return { job: null };
      }
      if (path === '/api/versions/version-lantern-one/eh-refresh' && method === 'POST') {
        return { ...firstVersion };
      }
      throw new Error(`Unexpected story request: ${method} ${path}`);
    };
    const initialStore = (store: StoryStore) => {
      store.set(bookDetailPersonalDraftAtom, null);
    };
    return { initialStore, request };
  }, [scenario]);

  return (
    <AppStoryProvider
      request={fixture.request}
      initialStore={fixture.initialStore}
      shellState={
        scenario === 'Unsaved changes and feedback'
          ? { notice: 'A gallery lookup completed. Review the match before saving.' }
          : undefined
      }
    >
      {children}
    </AppStoryProvider>
  );
}

function DetailScenario({ narrow }: { narrow: boolean }) {
  const [open, setOpen] = useState(true);
  const search = defaultLibrarySearch;
  return (
    <div className="min-h-screen p-4">
      {!open && (
        <button
          type="button"
          id="library-detail-trigger-lantern-volume-one"
          onClick={() => setOpen(true)}
        >
          Open book details
        </button>
      )}
      <BookDetail
        serverOrigin={origin}
        connected
        narrow={narrow}
        readers={readers}
        selectedEntryId={open ? firstVersion.id : null}
        onClose={() => setOpen(false)}
        onBookAttached={() => undefined}
        onFilterTag={() => undefined}
        getSearch={() => search}
        setOffset={() => undefined}
        resolveCoverUrl={() => cover}
      />
    </div>
  );
}

function DetailStory({ scenario, narrow }: { scenario: string; narrow: boolean }) {
  return (
    <DetailFixture scenario={scenario}>
      <DetailScenario narrow={narrow} />
    </DetailFixture>
  );
}

export const DesktopPanel: Story = {
  render: () => <DetailStory scenario="Desktop panel" narrow={false} />,
  globals: { viewport: { value: 'desktopWide' } },
};
export const NarrowDrawer: Story = {
  render: () => <DetailStory scenario="Narrow drawer" narrow />,
  globals: { viewport: { value: 'drawerNarrow' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'The Lantern Archive' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(canvas.getByRole('button', { name: 'Open book details' })).toHaveFocus();
    await userEvent.click(canvas.getByRole('button', { name: 'Open book details' }));
    await expect(await canvas.findByRole('button', { name: 'Close' })).toBeVisible();
  },
};
export const MultiVersionBook: Story = {
  render: () => <DetailStory scenario="Multi version book" narrow={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const version = await canvas.findByRole('combobox', { name: 'File version' });
    await userEvent.click(version);
    await userEvent.click(
      await within(document.body).findByRole('option', {
        name: /The Lantern Archive · bonus edition/,
      }),
    );
    await expect(canvas.getByText('Fantasy/The Lantern Archive - bonus.zip')).toBeVisible();
    await expect(
      canvas.queryByRole('heading', { name: 'Attach this file to another book' }),
    ).not.toBeInTheDocument();
  },
};
export const UnsavedChangesAndPanelFeedback: Story = {
  render: () => <DetailStory scenario="Unsaved changes and feedback" narrow={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByLabelText('Custom title');
    await userEvent.type(title, ' revised');
    await expect(canvas.getByText('Unsaved changes')).toBeVisible();
    await expect(canvas.getByText(/gallery lookup completed/i)).toBeVisible();
  },
};
export const Loading: Story = { render: () => <DetailStory scenario="Loading" narrow={false} /> };
export const LoadError: Story = {
  render: () => <DetailStory scenario="Load error" narrow={false} />,
};
export const RefreshErrorWithStaleData: Story = {
  render: () => <DetailStory scenario="Refresh error with stale data" narrow={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('heading', { name: 'The Lantern Archive' });
    await userEvent.click(canvas.getByRole('button', { name: 'Refresh metadata' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not refresh book details: The server timed out while refreshing details.',
    );
    await expect(canvas.getByRole('heading', { name: 'The Lantern Archive' })).toBeVisible();
  },
};
