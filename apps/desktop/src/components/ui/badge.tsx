import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function Badge({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="badge" className={cn('inline-flex rounded-full bg-accent px-2 py-1 text-xs', className)} {...props} />;
}

export { Badge };
