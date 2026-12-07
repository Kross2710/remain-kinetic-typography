// V2 design system (Phase 3, Task 5): thin wrappers around react-resizable-panels
// (MIT, Brian Vaughn; added in Phase 3). The library renders the layout
// (data-group/data-panel), WAI-ARIA separator semantics (role, aria-valuenow,
// aria-valuemin/max/controls, aria-orientation) and pointer + keyboard resizing;
// it also tracks separator interaction state on data-separator
// ("inactive" | "active" | "focus" | "disabled"), which the handle styling below
// consumes. No OpenCut source was adapted. The wrappers only add monochrome
// styling and overflow-safe defaults; flex-grow/flex-shrink stay owned by the
// library (requiredStyle wins over classes by design).
import {type ComponentProps} from 'react';
import {Group,Panel,Separator} from 'react-resizable-panels';
import {cn} from '@/lib/utils';

export function ResizablePanelGroup({className,...props}:ComponentProps<typeof Group>) {
  return <Group className={cn('flex min-w-0',className)} {...props}/>;
}

// Panel applies className to its nested content div (v4 behaviour), so the
// min-width guard protects inner content from forcing the panel wider.
export function ResizablePanel({className,...props}:ComponentProps<typeof Panel>) {
  return <Panel className={cn('min-w-0',className)} {...props}/>;
}

export function ResizableHandle({className,children,...props}:ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="resizable-handle"
      className={cn(
        'relative flex shrink-0 items-center justify-center bg-border transition-colors select-none',
        'hover:bg-ring/60 data-[separator=active]:bg-ring data-[separator=focus]:bg-ring/70 data-[separator=disabled]:opacity-50',
        // The visible line is 1px; the ::before pseudo-element widens the
        // pointer hit area to 8px without consuming layout space.
        'before:absolute before:content-[""]',
        'aria-[orientation=vertical]:w-px aria-[orientation=vertical]:cursor-col-resize',
        'aria-[orientation=vertical]:before:inset-y-0 aria-[orientation=vertical]:before:left-1/2 aria-[orientation=vertical]:before:w-2 aria-[orientation=vertical]:before:-translate-x-1/2',
        'aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:cursor-row-resize',
        'aria-[orientation=horizontal]:before:inset-x-0 aria-[orientation=horizontal]:before:top-1/2 aria-[orientation=horizontal]:before:h-2 aria-[orientation=horizontal]:before:-translate-y-1/2',
        className,
      )}
      {...props}
    >
      {children}
    </Separator>
  );
}