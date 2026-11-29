import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function InlineNotice({ className, ...props }: ComponentProps<'p'>) {
  return <p data-slot="inline-notice" className={cn('my-3 rounded-lg bg-[#f8e8e5] px-[14px] py-3 text-[#812c26]', className)} {...props} />;
}

export { InlineNotice };
