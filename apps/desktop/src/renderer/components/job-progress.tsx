import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { t } from '@/i18n/zh-CN'
import { Alert, Button, StepPill, StatusPill, useToast } from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatDateTime } from '@/lib/utils'

const ACTIVE = new Set(['queued', 'running', 'awaiting_approval'])

export function JobProgress({ jobId, compact = false }: { jobId: string; compact?: boolean }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { toast } = useToast()
  const [busy, setBusy] = React.useState(false)
  const job = useQuery({
    queryKey: qk.job(jobId),
    queryFn: () => call(api.jobs.detail({ jobId })),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && ACTIVE.has(status) ? 1200 : false
    }
  })

  const data = job.data
  const active = data ? ACTIVE.has(data.status) || data.status === 'running' : false

  if (job.isLoading) {
    return (
      <div className='flex items-center gap-2 px-1 py-2 text-[12px] text-muted'>
        <Icons.spinner className='size-3.5 wb-spin' /> 正在读取任务状态…
      </div>
    )
  }

  if (!data) {
    return null
  }

  return (
    <div className='space-y-3'>
      <div className='flex items-center gap-2'>
        <StatusPill status={data.status} />
        <span className='text-[11px] text-faint'>任务 {data.id.slice(0, 8)}</span>
        {active ? <Icons.spinner className='ml-auto size-3.5 wb-spin text-accent-text' /> : null}
        <Button
          size='sm'
          variant='ghost'
          className={cn(!active && 'ml-auto')}
          onClick={() => navigate('/jobs')}
        >
          任务中心 <Icons.chevronRight className='size-3' />
        </Button>
      </div>

      <div className='space-y-0.5'>
        {data.steps.map((step, index) => (
          <div key={step.seq} className='flex items-start gap-2.5'>
            <div className='flex flex-col items-center'>
              <span
                className={cn(
                  'mt-1.5 size-1.5 rounded-full',
                  step.status === 'succeeded'
                    ? 'bg-success'
                    : step.status === 'failed'
                      ? 'bg-danger'
                      : step.status === 'unknown'
                        ? 'bg-warn'
                        : step.status === 'running'
                          ? 'bg-accent'
                          : 'bg-line-strong'
                )}
              />
              {index < data.steps.length - 1 ? <span className='my-0.5 h-4 w-px bg-line' /> : null}
            </div>
            <div className='flex min-w-0 flex-1 items-start justify-between gap-3 py-0.5'>
              <div className='min-w-0'>
                <p className='text-[12px] text-text'>{step.label}</p>
                {step.responseSummary && !compact ? (
                  <p className='truncate text-[11px] text-faint'>{step.responseSummary}</p>
                ) : null}
                {step.errorMessage ? (
                  <p className='text-[11px] leading-4 text-danger'>{step.errorMessage}</p>
                ) : null}
              </div>
              <div className='flex shrink-0 items-center gap-2'>
                {step.finishedAt && step.startedAt ? (
                  <span className='text-[10px] tabular-nums text-faint'>{step.finishedAt - step.startedAt} ms</span>
                ) : null}
                <StepPill status={step.status} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {data.status === 'unknown' ? (
        <Alert
          tone='warn'
          title='结果待确认'
          action={
            <Button
              size='sm'
              variant='secondary'
              isLoading={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await call(api.jobs.reconcile({ jobId }))
                  await queryClient.invalidateQueries()
                  toast({ title: '核对完成', tone: 'success' })
                } catch (error) {
                  toast({ title: '核对失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
                } finally {
                  setBusy(false)
                }
              }}
            >
              核对结果
            </Button>
          }
        >
          {data.errorMessage ?? '写入可能已经发送。只允许用只读命令核对，不会自动重发。'}
        </Alert>
      ) : null}

      {data.status === 'awaiting_approval' ? (
        <Alert tone='warn' title='等待确认'>
          {data.errorCode === 'AGREEMENT_REQUIRED'
            ? '需要阅读并同意服务协议后继续。'
            : data.errorMessage ?? '需要补充确认后才能继续。'}
        </Alert>
      ) : null}

      {data.status === 'failed' ? (
        <Alert tone='danger' title='任务失败'>
          {data.errorMessage ?? data.errorCode ?? '未知错误'} · {formatDateTime(data.updatedAt)}
        </Alert>
      ) : null}
    </div>
  )
}

export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: jobId ? qk.job(jobId) : ['jobs', 'none'],
    queryFn: () => call(api.jobs.detail({ jobId: jobId! })),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && ACTIVE.has(status) ? 1500 : false
    }
  })
}

export const JOB_STATUS_LABEL = t.jobStatus
