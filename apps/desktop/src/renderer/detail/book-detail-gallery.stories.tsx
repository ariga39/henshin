import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider } from 'jotai';
import type { Meta, StoryObj } from '@storybook/react';
import type { ReactNode } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { BookDetailGallery } from './book-detail-gallery.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import { lookupSessionAtom } from './book-detail-state.js';
import type { LibraryEntry } from '../api/queries.js';
import { defaultLibrarySearch } from '../library/library-search.js';

const book: LibraryEntry = {
  id: 'book-1',
  rootId: 'root-1',
  relativePath: 'Manga/Sample.zip',
  status: 'active',
  title: 'The Sample Book',
  pageCount: 128,
  openCount: 4,
};
const version = {
  ...book,
  versionId: 'version-1',
  coverSha1: 'sample-sha1',
  ehTags: ['artist:sample'],
  ehGid: '123456',
  ehToken: 'sample-token',
  ehDomain: 'e-hentai.org',
  ehBindSource: 'auto' as const,
  ehDisplayTitle: 'Sample Gallery',
};
const origin = 'http://storybook.invalid';
const store = createStore();
activateBookSelection(store, origin, book.id);
activateBookVersion(store, origin, book.id, version.versionId);
store.set(lookupSessionAtom, {
  scope: { origin, entryId: book.id, versionId: version.versionId },
  pending: false,
  candidates: [
    {
      gid: version.ehGid,
      token: version.ehToken,
      domain: version.ehDomain,
      url: 'https://e-hentai.org/g/123456/sample-token/',
      title: 'Sample Gallery',
    },
    {
      gid: '789012',
      token: 'alternate-token',
      domain: 'e-hentai.org',
      url: 'https://e-hentai.org/g/789012/alternate-token/',
      title: 'Another possible match',
    },
  ],
  message: 'Auto-matched the first candidate. Confirm it or choose another gallery.',
});

const meta = {
  title: 'Library/Book detail/Gallery',
  component: BookDetailGallery,
  parameters: { layout: 'padded' },
  args: {
    origin,
    connected: false,
    book,
    version,
    versions: [version],
    getSearch: () => defaultLibrarySearch,
    setOffset: () => undefined,
  },
  decorators: [
    (Story: () => ReactNode) => (
      <QueryClientProvider client={new QueryClient()}>
        <Provider store={store}>
          <Story />
        </Provider>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof BookDetailGallery>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AutoMatchedWithAlternatives: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const site = canvas.getByRole('combobox', { name: 'Site for this search' });
    await userEvent.click(site);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'exhentai.org' }),
    );
    await expect(site).toHaveTextContent('exhentai.org');
    await userEvent.click(site);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: /Use server preference/ }),
    );
    await expect(site).toHaveTextContent(/Use server preference/);
  },
};
export const Unbound: Story = {
  args: {
    version: { ...version, ehGid: undefined, ehToken: undefined, ehBindSource: null },
    versions: [{ ...version, ehGid: undefined, ehToken: undefined, ehBindSource: null }],
  },
};
