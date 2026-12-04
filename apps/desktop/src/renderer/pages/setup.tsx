import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { CliInstallProgress, CliSource } from '@shared/types'
import { Alert, Badge, Button, Card, Field, Input, Spinner, useToast } from '@/components/ui'
import { Icons } from '@/components/icons'
import { LoginDialog } from '@/components/login-dialog'
import { cn, formatCount } from '@/lib/utils'

const INSTALL_STEPS: { key: CliInstallProgress['stage'][]; label: string }[] = [
  { key: ['resolve'], label: '获取官方版本' },
  { key: ['download'], label: '下载连接组件' },
  { key: ['verify', 'extract'], label: '校验并解压' },
  { key: ['install', 'probe', 'done'], label: '检测能力' }
]

export function SetupPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()

  const [progress, setProgress] = React.useState<CliInstallProgress | null>(null)
  const [installing, setInstalling] = React.useState(false)
  const [installError, setInstallError] = React.useState<string | null>(null)
  const [advanced, setAdvanced] = React.useState(false)
  const [manualPath, setManualPath] = React.useState('')
  const [reprobing, setReprobing] = React.useState(false)

  React.useEffect(() => {
    const unsubscribe = api.cli.onInstallProgress((next) => setProgress(next))
    return unsubscribe
  }, [])

  const data = bootstrap.data
  const cli = data?.cli
  const account = dashboard.data?.account ?? data?.accounts.find((item) => item.id === data.activeAccountId) ?? null
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)
  const connected = loggedIn && Boolean(account)
  const hasCli = Boolean(cli?.found)
  const checking = !hasCli && cli?.probeState === 'pending'
  const demo = Boolean(cli?.demo)

  const install = async (): Promise<void> => {
    setInstalling(true)
    setInstallError(null)
    setProgress(null)
    try {
      await call(api.cli.install())
      await queryClient.invalidateQueries()
      await queryClient.refetchQueries({ queryKey: qk.bootstrap })
      toast({ title: '连接组件已准备好', tone: 'success' })
      setLoginOpen(true)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setInstallError(message)
      setProgress((prev) =>
        prev && prev.stage !== 'error'
          ? { ...prev, stage: 'error', message, error: message }
          : progress
      )
    } finally {
      setInstalling(false)
    }
  }

  const connect = (): void => {
    if (!hasCli) {
      void install()
      return
    }
    setLoginOpen(true)
  }

  const reprobe = async (): Promise<void> => {
    setReprobing(true)
    try {
      await call(api.cli.reprobe(manualPath.trim() ? { path: manualPath.trim() } : {}))
      await queryClient.invalidateQueries()
      toast({ title: '已重新检测', tone: 'success' })
    } catch (error) {
      toast({ title: '检测失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setReprobing(false)
    }
  }

  const copyDiagnostics = async (): Promise<void> => {
    try {
      const diagnostics = await call(api.settings.diagnostics())
      await navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2))
      toast({ title: '诊断信息已复制', tone: 'success' })
    } catch (error) {
      toast({ title: '复制失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  const activeIndex = progress ? INSTALL_STEPS.findIndex((step) => step.key.includes(progress.stage)) : -1
  const downloading = progress?.stage === 'download'
  const canReturn = (data?.accounts.length ?? 0) > 0

  return (
    <div className='relative flex h-full flex-col overflow-y-auto bg-bg'>
      <header className='drag flex h-[52px] shrink-0 items-center px-[84px]'>
        <div className='no-drag flex items-center gap-2'>
          <span className='flex size-[22px] items-center justify-center rounded-[6px] bg-text text-[11px] font-semibold text-surface'>
            抖
          </span>
          <span className='text-[12.5px] font-semibold tracking-[-0.01em] text-text'>抖音工作台</span>
        </div>
        <div className='no-drag ml-auto flex items-center gap-1.5'>
          {canReturn ? (
            <Button size='sm' variant='ghost' onClick={() => navigate('/')}>
              返回工作台
            </Button>
          ) : null}
        </div>
      </header>

      <div className='flex flex-1 items-start justify-center px-6 pb-16 pt-[5vh]'>
        <div className='w-full max-w-[620px]'>
          <div className='mb-7 flex flex-col items-center text-center'>
            <div
              className={cn(
                'mb-4 flex size-12 items-center justify-center rounded-[14px]',
                connected ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-text'
              )}
            >
              {connected ? <Icons.success className='size-6' /> : <Icons.sparkles className='size-6' />}
            </div>
            <h1 className='text-[26px] font-semibold tracking-[-0.03em] text-text'>
              {connected ? '已连接' : '连接抖音'}
            </h1>
            <p className='mt-1.5 max-w-sm text-[13px] leading-6 text-muted'>
              {connected
                ? '连接正常，可以开始发布和管理内容。'
                : '登录你的账号，开始发布、查看数据和回复评论。'}
            </p>
          </div>

          <Card className='overflow-hidden'>
            {connected && account ? (
              <div className='p-6'>
                <div className='flex items-center gap-3.5'>
                  <span className='flex size-12 items-center justify-center rounded-full bg-surface-3 text-[17px] font-semibold text-muted'>
                    {(account.nickname ?? account.label).slice(0, 1)}
                  </span>
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-2'>
                      <p className='truncate text-[15px] font-medium'>{account.nickname ?? account.label}</p>
                      <Badge tone='success'>已连接</Badge>
                    </div>
                    <p className='mt-0.5 truncate text-[11.5px] text-faint'>
                      {account.openIdMasked ? `open_id ${account.openIdMasked}` : '抖音账号'}
                      {dashboard.data?.followerCount !== null && dashboard.data?.followerCount !== undefined
                        ? ` · ${formatCount(dashboard.data.followerCount)} 粉丝`
                        : ''}
                    </p>
                  </div>
                </div>
                {dashboard.data?.auth?.missingScopes?.length ? (
                  <Alert tone='warn' className='mt-4'>
                    部分能力尚未授权。使用对应功能时会提示重新连接，不影响已有数据。
                  </Alert>
                ) : null}
                <div className='mt-6 flex items-center gap-2'>
                  <Button
                    variant='primary'
                    size='lg'
                    className='flex-1'
                    onClick={async () => {
                      await queryClient.refetchQueries({ queryKey: qk.bootstrap })
                      navigate('/')
                    }}
                  >
                    进入工作台
                  </Button>
                  <Button variant='secondary' size='lg' onClick={() => setLoginOpen(true)}>
                    重新连接
                  </Button>
                </div>
                <button
                  type='button'
                  onClick={() => navigate('/settings')}
                  className='mt-3 w-full text-center text-[11.5px] text-faint hover:text-muted'
                >
                  管理账号与本地数据
                </button>
              </div>
            ) : checking ? (
              <div className='flex flex-col items-center justify-center p-10'>
                <Spinner className='size-5' />
                <p className='mt-3 text-[13px] font-medium text-text'>正在检查连接…</p>
                <p className='mt-1 text-[11.5px] text-muted'>第一次启动可能需要几秒钟。</p>
              </div>
            ) : installing || installError ? (
              <div className='p-6'>
                <div className='mb-5 flex items-center justify-between'>
                  <div>
                    <p className='text-[13px] font-medium text-text'>正在准备连接组件</p>
                    <p className='mt-0.5 text-[11.5px] text-muted'>从官方发行源下载，并校验 SHA-256。</p>
                  </div>
                  {progress?.version ? <Badge tone='outline'>v{progress.version}</Badge> : null}
                </div>

                <ol className='space-y-2.5'>
                  {INSTALL_STEPS.map((step, index) => {
                    const done = progress?.stage === 'done' || (activeIndex >= 0 && index < activeIndex)
                    const active = activeIndex === index && progress?.stage !== 'done'
                    return (
                      <li key={step.label} className='flex items-center gap-2.5'>
                        <span
                          className={cn(
                            'flex size-5 shrink-0 items-center justify-center rounded-full text-[10px]',
                            done
                              ? 'bg-success-soft text-success'
                              : active
                                ? 'bg-accent-soft text-accent-text'
                                : 'bg-surface-2 text-faint'
                          )}
                        >
                          {done ? (
                            <Icons.check className='size-3' stroke={3} />
                          ) : active ? (
                            <Spinner className='size-3' />
                          ) : (
                            index + 1
                          )}
                        </span>
                        <span className={cn('text-[12.5px]', done || active ? 'text-text' : 'text-faint')}>
                          {step.label}
                        </span>
                        {active && downloading ? <span className='ml-auto text-[11px] tabular-nums text-faint'>{progress?.percent ?? 0}%</span> : null}
                      </li>
                    )
                  })}
                </ol>

                {downloading && progress?.percent !== null && progress?.percent !== undefined ? (
                  <div className='mt-4 h-1 overflow-hidden rounded-full bg-surface-3'>
                    <div
                      className='h-full rounded-full bg-accent transition-[width] duration-300'
                      style={{ width: `${Math.max(2, progress.percent)}%` }}
                    />
                  </div>
                ) : null}

                {installError ? (
                  <Alert tone='danger' title='暂时无法完成准备' className='mt-4'>
                    <p>{installError}</p>
                    <div className='mt-2 flex gap-2'>
                      <Button size='sm' variant='primary' onClick={() => void install()}>
                        重试
                      </Button>
                      <Button size='sm' variant='ghost' onClick={() => setAdvanced(true)}>
                        使用已安装的组件
                      </Button>
                    </div>
                  </Alert>
                ) : (
                  <p className='mt-4 truncate text-[11px] text-faint'>{progress?.message ?? '准备中…'}</p>
                )}
              </div>
            ) : hasCli ? (
              <div className='p-6'>
                <div className='flex items-start gap-3'>
                  <span className='flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-muted'>
                    <Icons.link className='size-4' />
                  </span>
                  <div className='min-w-0 flex-1'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <p className='text-[13px] font-medium text-text'>连接组件已就绪</p>
                      <Badge tone='outline'>{demo ? '演示模式' : cli?.version ? `v${cli.version}` : '已检测'}</Badge>
                      {cli?.probeState === 'pending' ? (
                        <span className='inline-flex items-center gap-1 text-[11px] text-faint'>
                          <Spinner className='size-3' /> 正在确认
                        </span>
                      ) : !cli?.writesEnabled ? (
                        <Badge tone='warn'>仅支持查看</Badge>
                      ) : null}
                    </div>
                    <p className='mt-1 text-[11.5px] leading-5 text-muted'>
                      {demo
                        ? '当前为开发演示环境，不会连接真实抖音。'
                        : '已在本机准备完成，登录凭据不会离开设备。'}
                    </p>
                  </div>
                </div>

                {cli?.probeState !== 'pending' && !cli?.writesEnabled ? (
                  <Alert tone='warn' className='mt-4' title='需要更新连接组件'>
                    当前版本不支持发布或回复。更新后即可使用完整功能。
                    <Button size='sm' variant='secondary' className='mt-2' onClick={() => void install()}>
                      更新组件
                    </Button>
                  </Alert>
                ) : null}

                <Button variant='primary' size='lg' className='mt-6 w-full' onClick={connect}>
                  {demo ? '进入演示账号' : '扫码连接抖音'}
                  <Icons.arrowRight className='size-4' />
                </Button>
                <p className='mt-2.5 text-center text-[11px] text-faint'>用抖音 App 扫一扫，整个过程约 10 秒。</p>
              </div>
            ) : (
              <div className='p-6'>
                <div className='flex items-start gap-3'>
                  <span className='flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-muted'>
                    <Icons.download className='size-4' />
                  </span>
                  <div className='min-w-0 flex-1'>
                    <p className='text-[13px] font-medium text-text'>首次使用需要准备连接组件</p>
                    <p className='mt-1 text-[11.5px] leading-5 text-muted'>
                      从抖音官方发行源下载，约 20 MB。自动校验完整性，安装在应用目录，不影响系统环境。
                    </p>
                  </div>
                </div>

                {installError ? (
                  <Alert tone='danger' className='mt-4' title='准备失败'>
                    <p>{installError}</p>
                    <div className='mt-2 flex gap-2'>
                      <Button size='sm' variant='primary' onClick={() => void install()}>
                        重试
                      </Button>
                      <Button size='sm' variant='ghost' onClick={() => setAdvanced(true)}>
                        手动指定
                      </Button>
                    </div>
                  </Alert>
                ) : null}

                <Button variant='primary' size='lg' className='mt-6 w-full' onClick={connect} isLoading={installing}>
                  <Icons.download className='size-4' />
                  下载并连接
                </Button>
                <div className='mt-2.5 flex items-center justify-center gap-3 text-[11px] text-faint'>
                  <button type='button' className='hover:text-muted' onClick={() => setAdvanced(true)}>
                    我已安装
                  </button>
                  <span aria-hidden>·</span>
                  <button type='button' className='hover:text-muted' onClick={() => setAdvanced(true)}>
                    诊断
                  </button>
                </div>
              </div>
            )}
          </Card>

          <div className='mt-4 overflow-hidden rounded-[12px] border border-line bg-surface/70'>
            <button
              type='button'
              onClick={() => setAdvanced((value) => !value)}
              className='flex w-full items-center gap-2 px-4 py-3 text-left text-[12px] text-muted hover:text-text'
              aria-expanded={advanced}
            >
              <Icons.settings className='size-3.5' />
              高级与诊断
              <Icons.chevronDown className={cn('ml-auto size-3.5 transition-transform', advanced && 'rotate-180')} />
            </button>
            {advanced ? (
              <div className='space-y-4 border-t border-line px-4 py-4'>
                <div className='space-y-1.5 text-[11.5px]'>
                  <InfoRow label='来源' value={cli?.source ? sourceLabel(cli.source) : '未检测'} />
                  <InfoRow label='版本' value={cli?.version ?? '—'} />
                  <InfoRow label='路径' value={cli?.path ?? '—'} mono />
                  <InfoRow label='协议' value={cli?.schemaVersion ? `schema v${cli.schemaVersion}` : '—'} />
                  <InfoRow label='最后检测' value={cli ? new Date(cli.checkedAt).toLocaleString() : '—'} />
                </div>
                <Field label='使用已有可执行文件' hint='高级用户'>
                  <div className='flex gap-2'>
                    <Input
                      value={manualPath}
                      onChange={(event) => setManualPath(event.target.value)}
                      placeholder='/absolute/path/to/douyin-open-cli'
                    />
                    <Button variant='secondary' onClick={() => void reprobe()} isLoading={reprobing}>
                      使用
                    </Button>
                  </div>
                </Field>
                <div className='flex flex-wrap gap-2'>
                  <Button size='sm' variant='ghost' onClick={() => void call(api.app.openLogs())}>
                    <Icons.folder className='size-3.5' /> 打开日志
                  </Button>
                  <Button size='sm' variant='ghost' onClick={() => void copyDiagnostics()}>
                    <Icons.copy className='size-3.5' /> 复制诊断
                  </Button>
                  {hasCli ? (
                    <Button size='sm' variant='ghost' onClick={() => void reprobe()} isLoading={reprobing}>
                      <Icons.refresh className='size-3.5' /> 重新检测
                    </Button>
                  ) : null}
                </div>
                {cli?.missingCommands.length ? (
                  <p className='text-[11px] leading-5 text-warn'>缺少能力：{cli.missingCommands.join('、')}</p>
                ) : null}
                {cli?.error ? <p className='break-all text-[11px] leading-5 text-danger'>{cli.error}</p> : null}
              </div>
            ) : null}
          </div>

          <p className='mt-6 text-center text-[11px] leading-5 text-faint'>
            登录凭据由抖音官方组件保存在本机，工作台不读取、不上传。
          </p>
        </div>
      </div>

      <LoginDialog />
    </div>
  )
}

function sourceLabel(source: NonNullable<CliSource>): string {
  const map: Record<string, string> = {
    settings: '手动指定',
    managed: '应用内安装',
    env: '环境变量',
    path: '系统 PATH',
    default: '系统默认位置',
    demo: '演示'
  }
  return map[source] ?? source
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className='flex items-center justify-between gap-4'>
      <span className='shrink-0 text-faint'>{label}</span>
      <span className={cn('max-w-[75%] truncate text-right text-text', mono && 'font-mono text-[10.5px]')} title={value}>
        {value}
      </span>
    </div>
  )
}
