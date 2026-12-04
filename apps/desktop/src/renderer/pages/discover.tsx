import * as React from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { SearchKind } from '@shared/types'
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
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatCount, formatDate, formatDuration } from '@/lib/utils'

const KIND_LABEL: Record<SearchKind, string> = {
  all: '综合',
  video: '视频',
  image_text: '图文',
  users: '用户'
}

export function DiscoverPage() {
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)

  const [kind, setKind] = React.useState<SearchKind>('all')
  const [keyword, setKeyword] = React.useState('')
  const [count, setCount] = React.useState(5)
  const [sortType, setSortType] = React.useState(0)
  const [publishTime, setPublishTime] = React.useState(0)
  const [duration, setDuration] = React.useState('')
  const [filter, setFilter] = React.useState('')
  const [queryId, setQueryId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [exportFormat, setExportFormat] = React.useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = React.useState(false)

  const results = useQuery({
    queryKey: qk.searchResults(queryId ?? 'none'),
    queryFn: () => call(api.discover.results({ queryId: queryId! })),
    enabled: Boolean(queryId)
  })

  const queries = useQuery({
    queryKey: qk.searchQueries,
    queryFn: () => call(api.discover.queries()),
    enabled: loggedIn
  })

  const search = useMutation({
    mutationFn: () =>
      call(
        api.discover.search({
          kind,
          keyword: keyword.trim(),
          count,
          sortType,
          publishTime,
          ...(kind === 'all' && duration ? { duration } : {}),
          ...(kind === 'users' && filter.trim() ? { filter: filter.trim() } : {})
        })
      ),
    onSuccess: (page) => {
      setQueryId(page.queryId)
      setError(null)
      void queryClient.invalidateQueries({ queryKey: qk.searchQueries })
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : String(caught))
  })

  const more = useMutation({
    mutationFn: () => call(api.discover.more({ queryId: queryId! })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.searchResults(queryId ?? 'none') })
      void queryClient.invalidateQueries({ queryKey: qk.searchQueries })
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : String(caught))
  })

  const annotate = async (resultId: string, mark: 'saved' | 'ignored' | 'none'): Promise<void> => {
    await call(api.discover.annotate({ resultId, mark }))
    void queryClient.invalidateQueries({ queryKey: qk.searchResults(queryId ?? 'none') })
  }

  const doExport = async (): Promise<void> => {
    if (!queryId) return
    setExporting(true)
    try {
      const result = await call(api.discover.export({ queryId, format: exportFormat }))
      setExportOpen(false)
      if (result.path) toast({ title: `已导出 ${result.rows} 条`, description: result.path, tone: 'success' })
    } catch (caught) {
      toast({ title: '导出失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setExporting(false)
    }
  }

  if (!loggedIn) {
    return (
      <div>
        <PageHeader title='选题与搜索' description='四类 V3 搜索、游标分页、结果沉淀与导出。' />
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要登录后搜索'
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

  const page = results.data

  return (
    <div className='space-y-5'>
      <PageHeader
        title='选题与搜索'
        description='首屏保存 search_id，翻页同时携带 search_id 与 cursor；结果按 item_id 去重并沉淀到本地。'
        actions={
          <Button variant='secondary' disabled={!page || page.items.length === 0} onClick={() => setExportOpen(true)}>
            <Icons.download className='size-3.5' /> 导出结果
          </Button>
        }
      />

      <Card>
        <CardHeader
          title='搜索'
          description='图文搜索固定 content_type=2；时长筛选仅综合搜索支持。'
          action={
            <Tabs
              value={kind}
              onValueChange={(value) => {
                setKind(value as SearchKind)
                if (value !== 'all') setDuration('')
              }}
              items={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))}
            />
          }
        />
        <div className='space-y-4 p-5'>
          <div className='flex gap-2'>
            <div className='relative flex-1'>
              <Icons.search className='pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint' />
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && keyword.trim()) search.mutate()
                }}
                placeholder={
                  kind === 'users' ? '搜索用户昵称或关键词' : kind === 'image_text' ? '搜索图文内容' : '搜索选题、关键词或话题'
                }
                className='pl-8'
              />
            </div>
            <Button variant='primary' onClick={() => search.mutate()} isLoading={search.isPending} disabled={!keyword.trim()}>
              搜索
            </Button>
          </div>

          <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-4'>
            <Field label='每页条数'>
              <Select value={String(count)} onChange={(event) => setCount(Number(event.target.value))}>
                <option value='5'>5 条</option>
                <option value='10'>10 条</option>
                <option value='20'>20 条</option>
              </Select>
            </Field>
            <Field label='排序'>
              <Select value={String(sortType)} onChange={(event) => setSortType(Number(event.target.value))}>
                <option value='0'>综合排序</option>
                <option value='1'>最多点赞</option>
                <option value='2'>最新发布</option>
              </Select>
            </Field>
            <Field label='发布时间'>
              <Select value={String(publishTime)} onChange={(event) => setPublishTime(Number(event.target.value))}>
                <option value='0'>不限</option>
                <option value='1'>一天内</option>
                <option value='7'>七天内</option>
                <option value='180'>半年内</option>
              </Select>
            </Field>
            {kind === 'all' ? (
              <Field label='时长' hint='仅综合'>
                <Select value={duration} onChange={(event) => setDuration(event.target.value)}>
                  <option value=''>不限</option>
                  <option value='0'>1 分钟内</option>
                  <option value='1~5'>1–5 分钟</option>
                  <option value='5~10000'>5 分钟以上</option>
                </Select>
              </Field>
            ) : kind === 'users' ? (
              <Field label='高级筛选' hint='原样透传'>
                <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder='服务端 filter 字符串' />
              </Field>
            ) : (
              <div className='flex items-end pb-1 text-[11px] leading-4 text-faint'>
                当前类型不支持时长筛选。
              </div>
            )}
          </div>

          {error ? <Alert tone='danger' title='搜索失败'>{error}</Alert> : null}
        </div>
      </Card>

      <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_260px]'>
        <Card>
          <CardHeader
            title={page ? `结果 · ${page.keyword}` : '结果'}
            description={page ? `共沉淀 ${page.total} 条 · ${KIND_LABEL[page.kind]}` : '输入关键词开始搜索'}
            action={
              page ? (
                <Badge tone={page.hasMore ? 'accent' : 'neutral'}>{page.hasMore ? '还有下一页' : '已到末页'}</Badge>
              ) : null
            }
          />
          {results.isLoading ? (
            <div className='space-y-3 p-5'>
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className='h-16' />
              ))}
            </div>
          ) : results.isError ? (
            <div className='p-5'>
              <Alert tone='danger'>{results.error instanceof Error ? results.error.message : String(results.error)}</Alert>
            </div>
          ) : !page ? (
            <EmptyState
              icon={Icons.search}
              title='还没有搜索'
              description='搜索会同时展示服务端结果与本地沉淀。空结果也是有效结果。'
            />
          ) : page.items.length === 0 ? (
            <EmptyState title='没有结果' description='换一个关键词，或放宽筛选条件。' />
          ) : (
            <div className='divide-y divide-line'>
              {page.items.map((item) => (
                <div key={`${item.id}-${item.rank}`} className='flex gap-3 px-5 py-3.5'>
                  {item.itemType === 'user' ? (
                    <div className='flex size-16 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[16px] font-medium text-muted'>
                      {item.title.slice(0, 1)}
                    </div>
                  ) : (
                    <CoverPlaceholder className='h-16 w-24 shrink-0' />
                  )}
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-2'>
                      <Badge tone={item.itemType === 'live' ? 'warn' : item.itemType === 'image_text' ? 'accent' : 'neutral'}>
                        {item.itemType === 'live' ? '直播' : item.itemType === 'image_text' ? '图文' : item.itemType === 'user' ? '用户' : '视频'}
                      </Badge>
                      <p className='truncate text-[12.5px] font-medium text-text'>{item.title || '（无标题）'}</p>
                      {item.mark ? <Badge tone={item.mark === 'saved' ? 'success' : 'outline'}>{item.mark === 'saved' ? '已收藏' : '已忽略'}</Badge> : null}
                    </div>
                    <p className='mt-0.5 truncate text-[11px] text-faint'>
                      {item.authorName ?? '—'}
                      {item.diggCount !== null ? ` · ${formatCount(item.diggCount)} 赞` : ''}
                      {item.createTime ? ` · ${formatDate(item.createTime)}` : ' · 发布时间缺失'}
                      {item.durationMs ? ` · ${formatDuration(item.durationMs)}` : ''}
                    </p>
                    <div className='mt-1 flex items-center gap-1'>
                      <CopyButton value={item.id} label='复制 ID' />
                      <Button size='sm' variant='ghost' onClick={() => void annotate(item.id, item.mark === 'saved' ? 'none' : 'saved')}>
                        <Icons.star className='size-3' /> {item.mark === 'saved' ? '取消收藏' : '收藏'}
                      </Button>
                      <Button size='sm' variant='ghost' onClick={() => void annotate(item.id, item.mark === 'ignored' ? 'none' : 'ignored')}>
                        <Icons.close className='size-3' /> {item.mark === 'ignored' ? '取消忽略' : '忽略'}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {page?.hasMore ? (
            <div className='border-t border-line p-3 text-center'>
              <Button variant='ghost' onClick={() => more.mutate()} isLoading={more.isPending}>
                加载更多
              </Button>
            </div>
          ) : null}
        </Card>

        <div className='space-y-4'>
          <Card>
            <CardHeader title='最近搜索' description='本地沉淀，可回看。' />
            {queries.data && queries.data.length > 0 ? (
              <div className='divide-y divide-line'>
                {queries.data.slice(0, 10).map((item) => (
                  <button
                    key={item.id}
                    type='button'
                    onClick={() => {
                      setQueryId(item.id)
                      setKind(item.kind)
                      setKeyword(item.keyword)
                    }}
                    className={cn(
                      'w-full px-4 py-2.5 text-left hover:bg-surface-2/60',
                      queryId === item.id && 'bg-accent-soft/40'
                    )}
                  >
                    <p className='truncate text-[12px] text-text'>{item.keyword}</p>
                    <p className='text-[10.5px] text-faint'>
                      {KIND_LABEL[item.kind]} · {item.total} 条 · {formatDate(item.createdAt)}
                    </p>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState icon={Icons.history} title='暂无记录' className='py-8' />
            )}
          </Card>

          <Card>
            <CardHeader title='边界说明' />
            <div className='space-y-2 p-4 text-[11.5px] leading-5 text-muted'>
              <p>· 综合结果可能包含直播，不统一称为视频。</p>
              <p>· 图文结果字段较少，缺失时间显示「—」。</p>
              <p>· 图片搜索需要真实移动设备上下文，v1 默认隐藏。</p>
              <p>· 导出仅限当前查询结果，不默认导出搜索历史。</p>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title='导出搜索结果'
        description={`将导出 ${page?.items.length ?? 0} 条结果。`}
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
