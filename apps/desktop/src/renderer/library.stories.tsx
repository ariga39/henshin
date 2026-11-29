import type { Meta, StoryObj } from '@storybook/react';
import { LibraryBookCard, LibraryEmptyState } from './library.js';
import type { LibraryEntry } from './queryOptions.js';

const baseEntry: LibraryEntry = {
  id: 'book-1', rootId: 'comics', relativePath: 'Manga/Title.cbz', status: 'active',
  title: 'A comic title', pageCount: 128, openCount: 2,
  tags: ['artist:sample', 'language:english'],
};
const meta = {
  title: 'Library/Cards',
  component: LibraryBookCard,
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
export const MultipleVersions: Story = {
  args: { entry: { ...baseEntry, versions: [baseEntry, { ...baseEntry, id: 'book-1-version-2', versionId: 'version-2', relativePath: 'Manga/Title (scanlation).cbz' }] } },
};

export const EmptyLibrary = {
  render: () => <LibraryEmptyState connected offset={0} />,
} satisfies Story;
