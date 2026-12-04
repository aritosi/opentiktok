import * as React from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { HistoryPage } from '@shared/types'
import {
  Alert,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  CopyButton,
  CoverPlaceholder,
  EmptyState,
  Field,
  Input,
  PageHeader,
  PageSkeleton,
  Skeleton,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatDate } from '@/lib/utils'

type HistoryKind = 'video' | 'live' | 'comment' | 'search'

const ITEMS = [
  { value: 'video', label: '观看' },
  { value: 'live', label: '直播' },
  { value: 'comment', label: '评论' },
  { value: 'search', label: '搜索词' }
]

const NOTE: Record<HistoryKind, string> = {
  video: '观看历史时间单位为毫秒，翻页保留 MinTime，以上一页 Cursor 作为 MaxTime。',
  live: '直播历史使用 AfterCursor；字段缺失时显示占位。',
  comment: '评论历史的时间单位未确认。界面按原值展示与提交，不做自动换算。',
  search: '搜索历史时间单位为秒。'
}

export function HistoryPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()
  const [kind, setKind] = React.useState<HistoryKind>('video')
  const [startTime, setStartTime] = React.useState('')
  const [endTime, setEndTime] = React.useState('')
  const [exportOpen, setExportOpen] = React.useState(false)
  const [exportFormat, setExportFormat] = React.useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = React.useState(false)
  const accountId = bootstrap.data?.activeAccountId ?? null
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)

  const history = useInfiniteQuery({
    queryKey: [...qk.history(kind, accountId), startTime, endTime],
    queryFn: ({ pageParam }) =>
      call(
        api.history.list({
          kind,
          count: 20,
          ...(pageParam ? { cursor: pageParam as string } : {}),
          ...(startTime ? { startTime } : {}),
          ...(endTime ? { endTime } : {})
        })
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last: HistoryPage) => (last.hasMore ? last.nextCursor : undefined),
    enabled: loggedIn
  })

  const doExport = async (): Promise<void> => {
    setExporting(true)
    try {
      const result = await call(api.history.export({ kind, format: exportFormat }))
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

  if (!loggedIn) {
    return (
      <div>
        <PageHeader title='历史' description='只读复盘，默认最小化展示。' />
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要登录后查看'
            action={
              <Button variant='primary' onClick={() => setLoginOpen(true)}>
                扫码登录
              </Button>
            }
          />
        </Card>
      </div>
    )
  }

  const items = history.data?.pages.flatMap((page) => page.items) ?? []
  const note = history.data?.pages[0]?.unitNote ?? NOTE[kind]

  return (
    <div className='space-y-5'>
      <PageHeader
        title='历史'
        actions={
          <Button variant='secondary' onClick={() => setExportOpen(true)} disabled={items.length === 0}>
            <Icons.download className='size-3.5' /> 导出
          </Button>
        }
      />

      <Alert tone={kind === 'comment' ? 'warn' : 'neutral'} title='时间单位'>
        {note}
      </Alert>

      <div className='grid gap-4 lg:grid-cols-[minmax(0,1fr)_240px]'>
        <Card>
          <CardHeader
            title='历史记录'
            description={`已加载 ${items.length} 条`}
            action={
              <Button size='sm' variant='ghost' onClick={() => void history.refetch()} isLoading={history.isFetching}>
                <Icons.refresh className='size-3.5' /> 刷新
              </Button>
            }
          />
          {history.isLoading ? (
            <div className='space-y-2 p-5'>
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className='h-12' />
              ))}
            </div>
          ) : history.isError ? (
            <div className='p-5'>
              <Alert tone='danger'>
                {history.error instanceof Error ? history.error.message : String(history.error)}
                <Button size='sm' variant='secondary' className='mt-2' onClick={() => void history.refetch()}>
                  重试
                </Button>
              </Alert>
            </div>
          ) : items.length === 0 ? (
            <EmptyState title='暂无记录' />
          ) : (
            <div className='divide-y divide-line'>
              {items.map((item) => (
                <div key={`${item.kind}-${item.id}`} className='wb-list-row flex items-center gap-3 px-5 py-3'>
                  {item.kind === 'search' ? (
                    <div className='flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-faint'>
                      <Icons.search className='size-4' />
                    </div>
                  ) : item.kind === 'comment' ? (
                    <div className='flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-faint'>
                      <Icons.comment className='size-4' />
                    </div>
                  ) : (
                    <CoverPlaceholder className='h-12 w-20 shrink-0' />
                  )}
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-[12.5px] text-text'>{item.title}</p>
                    <p className='mt-0.5 text-[11px] text-faint'>
                      {item.authorName ? `${item.authorName} · ` : ''}
                      {item.kind === 'comment'
                        ? item.rawTime
                          ? `原值 ${item.rawTime}`
                          : '时间缺失'
                        : item.occurredAt
                          ? formatDate(item.occurredAt)
                          : '时间缺失'}
                    </p>
                  </div>
                  {item.videoId ? <CopyButton value={item.videoId} label='复制作品 ID' /> : null}
                </div>
              ))}
            </div>
          )}
          {history.hasNextPage ? (
            <div className='border-t border-line p-3 text-center'>
              <Button variant='ghost' onClick={() => void history.fetchNextPage()} isLoading={history.isFetchingNextPage}>
                加载更多
              </Button>
            </div>
          ) : null}
        </Card>

        <div className='space-y-4'>
          <Card>
            <CardHeader title='类型' />
            <div className='p-4'>
              <div className='grid grid-cols-2 gap-1.5'>
                {ITEMS.map((item) => (
                  <button
                    key={item.value}
                    type='button'
                    onClick={() => {
                      setKind(item.value as HistoryKind)
                      setStartTime('')
                      setEndTime('')
                      void queryClient.invalidateQueries({ queryKey: ['history'] })
                    }}
                    className={
                      kind === item.value
                        ? 'h-8 rounded-[7px] bg-accent-soft text-[12px] font-medium text-accent-text'
                        : 'h-8 rounded-[7px] bg-surface-2 text-[12px] text-muted hover:text-text'
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className='mt-4 space-y-3'>
                <Field label='起始时间' hint='原值，不换算'>
                  <Input
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value.replace(/\D/g, ''))}
                    placeholder='Unix 原值'
                  />
                </Field>
                <Field label='结束时间' hint='原值'>
                  <Input
                    value={endTime}
                    onChange={(event) => setEndTime(event.target.value.replace(/\D/g, ''))}
                    placeholder='Unix 原值'
                  />
                </Field>
                <Button
                  variant='secondary'
                  className='w-full'
                  onClick={() => void history.refetch()}
                  disabled={!startTime && !endTime}
                >
                  应用时间范围
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title='导出个人数据'
        description='导出内容包含个人观看、直播、评论或搜索记录，请妥善保管。'
        confirmLabel='选择位置并导出'
        busy={exporting}
        onConfirm={() => void doExport()}
      >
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
      </ConfirmDialog>
    </div>
  )
}
