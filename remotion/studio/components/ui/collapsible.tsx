// V2 design system (Phase 3, Task 4): disclosure primitive for inspector-style
// sections. Built on @radix-ui/react-collapsible (MIT, added in Phase 3): the
// Trigger carries aria-expanded/aria-controls; closed content is hidden and
// emptied (Radix 1.2 keeps the wrapper node with [hidden]), and each section
// owns its open state unless the consumer controls it.
import {type ComponentProps,type ReactNode,useRef} from 'react';
import * as CollapsiblePrimitive from '@radix-ui/react-collapsible';
import {ChevronRightIcon} from 'lucide-react';
import {cn} from '@/lib/utils';

export function Collapsible({className,...props}:ComponentProps<typeof CollapsiblePrimitive.Root>) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" className={cn('min-w-0',className)} {...props}/>;
}

export function CollapsibleTrigger({className,...props}:ComponentProps<typeof CollapsiblePrimitive.Trigger>) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      className={cn(
        'group flex w-full min-w-0 items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-sm font-medium text-foreground transition-colors outline-none hover:bg-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function CollapsibleContent({className,children,...props}:ComponentProps<typeof CollapsiblePrimitive.Content>) {
  return (
    <CollapsiblePrimitive.Content
      data-slot="collapsible-content"
      className={cn('min-w-0 pt-1.5 pl-2 text-sm text-muted-foreground',className)}
      {...props}
    >
      {children}
    </CollapsiblePrimitive.Content>
  );
}

type CollapsibleSectionProps = ComponentProps<typeof CollapsiblePrimitive.Root> & {
  title: ReactNode;
  triggerClassName?: string;
  contentClassName?: string;
};

/**
 * Inspector-style disclosure: chevron + title trigger with independently
 * collapsing content. The chevron rotation is instant (no animation). Closing a
 * section while focus is inside its content moves focus back to the trigger so
 * keyboard users never land on <body>.
 */
export function CollapsibleSection({title,children,triggerClassName,contentClassName,onOpenChange,...props}:CollapsibleSectionProps) {
  const triggerRef=useRef<HTMLButtonElement>(null);
  const contentRef=useRef<HTMLDivElement>(null);
  return (
    <Collapsible
      onOpenChange={open=>{
        if(!open){
          const active=document.activeElement;
          if(active instanceof Node&&contentRef.current?.contains(active))triggerRef.current?.focus();
        }
        onOpenChange?.(open);
      }}
      {...props}
    >
      <CollapsibleTrigger ref={triggerRef} className={triggerClassName}>
        <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-90"/>
        <span className="min-w-0 truncate">{title}</span>
      </CollapsibleTrigger>
      <CollapsibleContent ref={contentRef} className={contentClassName}>
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}