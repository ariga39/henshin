import type { Meta, StoryObj } from '@storybook/react';
import { LibraryBookCard, LibraryEmptyState } from './library.js';
import type { LibraryListEntry } from '../api/queries.js';

const baseEntry: LibraryListEntry = {
  id: 'book-1',
  rootId: 'comics',
  relativePath: 'Manga/Blue Period Vol 01 (Digital).zip',
  status: 'active',
  title: 'Blue Period Vol 01 (Digital)',
  effectiveTitle: 'Blue Period Vol 01 (Digital)',
  pageCount: 128,
  coverKey: 'book-1-1700000000-12345.jpg',
  coverSha1: 'a1b2c3',
  openCount: 2,
  tags: ['artist:sample', 'language:english'],
  ehTags: ['artist:sample'],
  localTags: [],
  hiddenTags: [],
};
const previewCover =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 320 440%22%3E%3Crect width=%22320%22 height=%22440%22 fill=%22%23e8ded0%22/%3E%3Crect x=%2228%22 y=%2228%22 width=%22264%22 height=%22384%22 rx=%2212%22 fill=%22%23b5c4bd%22/%3E%3Ccircle cx=%22160%22 cy=%22170%22 r=%2276%22 fill=%22%23e1a76b%22/%3E%3Cpath d=%22M72 300h176v12H72zM72 328h132v8H72z%22 fill=%22%2323211f%22/%3E%3C/svg%3E';
const meta = {
  title: 'Library/Cards',
  component: LibraryBookCard,
  parameters: {
    docs: {
      description: {
        component: 'One list row from GET /api/entries, with its ZIP filename in relativePath.',
      },
    },
  },
  args: {
    entry: baseEntry,
    coverSrc: previewCover,
    selected: false,
    active: false,
    disabled: false,
    onToggle: () => undefined,
    onSelect: () => undefined,
    onTagClick: () => undefined,
    onOpen: () => undefined,
  },
} satisfies Meta<typeof LibraryBookCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Opening: Story = { args: { opening: true } };
export const ActiveDetail: Story = { args: { active: true } };
export const ActiveDetailAndBatchSelected: Story = { args: { active: true, selected: true } };
export const RepresentativeMultiVersionBookRow: Story = {
  args: {
    entry: {
      ...baseEntry,
      id: 'blue-period-v01',
      relativePath: 'Manga/Blue Period Vol 01 (Digital).zip',
    },
  },
  parameters: {
    docs: {
      description: {
        story: 'This list row has no version fields; its files appear in the book detail.',
      },
    },
  },
};
export const Missing: Story = {
  args: { entry: { ...baseEntry, status: 'missing', coverKey: undefined }, coverSrc: undefined },
};
export const Damaged: Story = {
  args: {
    entry: {
      ...baseEntry,
      pageCount: 0,
      coverKey: undefined,
      indexError: 'Archive could not be read.',
    },
    coverSrc: undefined,
  },
};
export const AutomaticMatch: Story = {
  args: { entry: { ...baseEntry, ehBindSource: 'auto', ehGid: '123', ehToken: 'abc' } },
};
export const EmptyLibrary = {
  render: () => <LibraryEmptyState connected offset={0} />,
} satisfies Story;
