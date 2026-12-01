import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider } from 'jotai';
import type { Meta, StoryObj } from '@storybook/react';
import type { ReactNode } from 'react';
import { BookDetailPersonal } from './book-detail-personal.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import { bookDetailDirtyAtom, bookDetailPersonalDraftAtom } from './book-detail-state.js';
import type { LibraryEntry } from '../api/queries.js';

const book: LibraryEntry = {
  id: 'book-1',
  rootId: 'root-1',
  relativePath: 'Manga/Sample.zip',
  status: 'active',
  title: 'The Sample Book',
  pageCount: 128,
  openCount: 4,
  ehTags: ['artist:sample', 'language:english'],
};
const store = createStore();
activateBookSelection(store, 'http://storybook.invalid', book.id);
activateBookVersion(store, 'http://storybook.invalid', book.id, book.id);
store.set(bookDetailPersonalDraftAtom, {
  origin: 'http://storybook.invalid',
  entryId: book.id,
  values: {
    customTitle: 'My reading title',
    note: 'Resume after the next volume.',
    localTags: ['reading:later'],
    hiddenTags: ['artist:sample'],
  },
  dirtyFields: ['customTitle', 'note', 'localTags', 'hiddenTags'],
});
store.set(bookDetailDirtyAtom, {
  origin: 'http://storybook.invalid',
  entryId: book.id,
  dirty: true,
});

const meta = {
  title: 'Library/Book detail/Personal details',
  component: BookDetailPersonal,
  args: { origin: 'http://storybook.invalid', book, version: book, onFilterTag: () => undefined },
  decorators: [
    (Story: () => ReactNode) => (
      <QueryClientProvider client={new QueryClient()}>
        <Provider store={store}>
          <Story />
        </Provider>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof BookDetailPersonal>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DirtyDraft: Story = {};
