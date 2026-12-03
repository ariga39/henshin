import type { Meta, StoryObj } from '@storybook/react';
import { Button } from './button.js';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card.js';

function CardExample() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader className="border-b">
        <CardTitle>Collection settings</CardTitle>
        <CardDescription>Choose how this collection appears in your library.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <p className="text-sm">Your files stay in their current location.</p>
        <p className="border-t pt-3 text-sm text-muted-foreground">Changes apply to this device.</p>
      </CardContent>
      <CardFooter className="justify-end border-t gap-2">
        <Button variant="outline">Cancel</Button>
        <Button>Save</Button>
      </CardFooter>
    </Card>
  );
}

const meta = { title: 'UI/Card', component: CardExample } satisfies Meta<typeof CardExample>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Composition: Story = {};
