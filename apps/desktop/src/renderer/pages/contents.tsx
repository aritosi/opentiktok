import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { RelationPage, VideoPage, VideoSummary } from '@shared/types'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  CopyButton,
  CoverPlaceholder,
  EmptyState,
  PageHeader,
  PageSkeleton,
  Skeleton,
  Tabs,
  TabPanel,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { Inspector } from '@/components/inspector'
import { RowMenu } from '@/components/menu'
import { cn, formatCount, formatDate, formatDuration } from '@/lib/utils'

const TAB_ITEMS = [
  { value: 'works', label: '作品' },
  { value: 'likes', label: '喜欢' },
  { value: 'favorites', label: '收藏' },
  { value: 'mutuals', label: '互关' },
  { value: 'following', label: '关注' }
]

type RelationKind = 'likes' | 'favorites' | 'mutuals' | 'following'

export function ContentsPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()
  const [tab, setTab] = React.useState('works')
  const [selected, setSelected] = React.useState<VideoSummary | null>(null)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [exportFormat, setExportFormat] = React.useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = React.useState(false)
  const accountId = bootstrap.data?.activeAccountId ?? null

  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)
  const relations = tab !== 'works'

  const works = useInfiniteQuery({
    queryKey: [...qk.videos(accountId), 'infinite'],
    queryFn: ({ pageParam }) =>
      call(api.contents.list({ count: 20, ...(pageParam ? { maxTime: pageParam as string } : {}) })),
    initialPageParam: null as string | null,
    getNextPageParam: (last: VideoPage) => (last.hasMore ? last.nextMaxTime : undefined),
    enabled: loggedIn && !relations
  })

  const relation = useInfiniteQuery({
    queryKey: [...qk.relations(tab, accountId), 'infinite'],
    queryFn: ({ pageParam }) =>
      call(
        api.contents.relations({
          kind: tab as RelationKind,
          count: 20,
          ...(tab === 'mutuals'
            ? { offset: typeof pageParam === 'number' ? pageParam : 0 }
            : pageParam
              ? { maxTime: String(pageParam) }
              : {})
        })
      ),
    initialPageParam: 0 as string | number,
    getNextPageParam: (last: RelationPage) =>
      last.hasMore ? (last.kind === 'mutuals' ? (last.nextOffset ?? undefined) : (last.nextCursor ?? undefined)) : undefined,
    enabled: loggedIn && relations
  })

  const doExport = async (): Promise<void> => {
    setExporting(true)
    try {
      const result = await call(api.contents.exportRelations({ kind: tab as RelationKind, format: exportFormat }))
      setExportOpen(false)
      if (result.path) toast({ title: `已导出 ${result.rows} 条`, description: result.path, tone: 'success' })
    } catch (error) {
      toast({ title: '导出失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setExporting(false)
    }
  }

  if (dashboard.isLoading) return <PageSkeleton />

  if (dashboard.isError) {
    return (
      <Alert tone='danger' title='无法读取账号状态'>
        <Button size='sm' variant='secondary' className='mt-2' onClick={() => void dashboard.refetch()}>
          重试
        </Button>
      </Alert>
    )
  }

  return (
    <div className='space-y-5'>
      <PageHeader
        title='作品'
        actions={
          <div className='flex items-center gap-1.5'>
            {[
              { label: '评论', to: '/comments', icon: Icons.comment },
              { label: '搜索', to: '/discover', icon: Icons.search },
              { label: '历史', to: '/history', icon: Icons.history },
              { label: '发布', to: '/publish', icon: Icons.publish }
            ].map((item) => (
              <Button key={item.to} size='sm' variant='ghost' onClick={() => navigate(item.to)}>
                <item.icon className='size-3.5' /> {item.label}
              </Button>
            ))}
            <Button
              variant='secondary'
              onClick={() => {
                if (relations) setExportOpen(true)
                else void works.refetch()
              }}
              disabled={!loggedIn}
            >
              {relations ? <Icons.download className='size-3.5' /> : <Icons.refresh className='size-3.5' />}
              {relations ? '导出关系' : '刷新'}
            </Button>
          </div>
        }
      />

      {!loggedIn ? (
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要登录后查看'
            description='作品与关系数据只从官方服务读取。'
            action={
              <Button variant='primary' onClick={() => setLoginOpen(true)}>
                扫码登录
              </Button>
            }
          />
        </Card>
      ) : (
        <Tabs value={tab} onValueChange={setTab} items={TAB_ITEMS}>
          <TabPanel value='works'>
            {works.isLoading ? (
              <Card>
                <ListSkeleton />
              </Card>
            ) : works.isError ? (
              <Card>
                <EmptyState
                  icon={Icons.warning}
                  title='作品读取失败'
                  description={works.error instanceof Error ? works.error.message : String(works.error)}
                  action={
                    <Button variant='secondary' onClick={() => void works.refetch()}>
                      重试
                    </Button>
                  }
                />
              </Card>
            ) : works.data?.pages[0]?.items.length === 0 ? (
              <Card>
                <EmptyState title='还没有作品' />
              </Card>
            ) : (
              <Card>
                <div className='divide-y divide-line'>
                  {works.data?.pages.flatMap((page) => page.items).map((video) => (
                    <ContentRow
                      key={video.videoId}
                      video={video}
                      onOpen={() => setSelected(video)}
                      onComments={() => navigate(`/comments?videoId=${video.videoId}`)}
                      onCopy={async () => {
                        await navigator.clipboard.writeText(video.videoId)
                        toast({ title: '作品 ID 已复制', tone: 'success' })
                      }}
                    />
                  ))}
                </div>
                {works.hasNextPage ? (
                  <div className='border-t border-line p-3 text-center'>
                    <Button variant='ghost' onClick={() => void works.fetchNextPage()} isLoading={works.isFetchingNextPage}>
                      加载更多
                    </Button>
                  </div>
                ) : (
                  <p className='border-t border-line py-3 text-center text-[11px] text-faint'>没有更多作品</p>
                )}
              </Card>
            )}
          </TabPanel>

          {(['likes', 'favorites', 'mutuals', 'following'] as const).map((kind) => (
            <TabPanel key={kind} value={kind}>
              {relation.isLoading ? (
                <Card>
                  <ListSkeleton />
                </Card>
              ) : relation.isError ? (
                <Card>
                  <EmptyState
                    icon={Icons.warning}
                    title='读取失败'
                    description={relation.error instanceof Error ? relation.error.message : String(relation.error)}
                    action={
                      <Button variant='secondary' onClick={() => void relation.refetch()}>
                        重试
                      </Button>
                    }
                  />
                </Card>
              ) : (
                <Card>
                  <CardHeader
                    title={TAB_ITEMS.find((item) => item.value === kind)?.label ?? ''}
                    description={relation.data?.pages[0]?.unitNote}
                  />
                  {relation.data && relation.data.pages.every((page) => (kind === 'likes' || kind === 'favorites' ? page.videos.length === 0 : page.users.length === 0)) ? (
                    <EmptyState title='列表为空' />
                  ) : (
                    <div className='divide-y divide-line'>
                      {kind === 'likes' || kind === 'favorites'
                        ? relation.data?.pages.flatMap((page) => page.videos).map((video) => (
                            <button
                              key={video.videoId}
                              type='button'
                              onClick={() => setSelected(video)}
                              className='flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2/60'
                            >
                              <CoverPlaceholder className='h-12 w-20 shrink-0' src={video.coverUrl} alt={video.title} />
                              <div className='min-w-0 flex-1'>
                                <p className='truncate text-[12.5px] text-text'>{video.title || '（无标题）'}</p>
                                <p className='text-[11px] text-faint'>
                                  {formatDate(video.createTime)} · {video.authorName ?? '—'}
                                </p>
                              </div>
                              <span className='font-mono text-[10px] text-faint'>…{video.videoId.slice(-6)}</span>
                            </button>
                          ))
                        : relation.data?.pages
                            .flatMap((page) => page.users)
                            .map((user, index) => (
                              <div key={`${user.userId ?? 'none'}-${index}`} className='flex items-center gap-3 px-5 py-3'>
                                <span className='flex size-8 items-center justify-center rounded-full bg-surface-3 text-[12px] font-medium text-muted'>
                                  {user.nickname?.slice(0, 1) ?? '?'}
                                </span>
                                <div className='min-w-0 flex-1'>
                                  <p className={cn('truncate text-[12.5px]', user.authorized ? 'text-text' : 'text-faint')}>
                                    {user.nickname ?? '该用户未授权展示'}
                                  </p>
                                  {user.followedAt ? (
                                    <p className='text-[11px] text-faint'>关注于 {formatDate(user.followedAt)}</p>
                                  ) : null}
                                </div>
                                {!user.authorized ? <Badge tone='outline'>未授权</Badge> : null}
                              </div>
                            ))}
                    </div>
                  )}
                  {relation.hasNextPage ? (
                    <div className='border-t border-line p-3 text-center'>
                      <Button variant='ghost' onClick={() => void relation.fetchNextPage()} isLoading={relation.isFetchingNextPage}>
                        加载更多
                      </Button>
                    </div>
                  ) : null}
                </Card>
              )}
            </TabPanel>
          ))}
        </Tabs>
      )}

      <VideoDetailModal
        video={selected}
        onClose={() => setSelected(null)}
        onComments={(video) => navigate(`/comments?videoId=${video.videoId}`)}
      />

      <ConfirmDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title='导出关系列表'
        description='导出内容包含个人关系数据，请确认保存位置。'
        confirmLabel='选择位置并导出'
        busy={exporting}
        onConfirm={() => void doExport()}
      >
        <div className='space-y-3'>
          <div className='flex gap-2'>
            {(['csv', 'json'] as const).map((format) => (
              <button
                key={format}
                type='button'
                onClick={() => setExportFormat(format)}
                className={cn(
                  'h-8 rounded-[7px] border px-3 text-[12px]',
                  exportFormat === format ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted'
                )}
              >
                {format.toUpperCase()}
              </button>
            ))}
          </div>
          <p className='text-[11px] leading-5 text-muted'>
            CSV 会对公式前缀做转义，大整数 ID 以文本输出；JSON 只包含当前列表字段。
          </p>
        </div>
      </ConfirmDialog>
    </div>
  )
}

function ContentRow({
  video,
  onOpen,
  onComments,
  onCopy
}: {
  video: VideoSummary
  onOpen: () => void
  onComments: () => void
  onCopy: () => Promise<void>
}) {
  const [menuOpen, setMenuOpen] = React.useState(false)
  return (
    <div
      className='wb-list-row flex items-center pr-2 transition-colors hover:bg-surface-2/60'
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuOpen(true)
      }}
    >
      <button type='button' onClick={onOpen} className='flex min-w-0 flex-1 items-center gap-4 px-5 py-3.5 text-left'>
        <CoverPlaceholder className='h-16 w-28 shrink-0' src={video.coverUrl} alt={video.title} />
        <div className='min-w-0 flex-1'>
          <p className='truncate text-[13px] font-medium text-text'>{video.title || '（无标题）'}</p>
          <div className='mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-faint'>
            <span>{formatDate(video.createTime)}</span>
            <span className='inline-flex items-center gap-1'>
              <Icons.heart className='size-3' /> {formatCount(video.stats.digg)}
            </span>
            <span className='inline-flex items-center gap-1'>
              <Icons.comment className='size-3' /> {formatCount(video.stats.comment)}
            </span>
            <span className='inline-flex items-center gap-1'>
              <Icons.upload className='size-3' /> {formatCount(video.stats.share)}
            </span>
            <span className='font-mono'>…{video.videoId.slice(-8)}</span>
          </div>
        </div>
      </button>
      <RowMenu
        label='作品操作'
        open={menuOpen}
        onOpenChange={setMenuOpen}
        items={[
          { label: '查看详情', icon: Icons.eye, onSelect: onOpen },
          { label: '评论', icon: Icons.comment, onSelect: onComments },
          { label: '复制作品 ID', icon: Icons.copy, separatorBefore: true, onSelect: () => void onCopy() }
        ]}
      />
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className='divide-y divide-line'>
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className='flex items-center gap-4 px-5 py-3.5'>
          <Skeleton className='h-16 w-28 shrink-0' />
          <div className='flex-1 space-y-2'>
            <Skeleton className='h-3 w-2/3' />
            <Skeleton className='h-3 w-1/3' />
          </div>
        </div>
      ))}
    </div>
  )
}

function VideoDetailModal({
  video,
  onClose,
  onComments
}: {
  video: VideoSummary | null
  onClose: () => void
  onComments: (video: VideoSummary) => void
}) {
  const detail = useQuery({
    queryKey: video ? qk.videoDetail(video.videoId) : ['video', 'none'],
    queryFn: () => call(api.contents.detail({ videoIds: [video!.videoId] })),
    enabled: Boolean(video)
  })
  const text = useQuery({
    queryKey: video ? [...qk.videoDetail(video.videoId), 'text'] : ['video', 'none'],
    queryFn: () => call(api.contents.text({ videoId: video!.videoId })),
    enabled: Boolean(video)
  })
  const item = detail.data?.[0] ?? video

  return (
    <Inspector
      open={Boolean(video)}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title='作品详情'
      description={item?.authorName ?? undefined}
      width='w-[520px]'
      footer={
        video ? (
          <Button variant='primary' onClick={() => onComments(video)}>
            <Icons.comment className='size-3.5' /> 评论运营
          </Button>
        ) : null
      }
    >
      {item ? (
        <div className='space-y-4'>
          <div className='flex gap-4'>
            <CoverPlaceholder className='h-28 w-48 shrink-0' />
            <div className='min-w-0 flex-1'>
              <p className='text-[14px] font-medium leading-6 text-text'>{item.title || '（无标题）'}</p>
              <p className='mt-1 text-[11px] text-faint'>{formatDate(item.createTime)}</p>
              <div className='mt-3 grid grid-cols-4 gap-2'>
                <Stat label='点赞' value={formatCount(item.stats.digg)} />
                <Stat label='评论' value={formatCount(item.stats.comment)} />
                <Stat label='分享' value={formatCount(item.stats.share)} />
                <Stat label='播放' value={item.stats.play === null ? '—' : formatCount(item.stats.play)} />
              </div>
            </div>
          </div>

          <div className='flex items-center gap-2 rounded-[8px] border border-line bg-surface-2 px-3 py-2'>
            <span className='text-[11px] text-faint'>作品 ID</span>
            <span className='min-w-0 flex-1 select-text break-all font-mono text-[11px] text-text'>{item.videoId}</span>
            <CopyButton value={item.videoId} />
          </div>

          <div>
            <p className='mb-1.5 text-[11px] font-medium text-muted'>作品文本</p>
            {text.isLoading ? (
              <Skeleton className='h-20' />
            ) : text.isError ? (
              <Alert tone='danger'>文本读取失败：{text.error instanceof Error ? text.error.message : String(text.error)}</Alert>
            ) : text.data?.text ? (
              <div className='whitespace-pre-wrap rounded-[8px] border border-line px-3 py-2.5 text-[12.5px] leading-6'>
                {text.data.text}
              </div>
            ) : (
              <p className='rounded-[8px] border border-dashed border-line px-3 py-4 text-center text-[12px] text-faint'>
                该作品暂无可用文本
              </p>
            )}
          </div>
          {detail.isError ? (
            <Alert tone='warn'>详情读取失败：{detail.error instanceof Error ? detail.error.message : String(detail.error)}</Alert>
          ) : null}
          <p className='text-[11px] text-faint'>
            时长 {formatDuration(item.durationMs)} · 媒体类型 {item.mediaType === 'image' ? '图文' : '视频'}
          </p>
        </div>
      ) : null}
    </Inspector>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className='rounded-[6px] bg-surface-2 px-2 py-1.5 text-center'>
      <p className='text-[10px] text-faint'>{label}</p>
      <p className='text-[12px] font-medium tabular-nums'>{value}</p>
    </div>
  )
}
