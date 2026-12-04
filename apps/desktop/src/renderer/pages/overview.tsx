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
import { formatCount, formatDate } from '@/lib/utils'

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
  const profile = dashboard.data?.profile
  const pendingTotal = (pending?.unknownJobs ?? 0) + (pending?.awaitingApproval ?? 0)

  return (
    <div className='space-y-5'>
      <PageHeader
        eyebrow={new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
        title='总览'
        actions={
          loggedIn ? (
            <>
              <Button variant='secondary' onClick={() => navigate('/comments')}>
                <Icons.comment className='size-3.5' /> 评论
              </Button>
              <Button variant='primary' onClick={() => navigate('/publish')}>
                <Icons.publish className='size-3.5' /> 发布视频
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
            <Button size='sm' variant='secondary' onClick={() => navigate('/jobs')}>
              查看
            </Button>
          }
        >
          {pending?.unknownJobs ? `${pending.unknownJobs} 个结果待确认。` : ''}
          {pending?.awaitingApproval ? `${pending.awaitingApproval} 个等待确认。` : ''}
        </Alert>
      ) : null}

      <Card>
        <div className='flex flex-col gap-5 p-5 sm:flex-row sm:items-start'>
          <AvatarBubble name={account?.nickname ?? account?.label} size={52} />
          <div className='min-w-0 flex-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <h2 className='truncate text-[17px] font-semibold tracking-[-0.02em]'>
                {account?.nickname ?? account?.label ?? '未连接账号'}
              </h2>
              {auth?.loggedIn ? (
                <Badge tone='success'>已连接</Badge>
              ) : (
                <Badge tone='outline'>未连接</Badge>
              )}
              {auth?.reauthorizationRequired ? <Badge tone='warn'>需要重新授权</Badge> : null}
            </div>
            <p className='mt-1 line-clamp-1 text-[12px] text-muted'>
              {profile?.signature ?? (account?.openIdMasked ? `open_id ${account.openIdMasked}` : '连接后查看账号资料')}
            </p>
            <div className='mt-4 flex items-baseline gap-6'>
              <div>
                <p className='text-[11px] text-faint'>粉丝</p>
                <p className='text-[18px] font-semibold tabular-nums tracking-[-0.02em]'>
                  {dashboard.isLoading || dashboard.data?.followerCount === null
                    ? '—'
                    : formatCount(dashboard.data?.followerCount)}
                </p>
              </div>
              <div>
                <p className='text-[11px] text-faint'>状态</p>
                <p className='text-[12px] font-medium'>
                  {auth?.loggedIn
                    ? auth.scopeInsufficient
                      ? '部分功能受限'
                      : '一切正常'
                    : '需要连接'}
                </p>
              </div>
            </div>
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
              <Button size='sm' variant='ghost' onClick={() => navigate('/contents')} disabled={!loggedIn}>
                全部 <Icons.chevronRight className='size-3.5' />
              </Button>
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
              description='发布第一条视频，这里会出现最近动态。'
              action={
                <Button size='sm' variant='primary' onClick={() => navigate('/publish')}>
                  发布视频
                </Button>
              }
            />
          ) : (
            <div className='divide-y divide-line'>
              {videos.data?.items.map((video) => (
                <button
                  key={video.videoId}
                  type='button'
                  onClick={() => navigate('/contents')}
                  className='wb-list-row flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2/60'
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
