import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { userInfo } from 'node:os'

import { AppError } from '../../shared/errors'
import type { AuthStatus, UserProfile } from '../../shared/types'
import type { LoginSession } from '../../shared/contracts'
import {
  buildAuthLoginBegin,
  buildAuthLoginComplete,
  buildAuthLogout,
  buildAuthStatus,
  buildUserProfile
} from '../../shared/commands'
import type { Repos } from '../db/repositories'
import type { Logger } from '../logging/logger'
import type { AppPaths } from '../paths'
import { workspaceAuthDir, isInside } from '../paths'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asBool, asRecord, asText, asLongId, asNumber, asUnixMs, pickDeep } from '../cli/mappers'

interface PendingSession {
  id: string
  accountId: string
  createdAt: number
  expiresAt: number
  retryAfterMs: number
  busy: boolean
}

function isLoginSuccess(data: unknown): boolean {
  const status = asText(pickDeep(data, ['status']))
  return (
    asBool(pickDeep(data, ['logged_in', 'loggedIn'])) ||
    status === 'logged_in' ||
    status === 'success' ||
    status === 'authorized' ||
    status === 'completed'
  )
}

function parseExpiry(value: unknown): number | null {
  if (typeof value === 'number') return asUnixMs(value)
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export class AuthService {
  private readonly sessions = new Map<string, PendingSession>()
  private readonly profileCache = new Map<string, { at: number; profile: UserProfile }>()

  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      logger: Logger
      paths: AppPaths
      workspaceId: () => string
      activeAccountId: () => string | null
      setActiveAccountId: (id: string) => void
    }
  ) {}

  ensureAccount(accountId?: string) {
    const workspaceId = this.deps.workspaceId()
    const existing = accountId
      ? this.deps.repos.accounts.get(accountId)
      : this.deps.repos.accounts.findActive(workspaceId)
    if (existing && existing.workspaceId === workspaceId) return existing
    if (accountId) throw new AppError('NOT_FOUND', '账号档案不存在')
    const created = this.deps.repos.accounts.create({
      workspaceId,
      label: '当前账号',
      authDir: null
    })
    const dir = join(this.deps.paths.cliAuth, 'shared')
    mkdirSync(dir, { recursive: true })
    this.deps.repos.accounts.setAuthDir(created.id, dir)
    this.deps.setActiveAccountId(created.id)
    return this.deps.repos.accounts.get(created.id)!
  }

  createAccount(input: { label: string; mode: 'shared' | 'isolated' }) {
    const workspaceId = this.deps.workspaceId()
    const created = this.deps.repos.accounts.create({
      workspaceId,
      label: input.label,
      authDir: null
    })
    const dir =
      input.mode === 'isolated'
        ? join(this.deps.paths.cliAuth, created.id)
        : join(this.deps.paths.cliAuth, 'shared')
    mkdirSync(dir, { recursive: true })
    this.deps.repos.accounts.setAuthDir(created.id, dir)
    if (!this.deps.activeAccountId()) this.deps.setActiveAccountId(created.id)
    return this.deps.repos.accounts.get(created.id)!
  }

  listAccounts() {
    return this.deps.repos.accounts.list(this.deps.workspaceId())
  }

  setActive(accountId: string) {
    const account = this.deps.repos.accounts.get(accountId)
    if (!account || account.workspaceId !== this.deps.workspaceId()) throw new AppError('NOT_FOUND')
    this.deps.setActiveAccountId(accountId)
  }

  rename(accountId: string, label: string) {
    this.deps.repos.accounts.setLabel(accountId, label)
    return this.deps.repos.accounts.get(accountId)
  }

  remove(accountId: string, deleteAuthDir: boolean) {
    const account = this.deps.repos.accounts.get(accountId)
    if (!account) throw new AppError('NOT_FOUND')
    if (deleteAuthDir && account.authDir) {
      const root = workspaceAuthDir(this.deps.paths, account.workspaceId)
      if (!isInside(root, account.authDir)) throw new AppError('FILE_INVALID', '登录态目录不在工作区内，已拒绝删除')
      try {
        rmSync(account.authDir, { recursive: true, force: true })
      } catch {
        // 保留记录，不因文件删除失败阻塞
      }
    }
    this.deps.repos.accounts.remove(accountId)
    if (this.deps.activeAccountId() === accountId) {
      const next = this.deps.repos.accounts.list(this.deps.workspaceId())[0]
      this.deps.setActiveAccountId(next?.id ?? '')
    }
    return { removed: true }
  }

  async status(accountId?: string): Promise<AuthStatus> {
    await this.deps.cli.ensureReady()
    const account = this.ensureAccount(accountId)
    const bin = this.deps.cli.bin()
    const run = await this.deps.gateway.run(buildAuthStatus(), {
      bin,
      accountId: account.id,
      authDir: account.authDir
    })
    return this.applyStatus(account.id, run.envelope.data, run.envelope.meta)
  }

  private applyStatus(accountId: string, data: unknown, meta: unknown): AuthStatus {
    const record = asRecord(data)
    const loggedIn = asBool(pickDeep(record, ['logged_in', 'loggedIn']))
    const statusOpenId = asLongId(pickDeep(record, ['open_id', 'openId']))
    const missingRaw = pickDeep(record, ['missing_scopes', 'missingScopes'])
    const missingScopes = Array.isArray(missingRaw) ? missingRaw.map(String) : []
    const status: AuthStatus = {
      loggedIn,
      credentialStatus: asText(pickDeep(record, ['credential_status', 'credentialStatus'])),
      expiresAt: parseExpiry(pickDeep(record, ['expires_at', 'expiresAt'])),
      tokenExpired: asBool(pickDeep(record, ['token_expired', 'tokenExpired'])),
      scopeInsufficient: asBool(pickDeep(record, ['scope_insufficient', 'scopeInsufficient'])),
      missingScopes,
      reauthorizationRequired: asBool(pickDeep(record, ['reauthorization_required', 'reauthorizationRequired'])),
      message: asText(pickDeep(record, ['message']))
    }
    this.deps.repos.accounts.updateStatus({
      id: accountId,
      nickname: this.deps.repos.accounts.get(accountId)?.nickname ?? null,
      openId: statusOpenId,
      avatarUrl: null,
      missingScopes,
      reauthorizationRequired: status.reauthorizationRequired,
      statusJson: JSON.stringify({ ...record, meta })
    })
    return status
  }

  async begin(accountId?: string): Promise<LoginSession> {
    await this.deps.cli.ensureReady()
    const account = this.ensureAccount(accountId)
    const bin = this.deps.cli.bin()
    const run = await this.deps.gateway.run(buildAuthLoginBegin(), {
      bin,
      accountId: account.id,
      authDir: account.authDir
    })
    const data = run.envelope.data
    if (isLoginSuccess(data)) {
      await Promise.allSettled([this.status(account.id), this.refreshProfile(account.id, true)])
      return {
        sessionId: '',
        status: 'logged_in',
        qrImageDataUrl: null,
        message: null,
        expiresAt: Date.now(),
        retryAfterMs: 0,
        account: this.deps.repos.accounts.get(account.id)
      }
    }
    const qrPath = asText(pickDeep(data, ['qr_image_path', 'qrImagePath']))
    const sessionId = randomUUID()
    const expiresAt = parseExpiry(pickDeep(data, ['expires_at', 'expiresAt'])) ?? Date.now() + 3 * 60 * 1000
    const retryAfterMs = Math.max(1000, (asNumber(pickDeep(data, ['retry_after_seconds', 'retryAfterSeconds'])) ?? 2) * 1000)
    this.sessions.set(sessionId, {
      id: sessionId,
      accountId: account.id,
      createdAt: Date.now(),
      expiresAt,
      retryAfterMs,
      busy: false
    })
    let qrImageDataUrl: string | null = null
    if (qrPath) {
      try {
        const buffer = readFileSync(qrPath)
        if (buffer.length <= 2 * 1024 * 1024) {
          qrImageDataUrl = `data:image/png;base64,${buffer.toString('base64')}`
        }
      } catch {
        // 二维码读取失败时展示错误提示
      }
    }
    return {
      sessionId,
      status: 'pending',
      qrImageDataUrl,
      message: asText(pickDeep(data, ['hint', 'message'])),
      expiresAt,
      retryAfterMs,
      account: null
    }
  }

  async complete(sessionId: string): Promise<LoginSession> {
    await this.deps.cli.ensureReady()
    const session = this.sessions.get(sessionId)
    if (!session) throw new AppError('PRECONDITION_FAILED', '登录会话已结束，请重新发起登录')
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(sessionId)
      throw new AppError('PRECONDITION_FAILED', '登录会话已超时，请重新发起登录')
    }
    if (session.busy) throw new AppError('RATE_LIMITED', '正在检查扫码结果，请稍候')
    session.busy = true
    try {
      const account = this.deps.repos.accounts.get(session.accountId)
      if (!account) throw new AppError('NOT_FOUND')
      const run = await this.deps.gateway.run(buildAuthLoginComplete(), {
        bin: this.deps.cli.bin(),
        accountId: account.id,
        authDir: account.authDir
      })
      const data = run.envelope.data
      if (isLoginSuccess(data)) {
        this.sessions.delete(sessionId)
        await Promise.allSettled([this.status(account.id), this.refreshProfile(account.id, true)])
        return {
          sessionId,
          status: 'logged_in',
          qrImageDataUrl: null,
          message: null,
          expiresAt: session.expiresAt,
          retryAfterMs: 0,
          account: this.deps.repos.accounts.get(account.id)
        }
      }
      return {
        sessionId,
        status: 'pending',
        qrImageDataUrl: null,
        message: asText(pickDeep(data, ['message'])) ?? '尚未确认扫码，请完成后再试',
        expiresAt: session.expiresAt,
        retryAfterMs: Math.max(1000, (asNumber(pickDeep(data, ['retry_after_seconds', 'retryAfterSeconds'])) ?? session.retryAfterMs / 1000) * 1000),
        account: null
      }
    } finally {
      session.busy = false
    }
  }

  cancel(sessionId: string): { canceled: boolean } {
    return { canceled: this.sessions.delete(sessionId) }
  }

  async logout(accountId?: string): Promise<{ jobId: string; verified: boolean }> {
    await this.deps.cli.ensureReady()
    const account = this.ensureAccount(accountId)
    const jobId = this.deps.repos.jobs.create({
      workspaceId: this.deps.workspaceId(),
      accountId: account.id,
      type: 'logout',
      title: '退出登录',
      status: 'running',
      idempotencyKey: `logout:${account.id}:${Math.floor(Date.now() / 1000)}`,
      input: { accountId: account.id },
      payloadHash: 'logout'
    })
    const approvalId = this.deps.repos.jobs.approvals.create({
      jobId,
      payloadHash: 'logout',
      summary: {
        title: '确认退出登录',
        operation: '退出登录',
        accountLabel: account.nickname ?? account.label,
        lines: [{ label: '账号', value: account.nickname ?? account.label }],
        content: null,
        risks: ['会删除本机 CLI 登录态', '下次使用需要重新扫码'],
        media: null
      },
      approvedBy: this.actor(),
      expiresAt: Date.now() + 10 * 60 * 1000
    })
    this.deps.repos.jobs.approvals.approve(approvalId)
    this.deps.repos.jobs.addStep({ jobId, seq: 1, name: 'logout', label: '退出登录', status: 'running' })
    this.deps.repos.jobs.addStep({ jobId, seq: 2, name: 'verify', label: '核对登录态', status: 'pending' })
    this.deps.logger.info({ module: 'auth', job_id: jobId, account_id: account.id, action: 'logout' }, '退出登录')
    try {
      this.deps.repos.jobs.startStep(jobId, 1)
      const run = await this.deps.gateway.run(buildAuthLogout(), {
        bin: this.deps.cli.bin(),
        accountId: account.id,
        authDir: account.authDir
      })
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 1,
        status: 'succeeded',
        logId: run.logId,
        response: run.envelope.data
      })
      this.deps.repos.jobs.startStep(jobId, 2)
      const status = await this.status(account.id)
      const verified = !status.loggedIn
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 2,
        status: verified ? 'succeeded' : 'failed',
        response: status
      })
      this.deps.repos.jobs.updateStatus(jobId, verified ? 'succeeded' : 'failed', {
        errorCode: verified ? null : 'INVALID_RESPONSE',
        errorMessage: verified ? null : '退出后登录态仍然有效',
        result: status
      })
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId: account.id,
        actor: this.actor(),
        action: 'auth.logout',
        target: account.label,
        requestHash: null,
        result: verified ? 'verified' : 'failed',
        detail: { logId: run.logId }
      })
      return { jobId, verified }
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 1,
        status: appError.code === 'WRITE_OUTCOME_UNKNOWN' ? 'unknown' : 'failed',
        errorCode: appError.code,
        errorMessage: appError.message,
        logId: appError.logId ?? null
      })
      this.deps.repos.jobs.updateStatus(jobId, appError.code === 'WRITE_OUTCOME_UNKNOWN' ? 'unknown' : 'failed', {
        errorCode: appError.code,
        errorMessage: appError.message,
        logId: appError.logId ?? null
      })
      throw appError
    }
  }

  async refreshProfile(accountId?: string, force = false): Promise<UserProfile> {
    await this.deps.cli.ensureReady()
    const account = this.ensureAccount(accountId)
    const cached = this.profileCache.get(account.id)
    if (!force && cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.profile
    const run = await this.deps.gateway.run(buildUserProfile(), {
      bin: this.deps.cli.bin(),
      accountId: account.id,
      authDir: account.authDir
    })
    const data = run.envelope.data
    const openId = asLongId(pickDeep(data, ['open_id', 'openId']))
    const profile: UserProfile = {
      nickname: asText(pickDeep(data, ['nickname', 'name'])),
      avatarUrl: asText(pickDeep(data, ['avatar_url', 'avatar'])),
      openId,
      openIdMasked: openId ? `…${openId.slice(-6)}` : null,
      uniqueId: asText(pickDeep(data, ['unique_id', 'uniqueId'])),
      signature: asText(pickDeep(data, ['signature', 'desc'])),
      followerCount: asNumber(pickDeep(data, ['follower_count', 'followerCount']))
    }
    this.profileCache.set(account.id, { at: Date.now(), profile })
    if (profile.nickname) {
      this.deps.repos.accounts.updateStatus({
        id: account.id,
        nickname: profile.nickname,
        openId: profile.openId,
        avatarUrl: profile.avatarUrl,
        missingScopes: account.missingScopes,
        reauthorizationRequired: account.reauthorizationRequired,
        statusJson: JSON.stringify({ logged_in: true })
      })
    }
    return profile
  }

  actor(): string {
    try {
      return userInfo().username || 'local'
    } catch {
      return 'local'
    }
  }
}

