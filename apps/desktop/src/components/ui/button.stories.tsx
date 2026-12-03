import type { Meta, StoryObj } from '@storybook/react';
import { Button } from './button.js';

const variants = ['default', 'destructive', 'outline', 'secondary', 'ghost', 'link'] as const;
const sizes = ['default', 'xs', 'sm', 'lg', 'icon', 'icon-xs', 'icon-sm', 'icon-lg'] as const;

function ButtonPreview({
  variant,
  size,
  disabled,
  label,
}: {
  variant: (typeof variants)[number];
  size: (typeof sizes)[number];
  disabled: boolean;
  label: string;
}) {
  return (
    <Button variant={variant} size={size} disabled={disabled}>
      {label}
    </Button>
  );
}

const meta = {
  title: 'UI/Button',
  component: ButtonPreview,
  args: { variant: 'default', size: 'default', disabled: false, label: 'Save changes' },
  argTypes: {
    variant: { control: 'select', options: variants },
    size: { control: 'select', options: sizes },
    disabled: { control: 'boolean' },
    label: { control: 'text' },
  },
} satisfies Meta<typeof ButtonPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      {variants.map((variant) => (
        <Button key={variant} variant={variant}>
          {variant}
        </Button>
      ))}
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      {sizes.map((size) => (
        <Button
          key={size}
          size={size}
          aria-label={size.startsWith('icon') ? `Icon ${size}` : undefined}
        >
          {size.startsWith('icon') ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="size-4"
            >
              <path d="M3 8h10M8 3v10" />
            </svg>
          ) : (
            size
          )}
        </Button>
      ))}
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {variants.map((variant) => (
        <Button key={variant} variant={variant} disabled>
          {variant}
        </Button>
      ))}
    </div>
  ),
};
