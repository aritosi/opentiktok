import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap } from '@/app/hooks'
import { useUi } from '@/app/store'
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Select,
  Switch,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatDateTime } from '@/lib/utils'

const THEMES: { value: 'system' | 'light' | 'dark'; label: string; icon: React.ElementType }[] = [
  { value: 'system', label: '跟随系统', icon: Icons.laptop },
  { value: 'light', label: '浅色', icon: Icons.sun },
  { value: 'dark', label: '深色', icon: Icons.moon }
]

const WINDOWS_UPDATE = `$installer = Join-Path $env:TEMP "douyin-open-cli-install.ps1"
Invoke-WebRequest -UseBasicParsing \`
  "https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.ps1" \`
  -OutFile $installer
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -Force -AddToPath`

export function SettingsPage() {
  const bootstrap = useBootstrap()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setAccountOpen = useUi((state) => state.setAccountDialogOpen)
  const setSidebarCollapsed = useUi((state) => state.setSidebarCollapsed)
  const { toast } = useToast()
  const [busy, setBusy] = React.useState<string | null>(null)
  const [updateCheck, setUpdateCheck] = React.useState<{ current: string | null; latest: string | null; updateAvailable: boolean; note: string } | null>(null)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [cliUpdateOpen, setCliUpdateOpen] = React.useState(false)
  const [deleteName, setDeleteName] = React.useState('')
  const [deleteAuth, setDeleteAuth] = React.useState(false)
  const [newWorkspace, setNewWorkspace] = React.useState('')

  const diagnostics = useQuery({
    queryKey: qk.diagnostics,
    queryFn: () => call(api.settings.diagnostics()),
    retry: false
  })

  const data = bootstrap.data
  if (!data) return null
  const settings = data.settings
  const cli = data.cli
  const workspace = data.workspace
  const isWindows = data.platform === 'win32'
  const activeAccount = data.accounts.find((account) => account.id === data.activeAccountId) ?? null

  const updateSettings = async (patch: Parameters<typeof api.settings.update>[0], label: string): Promise<void> => {
    setBusy(label)
    try {
      await call(api.settings.update(patch))
      await queryClient.invalidateQueries()
      toast({ title: '设置已保存', tone: 'success' })
    } catch (error) {
      toast({ title: '保存失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const applyTheme = async (theme: 'system' | 'light' | 'dark'): Promise<void> => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const dark = theme === 'dark' || (theme === 'system' && media.matches)
    document.documentElement.classList.toggle('dark', dark)
    window.dispatchEvent(new CustomEvent('wb-theme', { detail: theme }))
    await updateSettings({ theme }, 'theme')
  }

  const checkCliUpdate = async (): Promise<void> => {
    setBusy('cli-check')
    try {
      const result = await call(api.cli.updateCheck())
      setUpdateCheck(result)
      await queryClient.invalidateQueries({ queryKey: qk.bootstrap })
    } catch (error) {
      toast({ title: '检查更新失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const updateCli = async (): Promise<void> => {
    setBusy('cli-update')
    try {
      const result = await call(api.cli.update())
      toast({ title: result.message, description: result.version ?? undefined, tone: 'success' })
      await queryClient.invalidateQueries()
    } catch (error) {
      toast({ title: '更新失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const clearCache = async (scope: 'responses' | 'all'): Promise<void> => {
    setBusy(scope)
    try {
      const result = await call(api.settings.clearCache({ scope }))
      toast({ title: `已清理 ${result.cleared} 条缓存`, description: '任务与审计记录保留。', tone: 'success' })
    } catch (error) {
      toast({ title: '清理失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const exportWorkspace = async (): Promise<void> => {
    setBusy('export')
    try {
      const result = await call(api.settings.exportWorkspace({ workspaceId: workspace.id }))
      if (result.path) toast({ title: `已导出 ${result.rows} 条任务`, description: result.path, tone: 'success' })
    } catch (error) {
      toast({ title: '导出失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const deleteWorkspace = async (): Promise<void> => {
    setBusy('delete')
    try {
      await call(api.settings.deleteWorkspace({ workspaceId: workspace.id, confirmName: deleteName, deleteAuthDir: deleteAuth }))
      setDeleteOpen(false)
      setDeleteName('')
      await queryClient.invalidateQueries()
      toast({ title: '工作区已删除', tone: 'success' })
      navigate('/')
    } catch (error) {
      toast({ title: '删除失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const createWorkspace = async (): Promise<void> => {
    if (!newWorkspace.trim()) return
    setBusy('workspace')
    try {
      await call(api.workspaces.create({ name: newWorkspace.trim() }))
      setNewWorkspace('')
      await queryClient.invalidateQueries()
      toast({ title: '工作区已创建', tone: 'success' })
    } catch (error) {
      toast({ title: '创建失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className='space-y-5'>
      <PageHeader
        title='设置'
        description='依赖、账号、数据与版本分开管理。应用更新与 CLI 更新互不阻塞。'
        actions={
          <Button variant='secondary' onClick={() => navigate('/setup')}>
            <Icons.terminal className='size-3.5' /> 初始化与诊断
          </Button>
        }
      />

      {data.dbReadOnly ? (
        <Alert tone='danger' title='数据库处于只读模式'>
          {data.dbError ?? '迁移失败后已进入只读模式。可以导出诊断或安全快照。'}
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title='CLI'
          description='抖音能力的唯一入口。只在用户确认后执行写入。'
          action={
            <div className='flex gap-2'>
              <Button
                size='sm'
                variant='ghost'
                onClick={async () => {
                  setBusy('probe')
                  try {
                    await call(api.cli.reprobe({}))
                    await queryClient.invalidateQueries()
                  } finally {
                    setBusy(null)
                  }
                }}
                isLoading={busy === 'probe'}
              >
                <Icons.refresh className='size-3.5' /> 重新探测
              </Button>
              <Button size='sm' variant='secondary' onClick={() => void checkCliUpdate()} isLoading={busy === 'cli-check'}>
                检查更新
              </Button>
            </div>
          }
        />
        <div className='grid gap-5 p-5 md:grid-cols-2'>
          <div className='space-y-2 text-[12px]'>
            <Row label='路径' value={cli.path ?? '未找到'} mono />
            <Row label='版本' value={cli.version ?? '—'} />
            <Row label='渠道' value={cli.source === 'demo' ? '演示 CLI' : cli.source ?? '—'} />
            <Row label='协议' value={cli.schemaVersion ? `schema v${cli.schemaVersion}` : '未读取'} />
            <Row label='命令指纹' value={cli.fingerprint ? cli.fingerprint.slice(0, 20) : '—'} mono />
            <Row label='最后检测' value={formatDateTime(cli.checkedAt)} />
            <Row label='写操作' value={cli.writesEnabled ? '允许' : cli.writeDisabledReason ?? '不允许'} />
          </div>
          <div className='space-y-3'>
            {updateCheck ? (
              <Alert tone={updateCheck.updateAvailable ? 'accent' : 'neutral'} title={updateCheck.updateAvailable ? '发现新版本' : '已是最新版本'}>
                当前 {updateCheck.current ?? '—'} · 最新 {updateCheck.latest ?? '—'}
                {updateCheck.note ? ` · ${updateCheck.note}` : ''}
              </Alert>
            ) : null}
            {isWindows ? (
              <div className='rounded-[8px] border border-line bg-surface-2 p-3'>
                <p className='mb-1 text-[11px] font-medium text-muted'>Windows 需要手动更新 CLI</p>
                <pre className='overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-4 text-faint'>{WINDOWS_UPDATE}</pre>
                <Button
                  size='sm'
                  variant='ghost'
                  className='mt-2'
                  onClick={async () => {
                    await navigator.clipboard.writeText(WINDOWS_UPDATE)
                    toast({ title: '更新命令已复制', tone: 'success' })
                  }}
                >
                  <Icons.copy className='size-3.5' /> 复制
                </Button>
              </div>
            ) : (
              <Button size='sm' variant='secondary' onClick={() => setCliUpdateOpen(true)} isLoading={busy === 'cli-update'} disabled={!cli.found}>
                升级 CLI（macOS / Linux）
              </Button>
            )}
            <div className='rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[11px] leading-5 text-muted'>
              升级期间不要执行写操作。当前版本 1.0.1 是能力基线；低于该版本将保持只读。
            </div>
          </div>
        </div>
      </Card>

      <div className='grid items-start gap-4 md:grid-cols-2'>
        <Card>
          <CardHeader
            title='账号'
            description="当前档案绑定当前 CLI 登录态。"
            action={
              <Button size='sm' variant='secondary' onClick={() => setAccountOpen(true)}>
                管理账号
              </Button>
            }
          />
          <div className='space-y-2 p-5 text-[12px]'>
            <Row label='当前' value={activeAccount ? activeAccount.nickname ?? activeAccount.label : '未创建'} />
            <Row label='open_id' value={activeAccount?.openIdMasked ?? '—'} mono />
            <Row label='档案数' value={String(data.accounts.length)} />
            <Row label='登录态' value={activeAccount?.loggedIn ? '已登录' : '未登录'} />
            <Row label='独立目录' value={activeAccount?.authDir ? '是' : '否'} />
            <p className='pt-1 text-[11px] leading-5 text-faint'>
              工作台不读取 token；二维码只在当前窗口展示。退出登录会删除本机 CLI 登录态。
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            title='外观与操作'
            description='克制、留白、跟随系统。'
          />
          <div className='space-y-4 p-5'>
            <div>
              <p className='mb-2 text-[12px] font-medium text-muted'>主题</p>
              <div className='grid grid-cols-3 gap-2'>
                {THEMES.map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.value}
                      type='button'
                      onClick={() => void applyTheme(item.value)}
                      className={cn(
                        'flex items-center justify-center gap-1.5 rounded-[8px] border py-2 text-[12px]',
                        settings.theme === item.value ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted'
                      )}
                    >
                      <Icon className='size-3.5' /> {item.label}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className='flex items-center justify-between'>
              <div>
                <p className='text-[12px] font-medium text-text'>本地请求节流</p>
                <p className='text-[11px] text-faint'>每账号默认 2 req/s，范围 1–5</p>
              </div>
              <Select
                value={String(settings.requestRatePerSecond)}
                onChange={(event) => void updateSettings({ requestRatePerSecond: Number(event.target.value) }, 'rate')}
                className='w-24'
                disabled={busy === 'rate'}
              >
                {[1, 2, 3, 4, 5].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate} req/s
                  </option>
                ))}
              </Select>
            </div>
            <div className='flex items-center justify-between'>
              <div>
                <p className='text-[12px] font-medium text-text'>演示 CLI</p>
                <p className='text-[11px] text-faint'>仅开发环境可用；生产包不包含 fake-cli</p>
              </div>
              <Switch
                checked={settings.demoMode}
                onChange={(checked) => void updateSettings({ demoMode: checked }, 'demo')}
                disabled={busy === 'demo' || data.isPackaged}
              />
            </div>
            <div className='flex items-center justify-between'>
              <div>
                <p className='text-[12px] font-medium text-text'>侧栏收起</p>
                <p className='text-[11px] text-faint'>下次启动保持</p>
              </div>
              <Switch
                checked={settings.sidebarCollapsed}
                onChange={(checked) => {
                  setSidebarCollapsed(checked)
                  void updateSettings({ sidebarCollapsed: checked }, 'sidebar')
                }}
              />
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title='工作区与数据' description='数据保存在本机 userData，不加密 SQLite，依赖系统磁盘加密。' />
        <div className='grid gap-5 p-5 md:grid-cols-2'>
          <div className='space-y-3'>
            <div className='space-y-1.5 rounded-[8px] border border-line px-3 py-2.5 text-[12px]'>
              <Row label='当前工作区' value={workspace.name} />
              <Row label='userData' value={data.userDataPath} mono />
              <Row label='数据库版本' value={`v${data.dbVersion}`} />
              <Row label='日志保留' value='14 天' />
            </div>
            <div className='flex gap-2'>
              <Input value={newWorkspace} onChange={(event) => setNewWorkspace(event.target.value)} placeholder='新工作区名称' />
              <Button variant='secondary' onClick={() => void createWorkspace()} isLoading={busy === 'workspace'} disabled={!newWorkspace.trim()}>
                创建
              </Button>
            </div>
            <div className='flex flex-wrap gap-2'>
              <Button size='sm' variant='secondary' onClick={() => void exportWorkspace()} isLoading={busy === 'export'}>
                <Icons.download className='size-3.5' /> 导出工作区
              </Button>
              <Button size='sm' variant='ghost' onClick={() => void call(api.app.openLogs())}>
                <Icons.folder className='size-3.5' /> 打开日志
              </Button>
            </div>
          </div>

          <div className='space-y-3'>
            <Field label='原始响应保留期' hint='到期后清理 response_json / raw_json，审计不清理'>
              <Select
                value={String(settings.rawRetentionDays)}
                onChange={(event) => void updateSettings({ rawRetentionDays: Number(event.target.value) }, 'retention')}
                disabled={busy === 'retention'}
              >
                <option value='7'>7 天</option>
                <option value='30'>30 天</option>
                <option value='90'>90 天</option>
                <option value='0'>永久保留</option>
              </Select>
            </Field>
            <div className='flex flex-wrap gap-2'>
              <Button size='sm' variant='secondary' onClick={() => void clearCache('responses')} isLoading={busy === 'responses'}>
                清理过期原始响应
              </Button>
              <Button size='sm' variant='ghost' onClick={() => void clearCache('all')} isLoading={busy === 'all'}>
                清空全部缓存
              </Button>
            </div>
            <Alert tone='warn' title='删除工作区'>
              账号档案、素材、任务与审计会被删除；登录态目录默认保留，可选择一并删除。
              <Button size='sm' variant='danger' className='mt-2' onClick={() => setDeleteOpen(true)}>
                删除当前工作区
              </Button>
            </Alert>
          </div>
        </div>
      </Card>

      <div className='grid items-start gap-4 md:grid-cols-2'>
        <Card>
          <CardHeader
            title='诊断'
            description='环境摘要、最近错误与日志位置。'
            action={
              <div className='flex gap-1'>
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={async () => {
                    if (!diagnostics.data) return
                    await navigator.clipboard.writeText(JSON.stringify(diagnostics.data, null, 2))
                    toast({ title: '诊断摘要已复制', tone: 'success' })
                  }}
                >
                  <Icons.copy className='size-3.5' /> 复制
                </Button>
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={async () => {
                    try {
                      const result = await call(api.settings.exportDiagnostics())
                      if (result.path) toast({ title: '诊断包已导出', description: result.path, tone: 'success' })
                    } catch (error) {
                      toast({ title: '导出失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
                    }
                  }}
                >
                  <Icons.download className='size-3.5' /> 导出诊断包
                </Button>
              </div>
            }
          />
          <div className='space-y-1.5 p-5 text-[12px]'>
            <Row label='生成时间' value={diagnostics.data ? formatDateTime(diagnostics.data.generatedAt) : '—'} />
            <Row label='日志目录' value={diagnostics.data?.logsDir ?? '—'} mono />
            <Row label='最近错误' value={String(diagnostics.data?.recentErrors.length ?? 0)} />
            <div className='pt-2'>
              <p className='mb-1 text-[11px] text-faint'>最近错误码</p>
              {(diagnostics.data?.recentErrors ?? []).slice(0, 5).map((error, index) => (
                <div key={`${error.ts}-${index}`} className='flex items-center justify-between py-0.5 text-[11px]'>
                  <span className='font-mono text-danger'>{error.code}</span>
                  <span className='text-faint'>{formatDateTime(error.ts)}</span>
                </div>
              ))}
              {!diagnostics.data?.recentErrors.length ? <p className='text-[11px] text-faint'>暂无</p> : null}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title='关于' description='本地优先；不采集遥测。' />
          <div className='space-y-2 p-5 text-[12px]'>
            <Row label='应用版本' value={data.appVersion} />
            <Row label='CLI 基线' value='1.0.1' />
            <Row label='运行平台' value={`${data.platform} / ${data.arch}`} />
            <Row label='安装形态' value={data.isPackaged ? '已打包' : '开发运行'} />
            <div className='flex flex-wrap gap-2 pt-2'>
              <Button size='sm' variant='secondary' onClick={() => void call(api.app.openExternal({ url: 'https://open.douyin.com' }))}>
                <Icons.external className='size-3.5' /> 开放平台
              </Button>
              <Button size='sm' variant='ghost' onClick={() => void call(api.app.openExternal({ url: 'https://developer.open-douyin.com' }))}>
                <Icons.external className='size-3.5' /> 开发者文档
              </Button>
            </div>
            <p className='pt-2 text-[11px] leading-5 text-faint'>
              应用更新通道在当前构建中未配置发布源；不会自动下载或替换应用。CLI 的 Metrics 行为由 CLI 控制，应用不修改 METRICS_LOG_LEVEL。
            </p>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={cliUpdateOpen}
        onOpenChange={setCliUpdateOpen}
        title='升级 CLI'
        description='升级期间不要执行写操作。升级完成后会自动重新探测版本与命令树。'
        confirmLabel='确认升级'
        busy={busy === 'cli-update'}
        onConfirm={async () => {
          await updateCli()
          setCliUpdateOpen(false)
        }}
      >
        <p className='text-[12px] text-muted'>当前版本 {cli.version ?? '—'}。CLI 更新与应用更新互相独立。</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!next) {
            setDeleteOpen(false)
            setDeleteName('')
          }
        }}
        title='删除工作区'
        description='此操作不可恢复。请输入工作区名称以确认。'
        tone='danger'
        confirmLabel='永久删除'
        busy={busy === 'delete'}
        confirmDisabled={deleteName !== workspace.name}
        onConfirm={() => void deleteWorkspace()}
      >
        <div className='space-y-3'>
          <Field label={`输入「${workspace.name}」`}>
            <Input value={deleteName} onChange={(event) => setDeleteName(event.target.value)} />
          </Field>
          <Checkbox
            checked={deleteAuth}
            onChange={setDeleteAuth}
            label='同时删除账号的独立登录态目录'
            description='默认保留，避免下次使用需要重新扫码。'
          />
          <Alert tone='warn'>素材、任务、审计与搜索沉淀都会删除；审计记录无法恢复。</Alert>
        </div>
      </ConfirmDialog>
    </div>
  )
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className='flex items-center justify-between gap-4'>
      <span className='shrink-0 text-faint'>{label}</span>
      <span className={cn('max-w-[70%] truncate text-right text-text', mono && 'font-mono text-[10.5px]')} title={value}>
        {value}
      </span>
    </div>
  )
}
