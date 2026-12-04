import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'

import { AppError } from '../../shared/errors'
import type {
  AgentAttachment,
  AgentEvent,
  AgentMessage,
  AgentSendInput,
  AgentSendResult,
  AgentThread,
  AgentToolCall
} from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { Logger } from '../logging/logger'
import type { AppPaths } from '../paths'
import { isInside, workspaceMediaDir } from '../paths'
import type { ModelService } from '../services/models'
import { chat, type ProviderContentPart, type ProviderMessage } from './providers'
import type { ToolRegistry } from './tools'

const MAX_STEPS = 8
const MAX_HISTORY = 32
const MAX_TOOL_RESULT = 12_000

export class AgentRuntime {
  private readonly controllers = new Map<string, AbortController>()

  constructor(
    private readonly deps: {
      repos: Repos
      models: ModelService
      tools: ToolRegistry
      logger: Logger
      paths: AppPaths
      workspaceId: () => string
      activeAccountId: () => string | null
      onEvent: (event: AgentEvent) => void
    }
  ) {}

  async send(input: AgentSendInput): Promise<AgentSendResult> {
    const model = this.deps.models.resolve(input.modelId)
    const accountId = input.accountId ?? this.deps.activeAccountId()
    if (!accountId) throw new AppError('AUTH_REQUIRED', '请先连接抖音账号')
    const account = this.deps.repos.accounts.get(accountId)
    if (!account) throw new AppError('NOT_FOUND', '账号不存在')

    let thread: AgentThread | null = input.threadId ? this.deps.repos.agent.getThread(input.threadId) : null
    if (input.threadId && !thread) throw new AppError('NOT_FOUND', '会话不存在')
    if (!thread) {
      thread = this.deps.repos.agent.createThread({
        workspaceId: this.deps.workspaceId(),
        accountId,
        title: input.text.trim().slice(0, 40) || '新任务'
      })
    }
    const attachments = this.prepareAttachments(input.attachments ?? [])
    const userMessage = this.deps.repos.agent.appendMessage({
      threadId: thread.id,
      role: 'user',
      content: input.text.trim(),
      attachments
    })
    const run = this.deps.repos.agent.createRun({
      threadId: thread.id,
      provider: model.provider,
      model: model.model
    })
    const controller = new AbortController()
    this.controllers.set(run.id, controller)
    this.emit({ type: 'run_started', threadId: thread.id, runId: run.id, status: 'running' })
    this.emit({ type: 'message', threadId: thread.id, runId: run.id, message: userMessage })
    void this.execute({
      thread,
      runId: run.id,
      accountId,
      model,
      controller,
      attachments,
      history: this.deps.repos.agent.detail(thread.id)?.messages ?? []
    })
    return { threadId: thread.id, runId: run.id }
  }

  cancel(runId: string): boolean {
    const controller = this.controllers.get(runId)
    if (!controller) return false
    controller.abort()
    return true
  }

  private emit(event: AgentEvent): void {
    this.deps.onEvent(event)
  }

  private async execute(input: {
    thread: AgentThread
    runId: string
    accountId: string
    model: ReturnType<ModelService['resolve']>
    controller: AbortController
    attachments: AgentAttachment[]
    history: AgentMessage[]
  }): Promise<void> {
    const { thread, runId, accountId, model, controller, attachments } = input
    const conversation = this.toProviderMessages(input.history)
    conversation.unshift({
      role: 'system',
      content: this.systemPrompt(accountId)
    })
    if (attachments.length > 0) {
      const last = conversation[conversation.length - 1]
      if (last && last.role === 'user') {
        const parts: ProviderContentPart[] = [
          { type: 'text', text: typeof last.content === 'string' ? last.content : input.history.at(-1)?.content ?? '' }
        ]
        for (const attachment of attachments) {
          parts.push({
            type: 'image',
            mimeType: mimeFor(attachment.path),
            data: readFileSync(attachment.path).toString('base64')
          })
        }
        conversation[conversation.length - 1] = { role: 'user', content: parts }
      }
    }

    let steps = 0
    const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
    try {
      for (; steps < MAX_STEPS; steps += 1) {
        if (controller.signal.aborted) throw new AppError('CLI_CANCELED', '任务已取消')
        this.emit({
          type: 'status',
          threadId: thread.id,
          runId,
          status: steps === 0 ? '正在理解任务' : `正在执行第 ${steps + 1} 步`
        })
        let streamed = ''
        const response = await chat({
          provider: model.provider,
          baseUrl: model.baseUrl,
          model: model.model,
          apiKey: model.apiKey,
          messages: conversation,
          tools: model.tools ? this.deps.tools.schemas() : [],
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]),
          onDelta: (delta) => {
            streamed += delta
            this.emit({ type: 'message_delta', threadId: thread.id, runId, delta })
          }
        })
        usage.promptTokens += response.usage.promptTokens
        usage.completionTokens += response.usage.completionTokens
        usage.totalTokens += response.usage.totalTokens
        if (!response.content.trim() && response.toolCalls.length === 0) {
          throw new AppError('MODEL_HTTP', '模型没有返回内容')
        }
        const calls: AgentToolCall[] = response.toolCalls.map((call) => ({
          id: call.id || `call_${randomUUID()}`,
          name: call.name,
          arguments: call.arguments || '{}',
          status: 'running'
        }))
        const assistant = this.deps.repos.agent.appendMessage({
          threadId: thread.id,
          role: 'assistant',
          content: response.content || streamed,
          toolCalls: calls.length > 0 ? calls : null,
          status: calls.length > 0 ? 'tool_calls' : 'succeeded'
        })
        this.emit({ type: 'message', threadId: thread.id, runId, message: assistant })
        conversation.push({
          role: 'assistant',
          content: assistant.content,
          ...(calls.length > 0
            ? { toolCalls: calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments })) }
            : {})
        })

        if (calls.length === 0) {
          this.deps.repos.agent.finishRun(runId, 'succeeded', null, steps + 1, usage)
          this.emit({ type: 'run_finished', threadId: thread.id, runId, status: 'succeeded' })
          return
        }

        for (const call of calls) {
          if (controller.signal.aborted) throw new AppError('CLI_CANCELED', '任务已取消')
          this.emit({ type: 'tool_started', threadId: thread.id, runId, toolCall: call })
          const result = await this.deps.tools.execute(call.name, call.arguments, { accountId })
          const finished: AgentToolCall = {
            ...call,
            status: result.isError ? 'failed' : 'succeeded',
            summary: result.summary,
            error: result.isError ? result.summary : null
          }
          const nextCalls = calls.map((item) => (item.id === call.id ? finished : item))
          this.deps.repos.agent.updateToolCalls(assistant.id, nextCalls)
          const content = JSON.stringify(result.content).slice(0, MAX_TOOL_RESULT)
          const toolMessage = this.deps.repos.agent.appendMessage({
            threadId: thread.id,
            role: 'tool',
            content,
            toolCallId: call.id,
            toolName: call.name,
            status: result.isError ? 'failed' : 'succeeded'
          })
          conversation.push({
            role: 'tool',
            content,
            toolCallId: call.id,
            toolName: call.name
          })
          this.emit({ type: 'tool_finished', threadId: thread.id, runId, toolCall: finished })
          this.emit({ type: 'message', threadId: thread.id, runId, message: toolMessage })
        }
      }
      const message = this.deps.repos.agent.appendMessage({
        threadId: thread.id,
        role: 'assistant',
        content: `任务已达到 ${MAX_STEPS} 步上限。已执行的操作保留在会话中，可以继续追问或调整要求。`,
        status: 'error'
      })
      this.emit({ type: 'message', threadId: thread.id, runId, message })
      this.deps.repos.agent.finishRun(runId, 'failed', '达到步骤上限', steps, usage)
      this.emit({ type: 'run_error', threadId: thread.id, runId, error: '达到步骤上限' })
    } catch (error) {
      const canceled = controller.signal.aborted || (error instanceof AppError && error.code === 'CLI_CANCELED')
      const message = canceled
        ? '任务已取消。'
        : `任务未完成：${error instanceof Error ? error.message : String(error)}`
      try {
        const saved = this.deps.repos.agent.appendMessage({
          threadId: thread.id,
          role: 'assistant',
          content: message,
          status: canceled ? 'canceled' : 'error'
        })
        this.emit({ type: 'message', threadId: thread.id, runId, message: saved })
      } catch {
        // 会话可能已被删除
      }
      this.deps.repos.agent.finishRun(runId, canceled ? 'canceled' : 'failed', message, steps, usage)
      if (!canceled) {
        this.deps.logger.warn({ module: 'agent', action: 'run', run_id: runId }, message)
        this.emit({ type: 'run_error', threadId: thread.id, runId, error: message })
      } else {
        this.emit({ type: 'run_finished', threadId: thread.id, runId, status: 'canceled' })
      }
    } finally {
      this.controllers.delete(runId)
    }
  }

  private prepareAttachments(inputs: AgentAttachment[]): AgentAttachment[] {
    const mediaRoot = workspaceMediaDir(this.deps.paths, this.deps.workspaceId())
    const result: AgentAttachment[] = []
    for (const attachment of inputs.slice(0, 4)) {
      if (!attachment.path || !existsSync(attachment.path)) continue
      if (!isInside(mediaRoot, attachment.path)) {
        throw new AppError('FILE_INVALID', '只能附加通过工作台导入的图片')
      }
      if (statSync(attachment.path).size > 8 * 1024 * 1024) {
        throw new AppError('FILE_INVALID', '图片不能超过 8 MiB')
      }
      result.push({ path: attachment.path, name: attachment.name, kind: 'image' })
    }
    return result
  }

  private toProviderMessages(messages: AgentMessage[]): ProviderMessage[] {
    return messages
      .filter((message) => message.role !== 'tool' || message.toolCallId)
      .slice(-MAX_HISTORY)
      .map((message) => ({
        role: message.role,
        content: message.content,
        ...(message.toolCalls?.length
          ? {
              toolCalls: message.toolCalls.map((call) => ({
                id: call.id,
                name: call.name,
                arguments: call.arguments
              }))
            }
          : {}),
        ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
        ...(message.toolName ? { toolName: message.toolName } : {})
      }))
  }

  private systemPrompt(accountId: string): string {
    const account = this.deps.repos.accounts.get(accountId)
    const sync = this.deps.repos.videos.syncState(accountId)
    const videos = this.deps.repos.videos.list(accountId, { limit: 8 })
    const memories = this.deps.repos.memory.list(this.deps.workspaceId(), accountId).slice(0, 20)
    const lines = [
      '你是抖音工作台里的自媒体 Agent。你能直接调用工具查询真实抖音数据，并把创作结果保存到本地创作中心。',
      '',
      `当前账号：${account?.nickname ?? account?.label ?? '未知'}${account?.uniqueId ? `（抖音号 ${account.uniqueId}）` : ''}`,
      `粉丝 ${account?.followerCount ?? '未知'} · 关注 ${account?.followingCount ?? '未知'} · 获赞 ${account?.totalFavorited ?? '未知'} · 作品 ${account?.awemeCount ?? '未知'}`,
      `本地已同步作品 ${videos.length} 条；最近同步 ${sync.lastSyncedAt ? new Date(sync.lastSyncedAt).toLocaleString('zh-CN') : '从未'}`,
      '',
      '最近作品（真实数据）：',
      ...videos.map(
        (video) =>
          `- ${video.title.slice(0, 40)} | 赞 ${video.stats.digg} 评 ${video.stats.comment} 藏 ${video.stats.collect ?? 0} | ${video.createTime ? new Date(video.createTime).toLocaleDateString('zh-CN') : '时间未知'}`
      ),
      '',
      '账号记忆：',
      ...(memories.length > 0
        ? memories.map((memory) => `- [${memory.kind}/${memory.category}] ${memory.content}`)
        : ['- 暂无，遇到用户明确偏好时可调用 save_memory']),
      '',
      '工作规则：',
      '1. 只读查询、分析、创作、保存本地草稿可以直接执行。',
      '2. 发布作品、删除内容、公开回复评论等外部写入必须先调用 prepare_video_publish / prepare_comment_reply 创建确认单，并明确告知用户去界面确认；绝不能声称已经发布。',
      '3. 不得编造账号数据、作品数据或执行结果。没有数据时调用工具；工具失败时如实说明。',
      '3.1 结论分层：真实数据、合理推断、运营建议、账号结论要区分开；没有样本和时间窗口时不要下账号结论。',
      '4. 需要专业方法时先调用 list_skills / get_skill，再按技能步骤执行。',
      '5. 回复使用中文，简洁具体；不要展示命令、JSON 或内部推理过程。',
      '6. 如果用户要求保存选题、脚本或计划，调用 save_content_item；如果用户想发布，引导到创作中心或发布页。',
      `今天是 ${new Date().toLocaleDateString('zh-CN')}。`
    ]
    return lines.join('\n')
  }
}


function mimeFor(path: string): string {
  const ext = extname(path).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  return 'image/jpeg'
}
