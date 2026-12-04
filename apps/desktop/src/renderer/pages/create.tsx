import * as React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap } from '@/app/hooks'
import type { ContentKind, ContentItem, MediaInfo } from '@shared/types'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  Textarea,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatBytes, formatDateTime } from '@/lib/utils'

type TabKind = ContentKind | 'media'

const KIND_LABEL: Record<ContentKind, string> = {
  idea: '灵感',
  topic: '选题',
  script: '脚本',
  draft: '草稿',
  plan: '计划'
}

const STATUS_LABEL: Record<ContentItem['status'], string> = {
  idea: '想法',
  draft: '草稿',
  ready: '待发布',
  published: '已发布',
  archived: '归档'
}

export function CreatePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const bootstrap = useBootstrap()
  const accountId = bootstrap.data?.activeAccountId ?? null
  const { toast } = useToast()
  const [params, setParams] = useSearchParams()
  const initial = (params.get('kind') as TabKind | null) ?? 'topic'
  const [tab, setTab] = React.useState<TabKind>(initial)
  const [selectedId, setSelectedId] = React.useState<string | null>(params.get('id'))
  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [status, setStatus] = React.useState<ContentItem['status']>('idea')
  const [saving, setSaving] = React.useState(false)
  const [picking, setPicking] = React.useState(false)

  const kind = tab === 'media' ? null : tab
  const items = useQuery({
    queryKey: qk.content(kind ?? 'all', accountId),
    queryFn: () => call(api.content.list(kind ? { kind } : {})),
    enabled: tab !== 'media'
  })
  const media = useQuery({
    queryKey: ['media', 'list'],
    queryFn: () => call(api.media.list({})),
    enabled: tab === 'media'
  })

  const selected = items.data?.find((item) => item.id === selectedId) ?? null

  React.useEffect(() => {
    if (!selected) return
    setTitle(selected.title)
    setBody(selected.body)
    setStatus(selected.status)
  }, [selected])

  React.useEffect(() => {
    setSelectedId(params.get('id'))
  }, [params])

  const selectTab = (value: TabKind): void => {
    setTab(value)
    setSelectedId(null)
    setTitle('')
    setBody('')
    setStatus('idea')
    setParams((previous) => {
      const next = new URLSearchParams(previous)
      next.set('kind', value)
      next.delete('id')
      return next
    })
  }

  const selectItem = (item: ContentItem): void => {
    setSelectedId(item.id)
    setTitle(item.title)
    setBody(item.body)
    setStatus(item.status)
    setParams((previous) => {
      const next = new URLSearchParams(previous)
      next.set('id', item.id)
      return next
    })
  }

  const save = async (nextStatus?: ContentItem['status']): Promise<void> => {
    if (!kind) return
    if (!title.trim() && !body.trim()) {
      toast({ title: '标题或正文至少填写一项', tone: 'error' })
      return
    }
    setSaving(true)
    try {
      const saved = await call(
        api.content.save({
          ...(selectedId ? { id: selectedId } : {}),
          kind,
          title: title.trim(),
          body,
          status: nextStatus ?? status
        })
      )
      setSelectedId(saved.id)
      setStatus(saved.status)
      await queryClient.invalidateQueries({ queryKey: qk.content(kind, accountId) })
      await queryClient.invalidateQueries({ queryKey: qk.content('all', accountId) })
      toast({ title: '已保存', tone: 'success' })
    } catch (error) {
      toast({ title: '保存失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!selectedId) return
    await call(api.content.remove({ id: selectedId }))
    setSelectedId(null)
    setTitle('')
    setBody('')
    await queryClient.invalidateQueries({ queryKey: qk.content(kind ?? 'all', accountId) })
    toast({ title: '已删除', tone: 'success' })
  }

  const startNew = (): void => {
    setSelectedId(null)
    setTitle('')
    setBody('')
    setStatus('idea')
    setParams((previous) => {
      const next = new URLSearchParams(previous)
      next.delete('id')
      return next
    })
  }

  const importMedia = async (mediaKind: 'video' | 'image' | 'audio'): Promise<void> => {
    setPicking(true)
    try {
      const picked = await call(api.media.pick({ kind: mediaKind }))
      if (picked) {
        await queryClient.invalidateQueries({ queryKey: ['media', 'list'] })
        toast({ title: '素材已导入', description: picked.name, tone: 'success' })
      }
    } catch (error) {
      toast({ title: '导入失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setPicking(false)
    }
  }

  return (
    <div className='space-y-4'>
      <PageHeader
        title='创作中心'
        description='选题、脚本、文案、素材和发布计划，都在这里继续。'
        actions={
          <Tabs
            value={tab}
            onValueChange={(value) => selectTab(value as TabKind)}
            items={[
              { value: 'topic', label: '选题' },
              { value: 'script', label: '脚本' },
              { value: 'draft', label: '草稿' },
              { value: 'plan', label: '计划' },
              { value: 'idea', label: '灵感' },
              { value: 'media', label: '素材' }
            ]}
          />
        }
      />

      {tab === 'media' ? (
        <Card>
          <CardHeader
            title='素材'
            description='视频、封面和音频保存在本地工作区。'
            action={
              <div className='flex gap-1.5'>
                <Button size='sm' variant='secondary' onClick={() => void importMedia('video')} isLoading={picking}>
                  导入视频
                </Button>
                <Button size='sm' variant='secondary' onClick={() => void importMedia('image')} isLoading={picking}>
                  导入图片
                </Button>
                <Button size='sm' variant='ghost' onClick={() => void importMedia('audio')} isLoading={picking}>
                  导入音频
                </Button>
              </div>
            }
          />
          {media.isLoading ? (
            <div className='space-y-2 p-4'>
              <Skeleton className='h-14' />
              <Skeleton className='h-14' />
            </div>
          ) : media.data && media.data.length > 0 ? (
            <div className='divide-y divide-line'>
              {media.data.map((item) => (
                <MediaRow key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <EmptyState icon={Icons.photo} title='还没有素材' description='从本地导入视频或图片，发布时可以直接使用。' className='py-12' />
          )}
        </Card>
      ) : (
        <div className='grid min-h-[520px] gap-4 lg:grid-cols-[300px_1fr]'>
          <Card className='flex max-h-[calc(100vh-210px)] flex-col overflow-hidden'>
            <CardHeader
              title={KIND_LABEL[tab]}
              action={
                <Button size='sm' variant='ghost' onClick={startNew}>
                  <Icons.add className='size-3.5' /> 新建
                </Button>
              }
            />
            <div className='min-h-0 flex-1 overflow-y-auto'>
              {items.isLoading ? (
                <div className='space-y-2 p-3'>
                  <Skeleton className='h-12' />
                  <Skeleton className='h-12' />
                </div>
              ) : items.data && items.data.length > 0 ? (
                items.data.map((item) => (
                  <button
                    key={item.id}
                    type='button'
                    onClick={() => selectItem(item)}
                    className={cn(
                      'flex w-full flex-col gap-0.5 border-b border-line px-3 py-2.5 text-left hover:bg-surface-2',
                      item.id === selectedId && 'bg-accent-soft/60'
                    )}
                  >
                    <span className='truncate text-[12px] font-medium text-text'>{item.title || '未命名'}</span>
                    <span className='line-clamp-1 text-[10.5px] text-faint'>{item.body || '—'}</span>
                    <span className='mt-0.5 flex items-center gap-2 text-[10px] text-faint'>
                      {STATUS_LABEL[item.status]} · {formatDateTime(item.updatedAt)}
                      {item.source === 'agent' ? <Badge tone='accent'>Agent</Badge> : null}
                    </span>
                  </button>
                ))
              ) : (
                <EmptyState
                  icon={Icons.content}
                  title={`还没有${KIND_LABEL[tab]}`}
                  description='可以直接写，也可以让 Agent 根据作品数据生成。'
                  className='py-10'
                />
              )}
            </div>
          </Card>

          <Card className='flex flex-col'>
            <div className='flex items-center gap-2 border-b border-line px-4 py-2.5'>
              <span className='text-[12px] font-medium text-text'>{selected ? '编辑' : `新建${KIND_LABEL[tab]}`}</span>
              <div className='ml-auto flex items-center gap-1.5'>
                <Select
                  value={status}
                  onChange={(event) => setStatus(event.target.value as ContentItem['status'])}
                  className='h-7 w-24 text-[11px]'
                >
                  {Object.entries(STATUS_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
                {selected ? (
                  <IconButton label='删除' onClick={() => void remove()}>
                    <Icons.trash className='size-3.5' />
                  </IconButton>
                ) : null}
                <Button size='sm' variant='primary' onClick={() => void save()} isLoading={saving}>
                  保存
                </Button>
              </div>
            </div>
            <div className='flex-1 space-y-3 overflow-y-auto p-4'>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder='标题'
                className='h-9 border-0 bg-transparent px-0 text-[16px] font-semibold focus-visible:ring-0'
              />
              <Textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder={tab === 'script' ? '口播稿、分镜或拍摄说明…' : tab === 'plan' ? '按日期列出发布安排…' : '写下内容…'}
                className='min-h-[320px] resize-none border-0 bg-transparent px-0 text-[13px] leading-6 focus-visible:ring-0'
              />
            </div>
            <div className='flex items-center justify-between gap-2 border-t border-line px-4 py-2.5'>
              <span className='text-[10.5px] text-faint'>{body.length} 字</span>
              <div className='flex gap-1.5'>
                {tab !== 'draft' ? (
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={() => void save('draft')}
                    disabled={!title.trim() && !body.trim()}
                  >
                    转为草稿
                  </Button>
                ) : null}
                <Button
                  size='sm'
                  variant='secondary'
                  onClick={() => navigate(`/publish?text=${encodeURIComponent(body || title)}`)}
                  disabled={!body.trim() && !title.trim()}
                >
                  <Icons.publish className='size-3.5' /> 去发布
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}

function MediaRow({ item }: { item: MediaInfo }) {
  return (
    <div className='flex items-center gap-3 px-4 py-2.5'>
      <span className='flex size-9 items-center justify-center rounded-[8px] bg-surface-2 text-faint'>
        {item.kind === 'image' ? <Icons.photo className='size-4' /> : item.kind === 'audio' ? <Icons.volume className='size-4' /> : <Icons.video className='size-4' />}
      </span>
      <div className='min-w-0 flex-1'>
        <p className='truncate text-[12px] text-text'>{item.name}</p>
        <p className='text-[10.5px] text-faint'>
          {formatBytes(item.bytes)}
          {item.durationMs ? ` · ${Math.round(item.durationMs / 1000)} 秒` : ''}
          {item.width && item.height ? ` · ${item.width}×${item.height}` : ''} · {formatDateTime(item.createdAt)}
        </p>
      </div>
      <span className='rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted'>{item.kind}</span>
    </div>
  )
}
