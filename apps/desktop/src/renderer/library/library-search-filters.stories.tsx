import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { useEffect, useState } from 'react';
import { LibrarySearchFilters } from './library-search-filters.js';
import { defaultLibrarySearch } from './library-search.js';
import type { LibrarySearch } from './library-search.js';

const requests: Array<string> = [];
Object.defineProperty(window, 'henshin', {
  configurable: true,
  value: {
    request: async (path: string) => {
      requests.push(path);
      window.dispatchEvent(new Event('tag-request'));
      if (path === '/api/roots') { return { roots: [] }; }
      if (path.startsWith('/api/tags?')) {
        const query = new URLSearchParams(path.split('?')[1]).get('q')?.toLowerCase() ?? '';
        if (query === 'error') { throw new Error('Suggestion request failed'); }
        const tags = ['artist:alice', 'artist:alicia', 'language:japanese', 'language:中文'];
        return { tags: tags.filter((tag) => tag.includes(query)).slice(0, 50) };
      }
      if (path === '/api/tags') { return { tags: ['full-dictionary-request'] }; }
      throw new Error(`Unexpected story request: ${path}`);
    },
  },
});

function SearchFiltersStory() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const [requestLog, setRequestLog] = useState<Array<string>>([...requests]);
  const [search, setSearch] = useState<LibrarySearch>(defaultLibrarySearch);
  useEffect(() => {
    const update = () => setRequestLog([...requests]);
    window.addEventListener('tag-request', update);
    return () => window.removeEventListener('tag-request', update);
  }, []);
  return <QueryClientProvider client={queryClient}>
      <LibrarySearchFilters serverOrigin="http://storybook.invalid" connected search={search} onChange={(next) => setSearch((current) => ({ ...current, ...next }))} />
      <pre aria-label="Request log">{requestLog.length ? requestLog.join('\n') : 'No requests'}</pre>
  </QueryClientProvider>;
}

const meta = {
  title: 'Library/Tag filter',
  component: SearchFiltersStory,
} satisfies Meta<typeof SearchFiltersStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyInputDoesNotFetchTags: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('textbox', { name: 'Search titles and filenames' })).toBeVisible();
  },
};

export const SuggestionPopoverUsesThemeTokens: Story = {
  play: async ({ canvasElement }) => {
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

    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(input).toHaveValue('');
    await expect(within(document.body).queryByRole('listbox', { name: 'Tag suggestions' })).not.toBeInTheDocument();
  },
};
