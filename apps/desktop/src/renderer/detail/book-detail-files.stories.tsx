import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider, useAtomValue } from 'jotai';
import type { Meta, StoryObj } from '@storybook/react';
import type { ReactNode } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { BookDetailFiles } from './book-detail-files.js';
import { activateBookSelection, activateBookVersion } from './book-detail-actions.js';
import { selectedVersionIdAtom } from './book-detail-state.js';
import type { LibraryEntry } from '../api/queries.js';
import type { ReaderProfile } from '../../shared/ipc.js';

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
const readers: Array<ReaderProfile> = [
  { id: 'reader-1', name: 'Sample reader', mode: 'system', args: [], isDefault: true },
];
activateBookSelection(store, 'http://storybook.invalid', book.id);
activateBookVersion(store, 'http://storybook.invalid', book.id, first.versionId);

function InteractiveFilesStory() {
  const selectedVersionId = useAtomValue(selectedVersionIdAtom);
  const selectedVersion =
    [first, second].find((item) => item.versionId === selectedVersionId) ?? first;
  return (
    <>
      <BookDetailFiles
        origin="http://storybook.invalid"
        connected={false}
        book={book}
        version={selectedVersion}
        versions={[first, second]}
        readers={readers}
      />
      <output aria-label="Selected version ID">{selectedVersionId}</output>
    </>
  );
}

const meta = {
  title: 'Library/Book detail/Files and reader',
  component: InteractiveFilesStory,
  decorators: [
    (Story: () => ReactNode) => (
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <Story />
        </Provider>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof BookDetailFiles>;
export default meta;
type Story = StoryObj<typeof meta>;

export const VersionHistoryAndReader: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const version = canvas.getByRole('combobox', { name: 'File version' });
    await userEvent.click(version);
    await userEvent.click(await within(document.body).findByRole('option', { name: /older scan/ }));
    await expect(canvas.getByLabelText('Selected version ID')).toHaveTextContent('version-older');
    await expect(version).toHaveTextContent(/older scan/);

    const reader = canvas.getByRole('combobox', { name: 'Reader' });
    await userEvent.click(reader);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'Sample reader' }),
    );
    await expect(reader).toHaveTextContent('Sample reader');
    await userEvent.click(reader);
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'Default reader' }),
    );
    await expect(reader).toHaveTextContent('Default reader');
  },
};
