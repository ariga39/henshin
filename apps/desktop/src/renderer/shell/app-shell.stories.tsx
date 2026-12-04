import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';
import { expect, within } from 'storybook/test';
import { AppShell, appViews } from './app-shell.js';
import type { AppView } from './app-shell.js';
import { ShellFeedback } from './shell-feedback.js';
import { errorAtom, noticeAtom } from './shell-state.js';
import { AppStoryProvider } from '../story-harness.js';

function ShellStory({
  active = appViews[0],
  notice = '',
  error = '',
}: {
  active?: AppView;
  notice?: string;
  error?: string;
}) {
  const [current, setCurrent] = useState(active);
  return (
    <AppStoryProvider
      initialStore={(store) => {
        store.set(noticeAtom, notice);
        store.set(errorAtom, error);
      }}
    >
      <AppShell activeTab={current.label} onSelectTab={setCurrent}>
        <div className="py-5 text-muted-foreground">
          {current.label} content appears below the shared production shell.
        </div>
        <ShellFeedback />
      </AppShell>
    </AppStoryProvider>
  );
}

const meta = { title: 'Shell/AppShell', component: ShellStory } satisfies Meta<typeof ShellStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LibraryActive: Story = {
  args: { active: appViews[0] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Library' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(canvas.getByRole('button', { name: 'Roots & Scans' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Settings' })).toBeVisible();
  },
};
export const RootsAndScansActive: Story = { args: { active: appViews[1] } };
export const SettingsActive: Story = { args: { active: appViews[2] } };
export const GlobalSuccess: Story = { args: { notice: 'Settings saved.' } };
export const GlobalError: Story = { args: { error: 'The server could not be reached.' } };
export const NarrowNavigation: Story = {
  args: { active: appViews[0] },
  render: (args) => (
    <div className="w-[360px] max-w-full">
      <ShellStory {...args} />
    </div>
  ),
  parameters: {
    viewport: {
      options: {
        narrowNavigation: {
          name: 'Narrow navigation (420 × 900)',
          styles: { width: '420px', height: '900px' },
          type: 'mobile',
        },
      },
    },
  },
  globals: { viewport: { value: 'narrowNavigation' } },
};
