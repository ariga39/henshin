import type { Meta, StoryObj } from '@storybook/react';
import { Label } from './label.js';
import { Textarea } from './textarea.js';

const meta = {
  title: 'UI/Textarea',
  component: Textarea,
  args: { placeholder: 'Add a note…', defaultValue: '', disabled: false, 'aria-invalid': false },
  argTypes: {
    placeholder: { control: 'text' },
    defaultValue: { control: 'text' },
    disabled: { control: 'boolean' },
    'aria-invalid': { control: 'boolean' },
  },
} satisfies Meta<typeof Textarea>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => (
    <div className="grid max-w-md gap-2">
      <Label htmlFor="textarea-playground">Notes</Label>
      <Textarea key={String(args.defaultValue ?? '')} id="textarea-playground" {...args} />
    </div>
  ),
};

export const Multiline: Story = {
  args: { defaultValue: 'First line\nSecond line\nA longer note can continue on another line.' },
  render: (args) => (
    <div className="grid max-w-md gap-2">
      <Label htmlFor="textarea-multiline">Reading notes</Label>
      <Textarea id="textarea-multiline" rows={4} {...args} />
    </div>
  ),
};

export const Invalid: Story = {
  args: { 'aria-invalid': true, defaultValue: 'Incomplete note' },
  render: (args) => (
    <div className="grid max-w-md gap-2">
      <Label htmlFor="textarea-invalid">Description</Label>
      <Textarea id="textarea-invalid" {...args} />
    </div>
  ),
};

export const Disabled: Story = {
  args: { disabled: true, defaultValue: 'This field is currently unavailable.' },
  render: (args) => (
    <div className="grid max-w-md gap-2">
      <Label htmlFor="textarea-disabled">Status</Label>
      <Textarea id="textarea-disabled" {...args} />
    </div>
  ),
};
