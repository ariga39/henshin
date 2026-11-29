import type { Meta, StoryObj } from '@storybook/react';
import { ScanProgressFeature } from './scan-progress.js';
import { rootsScansStoryOrigin, withRootsScansFixture } from './roots-scans-story-fixture.js';

const meta = {
  title: 'Roots & Scans/Scan progress',
  component: ScanProgressFeature,
  decorators: [withRootsScansFixture],
  args: { serverOrigin: rootsScansStoryOrigin },
} satisfies Meta<typeof ScanProgressFeature>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ActiveScan: Story = {};
export const FailedScan: Story = { name: 'Failed scan' };
export const LoadingScans: Story = { name: 'Loading scans' };
export const ScanRequestFailed: Story = { name: 'Scan request failed' };
