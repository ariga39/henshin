import type { Meta, StoryObj } from '@storybook/react';
import { BatchSummary } from './batch-summary.js';
import type { EhBatchProgress } from './library-batch-state.js';

const meta = {
  title: 'Library/Batch summary',
  component: BatchSummary,
  args: {
    onDismiss: () => undefined,
    progress: {
      running: false,
      total: 4,
      processed: 4,
      results: [],
      cancelled: false,
      blocked: false,
    },
  },
} satisfies Meta<typeof BatchSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

function state(progress: EhBatchProgress): Story {
  return { args: { progress } };
}

export const Preparing = state({
  running: true,
  preparing: true,
  total: 4,
  processed: 0,
  results: [],
});

export const CancellingBeforeFirstLookup = state({
  running: true,
  preparing: true,
  cancelRequested: true,
  total: 4,
  processed: 0,
  results: [],
});

export const Processing = state({
  running: true,
  total: 4,
  processed: 1,
  currentTitle: 'A Long Story: volume 2',
  results: [
    {
      id: 'book-1',
      title: 'A Long Story: volume 1',
      kind: 'matched',
      message: 'Found a matching gallery.',
    },
  ],
});

export const StartupFailed = state({
  running: false,
  total: 4,
  processed: 0,
  error: 'Could not read lookup settings from the server.',
  results: [],
});

export const Cancelled = state({
  running: false,
  total: 4,
  processed: 2,
  cancelled: true,
  results: [
    {
      id: 'book-1',
      title: 'A Long Story: volume 1',
      kind: 'matched',
      message: 'Found a matching gallery.',
    },
    { id: 'book-2', title: 'A Long Story: volume 2', kind: 'no-match', message: 'No match found.' },
  ],
});

export const WaitingAfterFailure = state({
  running: true,
  total: 4,
  processed: 2,
  results: [
    {
      id: 'book-1',
      title: 'A Long Story: volume 1',
      kind: 'matched',
      message: 'Found a matching gallery.',
    },
    {
      id: 'book-2',
      title: 'A Long Story: volume 2',
      kind: 'failed',
      message: 'Lookup failed; waiting before the next book.',
    },
  ],
});

export const CancelRequested = state({
  running: true,
  total: 4,
  processed: 2,
  cancelRequested: true,
  results: [
    {
      id: 'book-1',
      title: 'A Long Story: volume 1',
      kind: 'matched',
      message: 'Found a matching gallery.',
    },
  ],
});

export const Blocked = state({
  running: false,
  total: 4,
  processed: 2,
  blocked: true,
  results: [
    {
      id: 'book-1',
      title: 'A Long Story: volume 1',
      kind: 'matched',
      message: 'Found a matching gallery.',
    },
    {
      id: 'book-2',
      title: 'A Long Story: volume 2',
      kind: 'failed',
      message: 'Stopped after an upstream access block.',
    },
  ],
});

export const Completed = state({
  running: false,
  total: 4,
  processed: 4,
  results: [
    {
      id: 'book-1',
      title: 'A Long Story: volume 1',
      kind: 'matched',
      message: 'Found a matching gallery.',
    },
    { id: 'book-2', title: 'A Long Story: volume 2', kind: 'no-match', message: 'No match found.' },
    {
      id: 'book-3',
      title: 'A Long Story: volume 3',
      kind: 'refreshed',
      message: 'Gallery refreshed.',
    },
    {
      id: 'book-4',
      title: 'A Long Story: volume 4',
      kind: 'failed',
      message: 'Lookup failed; no binding changed.',
    },
  ],
});
