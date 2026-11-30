import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider } from 'jotai';
import type { Meta, StoryObj } from '@storybook/react';
import type { ReactNode } from 'react';
import { BookDetailFiles } from './book-detail-files.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import { desktopConfigAtom } from '../shell/local-config-state.js';
import type { LibraryEntry } from '../api/queries.js';

const book: LibraryEntry = {
  id: 'book-1',
  rootId: 'root-1',
  relativePath: 'Manga/Sample.zip',
  status: 'active',
  title: 'The Sample Book',
  pageCount: 128,
  openCount: 4,
  lastOpenedAt: 1_785_000_000,
};
const first = { ...book, versionId: book.id };
const second = {
  ...book,
  id: 'version-older',
  versionId: 'version-older',
  title: 'The Sample Book (older scan)',
  status: 'missing',
  relativePath: 'Manga/Older.zip',
  indexError: 'Archive failed to open.',
};
const queryClient = new QueryClient();
const store = createStore();
store.set(desktopConfigAtom, {
  connection: { url: '', tokenConfigured: false },
  mappings: {},
  readers: [{ id: 'reader-1', name: 'Sample reader', mode: 'system', args: [], isDefault: true }],
});
activateBookSelection(store, 'http://storybook.invalid', book.id);
activateBookVersion(store, 'http://storybook.invalid', book.id, first.versionId);

const meta = {
  title: 'Library/Book detail/Files and reader',
  component: BookDetailFiles,
  args: { origin: 'http://storybook.invalid', connected: false, book, version: first, versions: [first, second] },
  decorators: [(Story: () => ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}><Story /></Provider>
    </QueryClientProvider>
  )],
} satisfies Meta<typeof BookDetailFiles>;
export default meta;
type Story = StoryObj<typeof meta>;

export const VersionHistoryAndReader: Story = {};
