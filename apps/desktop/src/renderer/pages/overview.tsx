import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import {
  Alert,
  AvatarBubble,
  Badge,
  Button,
  Card,
  CardHeader,
  CoverPlaceholder,
  EmptyState,
  PageHeader,
  Skeleton,
  StatusPill,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { formatCount, formatDate, formatDateTime } from '@/lib/utils'

const QUICK_TASKS = [
  { label: '分析近期作品', prompt: '分析我最近发布的十条作品，指出表现最好和最差的原因。' },
  { label: '账号表现', prompt: '看看我的账号最近表现怎么样，用真实数据给出诊断。' },
  { label: '总结评论', prompt: '总结一下我最近收到的评论，并找出值得优先回复的。' },
  { label: '生成选题', prompt: '根据我的历史作品风格，策划五个新选题。' }
]

export function OverviewPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const accountId = bootstrap.data?.activeAccountId ?? null
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)
  const [prompt, setPrompt] = React.useState('')
  const [refreshing, setRefreshing] = React.useState(false)

  const videos = useQuery({
    queryKey: qk.videos(accountId),
    queryFn: () => call(api.contents.list({ count: 6 })),
    enabled: loggedIn,
    retry: false
  })

  const sync = useQuery({
    queryKey: qk.sync,
    queryFn: () => call(api.sync.status()),
    enabled: loggedIn,
    refetchInterval: (query) => (query.state.data?.state === 'running' ? 2500 : 30_000)
  })

  const jobs = useQuery({
    queryKey: qk.jobs({ overview: true }),
    queryFn: () => call(api.jobs.list({ limit: 5 })),
    refetchInterval: 8000
  })

  const account = dashboard.data?.account ?? bootstrap.data?.accounts.find((item) => item.id === accountId) ?? null
  const auth = dashboard.data?.auth
  const pending = dashboard.data?.pending
  const profile = dashboard.data?.profile
  const pendingTotal = (pending?.unknownJobs ?? 0) + (pending?.awaitingApproval ?? 0)
  const syncStatus = sync.data ?? dashboard.data?.sync

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      const status = await call(api.sync.refresh({ force: true }))
      if (status.state === 'error') {
        toast({ title: '同步未完全成功', description: status.lastError ?? undefined, tone: 'error' })
      } else {
        toast({ title: '账号数据已刷新', tone: 'success' })
      }
      await queryClient.invalidateQueries({ queryKey: qk.dashboard })
      await queryClient.invalidateQueries({ queryKey: qk.videos(accountId) })
      await queryClient.invalidateQueries({ queryKey: qk.sync })
    } catch (error) {
      toast({ title: '刷新失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setRefreshing(false)
    }
  }

  const ask = (text: string): void => {
    const value = text.trim()
    if (!value) return
    navigate(`/agent?prompt=${encodeURIComponent(value)}`)
  }

  return (
    <div className='space-y-5'>
      <PageHeader
        eyebrow={new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
        title='总览'
        actions={
          loggedIn ? (
            <>
              <Button variant='secondary' onClick={() => void refresh()} isLoading={refreshing}>
                <Icons.refresh className='size-3.5' /> 刷新
              </Button>
              <Button variant='primary' onClick={() => navigate('/create')}>
                <Icons.pen className='size-3.5' /> 创作
              </Button>
            </>
          ) : null
        }
      />

      {pendingTotal > 0 ? (
        <Alert
          tone='warn'
          title={`${pendingTotal} 个操作需要你处理`}
          action={
            <Button size='sm' variant='secondary' onClick={() => navigate('/agent?tab=automation')}>
              查看
            </Button>
          }
        >
          {pending?.unknownJobs ? `${pending.unknownJobs} 个结果待确认。` : ''}
          {pending?.awaitingApproval ? `${pending.awaitingApproval} 个等待确认。` : ''}
        </Alert>
      ) : null}

      {loggedIn ? (
        <Card className='overflow-hidden'>
          <div className='p-5'>
            <div className='flex items-center gap-2 text-[12px] text-muted'>
              <span className='flex size-5 items-center justify-center rounded-[6px] bg-text text-[9px] font-semibold text-surface'>
                A
              </span>
              今天想让 Agent 帮你做什么？
            </div>
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault()
                  ask(prompt)
                }
              }}
              rows={2}
              placeholder='例如：分析最近十条作品，找出表现最好的三条，并策划五个新选题。'
              className='mt-3 w-full resize-none bg-transparent text-[14px] leading-6 text-text outline-none placeholder:text-faint'
            />
            <div className='mt-3 flex flex-wrap items-center gap-1.5'>
              {QUICK_TASKS.map((task) => (
                <button
                  key={task.label}
                  type='button'
                  onClick={() => ask(task.prompt)}
                  className='rounded-full border border-line px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:border-line-strong hover:text-text'
                >
                  {task.label}
                </button>
              ))}
              <span className='ml-auto text-[10.5px] text-faint'>⌘↵ 发送</span>
              <Button size='sm' variant='primary' onClick={() => ask(prompt)} disabled={!prompt.trim()}>
                交给 Agent
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      <Card>
        <div className='flex flex-col gap-5 p-5 sm:flex-row sm:items-start'>
          <AvatarBubble
            name={profile?.nickname ?? account?.nickname ?? account?.label}
            src={profile?.avatarUrl ?? account?.avatarUrl}
            size={52}
          />
          <div className='min-w-0 flex-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <h2 className='truncate text-[17px] font-semibold tracking-[-0.02em]'>
                {profile?.nickname ?? account?.nickname ?? account?.label ?? '未连接账号'}
              </h2>
              {auth?.loggedIn ? <Badge tone='success'>已连接</Badge> : <Badge tone='outline'>未连接</Badge>}
              {profile?.uniqueId ? <span className='text-[11.5px] text-faint'>抖音号 {profile.uniqueId}</span> : null}
              {auth?.reauthorizationRequired ? <Badge tone='warn'>需要重新授权</Badge> : null}
            </div>
            <p className='mt-1 line-clamp-1 text-[12px] text-muted'>
              {profile?.signature ?? (account?.openIdMasked ? `open_id ${account.openIdMasked}` : '连接后查看账号资料')}
            </p>
            <div className='mt-4 flex flex-wrap items-baseline gap-x-7 gap-y-3'>
              <Stat label='粉丝' value={profile?.followerCount ?? dashboard.data?.followerCount} />
              <Stat label='关注' value={profile?.followingCount} />
              <Stat label='获赞' value={profile?.totalFavorited} />
              <Stat label='作品' value={profile?.awemeCount} />
              <div>
                <p className='text-[11px] text-faint'>同步</p>
                <p className='text-[12px] font-medium'>
                  {syncStatus?.state === 'running'
                    ? '正在同步…'
                    : syncStatus?.lastSyncedAt
                      ? formatDateTime(syncStatus.lastSyncedAt)
                      : '尚未同步'}
                </p>
                {syncStatus && syncStatus.remoteVideoCount !== null && syncStatus.remoteVideoCount !== syncStatus.videoCount ? (
                  <p className='mt-0.5 text-[10px] text-faint'>
                    已同步 {syncStatus.videoCount} / {syncStatus.remoteVideoCount}
                  </p>
                ) : null}
              </div>
            </div>
            {syncStatus?.state === 'error' && syncStatus.lastError ? (
              <p className='mt-3 text-[11px] text-danger'>同步提示：{syncStatus.lastError}</p>
            ) : null}
          </div>
          <div className='flex shrink-0 gap-1.5'>
            {auth?.loggedIn ? (
              <>
                {auth.reauthorizationRequired ? (
                  <Button size='sm' variant='primary' onClick={() => setLoginOpen(true)}>
                    重新连接
                  </Button>
                ) : (
                  <Button size='sm' variant='secondary' onClick={() => navigate('/contents')}>
                    全部作品
                  </Button>
                )}
              </>
            ) : (
              <Button size='sm' variant='primary' onClick={() => setLoginOpen(true)}>
                扫码连接
              </Button>
            )}
            <Button size='sm' variant='ghost' onClick={() => navigate('/settings')}>
              账号
            </Button>
          </div>
        </div>
        {auth?.missingScopes?.length ? (
          <div className='border-t border-line bg-warn-soft/40 px-5 py-2.5 text-[11.5px] text-warn'>
            部分功能尚未授权，使用时会提示重新连接。
          </div>
        ) : null}
      </Card>

      <div className='grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]'>
        <Card>
          <CardHeader
            title='最近作品'
            action={
              <div className='flex items-center gap-1'>
                <Button size='sm' variant='ghost' onClick={() => void videos.refetch()} isLoading={videos.isFetching}>
                  <Icons.refresh className='size-3.5' />
                </Button>
                <Button size='sm' variant='ghost' onClick={() => navigate('/contents')} disabled={!loggedIn}>
                  全部 <Icons.chevronRight className='size-3.5' />
                </Button>
              </div>
            }
          />
          {!loggedIn ? (
            <EmptyState icon={Icons.lock} title='连接后查看作品' className='py-12' />
          ) : videos.isLoading ? (
            <div className='space-y-3 p-5'>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className='flex items-center gap-3'>
                  <Skeleton className='h-14 w-24 shrink-0' />
                  <div className='flex-1 space-y-2'>
                    <Skeleton className='h-3 w-3/4' />
                    <Skeleton className='h-3 w-1/3' />
                  </div>
                </div>
              ))}
            </div>
          ) : videos.error ? (
            <div className='p-5'>
              <Alert tone='danger' title='作品读取失败'>
                <Button size='sm' variant='secondary' className='mt-2' onClick={() => void videos.refetch()}>
                  重试
                </Button>
              </Alert>
            </div>
          ) : videos.data && videos.data.items.length === 0 ? (
            <EmptyState
              title='还没有作品'
              description='同步完成后，这里会显示账号真实发布的作品。'
              action={
                <Button size='sm' variant='secondary' onClick={() => void refresh()} isLoading={refreshing}>
                  刷新数据
                </Button>
              }
            />
          ) : (
            <div className='divide-y divide-line'>
              {videos.data?.items.map((video) => (
                <button
                  key={video.videoId}
                  type='button'
                  onClick={() => navigate(`/contents?video=${video.videoId}`)}
                  className='wb-list-row flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2/60'
                >
                  <CoverPlaceholder className='h-14 w-24 shrink-0' src={video.coverUrl} alt={video.title} />
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-[12.5px] font-medium text-text'>{video.title || '（无标题）'}</p>
                    <p className='mt-1 flex items-center gap-3 text-[11px] text-faint'>
                      <span>{formatDate(video.createTime)}</span>
                      <span className='inline-flex items-center gap-1'>
                        <Icons.heart className='size-3' /> {formatCount(video.stats.digg)}
                      </span>
                      <span className='inline-flex items-center gap-1'>
                        <Icons.comment className='size-3' /> {formatCount(video.stats.comment)}
                      </span>
                      <span className='inline-flex items-center gap-1'>
                        <Icons.bookmark className='size-3' /> {formatCount(video.stats.collect ?? 0)}
                      </span>
                    </p>
                  </div>
                  <Icons.chevronRight className='size-3.5 text-faint' />
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title='最近任务'
            action={
              <Button size='sm' variant='ghost' onClick={() => navigate('/agent?tab=automation')}>
                全部 <Icons.chevronRight className='size-3.5' />
              </Button>
            }
          />
          {jobs.isLoading ? (
            <div className='space-y-2 p-4'>
              <Skeleton className='h-9' />
              <Skeleton className='h-9' />
              <Skeleton className='h-9' />
            </div>
          ) : jobs.data && jobs.data.length > 0 ? (
            <div className='divide-y divide-line'>
              {jobs.data.map((job) => (
                <button
                  key={job.id}
                  type='button'
                  onClick={() => navigate('/agent?tab=automation')}
                  className='wb-list-row flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-surface-2/60'
                >
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-[12px] text-text'>{job.title}</p>
                    <p className='mt-0.5 text-[10.5px] text-faint'>{formatDate(job.createdAt)}</p>
                  </div>
                  <StatusPill status={job.status} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState icon={Icons.jobs} title='还没有任务' description='发布或回复后会显示在这里。' className='py-12' />
          )}
        </Card>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div>
      <p className='text-[11px] text-faint'>{label}</p>
      <p className='text-[18px] font-semibold tabular-nums tracking-[-0.02em]'>
        {value === null || value === undefined ? '—' : formatCount(value)}
      </p>
    </div>
  )
}
