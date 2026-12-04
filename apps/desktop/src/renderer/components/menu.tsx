import * as React from 'react'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'

import { cn } from '@/lib/utils'
import { Icons } from '@/components/icons'

export interface MenuItem {
  label: string
  icon?: React.ElementType
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
  separatorBefore?: boolean
}

export function RowMenu({
  items,
  label = '更多操作',
  align = 'end',
  open,
  onOpenChange
}: {
  items: MenuItem[]
  label?: string
  align?: 'start' | 'end'
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  return (
    <MenuPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <MenuPrimitive.Trigger
        aria-label={label}
        title={label}
        className='inline-flex size-7 items-center justify-center rounded-[7px] text-faint outline-none hover:bg-surface-2 hover:text-text data-[popup-open]:bg-surface-2 data-[popup-open]:text-text'
        onClick={(event) => event.stopPropagation()}
      >
        <Icons.more className='size-4' />
      </MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner sideOffset={4} align={align} className='z-[70]'>
          <MenuPrimitive.Popup className='min-w-44 rounded-[10px] border border-line bg-surface p-1 shadow-pop outline-none data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 transition-[transform,opacity] duration-150'>
            {items.map((item) => {
              const Icon = item.icon
              return (
                <React.Fragment key={item.label}>
                  {item.separatorBefore ? <MenuPrimitive.Separator className='my-1 h-px bg-line' /> : null}
                  <MenuPrimitive.Item
                    disabled={item.disabled}
                    onClick={() => item.onSelect()}
                    className={cn(
                      'flex h-8 cursor-default items-center gap-2 rounded-[6px] px-2 text-[12px] outline-none data-[highlighted]:bg-surface-2',
                      item.danger ? 'text-danger' : 'text-text',
                      item.disabled && 'opacity-40'
                    )}
                  >
                    {Icon ? <Icon className='size-3.5 text-faint' /> : null}
                    <span className='flex-1'>{item.label}</span>
                  </MenuPrimitive.Item>
                </React.Fragment>
              )
            })}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  )
}
