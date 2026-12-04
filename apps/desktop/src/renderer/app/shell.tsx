import * as React from 'react'
import { NavLink, Outlet, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap } from '@/app/hooks'
import { useUi } from '@/app/store'
import { t } from '@/i18n/zh-CN'
import { AvatarBubble, Badge, Button, IconButton, Spinner } from '@/components/ui'
import { Icons } from '@/components/icons'
import { AccountDialog, WorkspaceDialog } from '@/components/account-dialog'
import { LoginDialog } from '@/components/login-dialog'
import { cn } from '@/lib/utils'

const NAV: {
  group: string
  items: { to: string; label: string; icon: React.ElementType; short: string }[]
}[] = [
  {
    group: t.groups.work,
    items: [
      { to: '/', label: t.nav.overview, icon: Icons.dashboard, short: '总览' },
      { to: '/publish', label: t.nav.publish, icon: Icons.publish, short: '发布' }
    ]
  },
  {
    group: t.groups.content,
    items: [
      { to: '/contents', label: t.nav.contents, icon: Icons.video, short: '作品' },
      { to: '/comments', label: t.nav.comments, icon: Icons.comment, short: '评论' },
      { to: '/discover', label: t.nav.discover, icon: Icons.search, short: '搜索' },
      { to: '/history', label: t.nav.history, icon: Icons.history, short: '历史' }
    ]
  },
  {
    group: t.groups.account,
    items: [
      { to: '/avatar', label: t.nav.avatar, icon: Icons.avatar, short: '分身' },
      { to: '/avatar/code', label: t.nav.agent, icon: Icons.code, short: 'Agent' }
    ]
  },
  {
    group: t.groups.system,
    items: [
      { to: '/jobs', label: t.nav.jobs, icon: Icons.jobs, short: '任务' },
      { to: '/settings', label: t.nav.settings, icon: Icons.settings, short: '设置' }
    ]
  }
]

const TITLES: Record<string, string> = {
  '/': t.nav.overview,
  '/setup': '初始化',
  '/publish': t.nav.publish,
  '/contents': t.nav.contents,
  '/comments': t.nav.comments,
  '/discover': t.nav.discover,
  '/history': t.nav.history,
  '/avatar': t.nav.avatar,
  '/avatar/code': t.nav.agent,
  '/jobs': t.nav.jobs,
  '/settings': t.nav.settings
}

function useJobsPulse() {
  return useQuery({
    queryKey: qk.jobs({ pulse: true }),
    queryFn: () => call(api.jobs.list({ limit: 80 })),
    refetchInterval: 5000,
    staleTime: 3000
  })
}

export function Shell() {
  const bootstrap = useBootstrap()
  const location = useLocation()
  const navigate = useNavigate()
  const collapsed = useUi((state) => state.sidebarCollapsed)
  const setCollapsed = useUi((state) => state.setSidebarCollapsed)
  const setAccountOpen = useUi((state) => state.setAccountDialogOpen)
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const [workspaceOpen, setWorkspaceOpen] = React.useState(false)
  const mainRef = React.useRef<HTMLElement | null>(null)
  const [hydrated, setHydrated] = React.useState(false)

  React.useEffect(() => {
    if (bootstrap.data && !hydrated) {
      setCollapsed(bootstrap.data.settings.sidebarCollapsed)
      setHydrated(true)
    }
  }, [bootstrap.data, hydrated, setCollapsed])

  React.useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [location.pathname])

  const jobs = useJobsPulse()
  const pulse = React.useMemo(() => {
    const list = jobs.data ?? []
    const unknown = list.filter((job) => job.status === 'unknown').length
    const running = list.filter((job) => job.status === 'running' || job.status === 'queued').length
    const awaiting = list.filter((job) => job.status === 'awaiting_approval').length
    return { unknown, running, awaiting, total: unknown + running + awaiting }
  }, [jobs.data])

  if (bootstrap.isLoading) {
    return (
      <div className='flex h-full items-center justify-center bg-bg'>
        <div className='flex flex-col items-center gap-3'>
          <div className='flex size-10 items-center justify-center rounded-[12px] bg-text text-[15px] font-semibold text-surface'>
            抖
          </div>
          <div className='flex items-center gap-2 text-[12px] text-muted'>
            <Spinner /> 正在准备本地工作台…
          </div>
        </div>
      </div>
    )
  }

  if (bootstrap.isError) {
    return (
      <div className='flex h-full items-center justify-center bg-bg px-8'>
        <div className='max-w-md rounded-[12px] border border-line bg-surface p-6 text-center'>
          <Icons.warning className='mx-auto mb-2 size-6 text-danger' />
          <p className='text-[14px] font-medium'>工作台初始化失败</p>
          <p className='mt-1 text-[12px] text-muted'>
            {bootstrap.error instanceof Error ? bootstrap.error.message : String(bootstrap.error)}
          </p>
          <Button className='mt-4' variant='primary' onClick={() => void bootstrap.refetch()}>
            重试
          </Button>
        </div>
      </div>
    )
  }

  const data = bootstrap.data!
  const account = data.accounts.find((item) => item.id === data.activeAccountId) ?? null
  const cli = data.cli
  const path = location.pathname
  const needsSetup = !cli.found && path !== '/setup' && path !== '/settings'

  if (needsSetup) {
    return <Navigate to='/setup' replace />
  }

  const activeTitle = TITLES[path] ?? (path.startsWith('/avatar/code') ? TITLES['/avatar/code'] : t.appName)

  return (
    <div className='flex h-full min-h-0 bg-bg'>
      <aside
        className={cn(
          'flex shrink-0 flex-col border-r border-line bg-[var(--wb-sidebar)] backdrop-blur-xl transition-[width] duration-[var(--motion-state)]',
          collapsed ? 'w-[66px]' : 'w-[228px]'
        )}
      >
        <div className='drag h-[52px] shrink-0' />
        <div className={cn('no-drag flex items-center gap-2 px-3 pb-3', collapsed && 'justify-center px-2')}>
          <div className='flex size-[22px] shrink-0 items-center justify-center rounded-[6px] bg-text text-[11px] font-semibold text-surface'>
            抖
          </div>
          {!collapsed ? (
            <div className='min-w-0'>
              <p className='truncate text-[12.5px] font-semibold tracking-[-0.01em] text-text'>{t.appName}</p>
              <p className='truncate text-[10px] text-faint'>v{data.appVersion} · 本地优先</p>
            </div>
          ) : null}
          {!collapsed ? (
            <IconButton label='收起侧栏' className='ml-auto' onClick={() => setCollapsed(true)}>
              <Icons.chevronLeft className='size-3.5' />
            </IconButton>
          ) : null}
        </div>

        <div className={cn('no-drag px-2.5 pb-3', collapsed && 'px-2')}>
          <button
            type='button'
            onClick={() => setWorkspaceOpen(true)}
            title={data.workspace.name}
            className={cn(
              'flex w-full items-center gap-2 rounded-[8px] border border-line bg-surface px-2 py-1.5 text-left hover:border-line-strong',
              collapsed && 'justify-center border-transparent bg-transparent px-0'
            )}
          >
            <Icons.database className='size-3.5 shrink-0 text-faint' />
            {!collapsed ? (
              <>
                <span className='min-w-0 flex-1 truncate text-[12px] text-text'>{data.workspace.name}</span>
                <Icons.chevronDown className='size-3 shrink-0 text-faint' />
              </>
            ) : null}
          </button>
        </div>

        <nav className='no-drag min-h-0 flex-1 overflow-y-auto px-2 pb-3'>
          {NAV.map((group) => (
            <div key={group.group} className='mb-3'>
              {!collapsed ? (
                <p className='mb-1 px-2 text-[10px] font-medium uppercase tracking-[0.08em] text-faint'>{group.group}</p>
              ) : null}
              <div className='space-y-0.5'>
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    title={item.label}
                    className={({ isActive }) =>
                      cn(
                        'group flex h-[30px] items-center gap-2.5 rounded-[7px] px-2 text-[12.5px] transition-colors',
                        collapsed && 'justify-center px-0',
                        isActive
                          ? 'bg-accent-soft font-medium text-accent-text'
                          : 'text-muted hover:bg-surface-2 hover:text-text'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon className={cn('size-[16px] shrink-0', isActive ? 'text-accent-text' : 'text-faint group-hover:text-muted')} />
                        {!collapsed ? <span className='truncate'>{item.label}</span> : null}
                        {!collapsed && item.to === '/jobs' && pulse.total > 0 ? (
                          <span className='ml-auto rounded-[5px] bg-warn-soft px-1.5 text-[10px] font-medium text-warn'>
                            {pulse.total}
                          </span>
                        ) : null}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className={cn('no-drag border-t border-line px-2.5 py-3', collapsed && 'px-2')}>
          {collapsed ? (
            <button
              type='button'
              onClick={() => setCollapsed(false)}
              className='flex w-full items-center justify-center rounded-[7px] py-1.5 text-faint hover:bg-surface-2 hover:text-text'
              title='展开侧栏'
            >
              <Icons.chevronRight className='size-4' />
            </button>
          ) : (
            <button
              type='button'
              onClick={() => navigate('/setup')}
              className='flex w-full items-center gap-2 rounded-[7px] px-1.5 py-1.5 text-left hover:bg-surface-2'
            >
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  !cli.found ? 'bg-danger' : cli.writesEnabled ? 'bg-success' : 'bg-warn'
                )}
              />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-[11.5px] text-text'>
                  {cli.found ? `CLI ${cli.version ?? '版本未知'}` : '未检测到 CLI'}
                </span>
                <span className='block truncate text-[10px] text-faint'>
                  {cli.demo ? '演示模式' : cli.writesEnabled ? '可读可写' : '只读 / 写受限'}
                </span>
              </span>
              <Icons.chevronRight className='size-3 text-faint' />
            </button>
          )}
        </div>
      </aside>

      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='drag flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-[var(--wb-titlebar)] px-5 backdrop-blur-xl'>
          <div className='no-drag flex min-w-0 items-center gap-2'>
            <span className='text-[12px] font-medium text-text'>{activeTitle}</span>
            {cli.demo ? <Badge tone='outline'>演示 CLI</Badge> : null}
            {cli.found && !cli.writesEnabled ? <Badge tone='warn'>写操作受限</Badge> : null}
          </div>
          <div className='no-drag ml-auto flex items-center gap-2'>
            {pulse.total > 0 ? (
              <button
                type='button'
                onClick={() => navigate('/jobs')}
                className='flex h-7 items-center gap-1.5 rounded-[7px] border border-line bg-surface px-2 text-[11px] text-muted hover:border-line-strong'
              >
                {pulse.running > 0 ? <Icons.spinner className='size-3 wb-spin text-accent-text' /> : <Icons.warning className='size-3 text-warn' />}
                <span>
                  {pulse.running > 0 ? `${pulse.running} 个执行中` : `${pulse.total} 个待处理`}
                </span>
              </button>
            ) : null}
            <button
              type='button'
              onClick={() => setAccountOpen(true)}
              className='flex h-8 items-center gap-2 rounded-[8px] px-1.5 hover:bg-surface-2'
            >
              <AvatarBubble name={account?.nickname ?? account?.label} size={24} />
              <span className='max-w-[140px] truncate text-[12px] text-text'>
                {account?.nickname ?? account?.label ?? '未登录账号'}
              </span>
              <Icons.chevronDown className='size-3 text-faint' />
            </button>
            {!account?.loggedIn ? (
              <Button size='sm' variant='primary' onClick={() => setLoginOpen(true)}>
                登录
              </Button>
            ) : null}
          </div>
        </header>

        <main ref={mainRef} className='min-h-0 flex-1 overflow-y-auto'>
          <div key={path} className='wb-page-enter mx-auto w-full max-w-[1120px] px-8 pb-20 pt-6'>
            <Outlet />
          </div>
        </main>
      </div>

      <AccountDialog />
      <WorkspaceDialog open={workspaceOpen} onOpenChange={setWorkspaceOpen} />
      <LoginDialog />
    </div>
  )
}
