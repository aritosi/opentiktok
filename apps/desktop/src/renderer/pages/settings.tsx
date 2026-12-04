import * as React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap } from '@/app/hooks'
import { useUi } from '@/app/store'
import { t } from '@/i18n/zh-CN'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Switch,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatDateTime } from '@/lib/utils'
import type { ModelConfigSummary } from '@shared/types'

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
  const [params] = useSearchParams()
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

  React.useEffect(() => {
    if (params.get('section') !== 'model') return
    const timer = window.setTimeout(() => {
      document.getElementById('model-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [params])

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
    const apply = (): void => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
      window.dispatchEvent(new CustomEvent('wb-theme', { detail: theme }))
    }
    const doc = document as Document & { startViewTransition?: (callback: () => void) => unknown }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (doc.startViewTransition && !reduced) {
      doc.startViewTransition(apply)
    } else {
      apply()
    }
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
        actions={
          <Button variant='secondary' onClick={() => navigate('/setup')}>
            <Icons.terminal className='size-3.5' /> 连接与诊断
          </Button>
        }
      />

      {data.dbReadOnly ? (
        <Alert tone='danger' title='数据库处于只读模式'>
          {data.dbError ?? '迁移失败后已进入只读模式。可以导出诊断或安全快照。'}
        </Alert>
      ) : null}

      <details className='group rounded-[12px] border border-line bg-surface'>
        <summary className='flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[12px] font-medium text-text'>
          高级与诊断
          <span className='flex items-center gap-2 text-[11px] font-normal text-faint'>
            组件 {cli.version ?? '未检测'} · {cli.found ? '可用' : '未准备'}
            <Icons.chevronDown className='size-3.5 transition-transform group-open:rotate-180' />
          </span>
        </summary>
        <Card className='rounded-none border-0 border-t border-line shadow-none'>
        <CardHeader
          title='连接与诊断'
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
            <Row label='状态' value={cli.found ? (activeAccount?.loggedIn ? '已连接' : '已准备，等待登录') : '未准备'} />
            <Row label='版本' value={cli.version ?? '—'} />
            <Row label='发布与回复' value={cli.writesEnabled ? '可用' : '不可用'} />
            <Row label='open_id' value={activeAccount?.openIdMasked ?? '—'} mono />
            <Row label='档案方式' value={activeAccount?.authMode === 'isolated' ? '独立登录态' : activeAccount?.authMode === 'shared' ? '共用登录态' : '系统默认'} />
            <details className='group rounded-[8px] border border-line bg-surface-2/60 px-3 py-2'>
              <summary className='flex cursor-default list-none items-center justify-between text-[11.5px] text-muted'>
                技术信息
                <Icons.chevronDown className='size-3.5 transition-transform group-open:rotate-180' />
              </summary>
              <div className='mt-2 space-y-1.5 border-t border-line pt-2'>
                <Row label='来源' value={cli.source ? t.cliSource[cli.source] ?? cli.source : '—'} />
                <Row label='路径' value={cli.path ?? '未找到'} mono />
                <Row label='协议' value={cli.schemaVersion ? `schema v${cli.schemaVersion}` : '未读取'} />
                <Row label='指纹' value={cli.fingerprint ? cli.fingerprint.slice(0, 20) : '—'} mono />
                <Row label='最后检测' value={formatDateTime(cli.checkedAt)} />
                <div className='flex items-center justify-between pt-1'>
                  <span className='text-faint'>本地请求节流</span>
                  <Segmented
                    value={settings.requestRatePerSecond}
                    onChange={(next) => void updateSettings({ requestRatePerSecond: next }, 'rate')}
                    ariaLabel='请求节流'
                    size='sm'
                    className='w-40'
                    items={[1, 2, 3, 4, 5].map((rate) => ({ value: rate, label: String(rate) }))}
                  />
                </div>
                {!data.isPackaged ? (
                  <div className='flex items-center justify-between pt-1'>
                    <span className='text-faint'>演示连接</span>
                    <Switch
                      checked={settings.demoMode}
                      onChange={(checked) => void updateSettings({ demoMode: checked }, 'demo')}
                      disabled={busy === 'demo'}
                    />
                  </div>
                ) : null}
              </div>
            </details>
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
                <p className='mb-1 text-[11px] font-medium text-muted'>Windows 需要手动更新连接组件</p>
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
                更新连接组件
              </Button>
            )}
            <div className='rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[11px] leading-5 text-muted'>
              更新期间不要执行发布或回复。当前版本 {cli.version ?? '—'}。
            </div>
          </div>
        </div>
        </Card>
      </details>

      <div className='grid items-start gap-4 md:grid-cols-2'>
        <Card>
          <CardHeader
            title='账号'
            action={
              <Button size='sm' variant='secondary' onClick={() => setAccountOpen(true)}>
                管理账号
              </Button>
            }
          />
          <div className='space-y-2 p-5 text-[12px]'>
            <Row label='当前' value={activeAccount ? activeAccount.nickname ?? activeAccount.label : '未创建'} />
            <Row label='抖音号' value={activeAccount?.uniqueId ?? '—'} />
            <Row label='粉丝' value={activeAccount?.followerCount == null ? '—' : String(activeAccount.followerCount)} />
            <Row label='作品' value={activeAccount?.awemeCount == null ? '—' : String(activeAccount.awemeCount)} />
            <Row label='账号状态' value={activeAccount?.loggedIn ? '已登录' : '未登录'} />
            <p className='pt-1 text-[11px] leading-5 text-faint'>
              登录凭据只保存在本机，退出登录会清除当前账号的授权。
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            title='外观与操作'
          />
          <div className='space-y-4 p-5'>
            <div>
              <p className='mb-2 text-[12px] font-medium text-muted'>主题</p>
              <Segmented
                value={settings.theme}
                onChange={(next) => void applyTheme(next)}
                ariaLabel='主题'
                items={THEMES}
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

      <ModelSettings />

      <Card>
        <CardHeader
          title='自动化'
          description='定时同步账号数据，或让 Agent 按固定节奏完成运营任务。'
          action={
            <Button size='sm' variant='secondary' onClick={() => navigate('/agent?tab=automation')}>
              管理自动化
            </Button>
          }
        />
        <div className='px-5 py-3 text-[11.5px] text-muted'>
          同步任务不需要模型；Agent 任务需要已配置默认模型。应用运行期间后台执行。
        </div>
      </Card>

      <Card>
        <CardHeader title='工作区与数据' description='数据保存在本机，不上传云端。' />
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
            <Field label='历史查询保留期' hint='审计与任务不受影响'>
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
            <Row label='组件基线' value='1.0.1' />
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
              应用更新通道在当前构建中未配置发布源，不会自动替换应用。
            </p>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={cliUpdateOpen}
        onOpenChange={setCliUpdateOpen}
        title='更新连接组件'
        description='升级期间不要执行写操作。升级完成后会自动重新探测版本与命令树。'
        confirmLabel='确认升级'
        busy={busy === 'cli-update'}
        onConfirm={async () => {
          await updateCli()
          setCliUpdateOpen(false)
        }}
      >
        <p className='text-[12px] text-muted'>当前版本 {cli.version ?? '—'}。组件更新与应用更新互相独立。</p>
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

function ModelSettings() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const models = useQuery({ queryKey: qk.chatModels, queryFn: () => call(api.chat.models()) })
  const [form, setForm] = React.useState({
    id: '',
    provider: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    apiKey: '',
    tools: true,
    isDefault: false
  })
  const [busy, setBusy] = React.useState<string | null>(null)
  const [showKey, setShowKey] = React.useState(false)

  const applyProvider = (provider: string): void => {
    const preset = PROVIDER_PRESETS[provider] ?? { label: provider, baseUrl: '', model: '' }
    setForm((current) => ({
      ...current,
      provider,
      label: preset.label,
      baseUrl: preset.baseUrl,
      model: preset.model
    }))
  }

  const save = async (): Promise<void> => {
    setBusy('save')
    try {
      await call(
        api.chat.saveModel({
          ...(form.id ? { id: form.id } : {}),
          provider: form.provider as ModelConfigSummary['provider'],
          label: form.label.trim(),
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
          tools: form.tools,
          isDefault: form.isDefault
        })
      )
      setForm((current) => ({ ...current, apiKey: '', id: '' }))
      await queryClient.invalidateQueries({ queryKey: qk.chatModels })
      await queryClient.invalidateQueries({ queryKey: qk.chatThreads })
      toast({ title: '模型已保存', tone: 'success' })
    } catch (error) {
      toast({ title: '保存失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const test = async (id: string): Promise<void> => {
    setBusy(`test-${id}`)
    try {
      const result = await call(api.chat.testModel({ id }))
      await queryClient.invalidateQueries({ queryKey: qk.chatModels })
      toast({
        title: result.ok ? '连接正常' : '连接失败',
        description: `${result.message} · ${result.latencyMs}ms${result.models?.length ? ` · 检测到 ${result.models.length} 个模型` : ''}`,
        tone: result.ok ? 'success' : 'error'
      })
    } catch (error) {
      toast({ title: '测试失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const remove = async (id: string): Promise<void> => {
    await call(api.chat.removeModel({ id }))
    await queryClient.invalidateQueries({ queryKey: qk.chatModels })
    toast({ title: '模型已删除', tone: 'success' })
  }

  return (
    <div id='model-settings' className='grid items-start gap-4 lg:grid-cols-[1fr_360px]'>
      <Card>
        <CardHeader
          title='AI 模型'
          description='使用你自己的模型服务驱动 Agent；密钥保存在系统安全存储中。'
          action={<Button size='sm' variant='ghost' onClick={() => void models.refetch()} isLoading={models.isFetching}>刷新</Button>}
        />
        {models.isLoading ? (
          <div className='space-y-2 p-4'>
            <Skeleton className='h-12' />
            <Skeleton className='h-12' />
          </div>
        ) : models.data && models.data.models.length > 0 ? (
          <div className='divide-y divide-line'>
            {models.data.models.map((model) => (
              <div key={model.id} className='flex items-start gap-3 px-4 py-3'>
                <span className='mt-0.5 flex size-7 items-center justify-center rounded-[7px] bg-surface-2 text-faint'>
                  <Icons.agent className='size-3.5' />
                </span>
                <div className='min-w-0 flex-1'>
                  <p className='flex items-center gap-2 text-[12.5px] font-medium text-text'>
                    {model.label}
                    {model.isDefault ? <Badge tone='accent'>默认</Badge> : null}
                    {model.lastTestOk === false ? <Badge tone='danger'>连接失败</Badge> : null}
                  </p>
                  <p className='mt-0.5 truncate font-mono text-[10.5px] text-faint'>
                    {model.provider} · {model.model} · {model.baseUrl}
                  </p>
                  <p className='mt-0.5 text-[10.5px] text-faint'>
                    {model.hasKey ? `密钥 ${model.keyHint ?? '已保存'}` : '未保存密钥'}
                    {model.lastTestAt ? ` · 测试 ${formatDateTime(model.lastTestAt)}` : ''}
                    {model.tools ? ' · 支持工具调用' : ' · 仅对话'}
                  </p>
                  {model.lastTestError ? <p className='mt-1 text-[10.5px] text-danger'>{model.lastTestError}</p> : null}
                </div>
                <div className='flex items-center gap-1'>
                  <Button size='sm' variant='ghost' onClick={() => void test(model.id)} isLoading={busy === `test-${model.id}`}>
                    测试
                  </Button>
                  <Button
                    size='sm'
                    variant='ghost'
                    onClick={() => {
                      setForm({
                        id: model.id,
                        provider: model.provider,
                        label: model.label,
                        baseUrl: model.baseUrl,
                        model: model.model,
                        apiKey: '',
                        tools: model.tools,
                        isDefault: model.isDefault
                      })
                    }}
                  >
                    编辑
                  </Button>
                  <IconButton label='删除' onClick={() => void remove(model.id)}>
                    <Icons.trash className='size-3.5' />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Icons.key} title='还没有模型' description='添加一个 OpenAI Compatible、Anthropic 或 Gemini 模型。' className='py-10' />
        )}
      </Card>

      <Card>
        <CardHeader title={form.id ? '编辑模型' : '添加模型'} />
        <div className='space-y-3 p-4'>
          <Field label='服务商'>
            <Select value={form.provider} onChange={(event) => applyProvider(event.target.value)}>
              {Object.entries(PROVIDER_PRESETS).map(([value, preset]) => (
                <option key={value} value={value}>
                  {preset.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label='名称'>
            <Input value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} />
          </Field>
          <Field label='API Base URL'>
            <Input value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} className='font-mono text-[11px]' />
          </Field>
          <Field label='模型名称'>
            <Input value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} className='font-mono text-[11px]' />
          </Field>
          <Field label='API Key' hint={form.id ? '留空则不修改' : undefined}>
            <div className='flex gap-1.5'>
              <Input
                type={showKey ? 'text' : 'password'}
                value={form.apiKey}
                onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
                placeholder={form.id ? '已保存' : 'sk-…'}
                className='font-mono text-[11px]'
                autoComplete='off'
              />
              <Button size='sm' variant='ghost' onClick={() => setShowKey((value) => !value)}>
                {showKey ? '隐藏' : '显示'}
              </Button>
            </div>
          </Field>
          <div className='flex items-center justify-between text-[12px]'>
            <span className='text-muted'>声明支持工具调用</span>
            <Switch checked={form.tools} onChange={(checked) => setForm({ ...form, tools: checked })} />
          </div>
          <div className='flex items-center justify-between text-[12px]'>
            <span className='text-muted'>设为默认模型</span>
            <Switch checked={form.isDefault} onChange={(checked) => setForm({ ...form, isDefault: checked })} />
          </div>
          <div className='flex gap-2 pt-1'>
            <Button variant='primary' onClick={() => void save()} isLoading={busy === 'save'} disabled={!form.label.trim() || !form.baseUrl.trim() || !form.model.trim()}>
              保存
            </Button>
            {form.id ? (
              <Button
                variant='ghost'
                onClick={() => {
                  setForm({
                    id: '',
                    provider: 'openai',
                    label: 'OpenAI',
                    baseUrl: 'https://api.openai.com/v1',
                    model: 'gpt-4.1-mini',
                    apiKey: '',
                    tools: true,
                    isDefault: false
                  })
                }}
              >
                新建
              </Button>
            ) : null}
          </div>
          <p className='text-[10.5px] leading-4 text-faint'>
            密钥只保存在系统安全凭据存储中，不写入日志、前端代码或版本库。调用第三方模型时只发送完成任务所需的最小上下文。
          </p>
        </div>
      </Card>
    </div>
  )
}

const PROVIDER_PRESETS: Record<string, { label: string; baseUrl: string; model: string }> = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-20250514' },
  gemini: { label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  qwen: { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  zhipu: { label: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.5' },
  custom: { label: '自定义（OpenAI Compatible）', baseUrl: 'https://api.openai.com/v1', model: '' }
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
