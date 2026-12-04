import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { Icons } from '@/components/icons'
import type { JobStatus, StepStatus } from '@shared/types'

/* ---------------- Button ---------------- */

const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-transparent text-[13px] font-medium transition-[background-color,border-color,color,opacity,transform] duration-[var(--motion-click)] ease-[var(--motion-ease)] active:translate-y-[0.5px] disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-white hover:bg-accent-hover dark:text-[#0b1220] dark:hover:bg-accent-hover',
        secondary:
          'border-line bg-surface text-text hover:border-line-strong hover:bg-surface-2',
        ghost: 'text-muted hover:bg-surface-2 hover:text-text',
        soft: 'bg-accent-soft text-accent-text hover:bg-accent/15',
        danger: 'bg-danger-soft text-danger hover:bg-danger/15',
        link: 'text-accent-text hover:underline'
      },
      size: {
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-8 px-3',
        lg: 'h-9 px-4 text-sm',
        icon: 'size-8 p-0',
        'icon-sm': 'size-7 p-0'
      }
    },
    defaultVariants: { variant: 'secondary', size: 'md' }
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean
}

export function Button({ className, variant, size, isLoading, children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type='button'
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      {...props}
    >
      {isLoading ? <Icons.spinner className='size-3.5 wb-spin' /> : null}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-40',
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}

/* ---------------- Inputs ---------------- */

const fieldRing =
  'w-full rounded-[8px] border border-line bg-surface px-2.5 text-[13px] text-text placeholder:text-faint outline-none transition-[border-color,box-shadow] focus:border-accent/60 focus:shadow-[0_0_0_3px_var(--wb-focus)] disabled:opacity-50'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn(fieldRing, 'h-8', className)} {...props} />
  }
)

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cn(fieldRing, 'min-h-20 resize-y py-2 leading-6', className)} {...props} />
  }
)

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...props }, ref) {
    return (
      <div className='relative'>
        <select ref={ref} className={cn(fieldRing, 'h-8 appearance-none pr-8', className)} {...props}>
          {children}
        </select>
        <Icons.chevronDown className='pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint' />
      </div>
    )
  }
)

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor
}: {
  label: string
  hint?: string
  error?: string | null
  children: React.ReactNode
  className?: string
  htmlFor?: string
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className='flex items-center gap-1.5 text-[12px] font-medium text-muted'>
        {label}
        {hint ? <span className='font-normal text-faint'>{hint}</span> : null}
      </label>
      {children}
      {error ? <p className='text-[12px] text-danger'>{error}</p> : null}
    </div>
  )
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: React.ReactNode
  description?: string
  disabled?: boolean
}) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5', disabled && 'opacity-50')}>
      <span
        className={cn(
          'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
          checked ? 'border-accent bg-accent text-white' : 'border-line-strong bg-surface'
        )}
      >
        {checked ? <Icons.check className='size-3' stroke={3} /> : null}
      </span>
      <input
        type='checkbox'
        className='sr-only'
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className='min-w-0'>
        <span className='block text-[13px] leading-5 text-text'>{label}</span>
        {description ? <span className='mt-0.5 block text-[12px] leading-4 text-faint'>{description}</span> : null}
      </span>
    </label>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}) {
  return (
    <label className={cn('inline-flex items-center gap-2', disabled && 'opacity-50')}>
      <button
        type='button'
        role='switch'
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-[20px] w-[34px] rounded-full transition-colors duration-[var(--motion-state)]',
          checked ? 'bg-accent' : 'bg-line-strong'
        )}
      >
        <span
          className={cn(
            'absolute top-[2px] size-4 rounded-full bg-white shadow-sm transition-[left] duration-[var(--motion-state)] ease-[var(--motion-ease)]',
            checked ? 'left-[16px]' : 'left-[2px]'
          )}
        />
      </button>
      {label ? <span className='text-[13px] text-text'>{label}</span> : null}
    </label>
  )
}

/* ---------------- Surfaces ---------------- */

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-[var(--radius-card)] border border-line bg-surface shadow-card', className)}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({
  title,
  description,
  action,
  className
}: {
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-line px-5 py-3.5', className)}>
      <div className='min-w-0'>
        <h2 className='text-[13px] font-semibold tracking-[-0.01em] text-text'>{title}</h2>
        {description ? <p className='mt-0.5 text-[12px] leading-5 text-muted'>{description}</p> : null}
      </div>
      {action ? <div className='shrink-0'>{action}</div> : null}
    </div>
  )
}

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5 text-[11px] font-medium leading-4',
  {
    variants: {
      tone: {
        neutral: 'border-line bg-surface-2 text-muted',
        accent: 'border-transparent bg-accent-soft text-accent-text',
        success: 'border-transparent bg-success-soft text-success',
        warn: 'border-transparent bg-warn-soft text-warn',
        danger: 'border-transparent bg-danger-soft text-danger',
        outline: 'border-line bg-transparent text-muted'
      }
    },
    defaultVariants: { tone: 'neutral' }
  }
)

export function Badge({
  tone,
  className,
  children
}: {
  tone?: VariantProps<typeof badgeVariants>['tone']
  className?: string
  children: React.ReactNode
}) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>
}

const JOB_STATUS: Record<
  JobStatus,
  { label: string; tone: 'neutral' | 'accent' | 'success' | 'warn' | 'danger'; icon: React.ElementType }
> = {
  queued: { label: '等待执行', tone: 'neutral', icon: Icons.clock },
  running: { label: '执行中', tone: 'accent', icon: Icons.spinner },
  awaiting_approval: { label: '待确认', tone: 'warn', icon: Icons.help },
  succeeded: { label: '已完成', tone: 'success', icon: Icons.success },
  failed: { label: '失败', tone: 'danger', icon: Icons.error },
  unknown: { label: '结果待确认', tone: 'warn', icon: Icons.warning },
  canceled: { label: '已取消', tone: 'neutral', icon: Icons.close }
}

export function StatusPill({ status, className }: { status: JobStatus; className?: string }) {
  const config = JOB_STATUS[status]
  const Icon = config.icon
  return (
    <Badge tone={config.tone} className={className}>
      <Icon className={cn('size-3', status === 'running' && 'wb-spin')} />
      {config.label}
    </Badge>
  )
}

export function StepPill({ status }: { status: StepStatus }) {
  const map: Record<StepStatus, { label: string; tone: 'neutral' | 'accent' | 'success' | 'warn' | 'danger' }> = {
    pending: { label: '待执行', tone: 'neutral' },
    running: { label: '执行中', tone: 'accent' },
    succeeded: { label: '完成', tone: 'success' },
    failed: { label: '失败', tone: 'danger' },
    unknown: { label: '待确认', tone: 'warn' },
    skipped: { label: '已跳过', tone: 'neutral' }
  }
  const config = map[status]
  return <Badge tone={config.tone}>{config.label}</Badge>
}

export function Alert({
  tone = 'neutral',
  title,
  children,
  action,
  className
}: {
  tone?: 'neutral' | 'accent' | 'success' | 'warn' | 'danger'
  title?: React.ReactNode
  children?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  const styles = {
    neutral: 'border-line bg-surface-2 text-muted',
    accent: 'border-transparent bg-accent-soft text-accent-text',
    success: 'border-transparent bg-success-soft text-success',
    warn: 'border-transparent bg-warn-soft text-warn',
    danger: 'border-transparent bg-danger-soft text-danger'
  }[tone]
  const Icon =
    tone === 'warn' ? Icons.warning : tone === 'danger' ? Icons.error : tone === 'success' ? Icons.success : Icons.info
  return (
    <div className={cn('flex items-start gap-2.5 rounded-[10px] border px-3.5 py-3', styles, className)}>
      <Icon className='mt-0.5 size-4 shrink-0' />
      <div className='min-w-0 flex-1 text-[12px] leading-5'>
        {title ? <p className='font-medium'>{title}</p> : null}
        {children ? <div className={cn(title && 'mt-0.5', 'opacity-90')}>{children}</div> : null}
      </div>
      {action ? <div className='shrink-0'>{action}</div> : null}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('wb-pulse rounded-[6px] bg-surface-3', className)} />
}

export function EmptyState({
  icon: Icon = Icons.inbox,
  title,
  description,
  action,
  className
}: {
  icon?: React.ElementType
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <div className='mb-3 flex size-10 items-center justify-center rounded-full bg-surface-2 text-faint'>
        <Icon className='size-5' />
      </div>
      <p className='text-[13px] font-medium text-text'>{title}</p>
      {description ? <p className='mt-1 max-w-sm text-[12px] leading-5 text-muted'>{description}</p> : null}
      {action ? <div className='mt-4'>{action}</div> : null}
    </div>
  )
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  eyebrow?: string
}) {
  return (
    <div className='mb-6 flex items-end justify-between gap-6'>
      <div className='min-w-0'>
        {eyebrow ? (
          <p className='mb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-faint'>{eyebrow}</p>
        ) : null}
        <h1 className='text-[21px] font-semibold tracking-[-0.02em] text-text'>{title}</h1>
        {description ? <p className='mt-1 max-w-2xl text-[12.5px] leading-5 text-muted'>{description}</p> : null}
      </div>
      {actions ? <div className='flex shrink-0 items-center gap-2'>{actions}</div> : null}
    </div>
  )
}

/* ---------------- Modal ---------------- */

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 'max-w-lg',
  dismissible = true
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
  footer?: React.ReactNode
  width?: string
  dismissible?: boolean
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className='wb-fade fixed inset-0 z-40 bg-black/25 backdrop-blur-[1.5px] dark:bg-black/50' />
        <DialogPrimitive.Popup
          className={cn(
            'wb-pop fixed left-1/2 top-1/2 z-50 w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[14px] border border-line bg-surface text-text shadow-pop outline-none',
            width
          )}
        >
          <div className='flex items-start justify-between gap-4 px-5 pb-3 pt-4'>
            <div className='min-w-0'>
              <DialogPrimitive.Title className='text-[15px] font-semibold tracking-[-0.01em]'>
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className='mt-1 text-[12px] leading-5 text-muted'>
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close
              aria-label='关闭'
              className='-mr-1 -mt-1 flex size-7 items-center justify-center rounded-[7px] text-faint hover:bg-surface-2 hover:text-text'
            >
              <Icons.close className='size-4' />
            </DialogPrimitive.Close>
          </div>
          <div className='max-h-[65vh] overflow-y-auto px-5 pb-4'>{children}</div>
          {footer ? (
            <div className='flex items-center justify-end gap-2 border-t border-line bg-surface-2/60 px-5 py-3'>
              {footer}
            </div>
          ) : null}
          {dismissible ? null : <span className='sr-only'>此对话框必须处理</span>}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = '确认',
  tone = 'primary',
  busy,
  onConfirm,
  confirmDisabled
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children?: React.ReactNode
  confirmLabel?: string
  tone?: 'primary' | 'danger'
  busy?: boolean
  onConfirm: () => void
  confirmDisabled?: boolean
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      {...(description ? { description } : {})}
      width='max-w-md'
      footer={
        <>
          <Button variant='ghost' onClick={() => onOpenChange(false)} disabled={busy}>
            取消
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            isLoading={busy}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  )
}

/* ---------------- Tabs ---------------- */

export function Tabs({
  value,
  onValueChange,
  items,
  children,
  className
}: {
  value: string
  onValueChange: (value: string) => void
  items: { value: string; label: React.ReactNode }[]
  children?: React.ReactNode
  className?: string
}) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onValueChange} className={className}>
      <TabsPrimitive.List className='inline-flex items-center gap-0.5 rounded-[8px] bg-surface-3/80 p-[3px]'>
        {items.map((item) => (
          <TabsPrimitive.Tab
            key={item.value}
            value={item.value}
            className='rounded-[6px] px-3 py-1 text-[12px] font-medium text-muted outline-none transition-colors data-[active]:bg-surface data-[active]:text-text data-[active]:shadow-[0_1px_2px_rgba(16,20,30,0.08)]'
          >
            {item.label}
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
      {children}
    </TabsPrimitive.Root>
  )
}

export function TabPanel({ value, children }: { value: string; children: React.ReactNode }) {
  return (
    <TabsPrimitive.Panel value={value} className='pt-4 outline-none'>
      {children}
    </TabsPrimitive.Panel>
  )
}

/* ---------------- Toaster ---------------- */

interface ToastItem {
  id: number
  title: string
  description?: string
  tone: 'neutral' | 'success' | 'error'
}

interface ToastContextValue {
  toast(input: { title: string; description?: string; tone?: ToastItem['tone'] }): void
}

const ToastContext = React.createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([])
  const toast = React.useCallback((input: { title: string; description?: string; tone?: ToastItem['tone'] }) => {
    const id = Date.now() + Math.random()
    setItems((prev) => [...prev, { id, title: input.title, ...(input.description ? { description: input.description } : {}), tone: input.tone ?? 'neutral' }])
    setTimeout(() => setItems((prev) => prev.filter((item) => item.id !== id)), 3200)
  }, [])
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className='pointer-events-none fixed bottom-4 right-4 z-[60] flex w-72 flex-col gap-2'>
        {items.map((item) => (
          <div
            key={item.id}
            className='wb-pop pointer-events-auto rounded-[10px] border border-line bg-surface px-3.5 py-2.5 shadow-pop'
            role='status'
          >
            <div className='flex items-start gap-2'>
              {item.tone === 'success' ? (
                <Icons.success className='mt-0.5 size-4 text-success' />
              ) : item.tone === 'error' ? (
                <Icons.error className='mt-0.5 size-4 text-danger' />
              ) : (
                <Icons.info className='mt-0.5 size-4 text-accent-text' />
              )}
              <div className='min-w-0'>
                <p className='text-[12.5px] font-medium text-text'>{item.title}</p>
                {item.description ? <p className='mt-0.5 text-[12px] text-muted'>{item.description}</p> : null}
              </div>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext)
  if (!ctx) throw new Error('ToastProvider missing')
  return ctx
}

/* ---------------- misc ---------------- */

export function AvatarBubble({
  name,
  size = 32,
  src
}: {
  name: string | null | undefined
  size?: number
  src?: string | null
}) {
  const [failed, setFailed] = React.useState(false)
  const text = (name ?? '抖').trim().slice(0, 1) || '抖'
  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name ?? '头像'}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className='shrink-0 rounded-full border border-line object-cover'
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      className='inline-flex shrink-0 items-center justify-center rounded-full bg-surface-3 font-semibold text-muted'
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      aria-hidden
    >
      {text}
    </span>
  )
}

export function CoverPlaceholder({
  className,
  src,
  alt
}: {
  className?: string
  src?: string | null
  alt?: string
}) {
  const [failed, setFailed] = React.useState(false)
  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt ?? ''}
        onError={() => setFailed(true)}
        className={cn('shrink-0 rounded-[8px] border border-line object-cover', className)}
      />
    )
  }
  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden rounded-[8px] border border-line bg-surface-2 text-faint',
        className
      )}
      aria-hidden
    >
      <div
        className='absolute inset-0 opacity-[0.55]'
        style={{
          backgroundImage:
            'repeating-linear-gradient(135deg, transparent 0 10px, rgba(127,127,127,0.06) 10px 11px)'
        }}
      />
      <Icons.video className='relative size-5' />
    </div>
  )
}

export function CopyButton({ value, label = '复制' }: { value: string; label?: string }) {
  const { toast } = useToast()
  return (
    <IconButton
      label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          toast({ title: '已复制', tone: 'success' })
        } catch {
          toast({ title: '复制失败', description: '可以手动选择文本复制', tone: 'error' })
        }
      }}
    >
      <Icons.copy className='size-3.5' />
    </IconButton>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Icons.spinner className={cn('size-4 wb-spin text-muted', className)} />
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  return (
    <div className='space-y-2 p-4'>
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} className={cn('h-10', index === rows - 1 && 'w-2/3')} />
      ))}
    </div>
  )
}

/* ---------------- Segmented ---------------- */

export function Segmented<T extends string | number>({
  value,
  onChange,
  items,
  className,
  size = 'md',
  ariaLabel
}: {
  value: T
  onChange: (value: T) => void
  items: { value: T; label: React.ReactNode; icon?: React.ElementType }[]
  className?: string
  size?: 'sm' | 'md'
  ariaLabel?: string
}) {
  const index = Math.max(0, items.findIndex((item) => item.value === value))
  return (
    <div
      role='group'
      aria-label={ariaLabel}
      className={cn('relative grid rounded-[8px] bg-surface-2 p-[3px]', className)}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className='pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] rounded-[6px] bg-surface shadow-[0_1px_2px_rgba(16,20,30,0.08)] transition-transform duration-[var(--motion-state)] ease-[var(--motion-ease)]'
        style={{
          width: `calc((100% - 6px) / ${items.length})`,
          transform: `translateX(${index * 100}%)`
        }}
      />
      {items.map((item) => {
        const Icon = item.icon
        const active = item.value === value
        return (
          <button
            key={String(item.value)}
            type='button'
            aria-pressed={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium transition-colors',
              size === 'sm' ? 'h-6 text-[11.5px]' : 'h-7 text-[12px]',
              active ? 'text-text' : 'text-muted hover:text-text'
            )}
          >
            {Icon ? <Icon className='size-3.5' /> : null}
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

/* ---------------- Search field ---------------- */

export function SearchField({
  value,
  onChange,
  placeholder = '搜索',
  shortcut,
  onKeyDown,
  className,
  autoFocus
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  shortcut?: string
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void
  className?: string
  autoFocus?: boolean
}) {
  return (
    <div className={cn('relative', className)}>
      <Icons.search className='pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint' />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className='h-8 w-full rounded-[8px] border border-line bg-surface pl-8 pr-14 text-[12.5px] text-text outline-none placeholder:text-faint focus:border-accent/50 focus:shadow-[0_0_0_3px_var(--wb-focus)]'
      />
      {shortcut ? (
        <span className='pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-[4px] border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-faint'>
          {shortcut}
        </span>
      ) : null}
    </div>
  )
}

/* ---------------- Progress ---------------- */

export function ProgressBar({
  value,
  indeterminate,
  className
}: {
  value?: number | null
  indeterminate?: boolean
  className?: string
}) {
  return (
    <div className={cn('h-1 overflow-hidden rounded-full bg-surface-3', className)}>
      <div
        className={cn(
          'h-full rounded-full bg-accent',
          indeterminate
            ? 'wb-indeterminate w-1/3'
            : 'transition-[width] duration-300 ease-[var(--motion-ease)]'
        )}
        style={!indeterminate && value !== null && value !== undefined ? { width: `${Math.min(100, Math.max(2, value))}%` } : undefined}
      />
    </div>
  )
}

/* ---------------- Slider ---------------- */

export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  label,
  format
}: {
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  label?: string
  format?: (value: number) => string
}) {
  const percent = max === min ? 0 : ((value - min) / (max - min)) * 100
  return (
    <div className='space-y-1.5'>
      {label || format ? (
        <div className='flex items-center justify-between text-[11px]'>
          <span className='text-muted'>{label}</span>
          <span className='tabular-nums text-text'>{format ? format(value) : value}</span>
        </div>
      ) : null}
      <input
        type='range'
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className='wb-slider h-4 w-full cursor-default appearance-none bg-transparent'
        style={{ '--wb-slider-value': `${percent}%` } as React.CSSProperties}
      />
    </div>
  )
}

/* ---------------- Toolbar ---------------- */

export function Toolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-11 flex-wrap items-center gap-2 border-b border-line px-4 py-2', className)}>
      {children}
    </div>
  )
}

export function PageSkeleton() {
  return (
    <div className='space-y-6' aria-busy='true'>
      <div className='space-y-2'>
        <Skeleton className='h-6 w-40' />
        <Skeleton className='h-3 w-72' />
      </div>
      <Skeleton className='h-28 w-full rounded-[12px]' />
      <div className='grid gap-4 md:grid-cols-2'>
        <Skeleton className='h-52 rounded-[12px]' />
        <Skeleton className='h-52 rounded-[12px]' />
      </div>
    </div>
  )
}
