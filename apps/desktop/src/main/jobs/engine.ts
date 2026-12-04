import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'

import { AppError, isUnknownWriteOutcome } from '../../shared/errors'
import { canonicalize } from '../../shared/canonical'
import {
  buildAvatarAgreementConfirm,
  buildAvatarBizActivate,
  buildAvatarBizClose,
  buildAvatarBizList,
  buildAvatarCreate,
  buildAvatarProfileGet,
  buildAvatarProfileUpdate,
  buildAvatarRuntime,
  buildAvatarVoiceCreate,
  buildCommentReply,
  buildHighCodeGet,
  buildHighCodePublishStart,
  buildHighCodePublishStatus,
  buildHighCodeUpload,
  buildVideoPublish,
  buildVideoUpload,
  buildVideoUploadImage,
} from '../../shared/commands'
import type {
  AgentStatusResult,
  CommentPrepareResult,
  JobActionResult,
  PublishPrepareResult
} from '../../shared/contracts'
import type {
  ApprovalDto,
  ApprovalSummary,
  JobDetail,
  JobStatus,
  JobStep,
  JobSummary,
  JobType,
  MediaInfo,
  PlatformScene,
} from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { Logger } from '../logging/logger'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asBool, asRecord, asText, listFrom, asNumber, asLongId, pickDeep } from '../cli/mappers'
import { isInside, workspaceMediaDir } from '../paths'
import type { AppPaths } from '../paths'
import type { AuthService } from '../services/auth'
import type { CommentsService } from '../services/comments'
import type { ContentsService } from '../services/contents'
import type { AgentService } from '../services/agent'

interface Deps {
  repos: Repos
  gateway: CliGateway
  cli: CliService
  auth: AuthService
  contents: ContentsService
  comments: CommentsService
  agent: AgentService
  logger: Logger
  paths: AppPaths
  workspaceId: () => string
}

interface StoredMediaInput {
  mediaPath: string
  mediaSha256: string
  mediaName: string
  bytes: number
  coverPath?: string
  coverSha256?: string
  coverName?: string
  coverTsp?: number
  text: string
  privateStatus: 0 | 1 | 2
  downloadType?: 0 | 1
  poiId?: string
}

interface StoredCommentInput {
  videoId: string
  commentId: string
  rootCommentId?: string
  replyToReplyId?: string
  text: string
  targetText: string
  targetAuthor: string
  videoTitle: string
}

const DAY = 24 * 3600 * 1000
const APPROVAL_TTL = 10 * 60 * 1000

export class JobEngine {
  private readonly running = new Set<string>()

  constructor(private readonly deps: Deps) {}

  recoverInterrupted(): number {
    return this.deps.repos.jobs.markRunningUnknown()
  }

  detail(jobId: string): JobDetail {
    const detail = this.deps.repos.jobs.detail(jobId, (id) => this.accountLabel(id))
    if (!detail) throw new AppError('NOT_FOUND', '任务不存在')
    return detail
  }

  list(input: { status?: JobStatus; type?: string; accountId?: string; limit?: number }): JobSummary[] {
    return this.deps.repos.jobs.list(
      {
        workspaceId: this.deps.workspaceId(),
        status: input.status,
        type: input.type,
        accountId: input.accountId,
        limit: input.limit ?? 50
      },
      (id) => this.accountLabel(id)
    )
  }

  preparePublish(input: {
    videoPath: string
    coverPath?: string
    coverTsp?: number
    text: string
    privateStatus: 0 | 1 | 2
    downloadType?: 0 | 1
    poiId?: string
  }): PublishPrepareResult {
    const account = this.deps.auth.ensureAccount()
    const media = this.requireMedia(input.videoPath, 'video')
    const cover = input.coverPath ? this.requireMedia(input.coverPath, 'image') : null
    if (input.text.trim().length === 0) throw new AppError('INVALID_ARGUMENT', '文案不能为空')
    if (input.text.length > 1000) throw new AppError('INVALID_ARGUMENT', '文案不能超过 1000 字')
    if (media.durationMs && input.coverTsp !== undefined && input.coverTsp * 1000 > media.durationMs) {
      throw new AppError('INVALID_ARGUMENT', '封面帧位置超过视频时长')
    }

    const stored: StoredMediaInput = {
      mediaPath: media.path,
      mediaSha256: media.sha256,
      mediaName: media.name,
      bytes: media.bytes,
      text: input.text,
      privateStatus: input.privateStatus,
      ...(cover ? { coverPath: cover.path, coverSha256: cover.sha256, coverName: cover.name } : {}),
      ...(input.coverTsp !== undefined ? { coverTsp: input.coverTsp } : {}),
      ...(input.downloadType !== undefined ? { downloadType: input.downloadType } : {}),
      ...(input.poiId ? { poiId: input.poiId } : {})
    }

    const hashInput = {
      videoPath: media.path,
      coverPath: cover?.path ?? null,
      coverTsp: input.coverTsp ?? null,
      text: input.text,
      privateStatus: input.privateStatus,
      downloadType: input.downloadType ?? null,
      poiId: input.poiId ?? null
    }
    const payloadHash = sha256(canonicalize(hashInput))
    const idemKey = sha256(`publish:${account.id}:${canonicalize(hashInput)}`)
    this.assertIdem(idemKey, 'warn')

    const duplicateHistory = this.deps.repos.publish.historyForMedia(account.id, media.sha256, Date.now() - DAY)
    const duplicate = duplicateHistory[0] ?? null

    const summary = this.publishSummary(account.id, stored, cover)
    const jobId = this.deps.repos.jobs.create({
      workspaceId: this.deps.workspaceId(),
      accountId: account.id,
      type: 'publish',
      title: truncate(`投稿 · ${input.text}`, 58),
      status: 'awaiting_approval',
      idempotencyKey: idemKey,
      input: stored,
      payloadHash
    })
    this.addSteps(jobId, [
      ['validate', '检查素材'],
      ['upload', '上传视频'],
      ['cover', '上传封面'],
      ['submit', '提交投稿'],
      ['verify', '核对作品']
    ])
    this.deps.repos.jobs.finishStep({ jobId, seq: 1, status: 'succeeded', responseSummary: `${media.name} · ${formatBytes(media.bytes)}` })
    this.deps.repos.publish.insert({
      jobId,
      accountId: account.id,
      mediaId: media.id,
      mediaSha256: media.sha256,
      text: input.text,
      privateStatus: input.privateStatus
    })

    this.deps.repos.jobs.approvals.create({
      jobId,
      payloadHash,
      summary,
      approvedBy: this.deps.auth.actor(),
      expiresAt: Date.now() + APPROVAL_TTL
    })
    const approval = this.approval(jobId)
    this.deps.logger.info({ module: 'jobs', job_id: jobId, account_id: account.id, action: 'prepare_publish' }, '已生成投稿确认单')
    return {
      jobId,
      approval: approval!,
      duplicate: duplicate ? { publishedAt: duplicate.publishedAt, videoId: duplicate.videoId } : null
    }
  }

  approvePublish(input: { jobId: string; approvalId: string; echo: Record<string, unknown> }): JobActionResult {
    const job = this.requireJob(input.jobId)
    if (job.type !== 'publish') throw new AppError('INVALID_ARGUMENT', '任务类型不匹配')
    const stored = JSON.parse(String(job.input_json)) as StoredMediaInput
    const expected = {
      videoPath: stored.mediaPath,
      coverPath: stored.coverPath ?? null,
      coverTsp: stored.coverTsp ?? null,
      text: stored.text,
      privateStatus: stored.privateStatus,
      downloadType: stored.downloadType ?? null,
      poiId: stored.poiId ?? null
    }
    const echo = input.echo
    const echoComparable = {
      videoPath: echo.videoPath,
      coverPath: echo.coverPath ?? null,
      coverTsp: echo.coverTsp ?? null,
      text: echo.text,
      privateStatus: echo.privateStatus,
      downloadType: echo.downloadType ?? null,
      poiId: echo.poiId ?? null
    }
    if (canonicalize(echoComparable) !== canonicalize(expected)) {
      throw new AppError('APPROVAL_MISMATCH', '内容已变更，请重新生成确认单')
    }
    this.approve(input.jobId, input.approvalId, expected)
    return { jobId: input.jobId, status: 'queued' }
  }

  prepareCommentReply(input: {
    videoId: string
    commentId: string
    rootCommentId?: string
    replyToReplyId?: string
    text: string
    targetText: string
    targetAuthor: string
    videoTitle: string
  }): CommentPrepareResult {
    const account = this.deps.auth.ensureAccount()
    if (input.text.trim().length === 0) throw new AppError('INVALID_ARGUMENT', '回复不能为空')
    if (input.text.length > 2000) throw new AppError('INVALID_ARGUMENT', '回复不能超过 2000 字')
    const stored: StoredCommentInput = { ...input }
    const payloadHash = sha256(canonicalize(stored))
    const idemKey = sha256(`comment_reply:${account.id}:${canonicalize(stored)}`)
    this.assertIdem(idemKey, 'block')

    const summary: ApprovalSummary = {
      title: '确认提交回复',
      operation: '回复评论',
      accountLabel: this.accountLabel(account.id) ?? '当前账号',
      lines: [
        { label: '目标作品', value: input.videoTitle || input.videoId },
        { label: '回复对象', value: input.targetAuthor },
        { label: '目标原文', value: input.targetText.slice(0, 120) || '（评论正文为空）' },
        { label: '评论 ID', value: input.commentId },
        ...(input.replyToReplyId ? [{ label: '回复的回复', value: input.replyToReplyId }] : [])
      ],
      content: input.text,
      risks: ['提交后进入平台审核', '结果未知时只对账，不自动重发'],
      media: null
    }

    const jobId = this.deps.repos.jobs.create({
      workspaceId: this.deps.workspaceId(),
      accountId: account.id,
      type: 'comment_reply',
      title: truncate(`回复 · ${input.targetAuthor}`, 58),
      status: 'awaiting_approval',
      idempotencyKey: idemKey,
      input: stored,
      payloadHash
    })
    this.addSteps(jobId, [
      ['validate', '检查回复目标'],
      ['submit', '提交回复'],
      ['verify', '核对回复']
    ])
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      responseSummary: `${input.targetAuthor}：${truncate(input.targetText, 60)}`
    })
    this.deps.repos.jobs.approvals.create({
      jobId,
      payloadHash,
      summary,
      approvedBy: this.deps.auth.actor(),
      expiresAt: Date.now() + APPROVAL_TTL
    })
    return { jobId, approval: this.approval(jobId)! }
  }

  approveCommentReply(input: { jobId: string; approvalId: string; echo: Record<string, unknown> }): JobActionResult {
    const job = this.requireJob(input.jobId)
    if (job.type !== 'comment_reply') throw new AppError('INVALID_ARGUMENT', '任务类型不匹配')
    const stored = JSON.parse(String(job.input_json)) as StoredCommentInput
    const echo = input.echo
    const echoComparable = {
      videoId: echo.videoId,
      commentId: echo.commentId,
      rootCommentId: echo.rootCommentId ?? null,
      replyToReplyId: echo.replyToReplyId ?? null,
      text: echo.text
    }
    const storedComparable = {
      videoId: stored.videoId,
      commentId: stored.commentId,
      rootCommentId: stored.rootCommentId ?? null,
      replyToReplyId: stored.replyToReplyId ?? null,
      text: stored.text
    }
    if (canonicalize(echoComparable) !== canonicalize(storedComparable)) {
      throw new AppError('APPROVAL_MISMATCH', '回复内容已变更，请重新确认')
    }
    this.approve(input.jobId, input.approvalId, stored)
    return { jobId: input.jobId, status: 'queued' }
  }

  prepareAvatarCreate(input: { profileMode: 'ai' | 'manual'; profile?: string }): {
    jobId: string
    status: JobStatus
    approval: ApprovalDto | null
    agreementRequired: boolean
  } {
    const account = this.deps.auth.ensureAccount()
    const stored = {
      profileMode: input.profileMode,
      profile: input.profileMode === 'manual' ? input.profile ?? '' : ''
    }
    const payloadHash = sha256(canonicalize(stored))
    const idemKey = sha256(`avatar_create:${account.id}:${canonicalize(stored)}`)
    this.assertIdem(idemKey, 'block')
    const summary: ApprovalSummary = {
      title: '创建 AI 分身',
      operation: '创建分身',
      accountLabel: this.accountLabel(account.id) ?? '当前账号',
      lines: [
        { label: '人设方式', value: input.profileMode === 'manual' ? '自填人设' : '按视频异步生成' },
        ...(input.profileMode === 'manual' ? [{ label: '人设长度', value: `${(input.profile ?? '').length} 字` }] : [])
      ],
      content: input.profileMode === 'manual' ? input.profile ?? '' : null,
      risks: ['创建后不能重复创建', '需要先在服务端同意协议', '生成可能需要几分钟'],
      media: null
    }
    const jobId = this.deps.repos.jobs.create({
      workspaceId: this.deps.workspaceId(),
      accountId: account.id,
      type: 'avatar_create',
      title: '创建 AI 分身',
      status: 'awaiting_approval',
      idempotencyKey: idemKey,
      input: stored,
      payloadHash
    })
    this.addSteps(jobId, [
      ['precheck', '检查是否已有分身'],
      ['create', '创建分身'],
      ['verify', '复核分身状态']
    ])
    this.deps.repos.jobs.approvals.create({
      jobId,
      payloadHash,
      summary,
      approvedBy: this.deps.auth.actor(),
      expiresAt: Date.now() + APPROVAL_TTL
    })
    const approval = this.approval(jobId)
    this.approve(jobId, approval!.id, stored)
    return { jobId, status: 'queued', approval, agreementRequired: false }
  }

  async continueAvatarAgreement(input: { jobId: string; approvalId: string; agreed: boolean }): Promise<JobActionResult> {
    const job = this.requireJob(input.jobId)
    if (job.type !== 'avatar_create') throw new AppError('INVALID_ARGUMENT', '任务类型不匹配')
    if (!input.agreed) throw new AppError('PRECONDITION_FAILED', '需要先勾选同意协议')
    const approvalRow = this.deps.repos.jobs.approvals.get(input.approvalId)
    if (!approvalRow || String(approvalRow.job_id) !== input.jobId) throw new AppError('APPROVAL_MISMATCH')
    if (Number(approvalRow.expires_at) < Date.now()) throw new AppError('APPROVAL_EXPIRED')
    const accountId = this.accountIdOf(job)
    const account = accountId ? this.deps.repos.accounts.get(accountId) : null
    try {
      const run = await this.deps.gateway.run(buildAvatarAgreementConfirm(), {
        bin: this.deps.cli.bin(),
        accountId: accountId ?? undefined,
        authDir: account?.authDir ?? null,
        jobId: input.jobId,
        timeoutMs: 60_000
      })
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId,
        actor: this.deps.auth.actor(),
        action: 'avatar.agreement',
        target: input.jobId,
        requestHash: String(approvalRow.payload_hash),
        result: 'verified',
        detail: { agreed: true, logId: run.logId }
      })
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      this.deps.repos.jobs.updateStatus(input.jobId, 'awaiting_approval', {
        errorCode: appError.code,
        errorMessage: `协议确认失败：${appError.message}`,
        logId: appError.logId ?? null
      })
      throw appError
    }
    this.deps.repos.jobs.approvals.approve(input.approvalId)
    this.deps.repos.jobs.setState(input.jobId, { agreementAccepted: true })
    this.deps.repos.jobs.updateStatus(input.jobId, 'queued', { errorCode: null, errorMessage: null })
    void this.run(input.jobId)
    return { jobId: input.jobId, status: 'queued' }
  }

  createApprovedJob(input: {
    type: JobType
    title: string
    accountId?: string
    input: Record<string, unknown>
    summary: ApprovalSummary
    steps: [string, string][]
  }): JobActionResult {
    const account = input.accountId
      ? this.deps.repos.accounts.get(input.accountId)
      : this.deps.auth.ensureAccount()
    if (!account) throw new AppError('NOT_FOUND')
    const payloadHash = sha256(canonicalize(input.input))
    const idemKey = sha256(`${input.type}:${account.id}:${canonicalize(input.input)}`)
    this.assertIdem(idemKey, input.type === 'avatar_biz_activate' || input.type === 'avatar_biz_close' ? 'warn' : 'block')
    const jobId = this.deps.repos.jobs.create({
      workspaceId: this.deps.workspaceId(),
      accountId: account.id,
      type: input.type,
      title: input.title,
      status: 'awaiting_approval',
      idempotencyKey: idemKey,
      input: input.input,
      payloadHash
    })
    this.addSteps(jobId, input.steps)
    const approvalId = this.deps.repos.jobs.approvals.create({
      jobId,
      payloadHash,
      summary: input.summary,
      approvedBy: this.deps.auth.actor(),
      expiresAt: Date.now() + APPROVAL_TTL
    })
    this.deps.repos.jobs.approvals.approve(approvalId)
    this.deps.repos.jobs.updateStatus(jobId, 'queued')
    this.deps.repos.audit.append({
      workspaceId: this.deps.workspaceId(),
      accountId: account.id,
      actor: this.deps.auth.actor(),
      action: `job.${input.type}`,
      target: jobId,
      requestHash: payloadHash,
      result: 'approved',
      detail: { summary: input.summary.title }
    })
    void this.run(jobId)
    return { jobId, status: 'queued' }
  }

  cancel(jobId: string): JobActionResult {
    const job = this.requireJob(jobId)
    const status = String(job.status) as JobStatus
    if (status === 'queued' || status === 'awaiting_approval') {
      const approval = this.deps.repos.jobs.approvals.latestForJob(jobId)
      if (approval) this.deps.repos.jobs.approvals.decline(String(approval.id))
      this.deps.repos.jobs.updateStatus(jobId, 'canceled')
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId: this.accountIdOf(job),
        actor: this.deps.auth.actor(),
        action: 'job.cancel',
        target: jobId,
        requestHash: null,
        result: 'canceled',
        detail: {}
      })
      return { jobId, status: 'canceled' }
    }
    if (status === 'running') {
      const killed = this.deps.gateway.cancel(jobId)
      this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
        errorCode: 'REQUEST_CANCELED',
        errorMessage: killed ? '已请求取消，但写入可能已经发送，结果待确认' : '任务状态待确认'
      })
      return { jobId, status: 'unknown' }
    }
    throw new AppError('PRECONDITION_FAILED', '当前状态不可取消')
  }

  retry(jobId: string): JobActionResult {
    const job = this.requireJob(jobId)
    if (job.status !== 'failed' && job.status !== 'unknown' && job.status !== 'canceled') {
      throw new AppError('PRECONDITION_FAILED', '仅失败、待确认或已取消的任务可以新建重试')
    }
    const type = String(job.type) as JobType
    const rawInput = JSON.parse(String(job.input_json)) as Record<string, unknown>
    const accountId = this.accountIdOf(job)
    const payloadHash = sha256(canonicalize(rawInput))
    const newJobId = this.deps.repos.jobs.create({
      workspaceId: this.deps.workspaceId(),
      accountId,
      type,
      title: String(job.title),
      status: 'awaiting_approval',
      idempotencyKey: sha256(`${type}:${accountId}:${canonicalize(rawInput)}:retry:${Date.now()}`),
      input: rawInput,
      payloadHash,
      retryOf: jobId
    })
    const original = this.deps.repos.jobs.detail(jobId, (id) => this.accountLabel(id))
    const steps = original?.steps
      .filter((step) => step.name !== 'validate')
      .map((step) => [step.name, step.label] as [string, string]) ?? [['submit', '执行']]
    this.addSteps(newJobId, steps)
    const summary: ApprovalSummary = original?.approval?.summary ?? {
      title: String(job.title),
      operation: type,
      accountLabel: this.accountLabel(accountId) ?? '当前账号',
      lines: [],
      content: null,
      risks: ['重试将创建新任务，需要重新确认'],
      media: null
    }
    this.deps.repos.jobs.approvals.create({
      jobId: newJobId,
      payloadHash,
      summary: { ...summary, risks: [...summary.risks, '这是重试任务，原任务记录保持不变'] },
      approvedBy: this.deps.auth.actor(),
      expiresAt: Date.now() + APPROVAL_TTL
    })
    return { jobId: newJobId, status: 'awaiting_approval' }
  }

  reconcile(jobId: string): JobDetail {
    const job = this.requireJob(jobId)
    const status = String(job.status) as JobStatus
    if (status !== 'unknown' && status !== 'failed' && status !== 'succeeded') {
      throw new AppError('PRECONDITION_FAILED', '仅待确认或已结束的任务可对账')
    }
    const seq = this.deps.repos.jobs.stepCount(jobId) + 1
    this.deps.repos.jobs.addStep({ jobId, seq, name: 'reconcile', label: '只读对账', status: 'running' })
    void this.runReconcile(jobId, seq).catch((error) => {
      this.deps.repos.jobs.finishStep({
        jobId,
        seq,
        status: 'unknown',
        errorCode: 'RECONCILE_FAILED',
        errorMessage: error instanceof Error ? error.message : String(error)
      })
    })
    return this.detail(jobId)
  }

  async reconcileNow(jobId: string): Promise<JobDetail> {
    this.requireJob(jobId)
    const seq = this.deps.repos.jobs.stepCount(jobId) + 1
    this.deps.repos.jobs.addStep({ jobId, seq, name: 'reconcile', label: '只读对账', status: 'running' })
    await this.runReconcile(jobId, seq)
    return this.detail(jobId)
  }

  async pollDeploy(jobId: string): Promise<AgentStatusResult> {
    const job = this.requireJob(jobId)
    if (job.type !== 'code_publish') throw new AppError('INVALID_ARGUMENT', '任务类型不匹配')
    const state = this.deps.repos.jobs.getState(jobId)
    const account = this.accountIdOf(job)
    const accountRow = account ? this.deps.repos.accounts.get(account) : null
    const run = await this.deps.gateway.run(buildHighCodePublishStatus(), {
      bin: this.deps.cli.bin(),
      accountId: account ?? undefined,
      authDir: accountRow?.authDir ?? null
    })
    const data = asRecord(run.envelope.data)
    const publish = asRecord(pickDeep(data, ['Publish', 'publish']))
    const deployStatus = asText(pickDeep(publish, ['Status', 'status']))
    const message = asText(pickDeep(publish, ['Message', 'message']))
    const version = asText(pickDeep(data, ['Version', 'version'])) ?? String(state.version ?? '')
    const releaseId = asText(pickDeep(data, ['ReleaseID', 'release_id'])) ?? String(state.releaseId ?? '')
    const matches =
      (!state.version || String(state.version) === version) &&
      (!state.releaseId || String(state.releaseId) === releaseId)
    let status = String(job.status) as JobStatus
    if (matches && deployStatus === 'DEPLOYED') {
      this.deps.repos.jobs.updateStatus(jobId, 'succeeded', {
        result: { version, releaseId, deployStatus },
        errorCode: null,
        errorMessage: null
      })
      this.finishStep(jobId, 'deploy', 'succeeded', { version, releaseId })
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId: account,
        actor: this.deps.auth.actor(),
        action: 'agent.deployed',
        target: jobId,
        requestHash: null,
        result: 'verified',
        detail: { version, releaseId }
      })
      status = 'succeeded'
    } else if (matches && deployStatus === 'FAILED') {
      this.deps.repos.jobs.updateStatus(jobId, 'failed', {
        result: { version, releaseId, deployStatus, message },
        errorCode: 'API_ERROR',
        errorMessage: message ?? '部署失败'
      })
      this.finishStep(jobId, 'deploy', 'failed', { version, releaseId, message })
      status = 'failed'
    }
    return {
      jobId,
      status,
      deployStatus,
      version,
      releaseId,
      message,
      canSwitch: status === 'succeeded'
    }
  }

  private async ensureCliReady(): Promise<void> {
    const status = this.deps.cli.current()
    if (Date.now() - status.checkedAt > 10 * 60 * 1000) {
      await this.deps.cli.reprobe()
    }
    this.deps.cli.assertWritable()
  }

  // ---------- execution ----------

  private async run(jobId: string): Promise<void> {
    if (this.running.has(jobId)) return
    const job = this.deps.repos.jobs.getRaw(jobId)
    if (!job) return
    const status = String(job.status) as JobStatus
    if (status !== 'queued') return
    if (this.running.has(jobId)) return
    this.running.add(jobId)
    try {
      await this.ensureCliReady()
    } catch (error) {
      this.running.delete(jobId)
      this.handleRunError(jobId, error)
      return
    }
    this.deps.repos.jobs.updateStatus(jobId, 'running')
    try {
      const type = String(job.type) as JobType
      switch (type) {
        case 'publish':
          await this.executePublish(jobId)
          break
        case 'comment_reply':
          await this.executeComment(jobId)
          break
        case 'avatar_create':
          await this.executeAvatarCreate(jobId)
          break
        case 'avatar_profile_update':
          await this.executeProfileUpdate(jobId)
          break
        case 'avatar_voice_create':
          await this.executeVoiceCreate(jobId)
          break
        case 'avatar_biz_activate':
        case 'avatar_biz_close':
        case 'avatar_runtime':
          await this.executeScene(jobId, type)
          break
        case 'code_upload':
          await this.executeCodeUpload(jobId)
          break
        case 'code_publish':
          await this.executeCodePublish(jobId)
          break
        default:
          throw new AppError('INTERNAL', `未实现的任务类型：${type}`)
      }
    } catch (error) {
      this.handleRunError(jobId, error)
    } finally {
      this.running.delete(jobId)
    }
  }

  private handleRunError(jobId: string, error: unknown): void {
    const job = this.deps.repos.jobs.getRaw(jobId)
    if (!job) return
    if (String(job.status) === 'awaiting_approval') return
    const appError =
      error instanceof AppError
        ? error
        : new AppError('INTERNAL', error instanceof Error ? error.message : String(error))
    const unknown = isUnknownWriteOutcome(appError.code)
    const status: JobStatus = unknown ? 'unknown' : 'failed'
    this.deps.repos.jobs.updateStatus(jobId, status, {
      errorCode: appError.code,
      errorMessage: appError.message,
      logId: appError.logId ?? null
    })
    const steps = this.deps.repos.jobs.detail(jobId, (id) => this.accountLabel(id))?.steps ?? []
    const running = steps.find((step) => step.status === 'running')
    if (running) {
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: running.seq,
        status: unknown ? 'unknown' : 'failed',
        errorCode: appError.code,
        errorMessage: appError.message,
        logId: appError.logId ?? null
      })
    }
    this.deps.repos.audit.append({
      workspaceId: this.deps.workspaceId(),
      accountId: this.accountIdOf(job),
      actor: this.deps.auth.actor(),
      action: `job.${String(job.type)}`,
      target: jobId,
      requestHash: String(job.payload_hash),
      result: unknown ? 'unknown' : 'failed',
      detail: { code: appError.code, message: appError.message, logId: appError.logId }
    })
    this.deps.logger.error(
      {
        module: 'jobs',
        job_id: jobId,
        action: 'run_failed',
        error_code: appError.code,
        log_id: appError.logId
      },
      appError.message
    )
  }

  private async executePublish(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as StoredMediaInput
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    const reusable = this.deps.repos.publish.findReusable(accountId, input.mediaSha256)
    const record = this.deps.repos.publish.getByJob(jobId)

    let remoteMediaId = asText(record?.remote_media_id) ?? reusable?.remoteMediaId ?? null
    if (!remoteMediaId) {
      this.deps.repos.jobs.startStep(jobId, 2)
      const run = await this.deps.gateway.run(buildVideoUpload(input.mediaPath), {
        ...options,
        timeoutMs: Number(process.env.WB_UPLOAD_TIMEOUT_MS) || 10 * 60 * 1000
      })
      remoteMediaId = asText(pickDeep(run.envelope.data, ['video_id', 'media_id', 'VideoId']))
      if (!remoteMediaId) throw new AppError('INVALID_RESPONSE', '上传成功但没有返回媒体 ID')
      this.deps.repos.jobs.setState(jobId, { remoteMediaId })
      this.deps.repos.publish.update(jobId, { remote_media_id: remoteMediaId, status: 'uploaded' })
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 2,
        status: 'succeeded',
        response: run.envelope.data,
        responseSummary: `媒体 ID ${shortId(remoteMediaId)}`,
        logId: run.logId
      })
    } else {
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 2,
        status: 'skipped',
        responseSummary: `复用已上传媒体 ${shortId(remoteMediaId)}`
      })
    }

    let coverImageId: string | null = asText(record?.cover_image_id)
    const step3 = this.stepBySeq(jobId, 3)
    if (input.coverPath) {
      if (!coverImageId) {
        this.deps.repos.jobs.startStep(jobId, 3)
        const coverRun = await this.deps.gateway.run(buildVideoUploadImage(input.coverPath), {
          ...options,
          timeoutMs: 10 * 60 * 1000
        })
        coverImageId = asText(pickDeep(coverRun.envelope.data, ['image_id', 'imageId']))
        if (!coverImageId) throw new AppError('INVALID_RESPONSE', '封面上传没有返回 image_id')
        this.deps.repos.publish.update(jobId, { cover_image_id: coverImageId, status: 'cover_uploaded' })
        this.deps.repos.jobs.finishStep({
          jobId,
          seq: 3,
          status: 'succeeded',
          response: coverRun.envelope.data,
          responseSummary: `封面 ID ${shortId(coverImageId)}`,
          logId: coverRun.logId
        })
      } else {
        this.deps.repos.jobs.finishStep({ jobId, seq: 3, status: 'skipped', responseSummary: '复用已上传封面' })
      }
    } else if (step3) {
      this.deps.repos.jobs.finishStep({ jobId, seq: 3, status: 'skipped', responseSummary: '使用首帧或默认封面' })
    }

    this.deps.repos.jobs.startStep(jobId, 4)
    try {
      const submitRun = await this.deps.gateway.run(
        buildVideoPublish({
          mediaId: remoteMediaId,
          text: input.text,
          privateStatus: input.privateStatus,
          ...(coverImageId ? { coverImageId } : {}),
          ...(input.coverTsp !== undefined && !coverImageId ? { coverTsp: input.coverTsp } : {}),
          ...(input.downloadType !== undefined ? { downloadType: input.downloadType } : {}),
          ...(input.poiId ? { poiId: input.poiId } : {})
        }),
        { ...options, timeoutMs: Number(process.env.WB_PUBLISH_TIMEOUT_MS) || 60_000 }
      )
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 4,
        status: 'succeeded',
        response: submitRun.envelope.data,
        responseSummary: '投稿已提交',
        logId: submitRun.logId
      })
      const returnedVideoId = asLongId(
        pickDeep(submitRun.envelope.data, ['aweme_id', 'item_id', 'awemeId', 'video_item_id'])
      )
      if (returnedVideoId) {
        this.deps.repos.publish.update(jobId, { video_id: returnedVideoId })
      }
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId,
        actor: this.deps.auth.actor(),
        action: 'publish.submit',
        target: jobId,
        requestHash: String(job.payload_hash),
        result: 'submitted',
        detail: { logId: submitRun.logId, media: input.mediaName }
      })
    } catch (error) {
      const appError =
        error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      const unknown = isUnknownWriteOutcome(appError.code)
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 4,
        status: unknown ? 'unknown' : 'failed',
        errorCode: appError.code,
        errorMessage: appError.message,
        logId: appError.logId ?? null
      })
      this.deps.repos.publish.update(jobId, { status: unknown ? 'unknown' : 'failed' })
      if (unknown) {
        this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
          errorCode: appError.code,
          errorMessage: '媒体已上传，投稿结果待确认',
          logId: appError.logId ?? null
        })
        return
      }
      throw appError
    }

    await this.verifyPublish(jobId, input, accountId)
  }

  private async verifyPublish(jobId: string, input: StoredMediaInput, accountId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const since = Number(job.created_at) - 10 * 60 * 1000
    this.deps.repos.jobs.startStep(jobId, 5)
    try {
      const match = await this.deps.contents.findVideoByTitle(input.text, since)
      if (match) {
        this.deps.repos.jobs.finishStep({
          jobId,
          seq: 5,
          status: 'succeeded',
          responseSummary: `已核对到作品 ${shortId(match.videoId)}`,
          response: match
        })
        this.deps.repos.publish.update(jobId, {
          status: 'verified',
          video_id: match.videoId,
          verified_at: Date.now()
        })
        this.deps.repos.jobs.updateStatus(jobId, 'succeeded', {
          result: { videoId: match.videoId, title: match.title }
        })
        this.deps.repos.audit.append({
          workspaceId: this.deps.workspaceId(),
          accountId,
          actor: this.deps.auth.actor(),
          action: 'publish.verify',
          target: jobId,
          requestHash: String(job.payload_hash),
          result: 'verified',
          detail: { videoId: match.videoId }
        })
        return
      }
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 5,
        status: 'unknown',
        responseSummary: '作品列表中暂未核对到，可能仍在审核'
      })
      this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
        errorCode: 'WRITE_OUTCOME_UNKNOWN',
        errorMessage: '投稿已提交，暂时未在作品列表核对到，可能仍在审核'
      })
      this.deps.repos.publish.update(jobId, { status: 'unknown' })
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId,
        actor: this.deps.auth.actor(),
        action: 'publish.verify',
        target: jobId,
        requestHash: String(job.payload_hash),
        result: 'unknown',
        detail: {}
      })
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 5,
        status: 'unknown',
        errorCode: appError.code,
        errorMessage: `对账读取失败：${appError.message}`,
        logId: appError.logId ?? null
      })
      this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
        errorCode: appError.code,
        errorMessage: '投稿结果暂时无法确认，请稍后对账'
      })
    }
  }

  private async executeComment(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as StoredCommentInput
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, 2)
    let run
    try {
      run = await this.deps.gateway.run(buildCommentReply(input), { ...options, timeoutMs: 30_000 })
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      const unknown = isUnknownWriteOutcome(appError.code)
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 2,
        status: unknown ? 'unknown' : 'failed',
        errorCode: appError.code,
        errorMessage: appError.message,
        logId: appError.logId ?? null
      })
      if (unknown) {
        this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
          errorCode: appError.code,
          errorMessage: '回复结果待确认，请稍后对账',
          logId: appError.logId ?? null
        })
        return
      }
      throw appError
    }
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 2,
      status: 'succeeded',
      response: run.envelope.data,
      responseSummary: '回复已提交',
      logId: run.logId
    })
    this.deps.repos.audit.append({
      workspaceId: this.deps.workspaceId(),
      accountId,
      actor: this.deps.auth.actor(),
      action: 'comment.submit',
      target: jobId,
      requestHash: String(job.payload_hash),
      result: 'submitted',
      detail: { logId: run.logId, commentId: input.commentId }
    })
    await this.verifyComment(jobId, input, accountId, 3)
  }

  private async verifyComment(
    jobId: string,
    input: StoredCommentInput,
    accountId: string,
    seq: number
  ): Promise<boolean> {
    this.deps.repos.jobs.startStep(jobId, seq)
    try {
      const found = await this.deps.comments.findReply({
        videoId: input.videoId,
        rootCommentId: input.rootCommentId ?? input.commentId,
        text: input.text,
        author: this.deps.repos.accounts.get(accountId)?.nickname ?? null
      })
      if (found) {
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: 'succeeded',
          responseSummary: `已核对到回复 ${shortId(found.commentId)}`,
          response: found
        })
        this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { commentId: found.commentId } })
        this.deps.repos.audit.append({
          workspaceId: this.deps.workspaceId(),
          accountId,
          actor: this.deps.auth.actor(),
          action: 'comment.verify',
          target: jobId,
          requestHash: null,
          result: 'verified',
          detail: { commentId: found.commentId }
        })
        return true
      }
      this.deps.repos.jobs.finishStep({
        jobId,
        seq,
        status: 'unknown',
        responseSummary: '评论列表中暂未核对到，可能仍在审核'
      })
      this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
        errorCode: 'WRITE_OUTCOME_UNKNOWN',
        errorMessage: '回复已提交，暂时未核对到，可能仍在审核'
      })
      return false
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      this.deps.repos.jobs.finishStep({
        jobId,
        seq,
        status: 'unknown',
        errorCode: appError.code,
        errorMessage: `对账读取失败：${appError.message}`
      })
      this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
        errorCode: appError.code,
        errorMessage: '回复结果暂时无法确认，请稍后对账'
      })
      return false
    }
  }

  private async executeAvatarCreate(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as { profileMode: 'ai' | 'manual'; profile: string }
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, 1)
    let bizIds: string[] = []
    let onlineProfile = ''
    try {
      const bizRun = await this.deps.gateway.run(buildAvatarBizList(), options)
      bizIds = [
        ...listFrom(bizRun.envelope.data, ['BizIdList']).map(String),
        ...listFrom(bizRun.envelope.data, ['ExternalBizIdList']).map(String)
      ]
      const profileRun = await this.deps.gateway.run(buildAvatarProfileGet(), options)
      onlineProfile =
        asText(pickDeep(profileRun.envelope.data, ['OnlineProfile', 'online_profile'])) ??
        asText(pickDeep(profileRun.envelope.data, ['OnlineConfigKey', 'online_config_key'])) ??
        ''
    } catch (error) {
      throw new AppError(
        'PRECONDITION_FAILED',
        `暂时无法确认是否已有分身：${error instanceof Error ? error.message : String(error)}`
      )
    }
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      responseSummary: bizIds.length || onlineProfile ? '已存在分身，将不重复创建' : '未检测到已有分身'
    })
    if (bizIds.length > 0 || onlineProfile) {
      this.deps.repos.jobs.finishStep({ jobId, seq: 2, status: 'skipped', responseSummary: '已存在分身' })
      this.deps.repos.jobs.finishStep({ jobId, seq: 3, status: 'succeeded', responseSummary: '复用已有分身' })
      this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { exists: true, bizIds } })
      return
    }
    this.deps.repos.jobs.startStep(jobId, 2)
    try {
      const run = await this.deps.gateway.run(
        buildAvatarCreate({
          asyncGenerate: input.profileMode === 'ai',
          ...(input.profile ? { profile: input.profile } : {})
        }),
        { ...options, timeoutMs: 120_000 }
      )
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 2,
        status: 'succeeded',
        response: run.envelope.data,
        responseSummary: '创建请求已受理',
        logId: run.logId
      })
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      if (appError.code === 'AGREEMENT_REQUIRED') {
        const approval = this.deps.repos.jobs.approvals.latestForJob(jobId)
        const details = asRecord(appError.details)
        const nested = asRecord(details.data)
        this.deps.repos.jobs.setState(jobId, {
          agreementUrl:
            asText(pickDeep(nested, ['agreement_url', 'agreementUrl'])) ??
            asText(pickDeep(details, ['agreement_url', 'agreementUrl'])) ??
            'https://open.douyin.com/docs/avatar-agreement',
          needAgreement: true
        })
        this.deps.repos.jobs.updateStatus(jobId, 'awaiting_approval', {
          errorCode: 'AGREEMENT_REQUIRED',
          errorMessage: '需要阅读并同意 AI 分身服务协议'
        })
        void approval
        return
      }
      throw appError
    }
    await this.verifyAvatar(jobId, accountId, 3)
  }

  private async verifyAvatar(jobId: string, accountId: string, seq: number): Promise<void> {
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, seq)
    const [bizResult, profileResult] = await Promise.allSettled([
      this.deps.gateway.run(buildAvatarBizList(), options),
      this.deps.gateway.run(buildAvatarProfileGet(), options)
    ])
    const bizIds =
      bizResult.status === 'fulfilled'
        ? [
            ...listFrom(bizResult.value.envelope.data, ['BizIdList']).map(String),
            ...listFrom(bizResult.value.envelope.data, ['ExternalBizIdList']).map(String)
          ]
        : []
    const profile =
      profileResult.status === 'fulfilled'
        ? asText(pickDeep(profileResult.value.envelope.data, ['OnlineProfile', 'online_profile'])) ?? ''
        : ''
    if (bizIds.length > 0 || profile) {
      this.deps.repos.jobs.finishStep({
        jobId,
        seq,
        status: 'succeeded',
        responseSummary: '已复核到分身或场景'
      })
      this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { bizIds, profile } })
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId,
        actor: this.deps.auth.actor(),
        action: 'avatar.verify',
        target: jobId,
        requestHash: null,
        result: 'verified',
        detail: { bizIds }
      })
      return
    }
    this.deps.repos.jobs.finishStep({ jobId, seq, status: 'unknown', responseSummary: '暂未复核到分身，可能仍在生成' })
    this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
      errorCode: 'WRITE_OUTCOME_UNKNOWN',
      errorMessage: '创建请求已提交，暂时未复核到分身，可能仍在生成'
    })
  }

  private async executeProfileUpdate(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as { profile: string }
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, 1)
    const run = await this.deps.gateway.run(buildAvatarProfileUpdate(input.profile), {
      ...options,
      timeoutMs: 120_000
    })
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      response: run.envelope.data,
      responseSummary: '人设已提交',
      logId: run.logId
    })
    this.deps.repos.jobs.startStep(jobId, 2)
    const check = await this.deps.gateway.run(buildAvatarProfileGet(), options)
    const online = asText(pickDeep(check.envelope.data, ['OnlineProfile', 'online_profile'])) ?? ''
    if (online.trim() === input.profile.trim()) {
      this.deps.repos.jobs.finishStep({ jobId, seq: 2, status: 'succeeded', responseSummary: '线上人设已一致' })
      this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { profile: online } })
    } else {
      this.deps.repos.jobs.finishStep({
        jobId,
        seq: 2,
        status: 'unknown',
        responseSummary: '线上人设尚未更新，可能仍在审核'
      })
      this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
        errorCode: 'WRITE_OUTCOME_UNKNOWN',
        errorMessage: '人设已提交，线上尚未更新，可能仍在审核'
      })
    }
  }

  private async executeVoiceCreate(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as {
      audioPath: string
      format: 'm4a' | 'mp3' | 'wav'
      text: string
    }
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, 1)
    const run = await this.deps.gateway.run(buildAvatarVoiceCreate(input), {
      ...options,
      timeoutMs: 120_000
    })
    const accepted = asBool(pickDeep(run.envelope.data, ['accepted']))
    const objectKey = asText(pickDeep(run.envelope.data, ['tos_object_key', 'tosObjectKey']))
    if (!accepted || !objectKey) throw new AppError('INVALID_RESPONSE', '音色创建未被受理')
    this.deps.repos.jobs.setState(jobId, { tosObjectKey: objectKey })
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      responseSummary: '音色生成已受理',
      logId: run.logId
    })
    this.deps.repos.jobs.startStep(jobId, 2)
    const query = await this.deps.gateway.run(
      { args: ['avatar', 'voice', 'query'], redactedArgs: ['avatar', 'voice', 'query'], category: 'read', label: 'avatar voice query' },
      options
    )
    const matched =
      asNumber(pickDeep(query.envelope.data, ['generate_status', 'generateStatus'])) === 2 &&
      asBool(pickDeep(query.envelope.data, ['has_avatar_voice', 'hasAvatarVoice'])) &&
      asText(pickDeep(query.envelope.data, ['resource_path', 'resourcePath'])) === objectKey
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 2,
      status: matched ? 'succeeded' : 'skipped',
      responseSummary: matched ? '本次音色已生成并匹配' : '生成中，可用「查询音色」继续核对'
    })
    this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { tosObjectKey: objectKey, matched } })
  }

  private async executeScene(jobId: string, type: JobType): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as { scene: PlatformScene; external?: boolean }
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    if (type === 'avatar_biz_activate' && input.external) {
      // 自建服务要求已部署，重新验证一次。
      const info = await this.deps.agent.info()
      const status = await this.deps.gateway.run(buildHighCodePublishStatus(), options)
      const publish = asRecord(pickDeep(status.envelope.data, ['Publish', 'publish']))
      const deployed = asText(pickDeep(publish, ['Status', 'status']))
      if (deployed !== 'DEPLOYED' || !info.exists) {
        throw new AppError('PRECONDITION_FAILED', '自建 Agent 尚未部署成功，不能开通外部服务')
      }
    }
    this.deps.repos.jobs.startStep(jobId, 1)
    const spec =
      type === 'avatar_biz_activate'
        ? buildAvatarBizActivate(input.scene, Boolean(input.external))
        : type === 'avatar_biz_close'
          ? buildAvatarBizClose(input.scene)
          : buildAvatarRuntime(input.scene, Boolean(input.external))
    const run = await this.deps.gateway.run(spec, { ...options, timeoutMs: 60_000 })
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      response: run.envelope.data,
      responseSummary: type === 'avatar_runtime' ? '热切换请求已完成' : '场景变更已提交',
      logId: run.logId
    })
    this.deps.repos.jobs.startStep(jobId, 2)
    const check = await this.deps.gateway.run(buildAvatarBizList(), options)
    const bizIds = [
      ...listFrom(check.envelope.data, ['BizIdList']).map(String),
      ...listFrom(check.envelope.data, ['ExternalBizIdList']).map(String)
    ]
    const sceneBiz: Record<PlatformScene, string> = {
      comment: 'biz_comment',
      format: 'biz_format',
      im_doppe_single_chat: 'biz_chat'
    }
    const expectedPresent = type !== 'avatar_biz_close'
    const present = bizIds.includes(sceneBiz[input.scene])
    const verified = type === 'avatar_runtime' ? true : present === expectedPresent
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 2,
      status: verified ? 'succeeded' : 'unknown',
      responseSummary: verified ? '场景状态已复核' : '场景状态与预期不一致，请稍后重查'
    })
    this.deps.repos.jobs.updateStatus(jobId, verified ? 'succeeded' : 'unknown', {
      result: { bizIds },
      ...(verified ? { errorCode: null, errorMessage: null } : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '场景状态与预期不一致' })
    })
  }

  private async executeCodeUpload(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as { zipPath: string }
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, 1)
    const run = await this.deps.gateway.run(buildHighCodeUpload(input.zipPath), {
      ...options,
      timeoutMs: 120_000
    })
    const artifactUrl = asText(pickDeep(run.envelope.data, ['CodeArtifactURL', 'code_artifact_url']))
    const artifactSha = asText(pickDeep(run.envelope.data, ['CodeArtifactSHA256', 'code_artifact_sha256']))
    if (!artifactUrl) throw new AppError('INVALID_RESPONSE', '代码包上传没有返回 Artifact URL')
    this.deps.repos.jobs.setState(jobId, { artifactUrl, artifactSha })
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      responseSummary: '代码包已上传',
      logId: run.logId
    })
    this.deps.repos.jobs.startStep(jobId, 2)
    const check = await this.deps.gateway.run(
      { args: ['high-code-avatar', 'get'], redactedArgs: ['high-code-avatar', 'get'], category: 'read', label: 'high-code-avatar get' },
      options
    )
    const remote = asText(pickDeep(check.envelope.data, ['CodeArtifactURL', 'code_artifact_url']))
    const verified = Boolean(remote && remote === artifactUrl)
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 2,
      status: verified ? 'succeeded' : 'unknown',
      responseSummary: verified ? '已复核本次代码包' : '暂未复核到本次代码包'
    })
    this.deps.repos.jobs.updateStatus(jobId, verified ? 'succeeded' : 'unknown', {
      result: { artifactUrl, artifactSha },
      ...(verified ? {} : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '暂未复核到本次代码包' })
    })
  }

  private async executeCodePublish(jobId: string): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const input = JSON.parse(String(job.input_json)) as { artifactUrl: string }
    const accountId = this.accountIdOf(job)!
    const account = this.deps.repos.accounts.get(accountId)
    const options = {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account?.authDir ?? null,
      jobId
    }
    this.deps.repos.jobs.startStep(jobId, 1)
    const run = await this.deps.gateway.run(buildHighCodePublishStart(input.artifactUrl), {
      ...options,
      timeoutMs: 60_000
    })
    const version = asText(pickDeep(run.envelope.data, ['Version', 'version']))
    const releaseId = asText(pickDeep(run.envelope.data, ['ReleaseID', 'release_id']))
    this.deps.repos.jobs.setState(jobId, { version, releaseId })
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: 1,
      status: 'succeeded',
      responseSummary: `已开始部署 ${version ?? ''}`,
      logId: run.logId
    })
    this.deps.repos.jobs.startStep(jobId, 2)
    this.deps.repos.jobs.setState(jobId, { deploying: true })
    this.deps.repos.jobs.updateStatus(jobId, 'running', {
      result: { version, releaseId, deployStatus: 'DEPLOYING' }
    })
  }

  private async runReconcile(jobId: string, seq: number): Promise<void> {
    const job = this.deps.repos.jobs.getRaw(jobId)!
    const type = String(job.type) as JobType
    const accountId = this.accountIdOf(job)
    try {
      if (type === 'publish') {
        const input = JSON.parse(String(job.input_json)) as StoredMediaInput
        const since = Number(job.created_at) - 10 * 60 * 1000
        const match = await this.deps.contents.findVideoByTitle(input.text, since)
        if (match) {
          this.deps.repos.publish.update(jobId, { status: 'verified', video_id: match.videoId, verified_at: Date.now() })
          this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { videoId: match.videoId } })
          this.deps.repos.jobs.finishStep({
            jobId,
            seq,
            status: 'succeeded',
            responseSummary: `已核对到作品 ${shortId(match.videoId)}`
          })
        } else {
          this.deps.repos.jobs.finishStep({
            jobId,
            seq,
            status: 'unknown',
            responseSummary: '仍未核对到匹配作品，保持待确认'
          })
          this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
            errorCode: 'WRITE_OUTCOME_UNKNOWN',
            errorMessage: '仍未核对到匹配作品，可能仍在审核'
          })
        }
      } else if (type === 'comment_reply') {
        const input = JSON.parse(String(job.input_json)) as StoredCommentInput
        const found = await this.deps.comments.findReply({
          videoId: input.videoId,
          rootCommentId: input.rootCommentId ?? input.commentId,
          text: input.text,
          author: this.deps.repos.accounts.get(accountId ?? '')?.nickname ?? null
        })
        if (found) {
          this.deps.repos.jobs.updateStatus(jobId, 'succeeded', { result: { commentId: found.commentId } })
          this.deps.repos.jobs.finishStep({
            jobId,
            seq,
            status: 'succeeded',
            responseSummary: `已核对到回复 ${shortId(found.commentId)}`
          })
        } else {
          this.deps.repos.jobs.updateStatus(jobId, 'unknown', {
            errorCode: 'WRITE_OUTCOME_UNKNOWN',
            errorMessage: '未核对到回复，可能仍在审核'
          })
          this.deps.repos.jobs.finishStep({ jobId, seq, status: 'unknown', responseSummary: '未核对到回复' })
        }
      } else if (type === 'avatar_create') {
        await this.verifyAvatar(jobId, accountId!, seq)
      } else if (type === 'avatar_profile_update') {
        const input = JSON.parse(String(job.input_json)) as { profile: string }
        const account = accountId ? this.deps.repos.accounts.get(accountId) : null
        const result = await this.deps.gateway.run(buildAvatarProfileGet(), {
          bin: this.deps.cli.bin(),
          accountId: accountId ?? undefined,
          authDir: account?.authDir ?? null
        })
        const online = asText(pickDeep(result.envelope.data, ['OnlineProfile', 'online_profile'])) ?? ''
        const matched = online.trim() === input.profile.trim()
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: matched ? 'succeeded' : 'unknown',
          responseSummary: matched ? '线上人设与提交内容一致' : '线上人设尚未更新'
        })
        this.deps.repos.jobs.updateStatus(jobId, matched ? 'succeeded' : 'unknown', {
          ...(matched ? {} : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '线上人设尚未更新，可能仍在审核' }),
          result: { online }
        })
      } else if (type === 'avatar_voice_create') {
        const state = this.deps.repos.jobs.getState(jobId)
        const objectKey = typeof state.tosObjectKey === 'string' ? state.tosObjectKey : null
        const account = accountId ? this.deps.repos.accounts.get(accountId) : null
        const result = await this.deps.gateway.run(
          { args: ['avatar', 'voice', 'query'], redactedArgs: ['avatar', 'voice', 'query'], category: 'read', label: 'avatar voice query' },
          { bin: this.deps.cli.bin(), accountId: accountId ?? undefined, authDir: account?.authDir ?? null }
        )
        const matched =
          Boolean(objectKey) &&
          asNumber(pickDeep(result.envelope.data, ['generate_status', 'generateStatus'])) === 2 &&
          asBool(pickDeep(result.envelope.data, ['has_avatar_voice', 'hasAvatarVoice'])) &&
          asText(pickDeep(result.envelope.data, ['resource_path', 'resourcePath'])) === objectKey
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: matched ? 'succeeded' : 'unknown',
          responseSummary: matched ? '本次音色已匹配' : '本次音色尚未生成或未匹配'
        })
        this.deps.repos.jobs.updateStatus(
          jobId,
          matched ? 'succeeded' : 'unknown',
          matched
            ? {}
            : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '音色仍在生成，或 resource_path 与本次 key 不同' }
        )
      } else if (type === 'code_upload') {
        const state = this.deps.repos.jobs.getState(jobId)
        const expected = typeof state.artifactUrl === 'string' ? state.artifactUrl : null
        const account = accountId ? this.deps.repos.accounts.get(accountId) : null
        const result = await this.deps.gateway.run(buildHighCodeGet(), {
          bin: this.deps.cli.bin(),
          accountId: accountId ?? undefined,
          authDir: account?.authDir ?? null
        })
        const remote = asText(pickDeep(result.envelope.data, ['CodeArtifactURL', 'code_artifact_url']))
        const matched = Boolean(expected && remote === expected)
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: matched ? 'succeeded' : 'unknown',
          responseSummary: matched ? '已复核本次代码包' : '未复核到本次代码包'
        })
        this.deps.repos.jobs.updateStatus(
          jobId,
          matched ? 'succeeded' : 'unknown',
          matched
            ? {}
            : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '未复核到本次上传返回的 Artifact URL' }
        )
      } else if (type === 'code_publish') {
        const state = this.deps.repos.jobs.getState(jobId)
        const account = accountId ? this.deps.repos.accounts.get(accountId) : null
        const result = await this.deps.gateway.run(buildHighCodePublishStatus(), {
          bin: this.deps.cli.bin(),
          accountId: accountId ?? undefined,
          authDir: account?.authDir ?? null
        })
        const publish = asRecord(pickDeep(result.envelope.data, ['Publish', 'publish']))
        const deployStatus = asText(pickDeep(publish, ['Status', 'status']))
        const version = asText(pickDeep(result.envelope.data, ['Version', 'version']))
        const releaseId = asText(pickDeep(result.envelope.data, ['ReleaseID', 'release_id']))
        const matched =
          (!state.version || state.version === version) &&
          (!state.releaseId || state.releaseId === releaseId) &&
          deployStatus === 'DEPLOYED'
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: matched ? 'succeeded' : 'unknown',
          responseSummary: matched ? '本次版本已部署' : `部署状态 ${deployStatus ?? '未知'}`
        })
        this.deps.repos.jobs.updateStatus(jobId, matched ? 'succeeded' : 'unknown', {
          result: { version, releaseId, deployStatus },
          ...(matched ? {} : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '本次版本尚未确认部署成功' })
        })
      } else if (
        type === 'avatar_biz_activate' ||
        type === 'avatar_biz_close' ||
        type === 'avatar_runtime'
      ) {
        const input = JSON.parse(String(job.input_json)) as { scene: PlatformScene }
        const account = accountId ? this.deps.repos.accounts.get(accountId) : null
        const result = await this.deps.gateway.run(buildAvatarBizList(), {
          bin: this.deps.cli.bin(),
          accountId: accountId ?? undefined,
          authDir: account?.authDir ?? null
        })
        const ids = [
          ...listFrom(result.envelope.data, ['BizIdList']).map(String),
          ...listFrom(result.envelope.data, ['ExternalBizIdList']).map(String)
        ]
        const sceneBiz: Record<PlatformScene, string> = {
          comment: 'biz_comment',
          format: 'biz_format',
          im_doppe_single_chat: 'biz_chat'
        }
        const present = ids.includes(sceneBiz[input.scene])
        const matched = type === 'avatar_runtime' ? true : present === (type === 'avatar_biz_activate')
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: matched ? 'succeeded' : 'unknown',
          responseSummary: matched ? '场景状态已复核' : '场景状态与预期不一致'
        })
        this.deps.repos.jobs.updateStatus(jobId, matched ? 'succeeded' : 'unknown', {
          result: { bizIds: ids },
          ...(matched ? {} : { errorCode: 'WRITE_OUTCOME_UNKNOWN', errorMessage: '场景状态与预期不一致' })
        })
      } else {
        this.deps.repos.jobs.finishStep({
          jobId,
          seq,
          status: 'skipped',
          responseSummary: '该任务暂无自动对账接口，请查看原始数据'
        })
      }
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId,
        actor: this.deps.auth.actor(),
        action: 'job.reconcile',
        target: jobId,
        requestHash: null,
        result: 'reconciled',
        detail: { type }
      })
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      this.deps.repos.jobs.finishStep({
        jobId,
        seq,
        status: 'unknown',
        errorCode: appError.code,
        errorMessage: `对账失败：${appError.message}`
      })
      throw appError
    }
  }

  // ---------- helpers ----------

  private approve(jobId: string, approvalId: string, echo: unknown, start = true): void {
    const job = this.requireJob(jobId)
    if (String(job.status) !== 'awaiting_approval') {
      throw new AppError('PRECONDITION_FAILED', '任务当前不需要确认')
    }
    const approvalRow = this.deps.repos.jobs.approvals.get(approvalId)
    if (!approvalRow || String(approvalRow.job_id) !== jobId) {
      throw new AppError('APPROVAL_MISMATCH', '确认单与任务不匹配')
    }
    if (String(approvalRow.status) !== 'pending') {
      throw new AppError('APPROVAL_REQUIRED', '确认单已使用')
    }
    if (Number(approvalRow.expires_at) < Date.now()) {
      throw new AppError('APPROVAL_EXPIRED')
    }
    const storedHash = String(approvalRow.payload_hash)
    const jobHash = String(job.payload_hash)
    const echoHash = sha256(canonicalize(echo))
    if (storedHash !== jobHash || echoHash !== storedHash) {
      this.deps.repos.audit.append({
        workspaceId: this.deps.workspaceId(),
        accountId: this.accountIdOf(job),
        actor: this.deps.auth.actor(),
        action: 'approval.reject',
        target: jobId,
        requestHash: storedHash,
        result: 'rejected',
        detail: { reason: 'hash_mismatch' }
      })
      throw new AppError('APPROVAL_MISMATCH', '内容已变更，请重新确认')
    }
    this.deps.repos.jobs.approvals.approve(approvalId)
    this.deps.repos.jobs.updateStatus(jobId, 'queued', { errorCode: null, errorMessage: null })
    this.deps.repos.audit.append({
      workspaceId: this.deps.workspaceId(),
      accountId: this.accountIdOf(job),
      actor: this.deps.auth.actor(),
      action: `job.${String(job.type)}.approve`,
      target: jobId,
      requestHash: storedHash,
      result: 'approved',
      detail: { approvalId }
    })
    if (start) void this.run(jobId)
  }

  private assertIdem(key: string, policy: 'block' | 'warn'): void {
    const existing = this.deps.repos.jobs.findActiveByIdem(key, Date.now() - DAY)
    if (!existing) return
    const status = String(existing.status)
    if (status === 'failed' || status === 'canceled') return
    if (status === 'succeeded' && policy === 'warn') return
    if (['queued', 'running', 'awaiting_approval', 'unknown'].includes(status) || policy === 'block') {
      throw new AppError('PRECONDITION_FAILED', '相同操作在 24 小时内已存在，请先处理原任务')
    }
  }

  private requireJob(jobId: string) {
    const job = this.deps.repos.jobs.getRaw(jobId)
    if (!job) throw new AppError('NOT_FOUND', '任务不存在')
    return job
  }

  private requireMedia(path: string, kind: 'video' | 'image'): MediaInfo {
    if (!isInside(workspaceMediaDir(this.deps.paths, this.deps.workspaceId()), path)) {
      throw new AppError('FILE_INVALID', '素材不在工作区内，请重新选择')
    }
    if (!existsSync(path)) throw new AppError('FILE_INVALID', '素材已被移动或删除，请重新选择')
    const media = this.deps.repos.media.findByPath(path)
    if (!media || media.kind !== kind) throw new AppError('FILE_INVALID', '请重新选择素材')
    return media
  }

  private addSteps(jobId: string, steps: [string, string][]): void {
    steps.forEach(([name, label], index) => {
      this.deps.repos.jobs.addStep({ jobId, seq: index + 1, name, label })
    })
  }

  private approval(jobId: string): ApprovalDto | null {
    return this.deps.repos.jobs.detail(jobId, (id) => this.accountLabel(id))?.approval ?? null
  }

  private accountIdOf(job: Record<string, unknown>): string | null {
    return job.account_id === null || job.account_id === undefined ? null : String(job.account_id)
  }

  private accountLabel(accountId: string | null): string | null {
    if (!accountId) return null
    const account = this.deps.repos.accounts.get(accountId)
    return account?.nickname || account?.label || '未命名账号'
  }

  private stepBySeq(jobId: string, seq: number): JobStep | undefined {
    return this.deps.repos.jobs
      .detail(jobId, (id) => this.accountLabel(id))
      ?.steps.find((step) => step.seq === seq)
  }

  private finishStep(jobId: string, name: string, status: JobStep['status'], response?: unknown): void {
    const detail = this.deps.repos.jobs.detail(jobId, (id) => this.accountLabel(id))
    const step = detail?.steps.find((item) => item.name === name)
    if (!step) return
    this.deps.repos.jobs.finishStep({
      jobId,
      seq: step.seq,
      status,
      ...(response !== undefined ? { response } : {})
    })
  }

  private publishSummary(accountId: string, input: StoredMediaInput, cover: MediaInfo | null): ApprovalSummary {
    const visibility = input.privateStatus === 0 ? '公开' : input.privateStatus === 1 ? '仅自己可见' : '好友可见'
    return {
      title: '确认提交投稿',
      operation: '投稿',
      accountLabel: this.accountLabel(accountId) ?? '当前账号',
      lines: [
        { label: '可见范围', value: visibility },
        { label: '封面', value: cover ? `自定义图片 · ${cover.name}` : input.coverTsp !== undefined ? `视频第 ${input.coverTsp} 秒` : '默认首帧' },
        { label: '下载权限', value: input.downloadType === 1 ? '作者不允许下载' : '允许下载' }
      ],
      content: input.text,
      risks: ['提交后进入平台审核，审核时长不可控', '投稿不可撤回，结果未知时只对账不重发'],
      media: {
        name: input.mediaName,
        bytes: input.bytes,
        sha256Short: input.mediaSha256.slice(0, 12),
        extra: null
      }
    }
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function shortId(id: string): string {
  return id.length > 10 ? `…${id.slice(-8)}` : id
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
