import type { Meta, StoryObj } from '@storybook/react';
import { Input } from './input.js';
import { Label } from './label.js';

const meta = {
  title: 'UI/Input',
  component: Input,
  args: { placeholder: 'Enter a title', defaultValue: '', disabled: false, 'aria-invalid': false },
  argTypes: {
    placeholder: { control: 'text' },
    defaultValue: { control: 'text' },
    disabled: { control: 'boolean' },
    'aria-invalid': { control: 'boolean' },
  },
} satisfies Meta<typeof Input>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <div className="grid max-w-sm gap-2">
      <Label htmlFor="input-playground">Title</Label>
      <Input key={String(args.defaultValue ?? '')} id="input-playground" {...args} />
    </div>
  ),
};

export const Editable: Story = {
  render: () => (
    <div className="grid max-w-sm gap-2">
      <Label htmlFor="input-editable">Collection name</Label>
      <Input id="input-editable" defaultValue="Manga library" />
    </div>
  ),
};

export const Invalid: Story = {
  args: { 'aria-invalid': true },
  render: (args) => (
    <div className="grid max-w-sm gap-2">
      <Label htmlFor="input-invalid">Server address</Label>
      <Input id="input-invalid" {...args} />
      <p className="text-sm text-destructive">Enter a valid address.</p>
    </div>
  ),
};

export const Disabled: Story = {
  args: { defaultValue: 'Managed by your server', disabled: true },
  render: (args) => (
    <div className="grid max-w-sm gap-2">
      <Label htmlFor="input-disabled">Library path</Label>
      <Input id="input-disabled" {...args} />
    </div>
  ),
};
