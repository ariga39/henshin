import type { Meta, StoryObj } from '@storybook/react';
import { Input } from './input.js';
import { Label } from './label.js';

function LabelExamples() {
  return (
    <div className="grid max-w-sm gap-6">
      <div className="grid gap-2">
        <Label htmlFor="label-name">Name</Label>
        <Input id="label-name" placeholder="Collection name" />
      </div>
      <div className="flex items-center gap-2">
        <input id="label-enabled" type="checkbox" className="size-4 accent-primary" />
        <Label htmlFor="label-enabled">Enable automatic refresh</Label>
      </div>
      <div className="group flex items-center gap-2" data-disabled="true">
        <input id="label-disabled" type="checkbox" disabled className="size-4" />
        <Label htmlFor="label-disabled">Unavailable option</Label>
      </div>
    </div>
  );
}

const meta = { title: 'UI/Label', component: LabelExamples } satisfies Meta<typeof LabelExamples>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AssociatedControls: Story = {};
