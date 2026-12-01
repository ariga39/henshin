import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import { Label } from './label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select.js';

function SelectStory() {
  const [value, setValue] = useState('unread');
  return (
    <div className="grid max-w-sm gap-2 rounded-lg border border-border bg-card p-6 text-card-foreground">
      <Label htmlFor="reading-status">Reading status</Label>
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger id="reading-status" className="max-w-xs">
          <SelectValue placeholder="Choose a status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="unread">Unread</SelectItem>
          <SelectItem value="reading">Reading</SelectItem>
          <SelectItem value="finished">Finished</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-sm text-muted-foreground">
        Selected value: <output aria-label="Selected value">{value}</output>
      </p>
    </div>
  );
}

const meta = {
  title: 'UI/Select',
  component: SelectStory,
} satisfies Meta<typeof SelectStory>;
export default meta;
type Story = StoryObj<typeof meta>;

function rgb(color: string) {
  const match = color.match(/\d+(?:\.\d+)?/g);
  if (!match || match.length < 3) {
    throw new Error(`Expected an RGB color, got ${color}`);
  }
  return match.slice(0, 3).map(Number);
}

function luminance(color: string) {
  const [red = 0, green = 0, blue = 0] = rgb(color).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground: string, background: string) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((values[0] ?? 0) + 0.05) / ((values[1] ?? 0) + 0.05);
}

export const KeyboardAndTheme: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('combobox', { name: 'Reading status' });
    await expect(trigger).toHaveTextContent('Unread');
    await expect(canvas.getByLabelText('Selected value')).toHaveTextContent('unread');

    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await expect(getComputedStyle(trigger).boxShadow).not.toBe('none');
    await expect(
      contrastRatio(getComputedStyle(trigger).color, getComputedStyle(trigger).backgroundColor),
    ).toBeGreaterThanOrEqual(4.5);

    await userEvent.keyboard('{Enter}');
    const listbox = within(document.body).getByRole('listbox');
    await expect(listbox).toBeVisible();
    await expect(getComputedStyle(listbox).backgroundColor).toBe('rgb(255, 255, 255)');
    await expect(getComputedStyle(listbox).borderTopColor).toBe('rgb(216, 212, 205)');
    await expect(
      contrastRatio(getComputedStyle(listbox).color, getComputedStyle(listbox).backgroundColor),
    ).toBeGreaterThanOrEqual(4.5);

    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(canvas.getByLabelText('Selected value')).toHaveTextContent('reading');
    await expect(trigger).toHaveFocus();

    await userEvent.keyboard(' ');
    await expect(within(document.body).getByRole('listbox')).toBeVisible();
    await userEvent.keyboard('f');
    await expect(within(document.body).getByRole('option', { name: 'Finished' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    await expect(within(document.body).queryByRole('listbox')).not.toBeInTheDocument();
    await expect(trigger).toHaveFocus();
    await expect(canvas.getByLabelText('Selected value')).toHaveTextContent('reading');
  },
};
