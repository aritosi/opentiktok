import * as React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type {
  AgentAttachment,
  AgentEvent,
  AgentMessage,
  AutomationTask,
  MemoryKind
} from '@shared/types'
import {
  Alert,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Switch,
  Tabs,
  Textarea,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { cn, formatDateTime } from '@/lib/utils'

const QUICK_PROMPTS = [
  '分析我最近发布的十条作品',
  '看看我的账号最近表现怎么样',
  '总结今天收到的评论',
  '根据我的作品风格策划五个新选题',
  '帮我写一篇作品文案并保存为草稿'
]

const MEMORY_LABELS: Record<MemoryKind, string> = {
  fact: '真实数据',
  user: '用户设定',
  inference: 'AI 推断'
}

interface LiveState {
  runId: string
  status: string
  streaming: string
  tools: { id: string; name: string; status: string; summary?: string | null }[]
  error: string | null
}

export function AgentPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const dashboard = useDashboard()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'chat'
  const threadId = params.get('thread') ?? null
  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)
  const activeThread = React.useRef<string | null>(threadId)
  const sentPrompt = React.useRef<string | null>(null)
  const [input, setInput] = React.useState('')
  const [modelId, setModelId] = React.useState<string>('')
  const [live, setLive] = React.useState<LiveState | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [attachments, setAttachments] = React.useState<AgentAttachment[]>([])
  const [files, setFiles] = React.useState<{ name: string; content: string }[]>([])
  const [attaching, setAttaching] = React.useState(false)

  React.useEffect(() => {
    activeThread.current = threadId
  }, [threadId])

  const threads = useQuery({
    queryKey: qk.chatThreads,
    queryFn: () => call(api.chat.threads()),
    refetchInterval: 30_000
  })

  const models = threads.data?.models ?? []
  const defaultModelId = threads.data?.defaultModelId ?? models[0]?.id ?? ''

  React.useEffect(() => {
    if (!modelId && defaultModelId) setModelId(defaultModelId)
  }, [defaultModelId, modelId])

  const skills = useQuery({ queryKey: qk.chatSkills, queryFn: () => call(api.chat.skills()) })

  const detail = useQuery({
    queryKey: qk.chatThread(threadId ?? 'none'),
    queryFn: () => call(api.chat.thread({ threadId: threadId! })),
    enabled: Boolean(threadId),
    refetchInterval: live?.runId ? 2000 : false
  })

  const send = React.useCallback(
    async (text: string): Promise<void> => {
      const value = text.trim()
      if ((!value && files.length === 0 && attachments.length === 0) || busy) return
      setBusy(true)
      try {
        const result = await call(
          api.chat.send({
            ...(threadId ? { threadId } : {}),
            text: (
              files.length > 0
                ? `${value || '请阅读附件并帮我分析。'}\n\n${files
                    .map((file) => `附件 ${file.name}:\n${file.content.slice(0, 4000)}`)
                    .join('\n\n')}`
                : value || '请分析附加的图片。'
            ).slice(0, 7900),
            ...(modelId ? { modelId } : {}),
            ...(attachments.length > 0 ? { attachments } : {})
          })
        )
        activeThread.current = result.threadId
        setLive({ runId: result.runId, status: '正在理解任务', streaming: '', tools: [], error: null })
        setParams((previous) => {
          const next = new URLSearchParams(previous)
          next.set('tab', 'chat')
          next.set('thread', result.threadId)
          next.delete('prompt')
          return next
        })
        setInput('')
        setAttachments([])
        setFiles([])
        await queryClient.invalidateQueries({ queryKey: qk.chatThreads })
        await queryClient.invalidateQueries({ queryKey: qk.chatThread(result.threadId) })
      } catch (error) {
        toast({ title: '任务未开始', description: error instanceof Error ? error.message : String(error), tone: 'error' })
      } finally {
        setBusy(false)
      }
    },
    [attachments, busy, files, modelId, queryClient, setParams, threadId, toast]
  )

  React.useEffect(() => {
    const prompt = params.get('prompt')
    if (!prompt || sentPrompt.current === prompt || !loggedIn || models.length === 0) return
    sentPrompt.current = prompt
    void send(prompt)
  }, [loggedIn, models.length, params, send])

  React.useEffect(() => {
    return api.chat.onEvent((event: AgentEvent) => {
      if (event.threadId !== activeThread.current) {
        if (event.type === 'run_finished' || event.type === 'message') {
          void queryClient.invalidateQueries({ queryKey: qk.chatThreads })
        }
        return
      }
      setLive((previous) => {
        const base = previous ?? { runId: event.runId, status: '', streaming: '', tools: [], error: null }
        if (event.type === 'status') return { ...base, status: event.status ?? base.status }
        if (event.type === 'message_delta') return { ...base, streaming: base.streaming + (event.delta ?? '') }
        if (event.type === 'message' && event.message?.role === 'assistant') return { ...base, streaming: '' }
        if (event.type === 'tool_started' && event.toolCall) {
          return { ...base, tools: [...base.tools, { id: event.toolCall.id, name: event.toolCall.name, status: 'running' }] }
        }
        if (event.type === 'tool_finished' && event.toolCall) {
          return {
            ...base,
            tools: base.tools.map((tool) =>
              tool.id === event.toolCall?.id
                ? { ...tool, status: event.toolCall.status, summary: event.toolCall.summary }
                : tool
            )
          }
        }
        if (event.type === 'run_finished') return { ...base, status: '已完成', streaming: '' }
        if (event.type === 'run_error') return { ...base, status: '任务未完成', error: event.error ?? '执行失败' }
        return base
      })
      if (event.type === 'message') {
        void queryClient.invalidateQueries({ queryKey: qk.chatThread(event.threadId) })
        void queryClient.invalidateQueries({ queryKey: qk.chatThreads })
      }
      if (event.type === 'run_finished' || event.type === 'run_error') {
        void queryClient.invalidateQueries({ queryKey: qk.chatThread(event.threadId) })
        void queryClient.invalidateQueries({ queryKey: qk.chatThreads })
        void queryClient.invalidateQueries({ queryKey: ['content'] })
        void queryClient.invalidateQueries({ queryKey: qk.memories })
        window.setTimeout(() => setLive(null), 1600)
      }
    })
  }, [queryClient])

  const attach = async (): Promise<void> => {
    setAttaching(true)
    try {
      const media = await call(api.media.pick({ kind: 'image' }))
      if (media) {
        setAttachments((current) => [...current, { path: media.path, name: media.name, kind: 'image' as const }].slice(0, 4))
      }
    } catch (error) {
      toast({ title: '附加图片失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setAttaching(false)
    }
  }

  const attachFile = async (): Promise<void> => {
    setAttaching(true)
    try {
      const file = await call(api.app.pickText())
      if (file) setFiles((current) => [...current, file].slice(0, 3))
    } catch (error) {
      toast({ title: '附加文件失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    } finally {
      setAttaching(false)
    }
  }

  const stop = async (): Promise<void> => {
    if (!live) return
    try {
      await call(api.chat.cancel({ runId: live.runId }))
    } catch (error) {
      toast({ title: '无法停止', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  if (!loggedIn) {
    return (
      <div>
        <PageHeader title='Agent' description='用一句话完成账号分析、选题策划和内容创作。' />
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要先连接抖音账号'
            description='Agent 会读取真实账号和作品数据。'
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

  return (
    <div className='space-y-4'>
      <PageHeader
        title='Agent'
        description='账号分析、选题、脚本和运营任务，都在同一个对话里完成。'
        actions={
          <Tabs
            value={tab}
            onValueChange={(value) =>
              setParams((previous) => {
                const next = new URLSearchParams(previous)
                next.set('tab', value)
                return next
              })
            }
            items={[
              { value: 'chat', label: '对话' },
              { value: 'memory', label: '记忆' },
              { value: 'automation', label: '自动化' }
            ]}
          />
        }
      />

      {models.length === 0 ? (
        <Alert
          tone='warn'
          title='还没有配置 AI 模型'
          action={
            <Button size='sm' variant='primary' onClick={() => navigate('/settings?section=model')}>
              配置模型
            </Button>
          }
        >
          账号查询、作品同步和发布仍可使用；配置模型后 Agent 才能理解任务并调用工具。
        </Alert>
      ) : null}

      {tab === 'chat' ? (
        <div className='grid min-h-[560px] gap-4 lg:grid-cols-[250px_1fr]'>
          <Card className='flex max-h-[calc(100vh-220px)] flex-col overflow-hidden'>
            <CardHeader
              title='会话'
              action={
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => {
                    setLive(null)
                    setParams((previous) => {
                      const next = new URLSearchParams(previous)
                      next.delete('thread')
                      return next
                    })
                  }}
                >
                  <Icons.add className='size-3.5' /> 新建
                </Button>
              }
            />
            <div className='min-h-0 flex-1 overflow-y-auto'>
              {threads.isLoading ? (
                <div className='space-y-2 p-3'>
                  <Skeleton className='h-10' />
                  <Skeleton className='h-10' />
                </div>
              ) : threads.data && threads.data.threads.length > 0 ? (
                threads.data.threads.map((thread) => (
                  <button
                    key={thread.id}
                    type='button'
                    onClick={() =>
                      setParams((previous) => {
                        const next = new URLSearchParams(previous)
                        next.set('thread', thread.id)
                        next.set('tab', 'chat')
                        return next
                      })
                    }
                    className={cn(
                      'group flex w-full flex-col gap-0.5 border-b border-line px-3 py-2.5 text-left transition-colors hover:bg-surface-2',
                      thread.id === threadId && 'bg-accent-soft/60'
                    )}
                  >
                    <span className='truncate text-[12px] font-medium text-text'>{thread.title}</span>
                    <span className='truncate text-[10.5px] text-faint'>
                      {thread.messageCount} 条 · {formatDateTime(thread.updatedAt)}
                    </span>
                  </button>
                ))
              ) : (
                <EmptyState icon={Icons.agent} title='还没有会话' description='从右侧输入第一句话。' className='py-10' />
              )}
            </div>
          </Card>

          <Card className='flex min-h-[560px] flex-col overflow-hidden'>
            <div className='flex items-center gap-2 border-b border-line px-4 py-2.5'>
              <span className='flex size-6 items-center justify-center rounded-[7px] bg-text text-[10px] font-semibold text-surface'>
                A
              </span>
              <div className='min-w-0 flex-1'>
                <p className='truncate text-[12px] font-medium'>{detail.data?.thread.title ?? '新任务'}</p>
                <p className='text-[10px] text-faint'>
                  {live?.status || (live ? '执行中' : '随时待命')}
                  {detail.data?.runs[0]?.totalTokens
                    ? ` · 上次 ${detail.data.runs[0].totalTokens.toLocaleString()} tokens`
                    : ''}
                </p>
              </div>
              <Select
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
                className='h-7 w-36 text-[11px]'
                aria-label='选择模型'
              >
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label} · {model.model}
                  </option>
                ))}
              </Select>
            </div>

            <div className='min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4'>
              {!threadId && !live ? (
                <div className='flex h-full flex-col items-center justify-center gap-4 py-10 text-center'>
                  <div className='flex size-10 items-center justify-center rounded-[12px] bg-surface-2 text-faint'>
                    <Icons.agent className='size-5' />
                  </div>
                  <div>
                    <p className='text-[14px] font-medium'>今天想让 Agent 帮你做什么？</p>
                    <p className='mt-1 text-[11.5px] text-faint'>它会读取真实账号数据，并调用工具完成任务。</p>
                  </div>
                  <div className='flex max-w-md flex-wrap justify-center gap-1.5'>
                    {QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type='button'
                        onClick={() => void send(prompt)}
                        className='rounded-full border border-line px-2.5 py-1 text-[11px] text-muted hover:border-line-strong hover:text-text'
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                  {skills.data && skills.data.length > 0 ? (
                    <div className='flex max-w-lg flex-wrap justify-center gap-1.5 pt-1'>
                      {skills.data.slice(0, 5).map((skill) => (
                        <button
                          key={skill.id}
                          type='button'
                          title={skill.description}
                          onClick={() => void send(`使用「${skill.name}」技能帮我完成一次分析`)}
                          className='rounded-[6px] border border-line bg-surface-2/60 px-2 py-1 text-[10.5px] text-muted hover:text-text'
                        >
                          {skill.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : detail.isLoading && !live ? (
                <div className='space-y-3'>
                  <Skeleton className='h-16' />
                  <Skeleton className='h-24' />
                </div>
              ) : (
                <>
                  {detail.data?.messages.filter((message) => message.role !== 'tool').map((message) => (
                    <MessageBubble key={message.id} message={message} />
                  ))}
                  {live ? (
                    <div className='space-y-2'>
                      {live.tools.length > 0 ? (
                        <div className='flex flex-wrap gap-1.5'>
                          {live.tools.map((tool) => (
                            <ToolChip key={tool.id} name={tool.name} status={tool.status} summary={tool.summary} />
                          ))}
                        </div>
                      ) : null}
                      {live.streaming ? (
                        <div className='max-w-[92%] whitespace-pre-wrap rounded-[12px] border border-line bg-surface-2/70 px-3.5 py-2.5 text-[12.5px] leading-6 text-text'>
                          {live.streaming}
                        </div>
                      ) : (
                        <div className='flex items-center gap-2 px-1 text-[11px] text-faint'>
                          <Icons.spinner className='size-3.5 wb-spin' />
                          {live.status}
                        </div>
                      )}
                      {live.error ? <Alert tone='danger'>{live.error}</Alert> : null}
                      <Button size='sm' variant='ghost' onClick={() => void stop()}>
                        <Icons.stop className='size-3.5' /> 停止
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            <div className='border-t border-line p-3'>
              <div className='rounded-[10px] border border-line bg-surface-2/40 p-2'>
                {attachments.length > 0 || files.length > 0 ? (
                  <div className='mb-1.5 flex flex-wrap gap-1.5 px-1'>
                    {files.map((file) => (
                      <span
                        key={file.name}
                        className='inline-flex items-center gap-1 rounded-[6px] border border-line bg-surface px-2 py-0.5 text-[10.5px] text-muted'
                      >
                        <Icons.file className='size-3' />
                        <span className='max-w-[140px] truncate'>{file.name}</span>
                        <button
                          type='button'
                          aria-label='移除附件'
                          onClick={() => setFiles((current) => current.filter((item) => item.name !== file.name))}
                          className='text-faint hover:text-danger'
                        >
                          <Icons.close className='size-3' />
                        </button>
                      </span>
                    ))}
                    {attachments.map((attachment) => (
                      <span
                        key={attachment.path}
                        className='inline-flex items-center gap-1 rounded-[6px] border border-line bg-surface px-2 py-0.5 text-[10.5px] text-muted'
                      >
                        <Icons.photo className='size-3' />
                        <span className='max-w-[140px] truncate'>{attachment.name}</span>
                        <button
                          type='button'
                          aria-label='移除附件'
                          onClick={() => setAttachments((current) => current.filter((item) => item.path !== attachment.path))}
                          className='text-faint hover:text-danger'
                        >
                          <Icons.close className='size-3' />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
                <Textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void send(input)
                    }
                  }}
                  rows={2}
                  placeholder='描述你的目标，Agent 会自己判断需要调用哪些工具…'
                  className='min-h-[52px] resize-none border-0 bg-transparent px-2 py-1 text-[12.5px] focus-visible:ring-0'
                  disabled={busy || Boolean(live && !live.error)}
                />
                <div className='flex items-center justify-between gap-2 px-1'>
                  <div className='flex items-center gap-2'>
                    <Button size='sm' variant='ghost' onClick={() => void attach()} isLoading={attaching} disabled={attachments.length >= 4}>
                      <Icons.photo className='size-3.5' /> 图片
                    </Button>
                    <Button size='sm' variant='ghost' onClick={() => void attachFile()} isLoading={attaching} disabled={files.length >= 3}>
                      <Icons.file className='size-3.5' /> 文件
                    </Button>
                    <span className='text-[10.5px] text-faint'>Enter 发送 · Shift+Enter 换行</span>
                  </div>
                  <Button
                    size='sm'
                    variant='primary'
                    onClick={() => void send(input)}
                    disabled={(!input.trim() && files.length === 0 && attachments.length === 0) || busy || Boolean(live && !live.error)}
                    isLoading={busy}
                  >
                    <Icons.publish className='size-3.5' /> 发送
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'memory' ? <MemoryPanel /> : null}
      {tab === 'automation' ? <AutomationPanel /> : null}

      <div className='flex items-center justify-between px-1 text-[10.5px] text-faint'>
        <span>Agent 使用真实 CLI 工具；发布、删除和公开回复仍需你在确认单中批准。</span>
        <div className='flex items-center gap-3'>
          <Button size='sm' variant='link' onClick={() => navigate('/avatar')}>
            抖音分身
          </Button>
          <Button size='sm' variant='link' onClick={() => navigate('/jobs')}>
            任务与审计 <Icons.chevronRight className='size-3' />
          </Button>
        </div>
      </div>
    </div>
  )
}

function MessageBubble({ message }: { message: AgentMessage }) {
  const assistant = message.role === 'assistant'
  return (
    <div className={cn('flex', assistant ? 'justify-start' : 'justify-end')}>
      <div className={cn('max-w-[88%] space-y-1.5', !assistant && 'items-end')}>
        {message.content ? (
          <div
            className={cn(
              'whitespace-pre-wrap rounded-[12px] px-3.5 py-2.5 text-[12.5px] leading-6',
              assistant
                ? message.status === 'error' || message.status === 'canceled'
                  ? 'border border-danger/25 bg-danger-soft/40 text-danger'
                  : 'border border-line bg-surface text-text'
                : 'bg-accent text-white dark:bg-accent dark:text-[#08121f]'
            )}
          >
            {message.content}
          </div>
        ) : null}
        {message.attachments && message.attachments.length > 0 ? (
          <div className='flex flex-wrap gap-1.5'>
            {message.attachments.map((attachment) => (
              <span key={attachment.path} className='inline-flex items-center gap-1 rounded-[6px] border border-line bg-surface px-2 py-0.5 text-[10.5px] text-muted'>
                <Icons.photo className='size-3' /> {attachment.name}
              </span>
            ))}
          </div>
        ) : null}
        {message.toolCalls && message.toolCalls.length > 0 ? (
          <div className='flex flex-wrap gap-1.5'>
            {message.toolCalls.map((tool) => (
              <ToolChip key={tool.id} name={tool.name} status={tool.status} summary={tool.summary} />
            ))}
          </div>
        ) : null}
        <p className='text-[10px] text-faint'>{formatDateTime(message.createdAt)}</p>
      </div>
    </div>
  )
}

function ToolChip({ name, status, summary }: { name: string; status: string; summary?: string | null }) {
  const label =
    name === 'list_videos'
      ? '读取作品'
      : name === 'analyze_performance'
        ? '分析表现'
        : name === 'list_comments'
          ? '读取评论'
          : name === 'save_content_item'
            ? '保存创作'
            : name === 'refresh_account_data'
              ? '刷新数据'
              : name === 'prepare_comment_reply'
                ? '准备回复'
                : name
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px]',
        status === 'failed'
          ? 'border-danger/30 bg-danger-soft text-danger'
          : status === 'succeeded'
            ? 'border-line bg-surface-2 text-muted'
            : 'border-accent/25 bg-accent-soft text-accent-text'
      )}
      title={summary ?? name}
    >
      {status === 'running' ? <Icons.spinner className='size-3 wb-spin' /> : <Icons.check className='size-3' />}
      {label}
      {summary ? <span className='max-w-[180px] truncate opacity-70'>· {summary}</span> : null}
    </span>
  )
}

function MemoryPanel() {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [content, setContent] = React.useState('')
  const [kind, setKind] = React.useState<MemoryKind>('user')
  const [category, setCategory] = React.useState('style')
  const memories = useQuery({ queryKey: qk.memories, queryFn: () => call(api.memory.list()) })

  const save = async (): Promise<void> => {
    if (!content.trim()) return
    try {
      await call(api.memory.save({ kind, category: category.trim() || 'general', content: content.trim() }))
      setContent('')
      await queryClient.invalidateQueries({ queryKey: qk.memories })
      toast({ title: '已记录到账号记忆', tone: 'success' })
    } catch (error) {
      toast({ title: '保存失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  const remove = async (id: string): Promise<void> => {
    await call(api.memory.remove({ id }))
    await queryClient.invalidateQueries({ queryKey: qk.memories })
  }

  const clear = async (): Promise<void> => {
    const result = await call(api.memory.clear())
    await queryClient.invalidateQueries({ queryKey: qk.memories })
    toast({ title: `已清除 ${result.cleared} 条记忆`, tone: 'success' })
  }

  return (
    <div className='grid gap-4 lg:grid-cols-[1fr_320px]'>
      <Card>
        <CardHeader
          title='账号记忆'
          description='真实数据、用户设定和 AI 推断分开记录，仅当前账号可见。'
          action={
            memories.data && memories.data.length > 0 ? (
              <Button size='sm' variant='ghost' onClick={() => void clear()}>
                清除全部
              </Button>
            ) : null
          }
        />
        {memories.isLoading ? (
          <div className='space-y-2 p-4'>
            <Skeleton className='h-10' />
            <Skeleton className='h-10' />
          </div>
        ) : memories.data && memories.data.length > 0 ? (
          <div className='divide-y divide-line'>
            {memories.data.map((memory) => (
              <div key={memory.id} className='flex items-start gap-3 px-4 py-3'>
                <span
                  className={cn(
                    'mt-0.5 rounded-[5px] px-1.5 py-0.5 text-[10px]',
                    memory.kind === 'fact'
                      ? 'bg-success-soft text-success'
                      : memory.kind === 'user'
                        ? 'bg-accent-soft text-accent-text'
                        : 'bg-surface-3 text-muted'
                  )}
                >
                  {MEMORY_LABELS[memory.kind]}
                </span>
                <div className='min-w-0 flex-1'>
                  <p className='text-[12.5px] leading-5 text-text'>{memory.content}</p>
                  <p className='mt-1 text-[10.5px] text-faint'>
                    {memory.category} · 置信度 {Math.round(memory.confidence * 100)}%
                  </p>
                </div>
                <IconButton label='删除' onClick={() => void remove(memory.id)}>
                  <Icons.trash className='size-3.5' />
                </IconButton>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Icons.memory} title='还没有记忆' description='Agent 会随着协作逐步了解你的账号。' className='py-10' />
        )}
      </Card>

      <Card>
        <CardHeader title='添加记忆' description='你提供的定位和规则优先级最高。' />
        <div className='space-y-3 p-4'>
          <Field label='类型'>
            <Segmented
              value={kind}
              onChange={(value) => setKind(value as MemoryKind)}
              items={[
                { value: 'user', label: '设定' },
                { value: 'fact', label: '事实' },
                { value: 'inference', label: '推断' }
              ]}
            />
          </Field>
          <Field label='分类'>
            <Input value={category} onChange={(event) => setCategory(event.target.value)} placeholder='positioning / audience / style' />
          </Field>
          <Field label='内容'>
            <Textarea value={content} onChange={(event) => setContent(event.target.value)} rows={4} placeholder='例如：账号面向独立开发者，语气克制具体，不用夸张标题。' />
          </Field>
          <Button variant='primary' size='sm' onClick={() => void save()} disabled={!content.trim()}>
            保存记忆
          </Button>
        </div>
      </Card>
    </div>
  )
}

function AutomationPanel() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const tasks = useQuery({ queryKey: qk.automation, queryFn: () => call(api.automation.list()) })
  const jobs = useQuery({
    queryKey: qk.jobs({ automation: true }),
    queryFn: () => call(api.jobs.list({ limit: 12 })),
    refetchInterval: 5000
  })
  const [name, setName] = React.useState('每日账号同步')
  const [kind, setKind] = React.useState<'sync' | 'agent'>('sync')
  const [minutes, setMinutes] = React.useState(360)
  const [prompt, setPrompt] = React.useState('总结最近作品表现，并生成三条选题建议。')

  const save = async (): Promise<void> => {
    try {
      await call(
        api.automation.save({
          name: name.trim(),
          kind,
          intervalMinutes: minutes,
          prompt: kind === 'agent' ? prompt : null
        })
      )
      await queryClient.invalidateQueries({ queryKey: qk.automation })
      toast({ title: '自动化任务已创建', tone: 'success' })
    } catch (error) {
      toast({ title: '创建失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  const run = async (task: AutomationTask): Promise<void> => {
    try {
      await call(api.automation.run({ id: task.id }))
      await queryClient.invalidateQueries({ queryKey: qk.automation })
      await queryClient.invalidateQueries({ queryKey: qk.jobs({ automation: true }) })
      toast({ title: '已立即执行', tone: 'success' })
    } catch (error) {
      toast({ title: '执行失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  const remove = async (id: string): Promise<void> => {
    await call(api.automation.remove({ id }))
    await queryClient.invalidateQueries({ queryKey: qk.automation })
  }

  return (
    <div className='grid gap-4 lg:grid-cols-[1fr_320px]'>
      <div className='space-y-4'>
        <Card>
          <CardHeader title='自动化任务' description='应用运行期间按间隔后台执行。账号同步不需要模型。' />
          {tasks.isLoading ? (
            <div className='space-y-2 p-4'>
              <Skeleton className='h-12' />
            </div>
          ) : tasks.data && tasks.data.length > 0 ? (
            <div className='divide-y divide-line'>
              {tasks.data.map((task) => (
                <div key={task.id} className='flex items-start gap-3 px-4 py-3'>
                  <div className='min-w-0 flex-1'>
                    <p className='text-[12.5px] font-medium text-text'>{task.name}</p>
                    <p className='mt-0.5 text-[10.5px] text-faint'>
                      每 {task.intervalMinutes < 60 ? `${task.intervalMinutes} 分钟` : `${Math.round(task.intervalMinutes / 60)} 小时`} · {task.kind === 'sync' ? '同步账号' : 'Agent 任务'} ·
                      {task.nextRunAt ? ` 下次 ${formatDateTime(task.nextRunAt)}` : ' 未启用'}
                    </p>
                    {task.prompt ? <p className='mt-1 line-clamp-2 text-[11px] text-muted'>{task.prompt}</p> : null}
                    {task.lastError ? <p className='mt-1 text-[10.5px] text-danger'>{task.lastError}</p> : null}
                  </div>
                  <div className='flex items-center gap-1.5'>
                    <Button size='sm' variant='ghost' onClick={() => void run(task)}>
                      立即执行
                    </Button>
                    <Switch
                      checked={task.enabled}
                      onChange={(checked) =>
                        void call(
                          api.automation.save({
                            id: task.id,
                            name: task.name,
                            kind: task.kind,
                            intervalMinutes: task.intervalMinutes,
                            prompt: task.prompt,
                            enabled: checked
                          })
                        ).then(() => queryClient.invalidateQueries({ queryKey: qk.automation }))
                      }
                    />
                    <IconButton label='删除' onClick={() => void remove(task.id)}>
                      <Icons.trash className='size-3.5' />
                    </IconButton>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={Icons.automation} title='还没有自动化任务' description='建议先创建每日账号同步。' className='py-10' />
          )}
        </Card>

        <Card>
          <CardHeader title='最近任务' action={<Button size='sm' variant='ghost' onClick={() => navigate('/jobs')}>全部</Button>} />
          {jobs.data && jobs.data.length > 0 ? (
            <div className='divide-y divide-line'>
              {jobs.data.map((job) => (
                <div key={job.id} className='flex items-center gap-3 px-4 py-2.5'>
                  <span className='min-w-0 flex-1 truncate text-[12px] text-text'>{job.title}</span>
                  <span className='text-[10.5px] text-faint'>{formatDateTime(job.updatedAt)}</span>
                  <span className='rounded-[5px] bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted'>{job.status}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={Icons.jobs} title='没有任务记录' className='py-8' />
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title='新建任务' />
        <div className='space-y-3 p-4'>
          <Field label='名称'>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label='类型'>
            <Segmented
              value={kind}
              onChange={(value) => setKind(value as 'sync' | 'agent')}
              items={[
                { value: 'sync', label: '同步' },
                { value: 'agent', label: 'Agent' }
              ]}
            />
          </Field>
          <Field label='间隔（分钟）'>
            <Input
              type='number'
              min={5}
              value={minutes}
              onChange={(event) => setMinutes(Math.max(5, Number(event.target.value) || 60))}
            />
          </Field>
          {kind === 'agent' ? (
            <Field label='任务指令'>
              <Textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={4} />
            </Field>
          ) : null}
          <Button variant='primary' size='sm' onClick={() => void save()} disabled={!name.trim()}>
            创建
          </Button>
        </div>
      </Card>
    </div>
  )
}
