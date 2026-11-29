import type { Meta, StoryObj } from '@storybook/react';
import { RootsScansView } from './roots-scans.js';
import type { Root, Scan } from './roots-scans.js';

const roots: Array<Root> = [
  {
    id: 'comics',
    label: 'Comics',
    serverPath: '/media/comics',
    exclusions: ['.incoming', 'extras'],
  },
];
const scans: Array<Scan> = [
  {
    id: 'scan-1',
    rootId: 'comics',
    status: 'running',
    found: 148,
    indexed: 93,
    errors: 0,
  },
];
const meta = {
  title: 'Roots & Scans/Page',
  component: RootsScansView,
  args: {
    roots,
    scans,
    newRoot: { label: '', serverPath: '', exclusions: '' },
    setNewRoot: () => undefined,
    rootEdit: null,
    setRootEdit: () => undefined,
    onAddRoot: () => undefined,
    onEditRoot: () => undefined,
    onSaveEdit: () => undefined,
    onCancelEdit: () => undefined,
    onStartScan: () => undefined,
    onRemoveRoot: () => undefined,
  },
} satisfies Meta<typeof RootsScansView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: { roots: [], scans: [] } };
export const EditingOfflineRoot: Story = {
  args: {
    scans: [],
    rootEdit: { id: 'comics', label: 'Comics at home', exclusions: '.incoming, extras' },
  },
};
export const ActiveScanProgress: Story = { args: { scans } };
export const FailedScan: Story = {
  args: {
    scans: [{
      id: 'scan-failed',
      rootId: 'comics',
      status: 'failed',
      found: 22,
      indexed: 18,
      errors: ['/media/comics/locked.zip: permission denied', 'A file could not be read.'],
    }],
  },
};
