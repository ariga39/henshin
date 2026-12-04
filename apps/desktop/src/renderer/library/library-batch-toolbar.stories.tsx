import type { Meta, StoryObj } from '@storybook/react';
import { useRef } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import type { EhJob } from '../api/eh-jobs.js';
import type { StoryRequestHandler } from '../api/story-bridge.js';
import { AppStoryProvider } from '../story-harness.js';
import { batchSelectedIdsAtom } from './library-batch-state.js';
import { LibraryBatchToolbar } from './library-batch-toolbar.js';
import { defaultLibrarySearch } from './library-search.js';

const entryRows = ['batch-book-a', 'batch-book-b'].map((id, index) => ({
  id,
  rootId: 'comics',
  relativePath: `${id}.zip`,
  status: 'active',
  title: `Batch book ${index + 1}`,
  pageCount: 40,
  openCount: 0,
}));

function runningJob(id: string, entryIds: Array<string>): EhJob {
  const currentEntry = entryRows.find((entry) => entry.id === entryIds[0]);
  return {
    id,
    kind: 'lookup',
    status: 'running',
    total: entryIds.length,
    processed: 0,
    currentEntryId: currentEntry?.id,
    currentTitle: currentEntry?.title,
    results: [],
    cancelRequested: false,
    startedAt: 1,
  };
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((entryId) => typeof entryId === 'string');
}

const completedJob: EhJob = {
  id: 'completed-job',
  kind: 'lookup',
  status: 'completed',
  total: 2,
  processed: 2,
  results: [
    { entryId: 'batch-book-a', title: 'Batch book 1', kind: 'matched' },
    {
      entryId: 'batch-book-b',
      title: 'Batch book 2',
      kind: 'failed',
      message: 'No gallery match.',
    },
  ],
  cancelRequested: false,
  startedAt: 1,
  finishedAt: 2,
};

function BatchStory({
  job = null,
  selected = [] as Array<string>,
  conflict = false,
}: {
  job?: EhJob | null;
  selected?: Array<string>;
  conflict?: boolean;
}) {
  const conflictJob = runningJob('competing-job', ['batch-book-b']);
  const currentJobRef = useRef(job);
  const serverOrigin = conflict
    ? 'http://storybook-batch-conflict.invalid'
    : `http://storybook-batch-${job?.id ?? 'idle'}.invalid`;
  const request: StoryRequestHandler = async (path, method, body) => {
    if (path.startsWith('/api/entries?')) {
      return { entries: entryRows, total: entryRows.length };
    }
    if (path === '/api/eh/jobs' && method === 'GET') {
      return { job: currentJobRef.current };
    }
    if (path === '/api/eh/jobs' && method === 'POST') {
      if (conflict) {
        currentJobRef.current = conflictJob;
        throw new Error('an E-Hentai job is already running');
      }
      if (
        !body ||
        typeof body !== 'object' ||
        !('entryIds' in body) ||
        !isStringArray(body.entryIds)
      ) {
        throw new Error('Expected selected entry IDs in the start request.');
      }
      const next = runningJob('started-by-story', body.entryIds);
      currentJobRef.current = next;
      return { job: next };
    }
    if (path.endsWith('/cancel') && method === 'POST') {
      if (!currentJobRef.current || !path.endsWith(`/${currentJobRef.current.id}/cancel`)) {
        throw new Error('Cannot cancel a job that is not current.');
      }
      const cancelled: EhJob = {
        ...currentJobRef.current,
        status: 'cancelled',
        cancelRequested: true,
      };
      currentJobRef.current = cancelled;
      return { job: cancelled };
    }
    throw new Error(`Unexpected request: ${method} ${path}`);
  };
  return (
    <AppStoryProvider
      request={request}
      initialStore={(store) => store.set(batchSelectedIdsAtom, selected)}
      staleTime={conflict ? 0 : undefined}
    >
      <LibraryBatchToolbar
        serverOrigin={serverOrigin}
        connected
        tokenConfigured
        search={defaultLibrarySearch}
      />
    </AppStoryProvider>
  );
}

const meta = { title: 'Library/Batch Toolbar', component: BatchStory } satisfies Meta<
  typeof BatchStory
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const IdleNoSelection: Story = {
  render: () => <BatchStory />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('0 selected on this page')).toBeVisible();
    await expect(
      within(canvasElement).getByRole('button', { name: 'Look up selected' }),
    ).toBeDisabled();
  },
};
export const ItemsSelected: Story = {
  render: () => <BatchStory selected={['batch-book-a']} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('1 selected on this page')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Look up selected' })).toBeEnabled();
  },
};
export const JobRunning: Story = {
  render: () => (
    <BatchStory job={runningJob('running-job', ['batch-book-a'])} selected={['batch-book-a']} />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Cancel batch' }),
    ).toBeEnabled();
  },
};
export const StartConflict409: Story = {
  render: () => <BatchStory conflict selected={['batch-book-a']} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Look up selected' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'another batch was already running',
    );
    await expect(await canvas.findByRole('button', { name: 'Dismiss' })).toBeVisible();
    await expect(await canvas.findByText('Processing 1 of 1: Batch book 2')).toBeVisible();
  },
};
export const CompletedSummary: Story = {
  render: () => <BatchStory job={completedJob} selected={['batch-book-a', 'batch-book-b']} />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Batch book 2 — No gallery match.'),
    ).toBeVisible();
  },
};
