import type { Meta, StoryObj } from '@storybook/react';
import { RootsScansPage } from './roots-scans.js';
import { withRootsScansFixture, rootsScansStoryOrigin } from './roots-scans-story-fixture.js';

const meta = {
  title: 'Roots & Scans/Page',
  component: RootsScansPage,
  parameters: { layout: 'fullscreen' },
  decorators: [withRootsScansFixture],
} satisfies Meta<typeof RootsScansPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RootsAndScans: Story = {
  args: { serverOrigin: rootsScansStoryOrigin },
};
