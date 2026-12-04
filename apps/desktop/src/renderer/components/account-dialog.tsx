import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { api, call } from '@/lib/wb'
import { useBootstrap } from '@/app/hooks'
import { useUi } from '@/app/store'
import { AvatarBubble, Badge, Button, ConfirmDialog, Field, Input, Modal, Select, useToast } from '@/components/ui'
import { Icons } from '@/components/icons'

export function AccountDialog() {
  const open = useUi((state) => state.accountDialogOpen)
  const setOpen = useUi((state) => state.setAccountDialogOpen)
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const bootstrap = useBootstrap()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [label, setLabel] = React.useState('')
  const [mode, setMode] = React.useState<'shared' | 'isolated'>('shared')
  const [busy, setBusy] = React.useState<string | null>(null)
  const [removeId, setRemoveId] = React.useState<string | null>(null)
  const [deleteAuthDir, setDeleteAuthDir] = React.useState(false)
  const [renameId, setRenameId] = React.useState<string | null>(null)
  const [renameText, setRenameText] = React.useState('')
  const [logoutOpen, setLogoutOpen] = React.useState(false)

  const accounts = bootstrap.data?.accounts ?? []
  const activeId = bootstrap.data?.activeAccountId ?? null

  const refresh = (): void => {
    void queryClient.invalidateQueries()
  }

  const switchAccount = async (accountId: string): Promise<void> => {
    setBusy(accountId)
    try {
      await call(api.accounts.setActive({ accountId }))
      refresh()
      toast({ title: '已切换账号', tone: 'success' })
    } catch (error) {
      toast({ title: '切换失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const createAccount = async (): Promise<void> => {
    if (!label.trim()) return
    setBusy('create')
    try {
      await call(api.accounts.create({ label: label.trim(), mode }))
      setLabel('')
      refresh()
      toast({ title: '账号档案已创建', tone: 'success' })
    } catch (error) {
      toast({ title: '创建失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const removeAccount = async (): Promise<void> => {
    if (!removeId) return
    setBusy(removeId)
    try {
      await call(api.accounts.remove({ accountId: removeId, deleteAuthDir }))
      setRemoveId(null)
      setDeleteAuthDir(false)
      refresh()
      toast({ title: '账号档案已删除', tone: 'success' })
    } catch (error) {
      toast({ title: '删除失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const rename = async (): Promise<void> => {
    if (!renameId || !renameText.trim()) return
    try {
      await call(api.accounts.rename({ accountId: renameId, label: renameText.trim() }))
      setRenameId(null)
      refresh()
    } catch (error) {
      toast({ title: '重命名失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  const logout = async (): Promise<void> => {
    setBusy('logout')
    try {
      const result = await call(api.auth.logout({}))
      toast({
        title: result.verified ? '已退出登录' : '退出结果待确认',
        tone: result.verified ? 'success' : 'error'
      })
      refresh()
    } catch (error) {
      toast({ title: '退出失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const active = accounts.find((account) => account.id === activeId)

  return (
    <>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title='账号与档案'
        description='共用档案共享一次授权，独立档案各自保存登录态。切换账号不会改变已提交任务的目标账号。'
        width='max-w-[560px]'
        footer={
          <>
            <Button variant='ghost' onClick={() => setOpen(false)}>
              关闭
            </Button>
            <Button
              variant='primary'
              onClick={() => {
                setOpen(false)
                setLoginOpen(true)
              }}
            >
              登录 / 重新授权
            </Button>
          </>
        }
      >
        <div className='space-y-3'>
          {accounts.length === 0 ? (
            <p className='rounded-[8px] border border-dashed border-line px-3 py-6 text-center text-[12px] text-muted'>
              还没有账号档案，点击「登录」会自动创建当前账号。
            </p>
          ) : (
            accounts.map((account) => {
              const isActive = account.id === activeId
              return (
                <div
                  key={account.id}
                  className='flex items-center gap-3 rounded-[10px] border border-line px-3 py-2.5'
                >
                  <AvatarBubble name={account.nickname ?? account.label} size={32} />
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-2'>
                      <p className='truncate text-[13px] font-medium text-text'>
                        {account.nickname ?? account.label}
                      </p>
                      {isActive ? <Badge tone='accent'>当前</Badge> : null}
                      {account.authMode === 'isolated' ? <Badge tone='outline'>独立登录态</Badge> : null}
                    </div>
                    <p className='truncate text-[11px] text-faint'>
                      {account.openIdMasked ? `open_id ${account.openIdMasked}` : '尚未登录'}
                      {account.lastCheckedAt ? ` · ${new Date(account.lastCheckedAt).toLocaleString()}` : ''}
                    </p>
                  </div>
                  <div className='flex shrink-0 items-center gap-1'>
                    {!isActive ? (
                      <Button size='sm' variant='ghost' onClick={() => void switchAccount(account.id)} isLoading={busy === account.id}>
                        切换
                      </Button>
                    ) : null}
                    <Button
                      size='sm'
                      variant='ghost'
                      onClick={() => {
                        setRenameId(account.id)
                        setRenameText(account.label)
                      }}
                    >
                      重命名
                    </Button>
                    <Button size='sm' variant='ghost' onClick={() => setRemoveId(account.id)}>
                      删除
                    </Button>
                  </div>
                </div>
              )
            })
          )}

          <div className='rounded-[10px] border border-line bg-surface-2 p-3.5'>
            <p className='mb-2.5 text-[12px] font-medium text-text'>新增账号档案</p>
            <div className='grid grid-cols-[1fr_150px_auto] gap-2'>
              <Input placeholder='档案名称，例如「主账号」' value={label} onChange={(event) => setLabel(event.target.value)} />
              <Select value={mode} onChange={(event) => setMode(event.target.value as 'shared' | 'isolated')}>
                <option value='shared'>共用应用登录态</option>
                <option value='isolated'>独立登录态</option>
              </Select>
              <Button variant='secondary' onClick={() => void createAccount()} isLoading={busy === 'create'} disabled={!label.trim()}>
                创建
              </Button>
            </div>
            {mode === 'isolated' ? (
              <p className='mt-2 text-[11px] leading-4 text-warn'>
                独立登录态保存在应用数据目录；Linux 下凭据未加密，请勿备份到共享位置。
              </p>
            ) : null}
          </div>

          {active?.loggedIn ? (
            <div className='flex items-center justify-between rounded-[10px] border border-line px-3.5 py-2.5'>
              <div>
                <p className='text-[12px] font-medium text-text'>退出当前账号</p>
                <p className='text-[11px] text-faint'>会删除本机登录态；如需在抖音侧撤销，请在 App 的授权管理中移除。</p>
              </div>
              <Button variant='danger' size='sm' onClick={() => setLogoutOpen(true)} isLoading={busy === 'logout'}>
                退出登录
              </Button>
            </div>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(removeId)}
        onOpenChange={(next) => {
          if (!next) setRemoveId(null)
        }}
        title='删除账号档案'
        description='数据库中的账号记录会被删除，任务与审计记录保留。'
        tone='danger'
        confirmLabel='删除档案'
        onConfirm={() => void removeAccount()}
        busy={Boolean(busy)}
      >
        <label className='flex items-start gap-2 rounded-[8px] border border-line px-3 py-2.5'>
          <input
            type='checkbox'
            checked={deleteAuthDir}
            onChange={(event) => setDeleteAuthDir(event.target.checked)}
            className='mt-0.5'
          />
          <span className='text-[12px] leading-5 text-muted'>
            同时删除独立登录态目录（默认保留，避免误删需要重新扫码）
          </span>
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title='退出登录'
        description='会删除本机登录态，下次使用需要重新扫码。建议先确认没有运行中的写任务。'
        tone='danger'
        confirmLabel='确认退出'
        busy={busy === 'logout'}
        onConfirm={async () => {
          await logout()
          setLogoutOpen(false)
        }}
      />

      <Modal
        open={Boolean(renameId)}
        onOpenChange={(next) => {
          if (!next) setRenameId(null)
        }}
        title='重命名档案'
        width='max-w-sm'
        footer={
          <>
            <Button variant='ghost' onClick={() => setRenameId(null)}>
              取消
            </Button>
            <Button variant='primary' onClick={() => void rename()}>
              保存
            </Button>
          </>
        }
      >
        <Field label='档案名称'>
          <Input value={renameText} onChange={(event) => setRenameText(event.target.value)} maxLength={40} />
        </Field>
      </Modal>
    </>
  )
}

export function WorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (next: boolean) => void }) {
  const bootstrap = useBootstrap()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [name, setName] = React.useState('')
  const [busy, setBusy] = React.useState(false)

  const workspaces = bootstrap.data?.workspaces ?? []
  const activeId = bootstrap.data?.workspace.id ?? null

  const refresh = (): void => {
    void queryClient.invalidateQueries()
  }

  const create = async (): Promise<void> => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await call(api.workspaces.create({ name: name.trim() }))
      setName('')
      refresh()
      toast({ title: '工作区已创建', tone: 'success' })
    } catch (error) {
      toast({ title: '创建失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title='工作区'
      description='账号档案、素材、任务和审计按工作区隔离。'
      width='max-w-md'
      footer={
        <Button variant='ghost' onClick={() => onOpenChange(false)}>
          关闭
        </Button>
      }
    >
      <div className='space-y-2'>
        {workspaces.map((workspace) => (
          <button
            key={workspace.id}
            type='button'
            onClick={async () => {
              if (workspace.id === activeId) return
              await call(api.workspaces.setActive({ workspaceId: workspace.id }))
              refresh()
              onOpenChange(false)
            }}
            className='flex w-full items-center justify-between rounded-[8px] border border-line px-3 py-2.5 text-left hover:bg-surface-2'
          >
            <span className='text-[13px] text-text'>{workspace.name}</span>
            {workspace.id === activeId ? <Badge tone='accent'>当前</Badge> : <Icons.chevronRight className='size-3.5 text-faint' />}
          </button>
        ))}
        <div className='flex gap-2 pt-1'>
          <Input placeholder='新工作区名称' value={name} onChange={(event) => setName(event.target.value)} />
          <Button variant='secondary' onClick={() => void create()} isLoading={busy} disabled={!name.trim()}>
            创建
          </Button>
        </div>
      </div>
    </Modal>
  )
}
