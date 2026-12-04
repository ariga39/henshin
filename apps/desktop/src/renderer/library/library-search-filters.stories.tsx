import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { useState } from 'react';
import { LibrarySearchFilters } from './library-search-filters.js';
import { defaultLibrarySearch } from './library-search.js';
import type { LibrarySearch } from './library-search.js';
import { AppStoryProvider } from '../story-harness.js';
import type { StoryRequestHandler } from '../api/story-bridge.js';

const restoredSearch: LibrarySearch = {
  ...defaultLibrarySearch,
  q: 'chapter 2',
  includeTags: ['artist:alice'],
  excludeTags: ['language:japanese'],
  rootId: 'archive-root',
  status: 'missing',
  sort: 'lastOpened',
  order: 'desc',
  offset: 60,
  ehBindSource: 'auto',
};
function SearchFiltersStory({
  initialSearch = { ...defaultLibrarySearch, offset: 30 },
}: {
  initialSearch?: LibrarySearch;
}) {
  const [search, setSearch] = useState<LibrarySearch>(initialSearch);
  const [locationKey, setLocationKey] = useState('initial-location');
  const [historyTraversalKey, setHistoryTraversalKey] = useState<string>();
  return (
    <AppStoryProvider request={tagFilterRequest}>
      <button
        type="button"
        onClick={() => {
          const nextLocationKey = 'restored-location';
          setSearch(restoredSearch);
          setLocationKey(nextLocationKey);
          setHistoryTraversalKey(nextLocationKey);
        }}
      >
        Restore saved search
      </button>
      <LibrarySearchFilters
        serverOrigin="http://storybook.invalid"
        connected
        search={search}
        locationKey={locationKey}
        historyTraversalKey={historyTraversalKey}
        onChange={(next) => setSearch((current) => ({ ...current, ...next }))}
      />
      <pre aria-label="Search values">{JSON.stringify(search)}</pre>
    </AppStoryProvider>
  );
}

const tagFilterRequest: StoryRequestHandler = async (path) => {
  if (path === '/api/roots') {
    return {
      roots: [
        { id: 'manga-root', label: 'Manga', serverPath: '/manga', exclusions: [] },
        { id: 'archive-root', label: 'Archive', serverPath: '/archive', exclusions: [] },
      ],
    };
  }
  if (path.startsWith('/api/tags?')) {
    const query = new URLSearchParams(path.split('?')[1]).get('q')?.toLowerCase() ?? '';
    if (query === 'error') {
      throw new Error('Suggestion request failed');
    }
    if (query === 'slow') {
      return new Promise(() => {});
    }
    const tags = ['artist:alice', 'artist:alicia', 'language:japanese', 'language:中文'];
    return { tags: tags.filter((tag) => tag.includes(query)).slice(0, 50) };
  }
  if (path === '/api/tags') {
    return { tags: ['full-dictionary-request'] };
  }
  throw new Error(`Unexpected story request: ${path}`);
};

const meta = {
  title: 'Library/Tag filter',
  component: SearchFiltersStory,
} satisfies Meta<typeof SearchFiltersStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyInputDoesNotFetchTags: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('textbox', { name: 'Search titles and filenames' }),
    ).toBeVisible();
  },
};

export const EmptyInputPopoverPrompt: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('combobox', { name: 'Filter by tag' }));
    await expect(await within(document.body).findByText('Type to search tags')).toBeVisible();
  },
};

export const ParentOwnedTagChips: Story = {
  args: { initialSearch: restoredSearch },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: '＋ artist:alice ×' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: '− language:japanese ×' })).toBeVisible();
  },
};

export const SuggestionPopoverLoading: Story = {
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole('combobox', { name: 'Filter by tag' });
    await userEvent.type(input, 'slow');
    await expect(within(document.body).getByText('Searching tags…')).toBeVisible();
  },
};

export const SuggestionPopoverEmpty: Story = {
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole('combobox', { name: 'Filter by tag' });
    await userEvent.type(input, 'zzzz');
    await expect(await within(document.body).findByText('No matching tags')).toBeVisible();
  },
};

export const SuggestionPopoverError: Story = {
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole('combobox', { name: 'Filter by tag' });
    await userEvent.type(input, 'error');
    await expect(
      await within(document.body).findByText(
        'Could not load suggestions. Your typed tag can still be added.',
      ),
    ).toBeVisible();
  },
};

const keyboardHighlightPlay = async ({
  canvasElement,
}: Parameters<NonNullable<Story['play']>>[0]) => {
  const canvas = within(canvasElement);
  const input = canvas.getByRole('combobox', { name: 'Filter by tag' });
  await userEvent.type(input, 'artist:ali');
  const listbox = await within(document.body).findByRole('listbox', { name: 'Tag suggestions' });
  await within(listbox).findByRole('option', { name: 'artist:alice' });

  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await expect(listbox).toBeVisible();
  await expect(getComputedStyle(listbox).backgroundColor).toBe('rgb(255, 255, 255)');
  await expect(getComputedStyle(listbox).color).toBe('rgb(35, 33, 31)');
  await expect(getComputedStyle(listbox).borderTopColor).toBe('rgb(216, 212, 205)');

  await userEvent.keyboard('{ArrowDown}');
  await expect(within(listbox).getByRole('option', { name: 'artist:alice' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
};

export const SuggestionPopoverUsesThemeTokens: Story = { play: keyboardHighlightPlay };
export const SuggestionPopoverKeyboardHighlight: Story = { play: keyboardHighlightPlay };

export const SelectFiltersUpdateAndRestoreValues: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const values = canvas.getByLabelText('Search values');
    const choose = async (name: string, option: string) => {
      await userEvent.click(canvas.getByRole('combobox', { name }));
      await userEvent.click(await within(document.body).findByRole('option', { name: option }));
    };

    await choose('Root', 'Manga');
    await expect(values).toHaveTextContent('"rootId":"manga-root"');
    await choose('Root', 'All roots');
    await choose('Status', 'Missing');
    await expect(values).toHaveTextContent('"status":"missing"');
    await choose('Status', 'Active');
    await choose('Gallery binding source', 'Auto-matched only');
    await expect(values).toHaveTextContent('"ehBindSource":"auto"');
    await choose('Gallery binding source', 'All gallery bindings');
    await choose('Sort entries', 'Title');
    await expect(values).toHaveTextContent('"sort":"title"');
    await choose('Sort entries', 'Date added');
    await choose('Sort order', 'Ascending');
    await expect(values).toHaveTextContent('"order":"asc"');
    await choose('Sort order', 'Default order');
    await choose('Tag filter mode', 'Exclude');
    await expect(canvas.getByRole('combobox', { name: 'Tag filter mode' })).toHaveTextContent(
      'Exclude',
    );
    await expect(values).toHaveTextContent(
      '"rootId":"","status":"active","sort":"added","order":"","offset":0,"ehBindSource":"","unbound":false',
    );

    await userEvent.click(canvas.getByRole('button', { name: 'Restore saved search' }));
    await expect(canvas.getByRole('textbox', { name: 'Search titles and filenames' })).toHaveValue(
      'chapter 2',
    );
    await expect(canvas.getByRole('combobox', { name: 'Root' })).toHaveTextContent('Archive');
    await expect(canvas.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Missing');
    await expect(
      canvas.getByRole('combobox', { name: 'Gallery binding source' }),
    ).toHaveTextContent('Auto-matched only');
    await expect(canvas.getByRole('combobox', { name: 'Sort entries' })).toHaveTextContent(
      'Last opened',
    );
    await expect(canvas.getByRole('combobox', { name: 'Sort order' })).toHaveTextContent(
      'Descending',
    );
    await expect(canvas.getByRole('button', { name: '＋ artist:alice ×' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: '− language:japanese ×' })).toBeVisible();
    await expect(values).toHaveTextContent('"offset":60');
  },
};
