import type { Meta, StoryObj } from '@storybook/react';
import { Badge } from './badge.js';

const meta = {
  title: 'UI/Badge',
  component: Badge,
  args: { children: 'Auto-matched' },
} satisfies Meta<typeof Badge>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Grouped: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge>Auto-matched</Badge>
      <Badge>Index failed</Badge>
      <Badge>Missing</Badge>
      <Badge>Unsaved changes</Badge>
    </div>
  ),
};

export const LongText: Story = {
  args: {
    children: 'Auto-matched from a very long gallery title that should remain readable in context',
  },
  render: ({ children }) => (
    <div className="max-w-xs">
      <Badge>{children}</Badge>
    </div>
  ),
};
