import type { Meta, StoryObj } from '@storybook/react';
import { SettingsBackup } from './settings-backup.js';

const meta = {
  title: 'Settings/Backup',
  component: SettingsBackup,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof SettingsBackup>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DatabaseBackupAndRestore: Story = {};
