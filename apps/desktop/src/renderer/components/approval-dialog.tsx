import * as React from 'react'

import type { ApprovalDto } from '@shared/types'
import { Alert, Badge, Button, Checkbox, Modal } from '@/components/ui'
import { Icons } from '@/components/icons'
import { formatBytes, shortHash } from '@/lib/utils'

export function ApprovalDialog({
  open,
  onOpenChange,
  approval,
  duplicate,
  busy,
  confirmLabel = '确认并提交',
  onConfirm
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  approval: ApprovalDto | null
  duplicate?: { publishedAt: number; videoId: string | null } | null
  busy?: boolean
  confirmLabel?: string
  onConfirm: () => void
}) {
  const [checked, setChecked] = React.useState(false)
  const [remaining, setRemaining] = React.useState(0)

  React.useEffect(() => {
    if (!open) setChecked(false)
  }, [open])

  React.useEffect(() => {
    if (!open || !approval) return
    const tick = (): void => setRemaining(Math.max(0, Math.round((approval.expiresAt - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [open, approval])

  if (!approval) return null
  const summary = approval.summary
  const expired = remaining <= 0

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={summary.title}
      description={`${summary.operation} · ${summary.accountLabel}`}
      width='max-w-[620px]'
      footer={
        <>
          <Button variant='ghost' onClick={() => onOpenChange(false)} disabled={busy}>
            取消
          </Button>
          <Button
            variant='primary'
            onClick={onConfirm}
            isLoading={busy}
            disabled={!checked || expired}
          >
            {expired ? '确认已过期' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <div className='flex flex-wrap items-center gap-2 text-[11px] text-faint'>
          <Badge tone='outline'>确认单 {shortHash(approval.payloadHash, 8)}</Badge>
          <span>剩余 {remaining} 秒</span>
          <span>·</span>
          <span>任何修改都会使确认失效</span>
        </div>

        {duplicate ? (
          <Alert tone='warn' title='24 小时内出现过相同素材'>
            上次记录：{new Date(duplicate.publishedAt).toLocaleString()}
            {duplicate.videoId ? ` · 作品 ${shortHash(duplicate.videoId, 10)}` : ''}。继续提交会再次产生一条投稿。
          </Alert>
        ) : null}

        {summary.lines.length > 0 ? (
          <div className='divide-y divide-line rounded-[8px] border border-line'>
            {summary.lines.map((line) => (
              <div key={line.label} className='flex gap-4 px-3 py-2 text-[12px]'>
                <span className='w-20 shrink-0 text-faint'>{line.label}</span>
                <span className='min-w-0 flex-1 break-words text-text'>{line.value}</span>
              </div>
            ))}
          </div>
        ) : null}

        {summary.media ? (
          <div className='flex items-center gap-3 rounded-[8px] border border-line bg-surface-2 px-3 py-2.5'>
            <Icons.file className='size-4 text-faint' />
            <div className='min-w-0 flex-1'>
              <p className='truncate text-[12px] text-text'>{summary.media.name}</p>
              <p className='text-[11px] text-faint'>
                {formatBytes(summary.media.bytes)} · SHA-256 {summary.media.sha256Short}
              </p>
            </div>
          </div>
        ) : null}

        {summary.content ? (
          <div>
            <p className='mb-1.5 text-[11px] font-medium text-muted'>最终内容</p>
            <div className='max-h-52 overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[12.5px] leading-6 text-text'>
              {summary.content}
            </div>
          </div>
        ) : null}

        {summary.risks.length > 0 ? (
          <Alert tone='warn' title='提交前请确认'>
            <ul className='list-disc space-y-0.5 pl-4'>
              {summary.risks.map((risk) => (
                <li key={risk}>{risk}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <Checkbox
          checked={checked}
          onChange={setChecked}
          label='我已核对以上内容，并确认对当前账号执行本次操作'
          description='确认单 10 分钟内有效；执行后结果会写入任务与审计记录。'
        />
      </div>
    </Modal>
  )
}
