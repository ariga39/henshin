import type { Meta, StoryObj } from '@storybook/react';
import { RootManagementFeature } from './root-management.js';
import { rootsScansStoryOrigin, withRootsScansFixture } from './roots-scans-story-fixture.js';

const meta = {
  title: 'Roots & Scans/Root management',
  component: RootManagementFeature,
  decorators: [withRootsScansFixture],
  args: { serverOrigin: rootsScansStoryOrigin },
} satisfies Meta<typeof RootManagementFeature>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyRootList: Story = { name: 'Empty' };
export const EditingOfflineRoot: Story = { name: 'Editing offline root' };
export const LoadingRoots: Story = { name: 'Loading roots' };
export const RootRequestFailed: Story = { name: 'Root request failed' };
