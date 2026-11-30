import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider, createStore } from 'jotai';
import type { Meta, StoryObj } from '@storybook/react';
import { useEffect, useState } from 'react';
import { LibrarySearchFilters } from './library-search-filters.js';

const storyStore = createStore();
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
  useEffect(() => {
    const update = () => setRequestLog([...requests]);
    window.addEventListener('tag-request', update);
    return () => window.removeEventListener('tag-request', update);
  }, []);
  return <QueryClientProvider client={queryClient}>
    <Provider store={storyStore}>
      <LibrarySearchFilters serverOrigin="http://storybook.invalid" connected />
      <pre aria-label="Request log">{requestLog.length ? requestLog.join('\n') : 'No requests'}</pre>
    </Provider>
  </QueryClientProvider>;
}

const meta = {
  title: 'Library/Tag filter',
  component: SearchFiltersStory,
} satisfies Meta<typeof SearchFiltersStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyInputDoesNotFetchTags: Story = {};
