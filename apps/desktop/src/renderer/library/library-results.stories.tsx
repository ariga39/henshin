import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import type { LibraryListEntry } from '../api/queries.js';
import type { StoryRequestHandler, StoryResponse } from '../api/story-bridge.js';
import { batchSelectedIdsAtom } from './library-batch-state.js';
import { LibraryResults } from './library-results.js';
import { AppStoryProvider, storyCoverDataUrl } from '../story-harness.js';
import { defaultLibrarySearch } from './library-search.js';
import type { LibrarySearch } from './library-search.js';

const origin = 'http://storybook-results.invalid';
const covers = {
  tall: storyCoverDataUrl('Tall cover', { width: 300, height: 500, color: '#765c73' }),
  wide: storyCoverDataUrl('Wide cover', { width: 500, height: 300, color: '#527a80' }),
  square: storyCoverDataUrl('Square cover', { width: 380, height: 380, color: '#a16c4d' }),
} as const;

function sampleEntry(
  id: string,
  title: string,
  fields: Partial<LibraryListEntry> = {},
): LibraryListEntry {
  return {
    id,
    rootId: 'comics',
    relativePath: `${id}.zip`,
    status: 'active',
    title,
    pageCount: 48,
    openCount: 0,
    ...fields,
  };
}

const exampleEntries: Array<LibraryListEntry> = [
  sampleEntry('shape-tall', 'The Archive of Quiet Stars', { coverKey: 'cover-tall' }),
  sampleEntry('shape-wide', 'Landscape cover sample', { coverKey: 'cover-wide' }),
  sampleEntry('no-cover', 'Missing cover example', { status: 'missing' }),
  sampleEntry('index-error', 'Damaged archive example', {
    pageCount: 0,
    indexError: 'Archive could not be read.',
  }),
  sampleEntry('auto-match', 'Automatically matched gallery', {
    coverKey: 'cover-square',
    ehBindSource: 'auto',
    ehGid: '123',
    ehToken: 'token',
  }),
  sampleEntry(
    'cjk-title',
    '日本語と中文の長いタイトル：これは実際の本棚で折り返しを確認するための見本です',
    {
      coverKey: 'cover-tall',
      tags: ['artist:very-long-example-name', 'language:中文', 'group:sample'],
    },
  ),
  sampleEntry('selected-book', 'Selected for batch lookup', { coverKey: 'cover-wide' }),
  sampleEntry('active-book', 'Active detail selection', { coverKey: 'cover-square' }),
];

function entryAt(index: number): LibraryListEntry {
  const example = exampleEntries[index];
  if (example) {
    return example;
  }
  return sampleEntry(`book-${index + 1}`, `Volume ${index + 1}`, {
    relativePath: `Manga/Volume ${index + 1}.zip`,
    effectiveTitle: `Volume ${index + 1}`,
    pageCount: 96,
    coverKey: index % 12 === 0 ? 'cover-tall' : undefined,
    openCount: index % 5,
    tags: index % 10 === 0 ? ['artist:sample'] : [],
  });
}

function listRequest(
  mode: 'normal' | 'error' | 'loading' | 'empty' = 'normal',
  total = 108,
): StoryRequestHandler {
  return async (path) => {
    if (path === '/api/eh/jobs') {
      return { job: null };
    }
    if (!path.startsWith('/api/entries?')) {
      throw new Error(`Unexpected request: ${path}`);
    }
    if (mode === 'loading') {
      return new Promise<StoryResponse>(() => {});
    }
    if (mode === 'error') {
      throw new Error('The library service is unavailable.');
    }
    if (mode === 'empty') {
      return { entries: [], total: 0 };
    }
    const offset = Number(new URLSearchParams(path.split('?')[1]).get('offset') ?? 0);
    const entries = Array.from({ length: Math.min(100, Math.max(0, total - offset)) }, (_, index) =>
      entryAt(offset + index),
    );
    return { entries, total };
  };
}

function ResultsStory({
  request = listRequest(),
  connected = true,
  initialSearch = defaultLibrarySearch,
  activeBook = '',
  selected = [],
}: {
  request?: StoryRequestHandler;
  connected?: boolean;
  initialSearch?: LibrarySearch;
  activeBook?: string;
  selected?: Array<string>;
}) {
  const [search, setSearch] = useState({ ...initialSearch, book: activeBook });
  return (
    <AppStoryProvider
      request={request}
      initialStore={(store) => store.set(batchSelectedIdsAtom, selected)}
    >
      <LibraryResults
        serverOrigin={origin}
        connected={connected}
        search={search}
        onChange={(next) => setSearch((current) => ({ ...current, ...next }))}
        resolveCoverUrl={(key) => {
          if (key === 'cover-tall') {
            return covers.tall;
          }
          if (key === 'cover-wide') {
            return covers.wide;
          }
          if (key === 'cover-square') {
            return covers.square;
          }
          return storyCoverDataUrl(key);
        }}
      />
    </AppStoryProvider>
  );
}

const meta = { title: 'Library/Results Grid', component: ResultsStory } satisfies Meta<
  typeof ResultsStory
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PopulatedPage: Story = {
  render: () => (
    <ResultsStory
      activeBook="active-book"
      selected={['selected-book', 'active-book']}
      request={listRequest('normal', exampleEntries.length)}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: /Show details for Active detail selection/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      await canvas.findByRole('checkbox', { name: 'Select Selected for batch lookup' }),
    ).toBeChecked();
  },
};

export const FirstPage: Story = {
  render: () => <ResultsStory request={listRequest('normal', 108)} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Showing 1–100 of 108')).toBeVisible();
    await expect(await canvas.findByRole('button', { name: 'Previous' })).toBeDisabled();
  },
};
export const MiddlePage: Story = {
  render: () => (
    <ResultsStory
      initialSearch={{ ...defaultLibrarySearch, offset: 100 }}
      request={listRequest('normal', 250)}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Showing 101–200 of 250')).toBeVisible();
    await expect(await canvas.findByRole('button', { name: 'Previous' })).toBeEnabled();
    await expect(await canvas.findByRole('button', { name: 'Next' })).toBeEnabled();
  },
};
export const LastPage: Story = {
  render: () => (
    <ResultsStory
      initialSearch={{ ...defaultLibrarySearch, offset: 100 }}
      request={listRequest('normal', 108)}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Showing 101–108 of 108')).toBeVisible();
    await expect(await canvas.findByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.click(await canvas.findByRole('button', { name: 'Previous' }));
    await expect(await canvas.findByText('Showing 1–100 of 108')).toBeVisible();
    await userEvent.click(await canvas.findByRole('button', { name: 'Next' }));
    await expect(await canvas.findByText('Showing 101–108 of 108')).toBeVisible();
  },
};
export const Loading: Story = { render: () => <ResultsStory request={listRequest('loading')} /> };
export const RequestFailed: Story = {
  render: () => <ResultsStory request={listRequest('error')} />,
};
export const Disconnected: Story = { render: () => <ResultsStory connected={false} /> };
export const EmptyLibrary: Story = {
  render: () => <ResultsStory request={listRequest('empty')} />,
};
