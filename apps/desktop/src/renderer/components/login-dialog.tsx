import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { api, call } from '@/lib/wb'
import { useUi } from '@/app/store'
import { Alert, Button, Modal } from '@/components/ui'
import { Icons } from '@/components/icons'

interface SessionState {
  sessionId: string
  status: 'pending' | 'logged_in' | 'expired'
  qr: string | null
  message: string | null
  expiresAt: number
  retryAfterMs: number
}

export function LoginDialog() {
  const open = useUi((state) => state.loginDialogOpen)
  const setOpen = useUi((state) => state.setLoginDialogOpen)
  const queryClient = useQueryClient()
  const [session, setSession] = React.useState<SessionState | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [starting, setStarting] = React.useState(false)
  const [slow, setSlow] = React.useState(false)
  const [checking, setChecking] = React.useState(false)
  const [remaining, setRemaining] = React.useState(0)
  const sessionRef = React.useRef<SessionState | null>(null)
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const busyRef = React.useRef(false)
  const checkRef = React.useRef<() => void>(() => undefined)

  sessionRef.current = session

  const finish = React.useCallback(() => {
    void queryClient.invalidateQueries()
    setOpen(false)
  }, [queryClient, setOpen])

  const check = React.useCallback(async () => {
    const current = sessionRef.current
    if (!current || busyRef.current || current.status !== 'pending') return
    if (current.expiresAt <= Date.now()) {
      setSession((prev) => (prev ? { ...prev, status: 'expired' } : prev))
      return
    }
    busyRef.current = true
    setChecking(true)
    try {
      const result = await call(api.auth.complete({ sessionId: current.sessionId }))
      if (result.status === 'logged_in') {
        finish()
        return
      }
      setSession((prev) =>
        prev
          ? {
              ...prev,
              status: 'pending',
              message: result.message,
              expiresAt: result.expiresAt,
              retryAfterMs: result.retryAfterMs || prev.retryAfterMs
            }
          : prev
      )
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      busyRef.current = false
      setChecking(false)
    }
  }, [finish])

  checkRef.current = () => {
    void check()
  }

  const start = React.useCallback(
    async (cancelled: () => boolean) => {
      setSession(null)
      setError(null)
      setStarting(true)
      setSlow(false)
      busyRef.current = false
      try {
        const result = await call(api.auth.begin({}))
        if (cancelled()) return
        if (result.status === 'logged_in') {
          finish()
          return
        }
        setSession({
          sessionId: result.sessionId,
          status: 'pending',
          qr: result.qrImageDataUrl,
          message: result.message,
          expiresAt: result.expiresAt,
          retryAfterMs: result.retryAfterMs || 3000
        })
      } catch (caught) {
        if (!cancelled()) setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        if (!cancelled()) setStarting(false)
      }
    },
    [finish]
  )

  React.useEffect(() => {
    if (!starting) return
    const timer = setTimeout(() => setSlow(true), 3000)
    return () => clearTimeout(timer)
  }, [starting])

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    void start(() => cancelled)
    return () => {
      cancelled = true
      const current = sessionRef.current
      if (current) void api.auth.cancel({ sessionId: current.sessionId })
      clearTimeout(timerRef.current)
    }
  }, [open, start])

  React.useEffect(() => {
    if (!open || !session) return
    const tick = (): void => {
      const left = Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000))
      setRemaining(left)
      if (left === 0 && session.status === 'pending') {
        setSession((prev) => (prev ? { ...prev, status: 'expired' } : prev))
      }
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [open, session])

  React.useEffect(() => {
    if (!open || !session || session.status !== 'pending') return
    const poll = (): void => {
      checkRef.current()
      timerRef.current = setTimeout(poll, Math.max(1000, session.retryAfterMs))
    }
    timerRef.current = setTimeout(poll, Math.max(1000, session.retryAfterMs))
    return () => clearTimeout(timerRef.current)
  }, [open, session])

  const restart = async (): Promise<void> => {
    const current = sessionRef.current
    if (current) await api.auth.cancel({ sessionId: current.sessionId }).catch(() => undefined)
    await start(() => false)
  }

  const expired = session?.status === 'expired'

  return (
    <Modal
      open={open}
      onOpenChange={(next) => setOpen(next)}
      title={expired ? '二维码已过期' : '连接抖音账号'}
      description='用抖音 App 扫一扫。二维码只显示在当前窗口，关闭即停止检查。'
      width='max-w-[440px]'
      footer={
        <>
          <Button variant='ghost' onClick={() => setOpen(false)}>
            取消
          </Button>
          {expired ? (
            <Button variant='primary' onClick={() => void restart()}>
              刷新二维码
            </Button>
          ) : (
            <Button variant='primary' onClick={() => void check()} isLoading={checking} disabled={!session}>
              我已扫码
            </Button>
          )}
        </>
      }
    >
      <div className='space-y-4'>
        {starting ? (
          <div className='flex h-[264px] flex-col items-center justify-center gap-3 rounded-[14px] border border-line bg-surface-2'>
            <Icons.spinner className='size-5 wb-spin text-muted' />
            <p className='text-[12px] text-muted'>{slow ? '正在联系抖音，请稍候…' : '正在生成二维码…'}</p>
          </div>
        ) : error ? (
          <Alert tone='danger' title='暂时无法开始连接'>
            <p>{error}</p>
            <Button size='sm' variant='secondary' className='mt-2' onClick={() => void restart()}>
              重试
            </Button>
          </Alert>
        ) : session?.qr ? (
          <div className='relative flex flex-col items-center rounded-[16px] border border-line bg-white px-5 py-6 shadow-[0_1px_0_rgba(0,0,0,0.02)]'>
            <div className='rounded-[10px] bg-white p-1'>
              <img src={session.qr} alt='抖音登录二维码' className='size-[220px] rounded-[6px]' />
            </div>
            <p className='mt-3 text-[12px] text-[#6b7078]'>
              {expired ? '二维码已失效，请刷新后重试' : '打开抖音 App，点击右上角「扫一扫」'}
            </p>
          </div>
        ) : (
          <div className='flex h-[264px] flex-col items-center justify-center gap-2 rounded-[14px] border border-line bg-surface-2 text-muted'>
            <Icons.shield className='size-6' />
            <p className='text-[12px]'>二维码准备中…</p>
          </div>
        )}

        <div className='space-y-1.5 rounded-[10px] border border-line bg-surface-2 px-3.5 py-3 text-[12px] leading-5 text-muted'>
          <p>1. 打开抖音，点击右上角「扫一扫」。</p>
          <p>2. 扫描后回到这里，点击「我已扫码」。</p>
          <p>3. 登录凭据由官方组件保存在本机，工作台不读取、不上传。</p>
        </div>

        {session?.status === 'pending' ? (
          <div className='flex items-center justify-between text-[11px] text-faint'>
            <span>二维码剩余 {Math.max(0, remaining)} 秒</span>
            <span>{checking ? '正在检查…' : '扫码后会自动继续'}</span>
          </div>
        ) : null}
        {session?.message ? <p className='text-[12px] text-warn'>{session.message}</p> : null}
      </div>
    </Modal>
  )
}
