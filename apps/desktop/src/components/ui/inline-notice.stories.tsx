import type { Meta, StoryObj } from '@storybook/react';
import { InlineNotice } from './inline-notice.js';

const meta = {
  title: 'UI/InlineNotice',
  component: InlineNotice,
  args: { children: 'The collection could not be refreshed.', role: 'alert' },
  argTypes: { children: { control: 'text' } },
} satisfies Meta<typeof InlineNotice>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ShortError: Story = {};

export const LongMultilineError: Story = {
  args: {
    children:
      'The server could not save these settings. Check your connection and try again. Your existing settings are still available, and no collection files were changed.',
  },
  render: ({ children, role }) => (
    <div className="max-w-md">
      <InlineNotice role={role}>{children}</InlineNotice>
    </div>
  ),
};
