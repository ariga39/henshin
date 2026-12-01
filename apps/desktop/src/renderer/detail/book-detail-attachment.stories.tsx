import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider } from 'jotai';
import type { Meta, StoryObj } from '@storybook/react';
import type { ReactNode } from 'react';
import { BookDetailAttachment } from './book-detail-attachment.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import { bookDetailPersonalDraftAtom } from './book-detail-state.js';
import type { LibraryEntry } from '../api/queries.js';

const book: LibraryEntry = {
  id: 'book-1',
  rootId: 'root-1',
  relativePath: 'Manga/Sample.zip',
  status: 'active',
  title: 'The Sample Book',
  pageCount: 128,
  openCount: 4,
};
const version = { ...book, versionId: book.id };
const store = createStore();
activateBookSelection(store, 'http://storybook.invalid', book.id);
activateBookVersion(store, 'http://storybook.invalid', book.id, version.versionId);
store.set(bookDetailPersonalDraftAtom, {
  origin: 'http://storybook.invalid',
  entryId: book.id,
  values: {
    customTitle: '',
    note: '',
    localTags: [],
    hiddenTags: [],
  },
  dirtyFields: [],
});

const meta = {
  title: 'Library/Book detail/Attachment',
  component: BookDetailAttachment,
  args: { origin: 'http://storybook.invalid', connected: false, book, version, allowed: true },
  decorators: [
    (Story: () => ReactNode) => (
      <QueryClientProvider client={new QueryClient()}>
        <Provider store={store}>
          <Story />
        </Provider>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof BookDetailAttachment>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FindAnExistingBook: Story = {};
