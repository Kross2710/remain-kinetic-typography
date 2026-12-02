import type {ComponentProps} from 'react';
import * as ProgressPrimitive from '@radix-ui/react-progress';
import {cn} from '@/lib/utils';

export function Progress({className, value, ...props}: ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn('relative h-2 w-full overflow-hidden rounded-full bg-secondary', className)}
      value={value}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="h-full w-full bg-primary transition-transform motion-reduce:transition-none"
        style={{transform: `translateX(-${100-(value ?? 0)}%)`}}
      />
    </ProgressPrimitive.Root>
  );
}
