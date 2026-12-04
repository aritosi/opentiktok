import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { MediaInfo, ZipInspection } from '@shared/types'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  Skeleton,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { JobProgress, useJob } from '@/components/job-progress'
import { formatBytes, formatDate } from '@/lib/utils'

export function AgentPage() {
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)

  const info = useQuery({
    queryKey: qk.agent,
    queryFn: () => call(api.agent.info()),
    enabled: loggedIn,
    retry: false
  })

  const [zip, setZip] = React.useState<MediaInfo | null>(null)
  const [inspection, setInspection] = React.useState<ZipInspection | null>(null)
  const [picking, setPicking] = React.useState(false)
  const [uploadJobId, setUploadJobId] = React.useState<string | null>(null)
  const [publishJobId, setPublishJobId] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [downloading, setDownloading] = React.useState(false)
  const [templateDir, setTemplateDir] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const publishJob = useJob(publishJobId)
  const deploy = useQuery({
    queryKey: ['agent', 'deploy', publishJobId],
    queryFn: () => call(api.agent.status({ jobId: publishJobId! })),
    enabled: Boolean(publishJobId) && publishJob.data?.status === 'running',
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 15_000 : false)
  })

  React.useEffect(() => {
    if (publishJob.data?.status === 'succeeded') {
      void queryClient.invalidateQueries({ queryKey: qk.agent })
      void deploy.refetch()
    }
  }, [publishJob.data?.status, queryClient, deploy])

  const pickZip = async (): Promise<void> => {
    setPicking(true)
    setError(null)
    try {
      const media = await call(api.media.pick({ kind: 'zip' }))
      if (media) {
        setZip(media)
        const result = await call(api.agent.inspect({ zipPath: media.path }))
        setInspection(result)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPicking(false)
    }
  }

  const upload = async (): Promise<void> => {
    if (!zip) return
    setBusy(true)
    setError(null)
    try {
      const result = await call(api.agent.upload({ zipPath: zip.path }))
      setUploadJobId(result.jobId)
      setInspection(result.inspection)
      toast({ title: '代码包上传任务已开始', tone: 'success' })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const publish = async (): Promise<void> => {
    const artifactUrl = info.data?.artifactUrl
    if (!artifactUrl) {
      setError('请先上传代码包，并确认已取得本次 Artifact URL')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await call(api.agent.publish({ artifactId: artifactUrl }))
      setPublishJobId(result.jobId)
      toast({ title: '发布任务已开始', tone: 'success' })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const download = async (): Promise<void> => {
    setDownloading(true)
    try {
      const result = await call(api.agent.downloadTemplate())
      setTemplateDir(result.directory)
      toast({ title: '模板已下载', description: result.path, tone: 'success' })
    } catch (caught) {
      toast({ title: '下载失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setDownloading(false)
    }
  }

  if (!loggedIn) {
    return (
      <div>
        <PageHeader title='自建 Agent' description='模板、代码包、发布与部署状态。' />
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要登录后使用'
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

  const highCode = info.data
  const deployed = deploy.data?.deployStatus === 'DEPLOYED' && deploy.data.status === 'succeeded'

  return (
    <div className='space-y-5'>
      <PageHeader
        title='自建 Agent'
        description='代码包只做本地结构与安全校验，应用不执行包内代码、不运行 npm install。'
        actions={
          <Button variant='secondary' onClick={() => navigate('/avatar')}>
            <Icons.avatar className='size-3.5' /> 返回分身
          </Button>
        }
      />

      {error ? <Alert tone='danger' title='当前操作未完成'>{error}</Alert> : null}

      <div className='grid items-start gap-4 lg:grid-cols-2'>
        <Card>
          <CardHeader
            title='当前发布'
            description='TemplateURL 与 ArtifactURL 会过期，发布必须使用本次上传返回的 URL。'
            action={
              <Button size='sm' variant='ghost' onClick={() => void info.refetch()} isLoading={info.isFetching}>
                <Icons.refresh className='size-3.5' /> 刷新
              </Button>
            }
          />
          {info.isLoading ? (
            <div className='space-y-2 p-5'>
              <Skeleton className='h-8' />
              <Skeleton className='h-8' />
            </div>
          ) : info.isError ? (
            <div className='p-5'>
              <Alert tone='danger'>{info.error instanceof Error ? info.error.message : String(info.error)}</Alert>
            </div>
          ) : (
            <div className='space-y-3 p-5'>
              <Row label='代码包' value={highCode?.exists ? '已存在' : '未上传'} />
              <Row label='Artifact URL' value={highCode?.artifactUrl ? '本次返回可用' : '—'} />
              <Row label='Artifact SHA-256' value={highCode?.artifactSha256?.slice(0, 16) ?? '—'} />
              <Row label='版本' value={highCode?.version ?? '—'} />
              <Row label='Release ID' value={highCode?.releaseId ?? '—'} />
              <div className='flex gap-2 pt-1'>
                <Button size='sm' variant='secondary' onClick={() => void download()} isLoading={downloading}>
                  <Icons.download className='size-3.5' /> 下载模板
                </Button>
                {templateDir ? (
                  <Button size='sm' variant='ghost' onClick={() => void call(api.agent.openFolder({ path: templateDir }))}>
                    <Icons.folder className='size-3.5' /> 打开目录
                  </Button>
                ) : null}
              </div>
              <Alert tone='neutral'>
                模板下载只保存到工作区，不会自动解压执行。开发、构建与依赖安装请在你的本地环境完成。
              </Alert>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title='上传代码包'
            description='ZIP ≤ 20 MiB；拒绝 node_modules、路径穿越、符号链接与敏感文件。'
            action={
              zip ? (
                <Button size='sm' variant='ghost' onClick={() => void pickZip()} isLoading={picking}>
                  更换
                </Button>
              ) : null
            }
          />
          <div className='space-y-3 p-5'>
            {zip && inspection ? (
              <>
                <div className='flex items-center gap-3 rounded-[8px] border border-line px-3 py-2.5'>
                  <Icons.zip className='size-4 text-faint' />
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-[12px] text-text'>{zip.name}</p>
                    <p className='text-[11px] text-faint'>
                      {formatBytes(zip.bytes)} · 解压后 {formatBytes(inspection.totalUncompressed)} · {inspection.entries.length} 个条目
                    </p>
                  </div>
                  <Badge tone={inspection.ok ? 'success' : 'danger'}>{inspection.ok ? '结构通过' : '已阻止'}</Badge>
                </div>
                {inspection.problems.length > 0 ? (
                  <Alert tone='danger' title='本地校验未通过'>
                    <ul className='list-disc space-y-0.5 pl-4'>
                      {inspection.problems.slice(0, 8).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}
                {inspection.warnings.length > 0 ? (
                  <Alert tone='warn' title='需要确认的提示'>
                    <ul className='list-disc space-y-0.5 pl-4'>
                      {inspection.warnings.slice(0, 8).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}
                <div className='max-h-40 overflow-y-auto rounded-[8px] border border-line bg-surface-2 px-3 py-2 font-mono text-[10.5px] leading-5 text-muted'>
                  {inspection.entries.slice(0, 80).map((entry) => (
                    <div key={entry.name} className='truncate'>
                      {entry.dir ? '▸' : '·'} {entry.name}
                    </div>
                  ))}
                </div>
                <div className='flex gap-2'>
                  <Button variant='primary' size='sm' onClick={() => void upload()} isLoading={busy} disabled={!inspection.ok}>
                    确认并上传
                  </Button>
                  <span className='self-center text-[11px] text-faint'>上传后会复核本次 Artifact URL</span>
                </div>
              </>
            ) : (
              <button
                type='button'
                onClick={() => void pickZip()}
                className='flex w-full flex-col items-center justify-center rounded-[10px] border border-dashed border-line-strong px-6 py-10 hover:border-accent/40 hover:bg-accent-soft/40'
              >
                <Icons.cloudUpload className='mb-2 size-5 text-faint' />
                <p className='text-[12.5px] font-medium'>{picking ? '正在打开选择器…' : '选择 ZIP 代码包'}</p>
                <p className='mt-1 text-[11px] text-faint'>选择后立即在本地做结构校验，不发送请求</p>
              </button>
            )}
            {uploadJobId ? (
              <div className='border-t border-line pt-3'>
                <JobProgress jobId={uploadJobId} compact />
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title='发布与部署'
          description='每 15 秒查询一次，最长 10 分钟；必须匹配本次 Version / ReleaseID。'
          action={
            <div className='flex gap-2'>
              <Button
                size='sm'
                variant='secondary'
                onClick={() => void publish()}
                isLoading={busy}
                disabled={!info.data?.artifactUrl || publishJob.data?.status === 'running'}
              >
                <Icons.upload className='size-3.5' /> 发布本次代码
              </Button>
              {publishJobId ? (
                <Button size='sm' variant='ghost' onClick={() => void deploy.refetch()} isLoading={deploy.isFetching}>
                  继续查询
                </Button>
              ) : null}
            </div>
          }
        />
        <div className='space-y-4 p-5'>
          {!publishJobId ? (
            <EmptyState
              icon={Icons.gitBranch}
              title='尚未发起发布'
              description='上传代码包后，再使用本次 Artifact URL 发布。'
              className='py-8'
            />
          ) : (
            <>
              <JobProgress jobId={publishJobId} />
              {deploy.data ? (
                <div className='grid gap-3 sm:grid-cols-4'>
                  <Stat label='部署状态' value={deploy.data.deployStatus ?? '未知'} />
                  <Stat label='本次版本' value={deploy.data.version || '—'} />
                  <Stat label='Release ID' value={deploy.data.releaseId || '—'} />
                  <Stat label='任务状态' value={deploy.data.status} />
                </div>
              ) : null}
              {deployed ? (
                <Alert
                  tone='success'
                  title='部署完成，尚未自动切流'
                  action={
                    <Button size='sm' variant='primary' onClick={() => navigate('/avatar')}>
                      去场景管理
                    </Button>
                  }
                >
                  部署成功后仍需显式确认，才会把场景切到自建服务。
                </Alert>
              ) : null}
              {deploy.data?.deployStatus === 'FAILED' ? (
                <Alert tone='danger' title='部署失败'>
                  {deploy.data.message ?? '服务端未返回原因'}
                </Alert>
              ) : null}
              {deploy.data?.deployStatus === 'DEPLOYING' ? (
                <Alert tone='neutral' title='部署中'>
                  不要重复上传或发布。10 分钟后自动轮询会停止，可手动继续查询。
                </Alert>
              ) : null}
              <p className='text-[11px] text-faint'>
                最近操作：{publishJob.data ? formatDate(publishJob.data.updatedAt) : '—'}
              </p>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex items-center justify-between gap-4 text-[12px]'>
      <span className='text-faint'>{label}</span>
      <span className='max-w-[65%] truncate text-right text-text'>{value}</span>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className='rounded-[8px] border border-line bg-surface-2 px-3 py-2'>
      <p className='text-[10.5px] text-faint'>{label}</p>
      <p className='truncate text-[12px] font-medium'>{value}</p>
    </div>
  )
}
