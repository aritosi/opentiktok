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
}

export function LoginDialog() {
  const open = useUi((state) => state.loginDialogOpen)
  const setOpen = useUi((state) => state.setLoginDialogOpen)
  const queryClient = useQueryClient()
  const [session, setSession] = React.useState<SessionState | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [starting, setStarting] = React.useState(false)
  const [checking, setChecking] = React.useState(false)
  const [remaining, setRemaining] = React.useState(180)
  const sessionRef = React.useRef<SessionState | null>(null)
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const busyRef = React.useRef(false)
  const checkRef = React.useRef<() => void>(() => undefined)

  sessionRef.current = session

  const finish = React.useCallback(() => {
    void queryClient.invalidateQueries()
    setOpen(false)
  }, [queryClient, setOpen])

  const check = React.useCallback(async () => {
    const current = sessionRef.current
    if (!current || busyRef.current) return
    busyRef.current = true
    setChecking(true)
    try {
      const result = await call(api.auth.complete({ sessionId: current.sessionId }))
      if (result.status === 'logged_in') {
        finish()
        return
      }
      setSession((prev) => (prev ? { ...prev, status: 'pending', message: result.message } : prev))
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

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setSession(null)
    setError(null)
    setStarting(true)
    busyRef.current = false
    void (async () => {
      try {
        const result = await call(api.auth.begin({}))
        if (cancelled) return
        if (result.status === 'logged_in') {
          finish()
          return
        }
        setSession({
          sessionId: result.sessionId,
          status: result.status,
          qr: result.qrImageDataUrl,
          message: result.message,
          expiresAt: result.expiresAt
        })
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        if (!cancelled) setStarting(false)
      }
    })()
    return () => {
      cancelled = true
      const current = sessionRef.current
      if (current) void api.auth.cancel({ sessionId: current.sessionId })
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [open, finish])

  React.useEffect(() => {
    if (!open || !session || session.status !== 'pending') return
    setRemaining(Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000)))
    const tick = setInterval(() => {
      setRemaining(Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000)))
    }, 1000)
    return () => clearInterval(tick)
  }, [open, session])

  React.useEffect(() => {
    if (!open || !session || session.status !== 'pending') return
    const poll = (): void => {
      checkRef.current()
      timerRef.current = setTimeout(poll, 3000)
    }
    timerRef.current = setTimeout(poll, 3000)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [open, session])

  return (
    <Modal
      open={open}
      onOpenChange={(next) => setOpen(next)}
      title='登录抖音账号'
      description='请使用抖音「扫一扫」扫描二维码。扫码只在当前窗口展示，关闭对话框即停止轮询。'
      width='max-w-[460px]'
      footer={
        <>
          <Button variant='ghost' onClick={() => setOpen(false)}>
            关闭
          </Button>
          <Button variant='primary' onClick={() => void check()} isLoading={checking} disabled={!session}>
            我已扫码
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        {starting ? (
          <div className='flex h-56 items-center justify-center rounded-[10px] border border-line bg-surface-2'>
            <div className='flex items-center gap-2 text-[12px] text-muted'>
              <Icons.spinner className='size-4 wb-spin' /> 正在生成二维码…
            </div>
          </div>
        ) : error ? (
          <Alert tone='danger' title='无法发起登录'>
            {error}
          </Alert>
        ) : session?.qr ? (
          <div className='flex flex-col items-center rounded-[10px] border border-line bg-white px-4 py-5'>
            <img src={session.qr} alt='抖音登录二维码' className='size-[220px] rounded-[6px]' />
            <p className='mt-3 text-[12px] text-muted'>二维码约 3 分钟内有效</p>
          </div>
        ) : (
          <div className='flex h-56 flex-col items-center justify-center gap-2 rounded-[10px] border border-line bg-surface-2 text-muted'>
            <Icons.shield className='size-6' />
            <p className='text-[12px]'>二维码准备中，或当前环境不支持展示</p>
          </div>
        )}

        <div className='rounded-[10px] border border-line bg-surface-2 px-3.5 py-3 text-[12px] leading-5 text-muted'>
          <p>1. 打开抖音 App，点击右上角「扫一扫」。</p>
          <p>2. 扫描后回到这里，点击「我已扫码」。</p>
          <p>3. 登录态由官方 CLI 保存在本机，工作台不读取、不导出 token。</p>
        </div>
        {session?.status === 'pending' ? (
          <div className='flex items-center justify-between text-[11px] text-faint'>
            <span>剩余 {Math.max(0, remaining)} 秒</span>
            <span>{checking ? '正在检查扫码结果…' : '每 3 秒检查一次'}</span>
          </div>
        ) : null}
        {session?.message ? <p className='text-[12px] text-warn'>{session.message}</p> : null}
      </div>
    </Modal>
  )
}
