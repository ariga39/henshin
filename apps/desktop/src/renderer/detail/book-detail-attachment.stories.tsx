import type { Meta, StoryObj } from '@storybook/react';
import { BookDetailAttachment } from './book-detail-attachment.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import type { LibraryEntry } from '../api/queries.js';
import { AppStoryProvider } from '../story-harness.js';
import type { StoryStore } from '../story-harness.js';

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
const initializeStore = (store: StoryStore) => {
  activateBookSelection(store, 'http://storybook.invalid', book.id);
  activateBookVersion(store, 'http://storybook.invalid', book.id, version.versionId);
};

const meta = {
  title: 'Library/Book detail/Attachment',
  component: BookDetailAttachment,
  args: { origin: 'http://storybook.invalid', connected: false, book, version, allowed: true },
  decorators: [
    (Story) => (
      <AppStoryProvider initialStore={initializeStore}>
        <Story />
      </AppStoryProvider>
    ),
  ],
} satisfies Meta<typeof BookDetailAttachment>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FindAnExistingBook: Story = {};
