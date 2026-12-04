import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import type { JobStatus, JobType } from '@shared/types'
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusPill,
  StepPill,
  Tabs,
  Toolbar,
  TabPanel,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { useJob } from '@/components/job-progress'
import { cn, formatDate, formatDateTime, shortHash } from '@/lib/utils'

const TYPE_LABEL: Record<string, string> = {
  publish: '投稿',
  comment_reply: '评论回复',
  avatar_create: '创建分身',
  avatar_profile_update: '人设更新',
  avatar_voice_create: '音色创建',
  avatar_biz_activate: '场景开通',
  avatar_biz_close: '场景关闭',
  avatar_runtime: '服务切换',
  code_upload: '代码上传',
  code_publish: 'Agent 发布',
  logout: '退出登录',
  cli_update: '组件更新'
}

const STATUS_FILTERS: { value: JobStatus | ''; label: string }[] = [
  { value: '', label: '全部状态' },
  { value: 'awaiting_approval', label: '待确认' },
  { value: 'running', label: '执行中' },
  { value: 'unknown', label: '结果待确认' },
  { value: 'succeeded', label: '已完成' },
  { value: 'failed', label: '失败' },
  { value: 'canceled', label: '已取消' }
]

export function JobsPage() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [tab, setTab] = React.useState('jobs')
  const [status, setStatus] = React.useState<JobStatus | ''>('')
  const [type, setType] = React.useState('')
  const [detailId, setDetailId] = React.useState<string | null>(null)
  const [cancelId, setCancelId] = React.useState<string | null>(null)
  const [retryId, setRetryId] = React.useState<string | null>(null)
  const [actionBusy, setActionBusy] = React.useState(false)
  const [rawOpen, setRawOpen] = React.useState(false)
  const [auditQuery, setAuditQuery] = React.useState('')
  const [exportOpen, setExportOpen] = React.useState(false)
  const [exportFormat, setExportFormat] = React.useState<'csv' | 'json'>('csv')

  const jobs = useQuery({
    queryKey: qk.jobs({ status, type }),
    queryFn: () =>
      call(
        api.jobs.list({
          limit: 100,
          ...(status ? { status } : {}),
          ...(type ? { type: type as JobType } : {})
        })
      ),
    refetchInterval: 4000
  })

  const audit = useQuery({
    queryKey: qk.audit({}),
    queryFn: () => call(api.jobs.audit({ limit: 300 })),
    enabled: tab === 'audit'
  })

  const detail = useJob(detailId)
  const raw = useQuery({
    queryKey: qk.jobRaw(detailId ?? 'none'),
    queryFn: () => call(api.jobs.raw({ jobId: detailId! })),
    enabled: Boolean(detailId) && rawOpen
  })

  React.useEffect(() => {
    setRawOpen(false)
  }, [detailId])

  const cancel = async (): Promise<void> => {
    if (!cancelId) return
    setActionBusy(true)
    try {
      await call(api.jobs.cancel({ jobId: cancelId }))
      toast({ title: '取消请求已记录', tone: 'success' })
      setCancelId(null)
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    } catch (error) {
      toast({ title: '取消失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setActionBusy(false)
    }
  }

  const retry = async (): Promise<void> => {
    if (!retryId) return
    setActionBusy(true)
    try {
      const result = await call(api.jobs.retry({ jobId: retryId }))
      setRetryId(null)
      setDetailId(result.jobId)
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      toast({ title: '已创建新任务，需要重新确认', tone: 'success' })
    } catch (error) {
      toast({ title: '重试失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setActionBusy(false)
    }
  }

  const reconcile = async (): Promise<void> => {
    if (!detailId) return
    setActionBusy(true)
    try {
      await call(api.jobs.reconcile({ jobId: detailId }))
      void queryClient.invalidateQueries()
      toast({ title: '核对完成', tone: 'success' })
    } catch (error) {
      toast({ title: '核对失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setActionBusy(false)
    }
  }

  const doExport = async (): Promise<void> => {
    setActionBusy(true)
    try {
      const result = await call(api.jobs.auditExport({ format: exportFormat }))
      setExportOpen(false)
      if (result.path) toast({ title: `已导出 ${result.rows} 条`, description: result.path, tone: 'success' })
    } catch (error) {
      toast({ title: '导出失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setActionBusy(false)
    }
  }

  const filteredAudit = (audit.data ?? []).filter((entry) => {
    if (!auditQuery.trim()) return true
    const needle = auditQuery.trim().toLowerCase()
    return (
      entry.action.toLowerCase().includes(needle) ||
      entry.result.toLowerCase().includes(needle) ||
      (entry.target ?? '').toLowerCase().includes(needle)
    )
  })

  const job = detail.data

  return (
    <div className='space-y-5'>
      <PageHeader
        title='任务'
        description='结果不确定时只核对，不自动重发。'
        actions={
          <Button variant='secondary' onClick={() => void queryClient.invalidateQueries({ queryKey: ['jobs'] })}>
            <Icons.refresh className='size-3.5' /> 刷新
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={setTab} items={[{ value: 'jobs', label: '任务' }, { value: 'audit', label: '审计' }]}>
        <TabPanel value='jobs'>
          <Toolbar className='mb-3 rounded-[10px] border bg-surface px-3'>
            <Select value={status} onChange={(event) => setStatus(event.target.value as JobStatus | '')} className='h-7 w-36 text-[12px]'>
              {STATUS_FILTERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
            <Select value={type} onChange={(event) => setType(event.target.value)} className='h-7 w-40 text-[12px]'>
              <option value=''>全部类型</option>
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <span className='ml-auto text-[11px] text-faint'>共 {jobs.data?.length ?? 0} 条</span>
          </Toolbar>

          <Card>
            {jobs.isLoading ? (
              <div className='space-y-2 p-5'>
                {Array.from({ length: 6 }).map((_, index) => (
                  <Skeleton key={index} className='h-10' />
                ))}
              </div>
            ) : jobs.isError ? (
              <EmptyState
                icon={Icons.warning}
                title='任务读取失败'
                description={jobs.error instanceof Error ? jobs.error.message : String(jobs.error)}
                action={
                  <Button variant='secondary' onClick={() => void jobs.refetch()}>
                    重试
                  </Button>
                }
              />
            ) : jobs.data?.length === 0 ? (
              <EmptyState icon={Icons.jobs} title='暂无任务' description='发布、回复或分身操作后，这里会出现完整时间线。' />
            ) : (
              <div className='divide-y divide-line'>
                {jobs.data?.map((item) => (
                  <button
                    key={item.id}
                    type='button'
                    onClick={() => setDetailId(item.id)}
                    className='wb-list-row flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2/60'
                  >
                    <div className='flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-surface-2 text-faint'>
                      <Icons.jobs className='size-3.5' />
                    </div>
                    <div className='min-w-0 flex-1'>
                      <div className='flex items-center gap-2'>
                        <p className='truncate text-[12.5px] font-medium text-text'>{item.title}</p>
                        <Badge tone='outline'>{TYPE_LABEL[item.type] ?? item.type}</Badge>
                      </div>
                      <p className='mt-0.5 text-[10.5px] text-faint'>
                        {formatDate(item.createdAt)} · {item.accountLabel ?? '—'} · {item.id.slice(0, 8)}
                        {item.retryOf ? ' · 重试任务' : ''}
                      </p>
                    </div>
                    <StatusPill status={item.status} />
                  </button>
                ))}
              </div>
            )}
          </Card>
        </TabPanel>

        <TabPanel value='audit'>
          <div className='mb-3 flex items-center gap-2'>
            <div className='relative w-64'>
              <Icons.search className='pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint' />
              <Input value={auditQuery} onChange={(event) => setAuditQuery(event.target.value)} placeholder='过滤操作 / 结果 / 目标' className='h-7 pl-8 text-[12px]' />
            </div>
            <span className='text-[11px] text-faint'>{filteredAudit.length} 条</span>
            <Button size='sm' variant='secondary' className='ml-auto' onClick={() => setExportOpen(true)}>
              <Icons.download className='size-3.5' /> 导出审计
            </Button>
          </div>
          <Card>
            {audit.isLoading ? (
              <div className='space-y-2 p-5'>
                <Skeleton className='h-8' />
                <Skeleton className='h-8' />
              </div>
            ) : filteredAudit.length === 0 ? (
              <EmptyState icon={Icons.database} title='暂无审计记录' description='写操作在确认、提交、核对后都会追加审计。' />
            ) : (
              <div className='divide-y divide-line'>
                {filteredAudit.map((entry) => (
                  <div key={entry.id} className='flex items-center gap-3 px-5 py-2.5'>
                    <span className='w-36 shrink-0 text-[10.5px] tabular-nums text-faint'>{formatDateTime(entry.ts)}</span>
                    <span className='w-40 shrink-0 truncate font-mono text-[11px] text-text'>{entry.action}</span>
                    <Badge
                      tone={
                        entry.result === 'verified' || entry.result === 'approved' || entry.result === 'succeeded'
                          ? 'success'
                          : entry.result === 'failed' || entry.result === 'rejected'
                            ? 'danger'
                            : entry.result === 'unknown' || entry.result === 'submitted'
                              ? 'warn'
                              : 'neutral'
                      }
                    >
                      {entry.result}
                    </Badge>
                    <span className='min-w-0 flex-1 truncate text-[11px] text-muted'>{entry.target ?? '—'}</span>
                    <span className='shrink-0 font-mono text-[10px] text-faint'>{entry.requestHash ? shortHash(entry.requestHash, 8) : ''}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabPanel>
      </Tabs>

      <Modal
        open={Boolean(detailId)}
        onOpenChange={(next) => {
          if (!next) setDetailId(null)
        }}
        title={job ? job.title : '任务详情'}
        description={job ? `${TYPE_LABEL[job.type] ?? job.type} · ${job.accountLabel ?? '—'}` : undefined}
        width='max-w-3xl'
        footer={
          job ? (
            <>
              <Button size='sm' variant='ghost' onClick={() => setDetailId(null)}>
                关闭
              </Button>
              <Button
                size='sm'
                variant='ghost'
                onClick={async () => {
                  const payload = JSON.stringify({ job, raw: raw.data }, null, 2)
                  await navigator.clipboard.writeText(payload)
                  toast({ title: '安全副本已复制', tone: 'success' })
                }}
              >
                <Icons.copy className='size-3.5' /> 复制脱敏副本
              </Button>
              {job.status === 'unknown' || job.status === 'failed' ? (
                <Button size='sm' variant='secondary' onClick={() => void reconcile()} isLoading={actionBusy}>
                  核对结果
                </Button>
              ) : null}
              {job.status === 'failed' || job.status === 'unknown' || job.status === 'canceled' ? (
                <Button size='sm' variant='secondary' onClick={() => setRetryId(job.id)}>
                  新建重试
                </Button>
              ) : null}
              {job.status === 'queued' || job.status === 'running' || job.status === 'awaiting_approval' ? (
                <Button size='sm' variant='danger' onClick={() => setCancelId(job.id)}>
                  取消任务
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {!job ? (
          <Skeleton className='h-40' />
        ) : (
          <div className='space-y-5'>
            <div className='flex flex-wrap items-center gap-2'>
              <StatusPill status={job.status} />
              <span className='text-[11px] text-faint'>创建 {formatDateTime(job.createdAt)}</span>
              {job.finishedAt ? <span className='text-[11px] text-faint'>完成 {formatDateTime(job.finishedAt)}</span> : null}
              {job.retryOf ? <Badge tone='outline'>重试自 {shortHash(job.retryOf, 8)}</Badge> : null}
            </div>

            {job.errorCode ? (
              <Alert tone={job.status === 'unknown' ? 'warn' : 'danger'} title={job.errorCode}>
                {job.errorMessage ?? '无错误详情'}
              </Alert>
            ) : null}

            <div>
              <p className='mb-2 text-[11px] font-medium text-muted'>步骤时间线</p>
              <div className='space-y-1'>
                {job.steps.map((step, index) => (
                  <div key={step.seq} className='flex items-start gap-3 rounded-[8px] border border-line px-3 py-2'>
                    <span className='mt-1 flex size-4 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[9px] text-faint'>
                      {index + 1}
                    </span>
                    <div className='min-w-0 flex-1'>
                      <div className='flex items-center gap-2'>
                        <p className='text-[12px] text-text'>{step.label}</p>
                        <span className='font-mono text-[10px] text-faint'>{step.name}</span>
                        <StepPill status={step.status} />
                      </div>
                      {step.responseSummary ? <p className='mt-0.5 text-[11px] text-muted'>{step.responseSummary}</p> : null}
                      {step.errorMessage ? <p className='mt-0.5 text-[11px] text-danger'>{step.errorMessage}</p> : null}
                      {step.logId ? <p className='mt-0.5 font-mono text-[10px] text-faint'>log_id {step.logId}</p> : null}
                    </div>
                    {step.startedAt && step.finishedAt ? (
                      <span className='shrink-0 text-[10px] tabular-nums text-faint'>{step.finishedAt - step.startedAt} ms</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {job.approval ? (
              <div>
                <p className='mb-2 text-[11px] font-medium text-muted'>确认记录</p>
                <div className='rounded-[8px] border border-line bg-surface-2 p-3 text-[11.5px]'>
                  <div className='flex flex-wrap items-center gap-3 text-faint'>
                    <span>hash {shortHash(job.approval.payloadHash, 16)}</span>
                    <span>创建 {formatDateTime(job.approval.expiresAt - 10 * 60 * 1000)}</span>
                    <span>{job.approval.approvedAt ? `确认 ${formatDateTime(job.approval.approvedAt)}` : '未确认'}</span>
                  </div>
                  <div className='mt-2 space-y-1'>
                    {job.approval.summary.lines.map((line) => (
                      <div key={line.label} className='flex gap-3'>
                        <span className='w-20 shrink-0 text-faint'>{line.label}</span>
                        <span className='text-text'>{line.value}</span>
                      </div>
                    ))}
                    {job.approval.summary.content ? (
                      <p className='mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-[6px] bg-surface px-2.5 py-2 text-text'>
                        {job.approval.summary.content}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            <div>
              <button
                type='button'
                onClick={() => setRawOpen((value) => !value)}
                className='flex items-center gap-1 text-[11px] font-medium text-muted hover:text-text'
              >
                <Icons.chevronDown className={cn('size-3.5 transition-transform', rawOpen && 'rotate-180')} />
                原始数据（已脱敏）
              </button>
              {rawOpen ? (
                raw.isLoading ? (
                  <Skeleton className='mt-2 h-24' />
                ) : raw.isError ? (
                  <Alert tone='danger' className='mt-2'>
                    {raw.error instanceof Error ? raw.error.message : String(raw.error)}
                  </Alert>
                ) : (
                  <div className='mt-2 space-y-2'>
                    {raw.data?.truncated ? <p className='text-[11px] text-warn'>部分响应已截断到 256 KiB。</p> : null}
                    {raw.data?.steps.map((step) => (
                      <div key={step.seq} className='rounded-[6px] border border-line bg-surface-2 p-2.5'>
                        <div className='flex items-center justify-between'>
                          <p className='text-[11px] font-medium'>{step.name}</p>
                          {step.logId ? <span className='font-mono text-[10px] text-faint'>{step.logId}</span> : null}
                        </div>
                        <pre className='mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-4 text-muted'>
                          {step.response ?? step.request ?? '（无原始数据）'}
                        </pre>
                      </div>
                    ))}
                  </div>
                )
              ) : null}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelId)}
        onOpenChange={(next) => {
          if (!next) setCancelId(null)
        }}
        title='取消任务'
        description='已发送的写操作会被标记为结果待确认，不会自动重发。'
        tone='danger'
        confirmLabel='取消任务'
        busy={actionBusy}
        onConfirm={() => void cancel()}
      />

      <ConfirmDialog
        open={Boolean(retryId)}
        onOpenChange={(next) => {
          if (!next) setRetryId(null)
        }}
        title='新建重试任务'
        description='重试会创建新任务并重新预览确认，原任务记录保持不变。'
        confirmLabel='创建重试'
        busy={actionBusy}
        onConfirm={() => void retry()}
      />

      <ConfirmDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title='导出审计'
        description='导出只包含摘要与哈希，不包含 token 或完整个人资料。'
        confirmLabel='选择位置并导出'
        busy={actionBusy}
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
