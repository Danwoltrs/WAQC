'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/lib/utils'

/**
 * A panel that slides up from the bottom of the screen over a light veil, so
 * what it changes on the page stays in view. Built on the dialog primitive:
 * focus is trapped, Escape and a tap outside close it.
 */
export const BottomSheet = DialogPrimitive.Root
export const BottomSheetTitle = DialogPrimitive.Title
export const BottomSheetDescription = DialogPrimitive.Description

export const BottomSheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/25 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-lg rounded-t-[20px] border-t-[0.5px] border-border bg-background px-4 pt-2.5 pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.12)] focus:outline-none',
        'duration-300 data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom',
        className,
      )}
      {...props}
    >
      <div aria-hidden className="mx-auto mb-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
))
BottomSheetContent.displayName = 'BottomSheetContent'
