import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'

import { api, call } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import { t } from '@/i18n/zh-CN'
import type { MediaInfo } from '@shared/types'
import type { PublishPrepareResult } from '@shared/contracts'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  CoverPlaceholder,
  Field,
  Input,
  PageHeader,
  Switch,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { ApprovalDialog } from '@/components/approval-dialog'
import { JobProgress } from '@/components/job-progress'
import { cn, formatBytes, formatDate, formatDuration } from '@/lib/utils'

const MAX_TEXT = 1000

export function PublishPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()

  const [video, setVideo] = React.useState<MediaInfo | null>(null)
  const [coverMode, setCoverMode] = React.useState<'frame' | 'custom' | 'timestamp'>('frame')
  const [cover, setCover] = React.useState<MediaInfo | null>(null)
  const [coverTsp, setCoverTsp] = React.useState('')
  const [text, setText] = React.useState('')
  const [privateStatus, setPrivateStatus] = React.useState<0 | 1 | 2>(0)
  const [downloadType, setDownloadType] = React.useState<0 | 1>(0)
  const [advanced, setAdvanced] = React.useState(false)
  const [picking, setPicking] = React.useState<'video' | 'image' | null>(null)
  const [prepared, setPrepared] = React.useState<PublishPrepareResult | null>(null)
  const [approvalOpen, setApprovalOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [jobId, setJobId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)
  const cli = bootstrap.data?.cli
  const canWrite = Boolean(cli?.writesEnabled) && loggedIn
  const textTooLong = text.length > MAX_TEXT
  const duplicate = useQuery({
    queryKey: ['publish', 'history', video?.sha256],
    queryFn: () => call(api.publish.historyForMedia({ sha256: video!.sha256 })),
    enabled: Boolean(video?.sha256)
  })

  const pickVideo = async (): Promise<void> => {
    setPicking('video')
    try {
      const media = await call(api.media.pick({ kind: 'video' }))
      if (media) {
        setVideo(media)
        setJobId(null)
        setPrepared(null)
        setError(null)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPicking(null)
    }
  }

  const pickCover = async (): Promise<void> => {
    setPicking('image')
    try {
      const media = await call(api.media.pick({ kind: 'image' }))
      if (media) setCover(media)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPicking(null)
    }
  }

  const prepare = async (): Promise<void> => {
    if (!video) return
    setError(null)
    if (!text.trim()) {
      setError('请先填写文案')
      return
    }
    if (textTooLong) {
      setError('文案不能超过 1000 字')
      return
    }
    const tsp = coverMode === 'timestamp' && coverTsp.trim() ? Number(coverTsp) : undefined
    if (coverMode === 'timestamp' && (tsp === undefined || !Number.isFinite(tsp) || tsp < 0)) {
      setError('封面帧位置需要是非负数字')
      return
    }
    setBusy(true)
    try {
      const result = await call(
        api.publish.prepare({
          videoPath: video.path,
          text,
          privateStatus,
          downloadType,
          ...(coverMode === 'custom' && cover ? { coverPath: cover.path } : {}),
          ...(tsp !== undefined ? { coverTsp: tsp } : {})
        })
      )
      setPrepared(result)
      setApprovalOpen(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const approve = async (): Promise<void> => {
    if (!prepared || !video) return
    setBusy(true)
    setError(null)
    try {
      const tsp = coverMode === 'timestamp' && coverTsp.trim() ? Number(coverTsp) : null
      const result = await call(
        api.publish.approve({
          jobId: prepared.jobId,
          approvalId: prepared.approval.id,
          echo: {
            videoPath: video.path,
            coverPath: coverMode === 'custom' && cover ? cover.path : null,
            coverTsp: tsp,
            text,
            privateStatus,
            downloadType,
            poiId: null
          }
        })
      )
      setApprovalOpen(false)
      setJobId(result.jobId)
      toast({ title: '投稿任务已开始', tone: 'success' })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setApprovalOpen(false)
    } finally {
      setBusy(false)
    }
  }

  const reset = (): void => {
    setVideo(null)
    setCover(null)
    setText('')
    setPrivateStatus(0)
    setDownloadType(0)
    setCoverMode('frame')
    setCoverTsp('')
    setPrepared(null)
    setJobId(null)
    setError(null)
  }

  return (
    <div className='space-y-5'>
      <PageHeader
        title='发布工作台'
        description='素材 → 文案与范围 → 确认单 → 上传 → 投稿 → 只读核对。上传与投稿被拆成独立步骤，超时不会重新上传。'
        actions={
          jobId ? (
            <Button variant='secondary' onClick={reset}>
              再发一条
            </Button>
          ) : null
        }
      />

      {!loggedIn ? (
        <Alert
          tone='warn'
          title='需要先登录'
          action={
            <Button size='sm' variant='primary' onClick={() => setLoginOpen(true)}>
              扫码登录
            </Button>
          }
        >
          登录后才能提交投稿。登录态由官方 CLI 保存在本机。
        </Alert>
      ) : !cli?.writesEnabled ? (
        <Alert tone='warn' title='写操作当前不可用'>
          CLI 版本低于 1.0.1、协议不兼容或命令树不完整时，投稿会保持禁用。
        </Alert>
      ) : null}

      {jobId ? (
        <Card>
          <CardHeader title='投稿任务' description='提交后由任务引擎记录每一步与原始响应。' />
          <div className='space-y-4 p-5'>
            <JobProgress jobId={jobId} />
            <div className='flex items-center gap-2'>
              <Button variant='secondary' onClick={() => navigate('/jobs')}>
                打开任务中心
              </Button>
              {prepared ? (
                <span className='text-[11px] text-faint'>确认单 {prepared.approval.payloadHash.slice(0, 12)}</span>
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}

      <div className='grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]'>
        <div className='space-y-5'>
          <Card>
            <CardHeader
              title='1 · 选择素材'
              description='仅支持本地普通文件；选择后快照到工作区并计算 SHA-256。'
              action={
                video ? (
                  <Button size='sm' variant='ghost' onClick={() => void pickVideo()} isLoading={picking === 'video'}>
                    更换
                  </Button>
                ) : null
              }
            />
            <div className='p-5'>
              {video ? (
                <div className='flex items-center gap-3 rounded-[10px] border border-line px-3 py-3'>
                  <CoverPlaceholder className='h-16 w-28 shrink-0' />
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-[13px] font-medium'>{video.name}</p>
                    <p className='mt-0.5 text-[11px] text-faint'>
                      {formatBytes(video.bytes)}
                      {video.durationMs ? ` · ${formatDuration(video.durationMs)}` : ''}
                      {video.width && video.height ? ` · ${video.width}×${video.height}` : ''}
                    </p>
                    <p className='mt-0.5 truncate font-mono text-[10px] text-faint'>sha256 {video.sha256.slice(0, 20)}…</p>
                  </div>
                  <Badge tone='success'>已就绪</Badge>
                </div>
              ) : (
                <button
                  type='button'
                  onClick={() => void pickVideo()}
                  className='flex w-full flex-col items-center justify-center rounded-[10px] border border-dashed border-line-strong px-6 py-10 transition-colors hover:border-accent/40 hover:bg-accent-soft/40'
                >
                  <Icons.upload className='mb-2 size-5 text-faint' />
                  <p className='text-[12.5px] font-medium text-text'>{picking === 'video' ? '正在打开选择器…' : '选择视频文件'}</p>
                  <p className='mt-1 text-[11px] text-faint'>mp4 / mov / m4v / webm · 大文件上传超时 10 分钟</p>
                </button>
              )}

              {duplicate.data && duplicate.data.length > 0 ? (
                <Alert tone='warn' className='mt-3' title='24 小时内使用过相同素材'>
                  {duplicate.data
                    .slice(0, 3)
                    .map((item) => `${formatDate(item.publishedAt)} · ${item.status}`)
                    .join('；')}
                </Alert>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title='2 · 封面与文案' description='话题与 @ 原样保留；文案上限 1000 字。' />
            <div className='space-y-5 p-5'>
              <div className='grid gap-4 sm:grid-cols-2'>
                <Field label='封面来源'>
                  <div className='grid grid-cols-3 gap-1 rounded-[8px] bg-surface-2 p-0.5'>
                    {[
                      ['frame', '默认首帧'],
                      ['custom', '自定义图片'],
                      ['timestamp', '指定秒数']
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type='button'
                        onClick={() => setCoverMode(value as typeof coverMode)}
                        className={cn(
                          'h-7 rounded-[6px] text-[11.5px] transition-colors',
                          coverMode === value ? 'bg-surface font-medium text-text shadow-card' : 'text-muted hover:text-text'
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Field>
                {coverMode === 'timestamp' ? (
                  <Field label='封面帧（秒）' hint={`视频 ${video?.durationMs ? (video.durationMs / 1000).toFixed(1) + 's' : '时长未知'}`}>
                    <Input
                      value={coverTsp}
                      onChange={(event) => setCoverTsp(event.target.value.replace(/[^\d.]/g, ''))}
                      placeholder='例如 1.5'
                      inputMode='decimal'
                    />
                  </Field>
                ) : null}
              </div>

              {coverMode === 'custom' ? (
                cover ? (
                  <div className='flex items-center gap-3 rounded-[8px] border border-line px-3 py-2.5'>
                    <Icons.photo className='size-4 text-faint' />
                    <span className='min-w-0 flex-1 truncate text-[12px]'>{cover.name}</span>
                    <span className='text-[11px] text-faint'>{formatBytes(cover.bytes)}</span>
                    <Button size='sm' variant='ghost' onClick={() => void pickCover()} isLoading={picking === 'image'}>
                      更换
                    </Button>
                  </div>
                ) : (
                  <Button variant='secondary' onClick={() => void pickCover()} isLoading={picking === 'image'}>
                    <Icons.photo className='size-3.5' /> 选择封面图片
                  </Button>
                )
              ) : null}

              <Field
                label='文案'
                hint={`${text.length} / ${MAX_TEXT}`}
                error={textTooLong ? '超过 1000 字上限，提交会被阻止' : null}
              >
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onBlur={() => {
                    if (textTooLong) setError('文案超过 1000 字，请删减后再提交')
                  }}
                  placeholder='写点什么… 话题与 @ 会原样保留'
                  className='min-h-[132px] w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2.5 text-[13px] leading-6 text-text placeholder:text-faint outline-none focus:border-accent/60 focus:shadow-[0_0_0_3px_var(--wb-focus)]'
                />
              </Field>

              <div className='grid gap-4 sm:grid-cols-2'>
                <Field label='可见范围'>
                  <div className='grid grid-cols-3 gap-1 rounded-[8px] bg-surface-2 p-0.5'>
                    {([0, 1, 2] as const).map((value) => (
                      <button
                        key={value}
                        type='button'
                        onClick={() => setPrivateStatus(value)}
                        className={cn(
                          'h-7 rounded-[6px] text-[11.5px] transition-colors',
                          privateStatus === value ? 'bg-surface font-medium text-text shadow-card' : 'text-muted hover:text-text'
                        )}
                      >
                        {t.visibility[value]}
                      </button>
                    ))}
                  </div>
                </Field>
                <div className='flex items-end pb-1'>
                  <button
                    type='button'
                    onClick={() => setAdvanced((value) => !value)}
                    className='inline-flex items-center gap-1 text-[11.5px] text-muted hover:text-text'
                  >
                    <Icons.chevronDown className={cn('size-3.5 transition-transform', advanced && 'rotate-180')} />
                    高级选项
                  </button>
                </div>
              </div>

              {privateStatus === 1 ? (
                <Alert tone='warn' title='仅自己可见'>
                  这条作品不会公开。适合测试投稿，但仍会进入平台审核流程。
                </Alert>
              ) : null}

              {advanced ? (
                <div className='space-y-3 rounded-[8px] border border-line bg-surface-2 p-3.5'>
                  <div className='flex items-center justify-between'>
                    <div>
                      <p className='text-[12px] text-text'>允许下载</p>
                      <p className='text-[11px] text-faint'>关闭后使用 download_type=1</p>
                    </div>
                    <Switch checked={downloadType === 0} onChange={(checked) => setDownloadType(checked ? 0 : 1)} />
                  </div>
                  <p className='text-[11px] leading-5 text-faint'>
                    扩展字段会整体通过 --data 提交，不能与 --video-id/--title 混用。小程序、音乐与 VR 字段 v1 不提供。
                  </p>
                </div>
              ) : null}

              {error ? <Alert tone='danger' title='无法继续'>{error}</Alert> : null}

              <div className='flex items-center justify-between border-t border-line pt-4'>
                <p className='text-[11px] text-faint'>确认单 10 分钟内有效；修改任何字段都会使旧确认失效。</p>
                <Button
                  variant='primary'
                  size='lg'
                  onClick={() => void prepare()}
                  isLoading={busy}
                  disabled={!video || !canWrite || !text.trim() || textTooLong}
                >
                  生成确认单
                </Button>
              </div>
            </div>
          </Card>
        </div>

        <div className='space-y-4'>
          <Card className='sticky top-4'>
            <CardHeader title='预览' description='以最终提交内容为准。' />
            <div className='p-4'>
              {video ? (
                <div className='space-y-3'>
                  <CoverPlaceholder className='aspect-[16/10] w-full' />
                  <div className='space-y-1.5'>
                    <p className='line-clamp-4 whitespace-pre-wrap text-[12.5px] leading-5 text-text'>
                      {text || '文案会显示在这里'}
                    </p>
                    <div className='flex items-center justify-between text-[11px] text-faint'>
                      <span>{coverMode === 'custom' && cover ? cover.name : coverMode === 'timestamp' ? `第 ${coverTsp || '0'} 秒` : '默认首帧'}</span>
                      <span>{t.visibility[privateStatus]}</span>
                    </div>
                  </div>
                  <div className='rounded-[8px] border border-line bg-surface-2 px-3 py-2 text-[11px] leading-5 text-muted'>
                    媒体 ID 与作品 ID 分开记录；同一素材 24 小时内再次提交会显示历史提醒。
                  </div>
                </div>
              ) : (
                <div className='flex flex-col items-center py-10 text-center text-faint'>
                  <Icons.video className='mb-2 size-6' />
                  <p className='text-[12px]'>先选择一条视频</p>
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title='提交流程' />
            <div className='space-y-2 p-4 text-[11.5px] text-muted'>
              {[
                ['validate', '检查文件与文案'],
                ['upload', '上传视频，持久化媒体 ID'],
                ['cover', '按需上传封面'],
                ['submit', '人工确认后提交投稿'],
                ['verify', '只读核对作品']
              ].map(([key, label], index) => (
                <div key={key} className='flex items-center gap-2'>
                  <span className='flex size-4 items-center justify-center rounded-full bg-surface-2 text-[10px] text-faint'>
                    {index + 1}
                  </span>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <ApprovalDialog
        open={approvalOpen}
        onOpenChange={setApprovalOpen}
        approval={prepared?.approval ?? null}
        duplicate={prepared?.duplicate ?? null}
        busy={busy}
        onConfirm={() => void approve()}
      />
    </div>
  )
}
