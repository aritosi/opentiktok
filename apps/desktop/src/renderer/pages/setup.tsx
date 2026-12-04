import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import { scopeLabel, t } from '@/i18n/zh-CN'
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Skeleton, useToast } from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatDateTime } from '@/lib/utils'

const MAC_COMMAND = `tmp_dir="$(mktemp -d)"
curl --fail --location --proto '=https' --proto-redir '=https' \\
  'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh' \\
  --output "$tmp_dir/install.sh" &&
sh "$tmp_dir/install.sh"`

const WINDOWS_COMMAND = `$installer = Join-Path $env:TEMP "douyin-open-cli-install.ps1"
Invoke-WebRequest -UseBasicParsing \`
  "https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.ps1" \`
  -OutFile $installer
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -AddToPath`

export function SetupPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()
  const [manualPath, setManualPath] = React.useState('')
  const [reprobing, setReprobing] = React.useState(false)
  const diagnostics = useQuery({
    queryKey: qk.diagnostics,
    queryFn: () => call(api.settings.diagnostics()),
    retry: false
  })

  const data = bootstrap.data
  const cli = data?.cli
  const isWindows = data?.platform === 'win32'

  const reprobe = async (): Promise<void> => {
    setReprobing(true)
    try {
      await call(api.cli.reprobe(manualPath.trim() ? { path: manualPath.trim() } : {}))
      await queryClient.invalidateQueries()
      toast({ title: '已重新检测 CLI', tone: 'success' })
    } catch (error) {
      toast({ title: '检测失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setReprobing(false)
    }
  }

  if (!data || !cli) {
    return <Skeleton className='h-64 w-full' />
  }

  const workspaceAccount = dashboard.data?.account ?? null
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)

  return (
    <div className='space-y-6'>
      <PageHeader
        eyebrow='INITIAL SETUP'
        title='初始化工作台'
        description='抖音工作台只通过官方 douyin-open-cli 访问抖音能力。先完成 CLI 检测与账号授权，再进入日常运营。'
        actions={
          cli.found ? (
            <Button variant='primary' onClick={() => navigate('/')}>
              进入总览 <Icons.arrowRight className='size-3.5' />
            </Button>
          ) : null
        }
      />

      {cli.demo ? (
        <Alert tone='accent' title='当前使用演示 CLI'>
          开发环境未检测到真实 CLI，已自动启用内置的 fake-cli。它只用于界面与流程演示，不会连接抖音。打包产物不包含该程序。
        </Alert>
      ) : null}

      <div className='grid gap-4 lg:grid-cols-[1.35fr_1fr]'>
        <Card>
          <CardHeader
            title='CLI 状态'
            description='唯一耦合点：命令发现、能力探测与写入准入。'
            action={
              <Button size='sm' variant='secondary' onClick={() => void reprobe()} isLoading={reprobing}>
                <Icons.refresh className='size-3.5' /> 重新检测
              </Button>
            }
          />
          <div className='space-y-4 p-5'>
            <div className='flex items-start gap-3'>
              <span
                className={cn(
                  'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px]',
                  cli.found ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'
                )}
              >
                {cli.found ? <Icons.check className='size-4' /> : <Icons.warning className='size-4' />}
              </span>
              <div className='min-w-0 flex-1'>
                <div className='flex flex-wrap items-center gap-2'>
                  <p className='text-[14px] font-medium'>
                    {cli.found ? `已连接 douyin-open-cli ${cli.version ?? ''}` : '未找到抖音 CLI'}
                  </p>
                  {cli.demo ? <Badge tone='outline'>演示</Badge> : null}
                  {cli.found ? (
                    <Badge tone={cli.writesEnabled ? 'success' : 'warn'}>
                      {cli.writesEnabled ? '写操作可用' : '仅只读'}
                    </Badge>
                  ) : null}
                </div>
                <p className='mt-1 break-all font-mono text-[11px] text-faint'>{cli.path ?? '尚未选择可执行文件'}</p>
                <p className='mt-1 text-[11px] text-muted'>
                  {cli.source ? t.cliSource[cli.source] ?? cli.source : '—'} · {cli.platform}/{cli.arch}
                  {cli.schemaVersion ? ` · schema v${cli.schemaVersion}` : ''}
                </p>
              </div>
            </div>

            {!cli.found ? (
              <div className='space-y-3'>
                <Alert tone='warn' title='安装官方 CLI'>
                  应用不会代下载或代执行安装脚本。请复制对应平台的官方命令，在你的终端中运行，然后回到这里重新检测。
                </Alert>
                <div className='rounded-[10px] border border-line bg-surface-2'>
                  <div className='flex items-center justify-between border-b border-line px-3 py-2'>
                    <span className='text-[11px] font-medium text-muted'>{isWindows ? 'Windows PowerShell' : 'macOS / Linux'}</span>
                    <Button
                      size='sm'
                      variant='ghost'
                      onClick={async () => {
                        await navigator.clipboard.writeText(isWindows ? WINDOWS_COMMAND : MAC_COMMAND)
                        toast({ title: '安装命令已复制', tone: 'success' })
                      }}
                    >
                      <Icons.copy className='size-3.5' /> 复制
                    </Button>
                  </div>
                  <pre className='overflow-x-auto whitespace-pre-wrap break-all px-3 py-3 font-mono text-[11px] leading-5 text-muted'>
                    {isWindows ? WINDOWS_COMMAND : MAC_COMMAND}
                  </pre>
                </div>
                <div className='grid grid-cols-[1fr_auto] gap-2'>
                  <Field label='已有可执行文件？填写绝对路径'>
                    <Input
                      value={manualPath}
                      onChange={(event) => setManualPath(event.target.value)}
                      placeholder={isWindows ? 'C:\\Users\\you\\douyin-open-cli.exe' : '/Users/you/.local/bin/douyin-open-cli'}
                    />
                  </Field>
                  <Button variant='secondary' className='mt-[22px]' onClick={() => void reprobe()} isLoading={reprobing}>
                    使用此路径
                  </Button>
                </div>
              </div>
            ) : (
              <div className='grid gap-3 sm:grid-cols-3'>
                <InfoTile label='版本' value={cli.version ?? '—'} />
                <InfoTile label='协议' value={cli.schemaVersion ? `schema v${cli.schemaVersion}` : '未读取'} />
                <InfoTile label='最后检测' value={formatDateTime(cli.checkedAt)} />
              </div>
            )}

            {cli.found && (cli.missingCommands.length > 0 || cli.unadaptedCommands.length > 0) ? (
              <div className='space-y-2'>
                {cli.missingCommands.length > 0 ? (
                  <Alert tone='warn' title='部分命令缺失'>
                    {cli.missingCommands.join('、')}。对应入口会置灰，建议升级 CLI。
                  </Alert>
                ) : null}
                {cli.unadaptedCommands.length > 0 ? (
                  <Alert tone='neutral' title='检测到未适配的新命令'>
                    {cli.unadaptedCommands.join('、')}。工作台暂不提供入口，等待契约确认。
                  </Alert>
                ) : null}
              </div>
            ) : null}

            {cli.error ? <Alert tone='danger' title='探测异常'>{cli.error}</Alert> : null}
            {cli.writeDisabledReason ? (
              <Alert tone='warn'>
                {cli.writeDisabledReason === 'outdated'
                  ? `CLI 版本低于 1.0.1，发布、评论、分身等写操作已禁用。`
                  : cli.writeDisabledReason === 'schema_unsupported'
                    ? 'CLI 协议版本不兼容，已按只读降级。'
                    : '命令树不完整，写操作已禁用。'}
              </Alert>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHeader title='账号授权' description='扫码登录由 CLI 在本机完成，工作台不接触 token。' />
          <div className='p-5'>
            {loggedIn && workspaceAccount ? (
              <div className='space-y-4'>
                <div className='flex items-center gap-3'>
                  <div className='flex size-10 items-center justify-center rounded-full bg-surface-3 text-[15px] font-semibold text-muted'>
                    {(workspaceAccount.nickname ?? '抖').slice(0, 1)}
                  </div>
                  <div className='min-w-0'>
                    <p className='truncate text-[14px] font-medium'>{workspaceAccount.nickname ?? workspaceAccount.label}</p>
                    <p className='text-[11px] text-faint'>
                      {workspaceAccount.openIdMasked ? `open_id ${workspaceAccount.openIdMasked}` : '已登录'}
                    </p>
                  </div>
                  <Badge tone='success' className='ml-auto'>
                    已授权
                  </Badge>
                </div>
                <div className='space-y-1.5 rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[12px]'>
                  <Row label='粉丝数' value={dashboard.data?.followerCount !== null && dashboard.data?.followerCount !== undefined ? String(dashboard.data.followerCount) : '—'} />
                  <Row label='凭证状态' value={dashboard.data?.auth?.credentialStatus ?? '—'} />
                  <Row label='缺失 scope' value={dashboard.data?.auth?.missingScopes?.length ? String(dashboard.data.auth.missingScopes.length) : '无'} />
                </div>
                {dashboard.data?.auth?.missingScopes?.length ? (
                  <Alert tone='warn' title='部分能力未授权'>
                    {dashboard.data.auth.missingScopes.map(scopeLabel).join('、')}。仅在对应操作处提示，不强制重登。
                  </Alert>
                ) : null}
                <Button variant='secondary' onClick={() => navigate('/')} className='w-full'>
                  查看总览
                </Button>
              </div>
            ) : (
              <div className='space-y-4'>
                <EmptyState
                  icon={Icons.shield}
                  title='尚未登录'
                  description='完成 CLI 检测后，用抖音 App 扫码授权。二维码只在当前窗口展示。'
                  className='py-6'
                />
                <Button variant='primary' className='w-full' disabled={!cli.found} onClick={() => setLoginOpen(true)}>
                  扫码登录
                </Button>
                {!cli.found ? <p className='text-center text-[11px] text-faint'>请先安装并检测到 CLI</p> : null}
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title='诊断'
          description='最近 20 条错误码与环境摘要。敏感字段在写入日志前已脱敏。'
          action={
            <Button
              size='sm'
              variant='ghost'
              onClick={async () => {
                if (!diagnostics.data) return
                const text = JSON.stringify(diagnostics.data, null, 2)
                await navigator.clipboard.writeText(text)
                toast({ title: '环境摘要已复制', tone: 'success' })
              }}
            >
              <Icons.copy className='size-3.5' /> 复制摘要
            </Button>
          }
        />
        <div className='grid gap-5 p-5 md:grid-cols-2'>
          <div>
            <p className='mb-2 text-[12px] font-medium text-muted'>环境</p>
            <div className='space-y-1.5 rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[12px]'>
              <Row label='应用版本' value={data.appVersion} />
              <Row label='系统' value={`${data.platform} / ${data.arch}`} />
              <Row label='数据库' value={`v${data.dbVersion}${data.dbReadOnly ? ' · 只读' : ''}`} />
              <Row label='日志目录' value={diagnostics.data?.logsDir ?? '—'} />
              <Row label='保留期' value={`${data.settings.rawRetentionDays} 天`} />
            </div>
            <Button
              size='sm'
              variant='ghost'
              className='mt-2'
              onClick={() => void call(api.app.openLogs())}
            >
              <Icons.folder className='size-3.5' /> 打开日志目录
            </Button>
          </div>
          <div>
            <p className='mb-2 text-[12px] font-medium text-muted'>最近错误</p>
            {diagnostics.data?.recentErrors.length ? (
              <div className='space-y-1.5'>
                {diagnostics.data.recentErrors.slice(0, 6).map((error, index) => (
                  <div key={`${error.ts}-${index}`} className='flex items-center justify-between rounded-[7px] border border-line px-2.5 py-1.5 text-[11.5px]'>
                    <span className='font-mono text-danger'>{error.code}</span>
                    <span className='truncate pl-3 text-faint'>{error.message}</span>
                    <span className='shrink-0 pl-3 text-faint'>{formatDateTime(error.ts)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className='rounded-[8px] border border-dashed border-line px-3 py-6 text-center text-[12px] text-faint'>
                暂无错误记录
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className='rounded-[8px] border border-line bg-surface-2 px-3 py-2.5'>
      <p className='text-[10.5px] text-faint'>{label}</p>
      <p className='mt-0.5 truncate text-[12px] font-medium text-text'>{value}</p>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex items-center justify-between gap-4'>
      <span className='text-muted'>{label}</span>
      <span className='max-w-[70%] truncate text-right text-text'>{value}</span>
    </div>
  )
}
