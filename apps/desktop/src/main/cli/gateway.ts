import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import { AppError, isUnknownWriteOutcome } from '../../shared/errors'
import type { CommandCategory, CommandSpec } from '../../shared/commands'
import type { Logger } from '../logging/logger'
import { envelopeError, parseEnvelope, type CliEnvelope } from './parse'
import { redactText, truncateBytes } from './redact'

export interface CliRun {
  envelope: CliEnvelope
  stdout: string
  stderr: string
  durationMs: number
  logId: string
  exitCode: number | null
}

export interface InvocationRecord {
  logId: string
  command: string
  argsRedacted: string[]
  jobId: string | null
  accountId: string | null
  exitCode: number | null
  durationMs: number
  stdoutBytes: number
  stderrBytes: number
  errorCode: string | null
  timedOut: boolean
}

export interface RunOptions {
  bin: string
  accountId?: string | undefined
  authDir?: string | null | undefined
  jobId?: string | undefined
  timeoutMs?: number | undefined
  signal?: AbortSignal | undefined
  /** 探测类调用不计入账号节流。 */
  bypassRateLimit?: boolean | undefined
}

const TIMEOUTS: Record<CommandCategory, number> = {
  probe: 10_000,
  read: 30_000,
  upload: 600_000,
  publish: 60_000,
  write: 120_000
}

const MAX_STDOUT = 4 * 1024 * 1024
const MAX_STDERR = 1024 * 1024

class Semaphore {
  private available: number
  private waiters: (() => void)[] = []

  constructor(size: number) {
    this.available = size
  }

  async acquire(): Promise<() => void> {
    if (this.available > 0) {
      this.available -= 1
      return () => this.release()
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
    return () => this.release()
  }

  private release(): void {
    const next = this.waiters.shift()
    if (next) {
      next()
    } else {
      this.available += 1
    }
  }
}

export class CliGateway {
  private readonly global = new Semaphore(4)
  private readonly accountReads = new Map<string, Semaphore>()
  private readonly writeChains = new Map<string, Promise<unknown>>()
  private readonly rateLog = new Map<string, number[]>()
  private readonly controllers = new Map<string, AbortController>()
  private readonly logger: Logger
  private readonly getRate: () => number
  private readonly configDir: (() => string | null) | undefined
  private readonly onInvocation: ((record: InvocationRecord) => void) | undefined

  constructor(deps: {
    logger: Logger
    getRate: () => number
    onInvocation?: (record: InvocationRecord) => void
    configDir?: () => string | null
  }) {
    this.logger = deps.logger
    this.getRate = deps.getRate
    this.onInvocation = deps.onInvocation
    this.configDir = deps.configDir
  }

  async run(spec: CommandSpec, options: RunOptions): Promise<CliRun> {
    const accountKey = options.accountId ?? 'default'
    const releaseGlobal = await this.global.acquire()
    let releaseAccount: (() => void) | null = null
    try {
      if (spec.category === 'read' && !options.bypassRateLimit) {
        const sem = this.accountReads.get(accountKey) ?? new Semaphore(2)
        this.accountReads.set(accountKey, sem)
        releaseAccount = await sem.acquire()
      }
      if (!options.bypassRateLimit && spec.category !== 'probe') {
        await this.throttle(accountKey)
      }
      if (spec.category === 'write' || spec.category === 'upload' || spec.category === 'publish') {
        return await this.withWriteLock(accountKey, () => this.spawnOnce(spec, options))
      }
      return await this.spawnOnce(spec, options)
    } finally {
      releaseAccount?.()
      releaseGlobal()
    }
  }

  shutdown(): void {
    for (const controller of this.controllers.values()) controller.abort()
    this.controllers.clear()
  }

  cancel(jobId: string): boolean {
    const controller = this.controllers.get(jobId)
    if (!controller) return false
    controller.abort()
    return true
  }

  isRunning(jobId: string): boolean {
    return this.controllers.has(jobId)
  }

  private async withWriteLock<T>(accountKey: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.writeChains.get(accountKey) ?? Promise.resolve()
    let release: () => void = () => {}
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    const chain = previous.then(() => current)
    this.writeChains.set(accountKey, chain)
    await previous.catch(() => undefined)
    try {
      return await fn()
    } finally {
      release()
      if (this.writeChains.get(accountKey) === chain) this.writeChains.delete(accountKey)
    }
  }

  private async throttle(accountKey: string): Promise<void> {
    const rate = Math.min(5, Math.max(1, this.getRate()))
    const windowMs = 1000
    for (;;) {
      const now = Date.now()
      const hits = (this.rateLog.get(accountKey) ?? []).filter((ts) => now - ts < windowMs)
      this.rateLog.set(accountKey, hits)
      if (hits.length < rate) {
        hits.push(now)
        return
      }
      const wait = windowMs - (now - hits[0]!)
      await new Promise((resolve) => setTimeout(resolve, Math.max(50, wait)))
    }
  }

  private async spawnOnce(spec: CommandSpec, options: RunOptions): Promise<CliRun> {
    const logId = `wb_${randomUUID()}`
    const started = Date.now()
    const controller = new AbortController()
    if (options.jobId) this.controllers.set(options.jobId, controller)
    if (options.signal) {
      if (options.signal.aborted) controller.abort()
      else options.signal.addEventListener('abort', () => controller.abort(), { once: true })
    }
    const timeoutMs = options.timeoutMs ?? TIMEOUTS[spec.category]

    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.DOUYIN_OPEN_CLI_NO_UPDATE_CHECK
    if (options.authDir) env.DOUYIN_OPEN_CLI_AUTH_DIR = options.authDir
    else delete env.DOUYIN_OPEN_CLI_AUTH_DIR
    const configDir = this.configDir?.()
    if (configDir) env.DOUYIN_OPEN_CLI_CONFIG_DIR = configDir

    const child = spawn(options.bin, spec.args, {
      shell: false,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env
    })

    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let stderrBytes = 0
    let overflow = false
    let spawnError: string | null = null
    let timedOut = false
    let canceled = false

    const killTree = (signal: NodeJS.Signals): void => {
      if (child.pid === undefined) return
      try {
        if (process.platform === 'win32') {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
          killer.unref()
        } else {
          process.kill(-child.pid, signal)
        }
      } catch {
        try {
          child.kill(signal)
        } catch {
          // 进程可能已退出
        }
      }
    }

    const timer = setTimeout(() => {
      timedOut = true
      killTree('SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null) killTree('SIGKILL')
      }, 5000).unref()
    }, timeoutMs)

    const onAbort = (): void => {
      canceled = true
      killTree('SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null) killTree('SIGKILL')
      }, 5000).unref()
    }
    controller.signal.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes <= MAX_STDOUT) stdout += chunk.toString('utf8')
      else {
        overflow = true
        killTree('SIGTERM')
      }
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length
      if (stderrBytes <= MAX_STDERR) stderr += chunk.toString('utf8')
    })

    const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
      child.on('error', (error) => {
        spawnError = String(error)
        resolve({ code: null, signal: null })
      })
      child.on('close', (code, signal) => resolve({ code, signal }))
    })

    clearTimeout(timer)
    controller.signal.removeEventListener('abort', onAbort)
    if (options.jobId) this.controllers.delete(options.jobId)
    const durationMs = Date.now() - started

    let envelope: CliEnvelope | null = null
    let error: AppError | null = null
    try {
      if (spawnError) {
        throw new AppError('CLI_NOT_FOUND', 'CLI 可执行文件无法启动', {
          details: { stderr: redactText(spawnError) }
        })
      }
      if (overflow) {
        throw new AppError('CLI_PROTOCOL_ERROR', 'CLI 输出超过 4 MiB 上限', {
          details: { snippet: truncateBytes(stdout) }
        })
      }
      if (timedOut) {
        throw new AppError('CLI_TIMEOUT', 'CLI 执行超时', { retryable: false })
      }
      if (canceled) {
        throw new AppError('CLI_CANCELED', 'CLI 执行已取消', { retryable: false })
      }
      if (spec.category === 'probe') {
        if (exit.code !== null && exit.code !== 0 && exit.code !== 1) {
          throw new AppError('CLI_PROCESS_FAILED', `CLI 进程退出码 ${exit.code}`, {
            details: { snippet: truncateBytes(stdout || stderr) }
          })
        }
        envelope = { ok: true, data: {}, error: null, meta: {}, logId: null }
      } else {
        envelope = parseEnvelope(stdout)
      }
      if (exit.code === null) {
        throw new AppError('CLI_PROCESS_FAILED', `CLI 进程异常退出${exit.signal ? ` (${exit.signal})` : ''}`)
      }
      if (exit.code !== 0 && exit.code !== 1) {
        throw new AppError('CLI_PROCESS_FAILED', `CLI 进程退出码 ${exit.code}`, {
          details: { snippet: truncateBytes(stdout || stderr) }
        })
      }
      if (exit.code === 0 && envelope.ok === false) {
        // 接受真实 CLI 的退出码差异，但仍以 ok 字段为准。
        void envelope
      }
      if (exit.code === 1 && envelope.ok === true) {
        throw new AppError('CLI_PROCESS_FAILED', 'CLI 退出码与业务结果不一致', {
          details: { snippet: truncateBytes(stdout) }
        })
      }
      if (!envelope.ok) {
        const businessError = envelopeError(envelope)
        throw new AppError(businessError.code, businessError.message, {
          details: {
            ...((typeof businessError.details === 'object' && businessError.details !== null)
              ? (businessError.details as object)
              : { details: businessError.details }),
            logId: envelope.logId
          },
          retryable: businessError.retryable,
          logId: envelope.logId ?? logId
        })
      }
    } catch (caught) {
      error =
        caught instanceof AppError
          ? caught
          : new AppError('INTERNAL', caught instanceof Error ? caught.message : String(caught))
    }

    this.onInvocation?.({
      logId,
      command: spec.label,
      argsRedacted: spec.redactedArgs,
      jobId: options.jobId ?? null,
      accountId: options.accountId ?? null,
      exitCode: exit.code,
      durationMs,
      stdoutBytes,
      stderrBytes,
      errorCode: error?.code ?? null,
      timedOut
    })

    this.logger.info(
      {
        module: 'cli',
        action: spec.label,
        log_id: logId,
        job_id: options.jobId,
        account_id: options.accountId,
        duration_ms: durationMs,
        error_code: error?.code,
        exit_code: exit.code,
        stdout_bytes: stdoutBytes
      },
      error ? `CLI 失败：${spec.label}` : `CLI 完成：${spec.label}`
    )

    if (spec.category !== 'probe' && stderr.trim()) {
      this.logger.debug(
        { module: 'cli', action: 'stderr', log_id: logId },
        redactText(stderr.trim()).slice(0, 2000)
      )
    }

    if (error) {
      throw new AppError(error.code, error.message, {
        details: {
          ...((typeof error.details === 'object' && error.details !== null) ? (error.details as object) : {}),
          logId,
          stderr: truncateBytes(redactText(stderr.trim()), 2048),
          durationMs
        },
        retryable: error.retryable,
        logId
      })
    }

    return {
      envelope: envelope!,
      stdout,
      stderr,
      durationMs,
      logId,
      exitCode: exit.code
    }
  }
}

export interface CaptureResult {
  code: number | null
  stdout: string
  stderr: string
  error: string | null
}

/** 发现阶段使用：只跑 --version，不进入业务解析。 */
export function captureProcess(bin: string, args: string[], timeoutMs = 4000): Promise<CaptureResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child: ChildProcess | null = null
    try {
      child = spawn(bin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: '', error: String(error) })
      return
    }
    const finish = (code: number | null, error: string | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr, error })
    }
    const timer = setTimeout(() => {
      try {
        child?.kill('SIGKILL')
      } catch {
        // ignore
      }
      finish(null, 'timeout')
    }, timeoutMs)
    const proc = child
    if (!proc) {
      finish(null, 'spawn failed')
      return
    }
    proc.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < 64 * 1024) stdout += chunk.toString('utf8')
    })
    proc.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 64 * 1024) stderr += chunk.toString('utf8')
    })
    proc.on('error', (error) => finish(null, String(error)))
    proc.on('close', (code) => finish(code, null))
  })
}

export function categoryTimeout(category: CommandCategory): number {
  return TIMEOUTS[category]
}

export { isUnknownWriteOutcome }
