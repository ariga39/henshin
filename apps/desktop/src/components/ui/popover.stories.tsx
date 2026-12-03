import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { Button } from './button.js';
import { Input } from './input.js';
import { Label } from './label.js';
import { Popover, PopoverAnchor, PopoverContent } from './popover.js';

function PopoverExample() {
  const [open, setOpen] = useState(true);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="min-h-64 p-8">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <Button
            ref={triggerRef}
            variant="outline"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? 'Close details' : 'Open details'}
          </Button>
        </PopoverAnchor>
        <PopoverContent
          className="w-72 p-4"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          <div className="grid gap-3">
            <div className="grid gap-1">
              <h3 className="text-sm font-semibold">Quick note</h3>
              <p className="text-sm text-muted-foreground">
                This popover is anchored to its trigger.
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="popover-note">Note</Label>
              <Input id="popover-note" placeholder="Type a note" />
            </div>
            <Button size="sm" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

const meta = { title: 'UI/Popover', component: PopoverExample } satisfies Meta<
  typeof PopoverExample
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WorkingPopover: Story = {};
