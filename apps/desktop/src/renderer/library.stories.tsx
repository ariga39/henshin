import type { Meta, StoryObj } from '@storybook/react';
import { LibraryBookCard, LibraryEmptyState } from './library.js';
import type { LibraryListEntry } from './queryOptions.js';

const baseEntry: LibraryListEntry = {
  id: 'book-1', rootId: 'comics', relativePath: 'Manga/Blue Period Vol 01 (Digital).zip', status: 'active',
  title: 'Blue Period Vol 01 (Digital)', effectiveTitle: 'Blue Period Vol 01 (Digital)',
  pageCount: 128, coverKey: 'covers/book-1', coverSha1: 'a1b2c3', openCount: 2,
  tags: ['artist:sample', 'language:english'], ehTags: ['artist:sample'], localTags: [], hiddenTags: [],
};
const meta = {
  title: 'Library/Cards',
  component: LibraryBookCard,
  parameters: {
    docs: { description: { component: 'One list row from GET /api/entries, with its ZIP filename in relativePath.' } },
  },
  args: {
    entry: baseEntry,
    selected: false,
    disabled: false,
    onToggle: () => undefined,
    onSelect: () => undefined,
  },
} satisfies Meta<typeof LibraryBookCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Missing: Story = { args: { entry: { ...baseEntry, status: 'missing', coverKey: undefined } } };
export const Damaged: Story = { args: { entry: { ...baseEntry, pageCount: 0, coverKey: undefined, indexError: 'Archive could not be read.' } } };
export const AutomaticMatch: Story = { args: { entry: { ...baseEntry, ehBindSource: 'auto', ehGid: '123', ehToken: 'abc' } } };
export const EmptyLibrary = {
  render: () => <LibraryEmptyState connected offset={0} />,
} satisfies Story;
