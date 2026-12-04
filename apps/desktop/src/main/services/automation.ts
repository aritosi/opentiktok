import type { AutomationInput, AutomationTask } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { Logger } from '../logging/logger'
import type { AgentRuntime } from '../agent/runtime'
import type { SyncService } from './sync'

export class AutomationService {
  private timer: NodeJS.Timeout | null = null
  private running = false

  constructor(
    private readonly deps: {
      repos: Repos
      sync: SyncService
      runtime: AgentRuntime
      logger: Logger
      workspaceId: () => string
      activeAccountId: () => string | null
    }
  ) {}

  list(): AutomationTask[] {
    return this.deps.repos.automation.list(this.deps.workspaceId(), this.deps.activeAccountId())
  }

  save(input: AutomationInput): AutomationTask {
    const created = this.deps.repos.automation.save({
      workspaceId: this.deps.workspaceId(),
      accountId: this.deps.activeAccountId(),
      name: input.name,
      kind: input.kind,
      intervalMinutes: input.intervalMinutes,
      prompt: input.prompt?.trim() || null,
      enabled: input.enabled ?? true,
      ...(input.id ? { id: input.id } : {})
    })
    return created
  }

  remove(id: string): void {
    this.deps.repos.automation.remove(id)
  }

  async runNow(id: string): Promise<{ started: boolean }> {
    const task = this.deps.repos.automation.get(id)
    if (!task) throw new Error('自动化任务不存在')
    await this.runTask(task)
    return { started: true }
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick()
    }, 60_000)
    this.timer.unref()
    void this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async tick(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const due = this.deps.repos.automation.due(Date.now(), this.deps.activeAccountId())
      for (const task of due) await this.runTask(task)
    } catch (error) {
      this.deps.logger.warn({ module: 'automation', action: 'tick' }, String(error))
    } finally {
      this.running = false
    }
  }

  private async runTask(task: AutomationTask): Promise<void> {
    try {
      if (task.kind === 'sync') {
        const status = await this.deps.sync.refresh()
        this.deps.repos.automation.markRun(
          task.id,
          status.state,
          status.state === 'error' ? status.lastError : null,
          task.intervalMinutes
        )
        return
      }
      const prompt = task.prompt?.trim()
      if (!prompt) {
        this.deps.repos.automation.markRun(task.id, 'failed', '自动化任务缺少指令', task.intervalMinutes)
        return
      }
      await this.deps.runtime.send({
        text: prompt,
        ...(task.accountId ? { accountId: task.accountId } : {})
      })
      this.deps.repos.automation.markRun(task.id, 'started', null, task.intervalMinutes)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.deps.repos.automation.markRun(task.id, 'failed', message, task.intervalMinutes)
      this.deps.logger.warn({ module: 'automation', action: 'run', task_id: task.id }, message)
    }
  }
}
