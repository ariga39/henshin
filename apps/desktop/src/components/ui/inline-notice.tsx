import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function InlineNotice({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      data-slot="inline-notice"
      className={cn(
        'my-3 rounded-lg bg-destructive-surface px-3.5 py-3 text-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { InlineNotice };
