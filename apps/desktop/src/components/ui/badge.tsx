import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function Badge({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="badge" className={cn('inline rounded-[20px] bg-[#e9e5dd] px-2 py-1 text-xs leading-[normal]', className)} {...props} />;
}

export { Badge };
