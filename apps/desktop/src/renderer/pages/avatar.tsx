import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { MediaInfo, PlatformScene } from '@shared/types'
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
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { JobProgress, useJob } from '@/components/job-progress'
import { t } from '@/i18n/zh-CN'
import { cn, formatBytes } from '@/lib/utils'

const AGREEMENT_URL = 'https://open.douyin.com/docs/avatar-agreement'
const SCENES: PlatformScene[] = ['comment', 'format', 'im_doppe_single_chat']
const SCENE_BIZ: Record<PlatformScene, string> = {
  comment: 'biz_comment',
  format: 'biz_format',
  im_doppe_single_chat: 'biz_chat'
}

export function AvatarPage() {
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)

  const state = useQuery({
    queryKey: qk.avatar,
    queryFn: () => call(api.avatar.state()),
    enabled: loggedIn,
    retry: false
  })

  const [createOpen, setCreateOpen] = React.useState(false)
  const [mode, setMode] = React.useState<'ai' | 'manual'>('ai')
  const [profileDraft, setProfileDraft] = React.useState('')
  const [creatJobId, setCreatJobId] = React.useState<string | null>(null)
  const [createBusy, setCreateBusy] = React.useState(false)
  const [agreed, setAgreed] = React.useState(false)
  const [agreementBusy, setAgreementBusy] = React.useState(false)
  const [profileOpen, setProfileOpen] = React.useState(false)
  const [profileEdit, setProfileEdit] = React.useState('')
  const [profileBusy, setProfileBusy] = React.useState(false)
  const [profileJobId, setProfileJobId] = React.useState<string | null>(null)
  const [voiceJobId, setVoiceJobId] = React.useState<string | null>(null)
  const [actionJobId, setActionJobId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const voiceConfig = useQuery({
    queryKey: ['avatar', 'voice', 'config'],
    queryFn: () => call(api.avatar.voiceConfig()),
    enabled: loggedIn && Boolean(state.data?.hasAvatar)
  })

  const [audio, setAudio] = React.useState<MediaInfo | null>(null)
  const [audioFormat, setAudioFormat] = React.useState<'m4a' | 'mp3' | 'wav'>('m4a')
  const [audioText, setAudioText] = React.useState('')
  const [picking, setPicking] = React.useState(false)
  const [voiceBusy, setVoiceBusy] = React.useState(false)
  const [voiceResult, setVoiceResult] = React.useState<string | null>(null)
  const [previewText, setPreviewText] = React.useState('')
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null)
  const [previewBusy, setPreviewBusy] = React.useState(false)

  const [sceneAction, setSceneAction] = React.useState<
    { type: 'activate'; scene: PlatformScene; external: boolean } | { type: 'close' | 'runtime'; scene: PlatformScene } | null
  >(null)
  const [sceneBusy, setSceneBusy] = React.useState(false)

  const data = state.data
  const job = useJob(creatJobId)
  const agreementRequired = job.data?.status === 'awaiting_approval' && job.data?.errorCode === 'AGREEMENT_REQUIRED'

  React.useEffect(() => {
    if (job.data?.status === 'succeeded') {
      void queryClient.invalidateQueries({ queryKey: qk.avatar })
    }
  }, [job.data?.status, queryClient])

  const createAvatar = async (): Promise<void> => {
    if (mode === 'manual' && !profileDraft.trim()) {
      setError('自填人设不能为空')
      return
    }
    setCreateBusy(true)
    setError(null)
    try {
      const result = await call(
        api.avatar.create({
          profileMode: mode,
          ...(mode === 'manual' ? { profile: profileDraft.trim() } : {})
        })
      )
      setCreateOpen(false)
      setCreatJobId(result.jobId)
      setAgreed(false)
      toast({ title: '分身创建任务已开始', tone: 'success' })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setCreateBusy(false)
    }
  }

  const continueAgreement = async (): Promise<void> => {
    if (!creatJobId || !job.data?.approval) return
    setAgreementBusy(true)
    try {
      await call(
        api.avatar.continueAgreement({
          jobId: creatJobId,
          approvalId: job.data.approval.id,
          agreed
        })
      )
      toast({ title: '已记录协议同意，继续创建', tone: 'success' })
      setAgreed(false)
    } catch (caught) {
      toast({ title: '继续失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setAgreementBusy(false)
    }
  }

  const saveProfile = async (): Promise<void> => {
    if (!profileEdit.trim()) return
    setProfileBusy(true)
    try {
      const result = await call(api.avatar.updateProfile({ profile: profileEdit.trim() }))
      setProfileOpen(false)
      setProfileJobId(result.jobId)
      toast({ title: '人设更新任务已开始', tone: 'success' })
    } catch (caught) {
      toast({ title: '更新失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setProfileBusy(false)
    }
  }

  const pickAudio = async (): Promise<void> => {
    setPicking(true)
    try {
      const media = await call(api.media.pick({ kind: 'audio' }))
      if (media) {
        setAudio(media)
        const ext = media.name.split('.').pop()?.toLowerCase()
        if (ext === 'mp3' || ext === 'wav' || ext === 'm4a') setAudioFormat(ext)
      }
    } catch (caught) {
      toast({ title: '选择音频失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setPicking(false)
    }
  }

  const createVoice = async (): Promise<void> => {
    if (!audio || !audioText.trim()) return
    setVoiceBusy(true)
    try {
      const result = await call(api.avatar.createVoice({ audioPath: audio.path, format: audioFormat, text: audioText.trim() }))
      setVoiceJobId(result.jobId)
      toast({ title: '音色创建任务已开始', tone: 'success' })
    } catch (caught) {
      toast({ title: '创建失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setVoiceBusy(false)
    }
  }

  const queryVoice = async (): Promise<void> => {
    setVoiceBusy(true)
    try {
      const result = await call(api.avatar.queryVoice({}))
      setVoiceResult(
        result.state
          ? result.state.generateStatus === 2 && result.state.hasAvatarVoice
            ? '音色已生成'
            : `生成状态：${result.state.generateStatus ?? '未知'}`
          : '未返回音色状态'
      )
      void queryClient.invalidateQueries({ queryKey: qk.avatar })
    } catch (caught) {
      setVoiceResult(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setVoiceBusy(false)
    }
  }

  const previewVoice = async (): Promise<void> => {
    if (!previewText.trim()) return
    setPreviewBusy(true)
    try {
      const result = await call(api.avatar.previewVoice({ input: previewText.trim() }))
      setPreviewUrl(result.audioUrl)
    } catch (caught) {
      toast({ title: '试听失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setPreviewBusy(false)
    }
  }

  const runSceneAction = async (): Promise<void> => {
    if (!sceneAction) return
    setSceneBusy(true)
    try {
      const result =
        sceneAction.type === 'activate'
          ? await call(api.avatar.activate({ scene: sceneAction.scene, external: sceneAction.external }))
          : sceneAction.type === 'close'
            ? await call(api.avatar.close({ scene: sceneAction.scene }))
            : await call(api.avatar.setRuntime({ scene: sceneAction.scene, external: true }))
      setActionJobId(result.jobId)
      setSceneAction(null)
      toast({ title: '场景任务已开始', tone: 'success' })
    } catch (caught) {
      toast({ title: '操作失败', description: caught instanceof Error ? caught.message : String(caught), tone: 'error' })
    } finally {
      setSceneBusy(false)
    }
  }

  if (!loggedIn) {
    return (
      <div>
        <PageHeader title='AI 分身' description='创建、人设、音色与场景管理。' />
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要登录后使用'
            action={
              <Button variant='primary' onClick={() => setLoginOpen(true)}>
                扫码登录
              </Button>
            }
          />
        </Card>
      </div>
    )
  }

  const activeScenes = new Set(data?.bizList?.map((item) => item.scene).filter(Boolean) ?? [])
  const unknown = data?.hasAvatar === null

  return (
    <div className='space-y-5'>
      <PageHeader
        title='AI 分身'
        description='先查询现状，再创建或修改。创建前必须同时确认场景与人设都为空；查询失败时不允许创建。'
        actions={
          <>
            <Button variant='secondary' onClick={() => navigate('/avatar/code')}>
              <Icons.code className='size-3.5' /> 自建 Agent
            </Button>
            {data?.hasAvatar === false ? (
              <Button variant='primary' onClick={() => setCreateOpen(true)}>
                <Icons.sparkles className='size-3.5' /> 创建分身
              </Button>
            ) : null}
          </>
        }
      />

      {state.isLoading ? (
        <Card>
          <div className='grid gap-4 p-5 md:grid-cols-2'>
            <Skeleton className='h-32' />
            <Skeleton className='h-32' />
          </div>
        </Card>
      ) : state.isError ? (
        <Alert tone='danger' title='分身状态读取失败'>
          {state.error instanceof Error ? state.error.message : String(state.error)}
          <Button size='sm' variant='secondary' className='mt-2' onClick={() => void state.refetch()}>
            重试
          </Button>
        </Alert>
      ) : !data ? null : (
        <>
          {unknown ? (
            <Alert tone='warn' title='暂时无法确认是否已有分身'>
              查询失败时不会允许创建，避免重复创建。可以先重试，或检查 CLI 授权。
            </Alert>
          ) : null}

          {data.errors.length > 0 ? (
            <Alert tone='warn' title='部分区块读取失败'>
              {data.errors.map((item) => `${item.area}：${item.message}`).join('；')}
            </Alert>
          ) : null}

          <div className='grid items-start gap-4 md:grid-cols-2'>
            <Card>
              <CardHeader
                title='分身状态'
                description='由场景列表与人设共同判断。'
                action={<Badge tone={data.hasAvatar ? 'success' : 'neutral'}>{data.hasAvatar ? '已存在' : '未创建'}</Badge>}
              />
              <div className='space-y-3 p-5'>
                {data.hasAvatar ? (
                  <>
                    <div className='rounded-[8px] border border-line'>
                      <div className='border-b border-line px-3 py-2 text-[11px] font-medium text-muted'>已开通场景</div>
                      {data.bizList && data.bizList.length > 0 ? (
                        data.bizList.map((biz) => (
                          <div key={biz.id} className='flex items-center justify-between px-3 py-2 text-[12px]'>
                            <span>{biz.name}</span>
                            <Badge tone={biz.external ? 'accent' : 'outline'}>{biz.external ? '自建服务' : '内部服务'}</Badge>
                          </div>
                        ))
                      ) : (
                        <p className='px-3 py-3 text-[11.5px] text-faint'>尚未开通任何场景</p>
                      )}
                    </div>
                    <p className='text-[11px] text-faint'>
                      分身对话、私信与评论只能在抖音 App 内触发；CLI 不支持主动发送，工作台不提供发送入口。
                    </p>
                  </>
                ) : (
                  <EmptyState
                    icon={Icons.avatar}
                    title='还没有分身'
                    description='创建前会再次双查询判重，避免重复创建。'
                    action={
                      <Button variant='primary' onClick={() => setCreateOpen(true)}>
                        开始创建
                      </Button>
                    }
                    className='py-8'
                  />
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title='人设'
                description='线上人设与本地编辑分开。'
                action={
                  data.hasAvatar ? (
                    <Button
                      size='sm'
                      variant='secondary'
                      onClick={() => {
                        setProfileEdit(data.profile ?? '')
                        setProfileOpen(true)
                      }}
                    >
                      编辑人设
                    </Button>
                  ) : null
                }
              />
              <div className='p-5'>
                {data.profile ? (
                  <div className='max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[12px] leading-6'>
                    {data.profile}
                  </div>
                ) : (
                  <p className='text-[12px] text-faint'>暂无线上人设</p>
                )}
                {profileJobId ? (
                  <div className='mt-3 border-t border-line pt-3'>
                    <JobProgress jobId={profileJobId} compact />
                  </div>
                ) : null}
              </div>
            </Card>

            <Card>
              <CardHeader
                title='音色'
                description='以本次 tos_object_key 与 resource_path 匹配为准。'
                action={<Badge tone={data.voice?.hasAvatarVoice ? 'success' : 'neutral'}>{data.voice?.hasAvatarVoice ? '已生成' : '未生成'}</Badge>}
              />
              <div className='space-y-3 p-5'>
                <div className='rounded-[8px] border border-line bg-surface-2 px-3 py-2.5 text-[12px] text-muted'>
                  {voiceConfig.data?.recordText ?? '读取录音文案…'}
                </div>
                <div className='grid grid-cols-[1fr_100px] gap-2'>
                  <Button variant='secondary' size='sm' onClick={() => void pickAudio()} isLoading={picking}>
                    <Icons.microphone className='size-3.5' /> {audio ? audio.name : '选择音频'}
                  </Button>
                  <Select value={audioFormat} onChange={(event) => setAudioFormat(event.target.value as typeof audioFormat)}>
                    <option value='m4a'>m4a</option>
                    <option value='mp3'>mp3</option>
                    <option value='wav'>wav</option>
                  </Select>
                </div>
                {audio ? <p className='text-[11px] text-faint'>{formatBytes(audio.bytes)} · 上限 8 MiB</p> : null}
                <Input
                  value={audioText}
                  onChange={(event) => setAudioText(event.target.value)}
                  placeholder='朗读文本（与音频一致）'
                />
                <div className='flex gap-2'>
                  <Button size='sm' variant='primary' onClick={() => void createVoice()} isLoading={voiceBusy} disabled={!audio || !audioText.trim()}>
                    创建音色
                  </Button>
                  <Button size='sm' variant='ghost' onClick={() => void queryVoice()} isLoading={voiceBusy}>
                    查询生成状态
                  </Button>
                </div>
                {voiceResult ? <p className='text-[11px] text-muted'>{voiceResult}</p> : null}
                {voiceJobId ? <JobProgress jobId={voiceJobId} compact /> : null}
                <div className='border-t border-line pt-3'>
                  <div className='flex gap-2'>
                    <Input value={previewText} onChange={(event) => setPreviewText(event.target.value)} placeholder='试听文本，最多 500 字' />
                    <Button size='sm' variant='secondary' onClick={() => void previewVoice()} isLoading={previewBusy} disabled={!previewText.trim()}>
                      试听
                    </Button>
                  </div>
                  {previewUrl ? (
                    <div className='mt-2 rounded-[6px] border border-line px-3 py-2 text-[11px] break-all text-muted'>
                      试听地址：{previewUrl}
                      <audio className='mt-2 w-full' controls src={previewUrl} />
                    </div>
                  ) : null}
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                title='自建 Agent'
                description='代码包、版本与部署状态。'
                action={
                  <Button size='sm' variant='ghost' onClick={() => navigate('/avatar/code')}>
                    管理 <Icons.chevronRight className='size-3' />
                  </Button>
                }
              />
              <div className='space-y-2 p-5 text-[12px]'>
                <Row label='是否存在代码' value={data.highCode?.exists ? '是' : '否'} />
                <Row label='版本' value={data.highCode?.version ?? '—'} />
                <Row label='Release ID' value={data.highCode?.releaseId ?? '—'} />
                <Row label='部署状态' value={data.highCode?.deployStatus ?? '未知'} />
                <p className='pt-2 text-[11px] leading-5 text-faint'>
                  群聊场景不受支持；入口与路由层都会拦截。选择自建服务前必须确认部署成功。
                </p>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title='场景管理' description='评论、AI 聊天、私聊。群聊不提供入口。' />
            <div className='divide-y divide-line'>
              {SCENES.map((scene) => {
                const active = activeScenes.has(scene)
                return (
                  <div key={scene} className='flex items-center gap-3 px-5 py-3.5'>
                    <div className='flex size-8 items-center justify-center rounded-[8px] bg-surface-2 text-faint'>
                      {scene === 'comment' ? <Icons.comment className='size-4' /> : scene === 'format' ? <Icons.sparkles className='size-4' /> : <Icons.message className='size-4' />}
                    </div>
                    <div className='min-w-0 flex-1'>
                      <p className='text-[12.5px] font-medium'>{t.scenes[scene]}</p>
                      <p className='text-[11px] text-faint'>{active ? '已开通' : '未开通'} · {SCENE_BIZ[scene]}</p>
                    </div>
                    <div className='flex shrink-0 items-center gap-1'>
                      {active ? (
                        <>
                          <Button size='sm' variant='ghost' onClick={() => setSceneAction({ type: 'runtime', scene })}>
                            切到自建
                          </Button>
                          <Button size='sm' variant='ghost' onClick={() => setSceneAction({ type: 'close', scene })}>
                            关闭
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size='sm' variant='secondary' onClick={() => setSceneAction({ type: 'activate', scene, external: false })}>
                            开通内部
                          </Button>
                          <Button size='sm' variant='ghost' onClick={() => setSceneAction({ type: 'activate', scene, external: true })}>
                            开通自建
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            {actionJobId ? (
              <div className='border-t border-line p-5'>
                <JobProgress jobId={actionJobId} compact />
              </div>
            ) : null}
          </Card>

          {creatJobId ? (
            <Card>
              <CardHeader title='创建任务' description='协议门槛与创建结果都在这里。' />
              <div className='space-y-3 p-5'>
                <JobProgress jobId={creatJobId} />
                {agreementRequired ? (
                  <div className='space-y-3 rounded-[10px] border border-warn/30 bg-warn-soft/60 p-4'>
                    <p className='text-[12px] font-medium text-warn'>需要阅读并同意服务协议</p>
                    <button
                      type='button'
                      className='text-[12px] text-accent-text hover:underline'
                      onClick={() => void call(api.app.openExternal({ url: AGREEMENT_URL }))}
                    >
                      打开协议原文
                    </button>
                    <Checkbox
                      checked={agreed}
                      onChange={setAgreed}
                      label='我已阅读并同意 AI 分身服务协议'
                      description='只在明确同意后调用 agreement confirm，并继续一次创建请求。'
                    />
                    <Button
                      variant='primary'
                      size='sm'
                      disabled={!agreed}
                      isLoading={agreementBusy}
                      onClick={() => void continueAgreement()}
                    >
                      同意并继续创建
                    </Button>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}
        </>
      )}

      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title='创建 AI 分身'
        description='创建前会再次查询场景与人设；任一查询失败都会停止创建。'
        width='max-w-lg'
        footer={
          <>
            <Button variant='ghost' onClick={() => setCreateOpen(false)} disabled={createBusy}>
              取消
            </Button>
            <Button variant='primary' onClick={() => void createAvatar()} isLoading={createBusy}>
              生成确认并创建
            </Button>
          </>
        }
      >
        <div className='space-y-4'>
          <Field label='人设方式'>
            <div className='grid grid-cols-2 gap-2'>
              {[
                ['ai', '按视频异步生成'],
                ['manual', '自填人设']
              ].map(([value, label]) => (
                <button
                  key={value}
                  type='button'
                  onClick={() => setMode(value as typeof mode)}
                  className={cn(
                    'h-9 rounded-[8px] border text-[12px]',
                    mode === value ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
          {mode === 'manual' ? (
            <Field label='人设文本' hint={`${profileDraft.length} / 5000`}>
              <textarea
                value={profileDraft}
                onChange={(event) => setProfileDraft(event.target.value)}
                className='min-h-32 w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[12.5px] leading-6 outline-none focus:border-accent/60'
                placeholder='描述分身的身份、语气与边界'
              />
            </Field>
          ) : (
            <Alert tone='neutral'>创建分身可能需要几分钟。任务会记录每一步，结果未知时只做只读复核。</Alert>
          )}
          {error ? <Alert tone='danger'>{error}</Alert> : null}
        </div>
      </Modal>

      <Modal
        open={profileOpen}
        onOpenChange={setProfileOpen}
        title='编辑人设'
        description='提交后进入平台审核；审核拒绝会原样展示服务端原因。'
        width='max-w-xl'
        footer={
          <>
            <Button variant='ghost' onClick={() => setProfileOpen(false)}>
              取消
            </Button>
            <Button variant='primary' onClick={() => void saveProfile()} isLoading={profileBusy}>
              生成确认并提交
            </Button>
          </>
        }
      >
        <Field label='人设文本' hint={`${profileEdit.length} / 5000`}>
          <textarea
            value={profileEdit}
            onChange={(event) => setProfileEdit(event.target.value)}
            className='min-h-48 w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[12.5px] leading-6 outline-none focus:border-accent/60'
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={Boolean(sceneAction)}
        onOpenChange={(next) => {
          if (!next) setSceneAction(null)
        }}
        title={
          sceneAction?.type === 'activate'
            ? `开通${t.scenes[sceneAction.scene]}场景`
            : sceneAction?.type === 'close'
              ? `关闭${t.scenes[sceneAction.scene]}场景`
              : sceneAction
                ? `切换${t.scenes[sceneAction.scene]}服务方式`
                : ''
        }
        description='该操作会写入抖音账号配置，需要确认。'
        confirmLabel='确认执行'
        busy={sceneBusy}
        onConfirm={() => void runSceneAction()}
      >
        <div className='space-y-2 text-[12px] text-muted'>
          {sceneAction?.type === 'activate' ? (
            <p>服务方式：{sceneAction.external ? '自建服务（需已部署）' : '抖音内部服务'}。</p>
          ) : null}
          <p>执行前会复核前置条件；执行后读取 biz list 复核状态。</p>
        </div>
      </ConfirmDialog>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex items-center justify-between gap-4'>
      <span className='text-faint'>{label}</span>
      <span className='max-w-[60%] truncate text-right text-text'>{value}</span>
    </div>
  )
}
