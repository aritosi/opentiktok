import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'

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
  StatusPill
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatCount, formatDate } from '@/lib/utils'

export function OverviewPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const accountId = bootstrap.data?.activeAccountId ?? null
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)

  const videos = useQuery({
    queryKey: qk.videos(accountId),
    queryFn: () => call(api.contents.list({ count: 6 })),
    enabled: loggedIn,
    retry: false
  })

  const jobs = useQuery({
    queryKey: qk.jobs({ overview: true }),
    queryFn: () => call(api.jobs.list({ limit: 5 })),
    refetchInterval: 8000
  })

  const account = dashboard.data?.account ?? bootstrap.data?.accounts.find((item) => item.id === accountId) ?? null
  const auth = dashboard.data?.auth
  const pending = dashboard.data?.pending
  const cli = bootstrap.data?.cli
  const profile = dashboard.data?.profile

  return (
    <div className='space-y-6'>
      <PageHeader
        eyebrow={new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
        title='总览'
        description='打开应用先回答三件事：当前是谁、今天要处理什么、有没有结果待确认的操作。'
        actions={
          <>
            <Button variant='secondary' onClick={() => navigate('/comments')} disabled={!loggedIn}>
              <Icons.comment className='size-3.5' /> 处理评论
            </Button>
            <Button variant='primary' onClick={() => navigate('/publish')}>
              <Icons.publish className='size-3.5' /> 发布视频
            </Button>
          </>
        }
      />

      {pending && pending.unknownJobs + pending.awaitingApproval > 0 ? (
        <Alert
          tone='warn'
          title={`有 ${pending.unknownJobs + pending.awaitingApproval} 个操作需要处理`}
          action={
            <Button size='sm' variant='secondary' onClick={() => navigate('/jobs')}>
              去任务中心
            </Button>
          }
        >
          {pending.unknownJobs > 0 ? `${pending.unknownJobs} 个结果待确认，只可只读对账。` : ''}
          {pending.awaitingApproval > 0 ? `${pending.awaitingApproval} 个等待确认。` : ''}
        </Alert>
      ) : null}

      <div className='grid items-start gap-4 lg:grid-cols-[1.5fr_1fr]'>
        <Card className='overflow-hidden'>
          <div className='flex items-start gap-4 p-5'>
            <AvatarBubble name={account?.nickname ?? account?.label} size={48} />
            <div className='min-w-0 flex-1'>
              <div className='flex flex-wrap items-center gap-2'>
                <h2 className='truncate text-[16px] font-semibold tracking-[-0.02em]'>
                  {account?.nickname ?? account?.label ?? '未登录账号'}
                </h2>
                {auth?.loggedIn ? <Badge tone='success'>已授权</Badge> : <Badge tone='outline'>未登录</Badge>}
                {auth?.reauthorizationRequired ? <Badge tone='warn'>需重新授权</Badge> : null}
              </div>
              <p className='mt-0.5 truncate text-[12px] text-muted'>
                {profile?.signature ?? (account?.openIdMasked ? `open_id ${account.openIdMasked}` : '登录后查看账号资料')}
              </p>
              <div className='mt-3 flex flex-wrap items-center gap-5'>
                <div>
                  <p className='text-[10px] text-faint'>粉丝数</p>
                  <p className='text-[15px] font-semibold tabular-nums'>
                    {dashboard.isLoading ? '—' : dashboard.data?.followerCount === null ? '—' : formatCount(dashboard.data?.followerCount)}
                  </p>
                </div>
                <div>
                  <p className='text-[10px] text-faint'>登录状态</p>
                  <p className='text-[12px] font-medium'>
                    {auth?.loggedIn ? '有效' : auth ? '需要登录' : '未检查'}
                  </p>
                </div>
                <div>
                  <p className='text-[10px] text-faint'>能力</p>
                  <p className='text-[12px] font-medium'>
                    {cli?.writesEnabled ? '只读 + 写入' : '只读'}
                  </p>
                </div>
              </div>
              {dashboard.data?.followerError ? (
                <p className='mt-2 text-[11px] text-warn'>粉丝数读取失败：{dashboard.data.followerError}</p>
              ) : null}
            </div>
            <div className='hidden shrink-0 flex-col gap-1.5 sm:flex'>
              {auth?.loggedIn ? (
                <Button size='sm' variant='secondary' onClick={() => navigate('/contents')}>
                  作品库
                </Button>
              ) : (
                <Button size='sm' variant='primary' onClick={() => setLoginOpen(true)}>
                  扫码登录
                </Button>
              )}
              <Button size='sm' variant='ghost' onClick={() => navigate('/settings')}>
                账号设置
              </Button>
            </div>
          </div>
          {auth?.missingScopes?.length ? (
            <div className='border-t border-line bg-warn-soft/50 px-5 py-2.5 text-[11.5px] text-warn'>
              部分能力缺少授权：{auth.missingScopes.length} 项。仅在对应操作处提示，不强制重登。
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeader title='今天需要处理' description='按优先级列出未完成任务。' />
          <div className='divide-y divide-line'>
            <TodoRow
              icon={Icons.warning}
              label='结果待确认'
              value={pending?.unknownJobs ?? 0}
              tone={pending?.unknownJobs ? 'warn' : 'neutral'}
              onClick={() => navigate('/jobs')}
            />
            <TodoRow
              icon={Icons.help}
              label='等待确认'
              value={pending?.awaitingApproval ?? 0}
              tone={pending?.awaitingApproval ? 'accent' : 'neutral'}
              onClick={() => navigate('/jobs')}
            />
            <TodoRow
              icon={Icons.spinner}
              label='执行中'
              value={pending?.running ?? 0}
              tone='neutral'
              onClick={() => navigate('/jobs')}
            />
          </div>
        </Card>
      </div>

      <div className='grid items-start gap-4 lg:grid-cols-[1.5fr_1fr]'>
        <Card>
          <CardHeader
            title='最近作品'
            description={videos.error ? '读取失败，可重试' : '最近 6 条，点击进入作品库。'}
            action={
              <Button size='sm' variant='ghost' onClick={() => navigate('/contents')} disabled={!loggedIn}>
                全部 <Icons.chevronRight className='size-3.5' />
              </Button>
            }
          />
          {!loggedIn ? (
            <EmptyState icon={Icons.lock} title='登录后查看作品' description='作品读取需要有效授权。' className='py-10' />
          ) : videos.isLoading ? (
            <div className='grid gap-3 p-5 sm:grid-cols-2'>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className='flex gap-3'>
                  <Skeleton className='h-16 w-28 shrink-0' />
                  <div className='flex-1 space-y-2 pt-1'>
                    <Skeleton className='h-3 w-3/4' />
                    <Skeleton className='h-3 w-1/2' />
                  </div>
                </div>
              ))}
            </div>
          ) : videos.error ? (
            <div className='p-5'>
              <Alert tone='danger' title='作品读取失败'>
                {videos.error instanceof Error ? videos.error.message : String(videos.error)}
                <Button size='sm' variant='secondary' className='mt-2' onClick={() => void videos.refetch()}>
                  重试
                </Button>
              </Alert>
            </div>
          ) : videos.data && videos.data.items.length === 0 ? (
            <EmptyState title='还没有作品' description='发布一条视频后，这里会出现最近作品。' />
          ) : (
            <div className='divide-y divide-line'>
              {videos.data?.items.map((video) => (
                <button
                  key={video.videoId}
                  type='button'
                  onClick={() => navigate('/contents')}
                  className='flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2/60'
                >
                  <CoverPlaceholder className='h-14 w-24 shrink-0' />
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
                    </p>
                  </div>
                  <span className='hidden font-mono text-[10.5px] text-faint sm:block'>…{video.videoId.slice(-6)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title='最近任务'
            description='所有写操作都可追溯。'
            action={
              <Button size='sm' variant='ghost' onClick={() => navigate('/jobs')}>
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
                  onClick={() => navigate('/jobs')}
                  className='flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-surface-2/60'
                >
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-[12px] text-text'>{job.title}</p>
                    <p className='mt-0.5 text-[10.5px] text-faint'>{formatDate(job.createdAt)} · {job.accountLabel ?? '—'}</p>
                  </div>
                  <StatusPill status={job.status} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState icon={Icons.jobs} title='还没有任务' description='发布或回复后会在这里出现任务时间线。' className='py-10' />
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title='能力状态' description='能力由 CLI 版本、命令树、scope 与服务端准入共同决定。' />
        <div className='grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4'>
          <Capability label='只读查询' ok={Boolean(cli?.found)} note={cli?.found ? '账户、作品、评论、搜索、历史' : '未检测到 CLI'} />
          <Capability label='写操作' ok={Boolean(cli?.writesEnabled) && Boolean(auth?.loggedIn)} note={cli?.writesEnabled ? (auth?.loggedIn ? '投稿 / 评论 / 分身' : '需要登录') : '版本或协议受限'} />
          <Capability label='AI 分身' ok={Boolean(cli?.found) && !cli?.missingCommands.includes('avatar')} note='人设、音色、场景' />
          <Capability label='自建 Agent' ok={Boolean(cli?.found) && !cli?.missingCommands.includes('high-code-avatar')} note='代码包上传与发布' />
        </div>
      </Card>
    </div>
  )
}

function TodoRow({
  icon: Icon,
  label,
  value,
  tone,
  onClick
}: {
  icon: React.ElementType
  label: string
  value: number
  tone: 'neutral' | 'warn' | 'accent'
  onClick: () => void
}) {
  return (
    <button type='button' onClick={onClick} className='flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2/60'>
      <Icon
        className={cn(
          'size-4',
          tone === 'warn' ? 'text-warn' : tone === 'accent' ? 'text-accent-text' : 'text-faint'
        )}
      />
      <span className='flex-1 text-[12px] text-text'>{label}</span>
      <span
        className={cn(
          'min-w-6 rounded-[6px] px-1.5 text-center text-[11px] font-medium tabular-nums',
          value > 0 ? (tone === 'warn' ? 'bg-warn-soft text-warn' : tone === 'accent' ? 'bg-accent-soft text-accent-text' : 'bg-surface-2 text-muted') : 'text-faint'
        )}
      >
        {value}
      </span>
      <Icons.chevronRight className='size-3.5 text-faint' />
    </button>
  )
}

function Capability({ label, ok, note }: { label: string; ok: boolean; note: string }) {
  return (
    <div className='rounded-[10px] border border-line px-3.5 py-3'>
      <div className='flex items-center gap-2'>
        <span className={cn('size-1.5 rounded-full', ok ? 'bg-success' : 'bg-line-strong')} />
        <p className='text-[12px] font-medium text-text'>{label}</p>
        <Badge tone={ok ? 'success' : 'neutral'} className='ml-auto'>
          {ok ? '可用' : '受限'}
        </Badge>
      </div>
      <p className='mt-1.5 text-[11px] leading-4 text-faint'>{note}</p>
    </div>
  )
}
