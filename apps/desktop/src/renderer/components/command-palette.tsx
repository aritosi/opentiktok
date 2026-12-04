import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'

import { api, call } from '@/lib/wb'
import { useBootstrap } from '@/app/hooks'
import { useUi } from '@/app/store'
import { Icons } from '@/components/icons'
import { useToast } from '@/components/ui'
import { cn } from '@/lib/utils'

interface CommandItem {
  label: string
  hint?: string
  icon: React.ElementType
  run: () => void | Promise<void>
  keywords?: string
}

interface CommandGroup {
  label: string
  items: CommandItem[]
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const bootstrap = useBootstrap()
  const setAccountOpen = useUi((state) => state.setAccountDialogOpen)
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const [query, setQuery] = React.useState('')
  const [index, setIndex] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const cli = bootstrap.data?.cli
  const account = bootstrap.data?.accounts.find((item) => item.id === bootstrap.data?.activeAccountId)

  const groups: CommandGroup[] = [
    {
      label: '前往',
      items: [
        { label: '首页', icon: Icons.dashboard, run: () => navigate('/'), keywords: 'overview home' },
        { label: 'Agent', icon: Icons.agent, run: () => navigate('/agent'), keywords: 'agent chat task' },
        { label: '创作中心', icon: Icons.content, run: () => navigate('/create'), keywords: 'create content draft topic' },
        { label: '作品库', icon: Icons.video, run: () => navigate('/contents'), keywords: 'videos works' },
        { label: '发布视频', icon: Icons.publish, run: () => navigate('/publish'), keywords: 'publish upload' },
        { label: '评论运营', icon: Icons.comment, run: () => navigate('/comments'), keywords: 'comments reply' },
        { label: '选题搜索', icon: Icons.search, run: () => navigate('/discover'), keywords: 'search discover' },
        { label: '观看历史', icon: Icons.history, run: () => navigate('/history'), keywords: 'history' },
        { label: '抖音分身', icon: Icons.avatar, run: () => navigate('/avatar'), keywords: 'avatar' },
        { label: '自建分身', icon: Icons.code, run: () => navigate('/avatar/code'), keywords: 'agent code' },
        { label: '任务中心', icon: Icons.jobs, run: () => navigate('/jobs'), keywords: 'jobs audit' },
        { label: '设置', icon: Icons.settings, run: () => navigate('/settings'), keywords: 'settings preferences' }
      ]
    },
    {
      label: '操作',
      items: [
        account?.loggedIn
          ? { label: '切换账号', hint: account.nickname ?? account.label, icon: Icons.users, run: () => setAccountOpen(true) }
          : { label: '连接抖音账号', icon: Icons.link, run: () => setLoginOpen(true) },
        {
          label: cli?.found ? '重新检测连接' : '准备连接组件',
          icon: Icons.refresh,
          run: async () => {
            try {
              await call(api.cli.reprobe({}))
              await queryClient.invalidateQueries()
              toast({ title: '已重新检测', tone: 'success' })
            } catch (error) {
              toast({ title: '检测失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
            }
          }
        },
        {
          label: '复制诊断信息',
          icon: Icons.copy,
          run: async () => {
            const diagnostics = await call(api.settings.diagnostics())
            await navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2))
            toast({ title: '诊断信息已复制', tone: 'success' })
          }
        }
      ]
    }
  ]

  const needle = query.trim().toLowerCase()
  const filtered = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        !needle ? true : `${item.label} ${item.keywords ?? ''} ${item.hint ?? ''}`.toLowerCase().includes(needle)
      )
    }))
    .filter((group) => group.items.length > 0)
  const flat = filtered.flatMap((group) => group.items)

  React.useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [open])

  React.useEffect(() => {
    setIndex(0)
  }, [query])

  const execute = async (item: CommandItem | undefined): Promise<void> => {
    if (!item) return
    onOpenChange(false)
    try {
      await item.run()
    } catch (error) {
      toast({ title: '操作失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className='fixed inset-0 z-[80] bg-black/20 backdrop-blur-[2px] transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0' />
        <DialogPrimitive.Popup className='fixed left-1/2 top-[16%] z-[90] w-[min(560px,calc(100vw-48px))] -translate-x-1/2 overflow-hidden rounded-[14px] border border-line bg-surface shadow-pop outline-none transition-[transform,opacity] duration-200 data-[starting-style]:-translate-y-1 data-[starting-style]:opacity-0 data-[ending-style]:-translate-y-1 data-[ending-style]:opacity-0'>
          <DialogPrimitive.Title className='sr-only'>命令面板</DialogPrimitive.Title>
          <DialogPrimitive.Description className='sr-only'>搜索页面和快捷操作</DialogPrimitive.Description>
          <div className='flex items-center gap-2.5 border-b border-line px-4'>
            <Icons.search className='size-4 shrink-0 text-faint' />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setIndex((value) => (flat.length ? (value + 1) % flat.length : 0))
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setIndex((value) => (flat.length ? (value - 1 + flat.length) % flat.length : 0))
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  void execute(flat[index])
                }
              }}
              placeholder='搜索页面或操作…'
              className='h-12 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-faint'
            />
            <kbd className='rounded-[4px] border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-faint'>esc</kbd>
          </div>
          <div className='max-h-[360px] overflow-y-auto p-1.5'>
            {filtered.length === 0 ? (
              <p className='px-3 py-8 text-center text-[12px] text-faint'>没有匹配的结果</p>
            ) : (
              filtered.map((group) => (
                <div key={group.label} className='mb-1'>
                  <p className='px-2.5 pb-1 pt-2 text-[10.5px] font-medium text-faint'>{group.label}</p>
                  {group.items.map((item) => {
                    const flatIndex = flat.indexOf(item)
                    const active = flatIndex === index
                    const Icon = item.icon
                    return (
                      <button
                        key={item.label}
                        type='button'
                        onMouseEnter={() => setIndex(flatIndex)}
                        onClick={() => void execute(item)}
                        className={cn(
                          'flex h-9 w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[12.5px]',
                          active ? 'bg-accent-soft text-accent-text' : 'text-text hover:bg-surface-2'
                        )}
                      >
                        <Icon className={cn('size-4', active ? 'text-accent-text' : 'text-faint')} />
                        <span className='flex-1 truncate'>{item.label}</span>
                        {item.hint ? <span className='truncate text-[11px] text-faint'>{item.hint}</span> : null}
                        {active ? <span className='font-mono text-[10px] text-faint'>↵</span> : null}
                      </button>
                    )
                  })}
                </div>
              ))
            )}
          </div>
          <div className='flex items-center gap-3 border-t border-line bg-surface-2/50 px-4 py-2 text-[10.5px] text-faint'>
            <span>↑↓ 选择</span>
            <span>↵ 打开</span>
            <span className='ml-auto'>⌘K</span>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
