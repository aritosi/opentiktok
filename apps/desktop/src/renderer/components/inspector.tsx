import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'

import { cn } from '@/lib/utils'
import { Icons } from '@/components/icons'

export function Inspector({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 'w-[460px]'
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
  width?: string
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className='fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px] transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 dark:bg-black/40' />
        <DialogPrimitive.Popup
          className={cn(
            'fixed right-0 top-0 z-50 flex h-full max-w-[calc(100vw-48px)] flex-col border-l border-line bg-surface shadow-pop outline-none',
            'transition-transform duration-[var(--motion-overlay)] ease-[var(--motion-ease-expand)] data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full',
            width
          )}
        >
          <div className='flex items-start justify-between gap-4 border-b border-line px-5 py-4'>
            <div className='min-w-0'>
              <DialogPrimitive.Title className='text-[15px] font-semibold tracking-[-0.01em] text-text'>
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className='mt-0.5 text-[11.5px] leading-5 text-muted'>
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close
              aria-label='关闭'
              className='flex size-7 shrink-0 items-center justify-center rounded-[7px] text-faint hover:bg-surface-2 hover:text-text'
            >
              <Icons.close className='size-4' />
            </DialogPrimitive.Close>
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>{children}</div>
          {footer ? (
            <div className='flex items-center justify-end gap-2 border-t border-line bg-surface-2/60 px-5 py-3'>
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
