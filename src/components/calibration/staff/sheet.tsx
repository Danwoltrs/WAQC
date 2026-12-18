'use client'

import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { DialogClose, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/**
 * The staff dialogs that hold a form (a lot, its grading). On a phone they
 * take the whole screen with no frame, a header and a footer that stay put
 * while the fields scroll between them. On a screen with little height (a fold
 * opened flat, a tablet on its side) they use nearly all of it.
 */
export const SHEET = cn(
  'overflow-y-auto outline-none sm:max-h-[90vh] sm:short:max-h-[calc(100dvh-1.5rem)]',
  'max-sm:left-0 max-sm:top-0 max-sm:h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0',
  'max-sm:rounded-none max-sm:border-0 max-sm:pt-0',
  // no diagonal slide from the centre
  'max-sm:data-[state=open]:slide-in-from-left-0 max-sm:data-[state=open]:slide-in-from-top-0 max-sm:data-[state=open]:zoom-in-100',
  'max-sm:data-[state=closed]:slide-out-to-left-0 max-sm:data-[state=closed]:slide-out-to-top-0 max-sm:data-[state=closed]:zoom-out-100',
  // the close button moves into the sticky header
  'max-sm:[&>button:last-child]:hidden',
  // finger-sized fields
  'coarse:[&_input]:h-10',
)

/** Title and a line under it; sticky on a phone, with the close button. */
export function SheetHeader({ title, description, className }: { title: ReactNode; description: ReactNode; className?: string }) {
  return (
    <DialogHeader className={cn('max-sm:sticky max-sm:top-0 max-sm:z-10 max-sm:-mx-4 max-sm:space-y-0.5 max-sm:border-b max-sm:bg-background max-sm:px-4 max-sm:py-3 max-sm:text-left', className)}>
      <div className="flex items-center gap-2 sm:pr-6">
        <DialogTitle className="flex-1">{title}</DialogTitle>
        <DialogClose className="-m-2 rounded-md p-2 text-muted-foreground hover:text-foreground sm:hidden" aria-label="Close">
          <X className="h-5 w-5" />
        </DialogClose>
      </div>
      <DialogDescription className="max-sm:text-xs">{description}</DialogDescription>
    </DialogHeader>
  )
}

/**
 * Like DialogFooter, but on a phone the buttons share one row (the header's ×
 * stands in for Cancel) and clear the home bar.
 */
export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 mt-auto flex items-center justify-end gap-2 border-t bg-muted px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:rounded-b-lg sm:px-6 sm:pb-3 max-sm:[&>*]:h-11 max-sm:[&>*]:flex-1 coarse:[&>*]:h-11">
      {children}
    </div>
  )
}
