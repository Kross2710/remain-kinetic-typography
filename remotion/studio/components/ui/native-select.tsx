import type {ComponentProps} from 'react';
import {ChevronDownIcon} from 'lucide-react';
import {cn} from '@/lib/utils';

export function NativeSelect({className, ...props}: Omit<ComponentProps<'select'>, 'size'>) {
  return (
    <span className="relative block w-full min-w-0 has-[select:disabled]:opacity-50" data-slot="native-select-wrapper">
      <select
        data-slot="native-select"
        className={cn(
          'min-h-[44px] w-full min-w-0 appearance-none truncate rounded-md border border-input bg-secondary py-2 pr-9 pl-3 text-base text-secondary-foreground shadow-xs transition-shadow outline-none md:text-sm',
          'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed',
          'aria-invalid:border-destructive aria-invalid:ring-destructive/20',
          className,
        )}
        {...props}
      />
      <ChevronDownIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}
