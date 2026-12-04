import { z } from 'zod'

import { IPC, type Channel, type IpcResult } from '../ipc'

export { IPC }
export type { Channel, IpcResult }

import type {
  Account,
  AgentEvent,
  AgentSendInput,
  AgentSendResult,
  AgentThreadDetail,
  AgentThreadSummary,
  AppSettings,
  ApprovalDto,
  AuditEntry,
  AuthStatus,
  AutomationInput,
  AutomationTask,
  AvatarState,
  Bootstrap,
  CliInstallProgress,
  CliStatus,
  CommentPage,
  ContentInput,
  ContentItem,
  ContentKind,
  DashboardData,
  DiagnosticsData,
  HighCodeState,
  HistoryPage,
  JobDetail,
  JobStatus,
  JobSummary,
  JobType,
  MediaInfo,
  MemoryInput,
  MemoryItem,
  ModelConfigInput,
  ModelConfigSummary,
  ModelTestResult,
  RelationPage,
  ReplyDraft,
  SearchKind,
  SearchPage,
  SkillInfo,
  SyncEvent,
  SyncStatus,
  UnixMs,
  UserProfile,
  VideoDetail,
  VideoPage,
  Workspace,
  ZipInspection
} from '../types'

const empty = z.object({}).strict()

export const requestSchemas = {
  [IPC.appBootstrap]: empty,
  [IPC.appOpenExternal]: z.object({ url: z.string().url().startsWith('https://') }).strict(),
  [IPC.appOpenLogs]: empty,
  [IPC.appPickText]: empty,

  [IPC.cliStatus]: empty,
  [IPC.cliReprobe]: z.object({ path: z.string().min(1).optional() }).strict(),
  [IPC.cliUpdateCheck]: empty,
  [IPC.cliUpdate]: empty,
  [IPC.cliInstall]: empty,

  [IPC.authStatus]: z.object({ accountId: z.string().optional() }).strict(),
  [IPC.authBegin]: z.object({ accountId: z.string().optional() }).strict(),
  [IPC.authComplete]: z.object({ sessionId: z.string().min(1) }).strict(),
  [IPC.authCancel]: z.object({ sessionId: z.string().min(1) }).strict(),
  [IPC.authLogout]: z.object({ accountId: z.string().optional() }).strict(),

  [IPC.accountsList]: empty,
  [IPC.accountsCreate]: z
    .object({ label: z.string().min(1).max(40), mode: z.enum(['shared', 'isolated']) })
    .strict(),
  [IPC.accountsSetActive]: z.object({ accountId: z.string().min(1) }).strict(),
  [IPC.accountsRename]: z.object({ accountId: z.string().min(1), label: z.string().min(1).max(40) }).strict(),
  [IPC.accountsRemove]: z
    .object({ accountId: z.string().min(1), deleteAuthDir: z.boolean() })
    .strict(),
  [IPC.accountsProfile]: z.object({ accountId: z.string().optional(), refresh: z.boolean().optional() }).strict(),

  [IPC.workspacesList]: empty,
  [IPC.workspacesCreate]: z.object({ name: z.string().min(1).max(40) }).strict(),
  [IPC.workspacesSetActive]: z.object({ workspaceId: z.string().min(1) }).strict(),
  [IPC.workspacesRemove]: z
    .object({ workspaceId: z.string().min(1), confirmName: z.string().min(1), deleteAuthDir: z.boolean() })
    .strict(),
  [IPC.workspacesExport]: z.object({ workspaceId: z.string().min(1) }).strict(),

  [IPC.mediaPick]: z.object({ kind: z.enum(['video', 'image', 'zip', 'audio']) }).strict(),
  [IPC.mediaInspect]: z
    .object({ path: z.string().min(1), kind: z.enum(['video', 'image', 'zip', 'audio']) })
    .strict(),
  [IPC.mediaList]: z.object({ kind: z.enum(['video', 'image', 'zip', 'audio']).optional() }).strict(),

  [IPC.dashboardGet]: empty,

  [IPC.publishPrepare]: z
    .object({
      videoPath: z.string().min(1),
      coverPath: z.string().min(1).optional(),
      coverTsp: z.number().min(0).optional(),
      text: z.string().min(1).max(1000),
      privateStatus: z.union([z.literal(0), z.literal(1), z.literal(2)]),
      downloadType: z.union([z.literal(0), z.literal(1)]).optional(),
      poiId: z.string().max(64).optional()
    })
    .strict(),
  [IPC.publishApprove]: z
    .object({
      jobId: z.string().min(1),
      approvalId: z.string().min(1),
      echo: z.record(z.unknown())
    })
    .strict(),
  [IPC.publishHistoryForMedia]: z.object({ sha256: z.string().min(16) }).strict(),

  [IPC.contentsList]: z
    .object({
      count: z.number().int().min(1).max(30).optional(),
      maxTime: z.string().regex(/^\d+$/).optional(),
      refresh: z.boolean().optional()
    })
    .strict(),
  [IPC.contentsDetail]: z.object({ videoIds: z.array(z.string().min(1)).min(1).max(20) }).strict(),
  [IPC.contentsText]: z.object({ videoId: z.string().min(1) }).strict(),
  [IPC.contentsExportRelations]: z
    .object({ kind: z.enum(['likes', 'favorites', 'mutuals', 'following']), format: z.enum(['csv', 'json']) })
    .strict(),
  [IPC.contentsRelations]: z
    .object({
      kind: z.enum(['likes', 'favorites', 'mutuals', 'following']),
      count: z.number().int().min(1).max(30).optional(),
      maxTime: z.string().optional(),
      offset: z.number().int().min(0).optional()
    })
    .strict(),

  [IPC.commentsList]: z
    .object({
      videoId: z.string().regex(/^\d+$/),
      pageToken: z.string().regex(/^\d+$/).optional()
    })
    .strict(),
  [IPC.commentsReplies]: z
    .object({
      videoId: z.string().regex(/^\d+$/),
      commentId: z.string().min(1),
      pageToken: z.string().regex(/^\d+$/).optional()
    })
    .strict(),
  [IPC.commentsPrepareReply]: z
    .object({
      videoId: z.string().regex(/^\d+$/),
      commentId: z.string().min(1),
      rootCommentId: z.string().min(1).optional(),
      replyToReplyId: z.string().min(1).optional(),
      text: z.string().min(1).max(2000),
      targetText: z.string(),
      targetAuthor: z.string(),
      videoTitle: z.string()
    })
    .strict(),
  [IPC.commentsApproveReply]: z
    .object({ jobId: z.string().min(1), approvalId: z.string().min(1), echo: z.record(z.unknown()) })
    .strict(),
  [IPC.commentsDrafts]: empty,
  [IPC.commentsSaveDraft]: z
    .object({
      id: z.string().optional(),
      videoId: z.string().regex(/^\d+$/),
      commentId: z.string().min(1),
      rootCommentId: z.string().optional(),
      replyToReplyId: z.string().optional(),
      text: z.string().max(2000),
      targetText: z.string(),
      targetAuthor: z.string()
    })
    .strict(),
  [IPC.commentsDeleteDraft]: z.object({ id: z.string().min(1) }).strict(),

  [IPC.discoverSearch]: z
    .object({
      kind: z.enum(['all', 'video', 'image_text', 'users']),
      keyword: z.string().min(1).max(200),
      count: z.number().int().min(5).max(20).optional(),
      sortType: z.number().int().min(0).max(2).optional(),
      publishTime: z.number().int().min(0).optional(),
      duration: z.string().optional(),
      filter: z.string().optional()
    })
    .strict(),
  [IPC.discoverMore]: z.object({ queryId: z.string().min(1) }).strict(),
  [IPC.discoverQueries]: empty,
  [IPC.discoverResults]: z.object({ queryId: z.string().min(1) }).strict(),
  [IPC.discoverAnnotate]: z
    .object({ resultId: z.string().min(1), mark: z.enum(['saved', 'ignored', 'none']) })
    .strict(),
  [IPC.discoverExport]: z
    .object({ queryId: z.string().min(1), format: z.enum(['csv', 'json']) })
    .strict(),

  [IPC.historyExport]: z.object({ kind: z.enum(['video', 'live', 'comment', 'search']), format: z.enum(['csv', 'json']) }).strict(),
  [IPC.historyList]: z
    .object({
      kind: z.enum(['video', 'live', 'comment', 'search']),
      count: z.number().int().min(1).max(30).optional(),
      cursor: z.string().regex(/^\d+$/).optional(),
      startTime: z.string().regex(/^\d+$/).optional(),
      endTime: z.string().regex(/^\d+$/).optional()
    })
    .strict(),

  [IPC.avatarState]: empty,
  [IPC.avatarCreate]: z
    .object({
      profileMode: z.enum(['ai', 'manual']),
      profile: z.string().max(5000).optional(),
      agreementAccepted: z.boolean().optional()
    })
    .strict(),
  [IPC.avatarContinueAgreement]: z
    .object({ jobId: z.string().min(1), approvalId: z.string().min(1), agreed: z.boolean() })
    .strict(),
  [IPC.avatarUpdateProfile]: z.object({ profile: z.string().min(1).max(5000) }).strict(),
  [IPC.avatarVoiceConfig]: empty,
  [IPC.avatarCreateVoice]: z
    .object({
      audioPath: z.string().min(1),
      format: z.enum(['m4a', 'mp3', 'wav']),
      text: z.string().min(1)
    })
    .strict(),
  [IPC.avatarQueryVoice]: z.object({ tosObjectKey: z.string().optional() }).strict(),
  [IPC.avatarPreviewVoice]: z.object({ input: z.string().min(1).max(500) }).strict(),
  [IPC.avatarActivate]: z
    .object({ scene: z.enum(['comment', 'format', 'im_doppe_single_chat']), external: z.boolean() })
    .strict(),
  [IPC.avatarClose]: z.object({ scene: z.enum(['comment', 'format', 'im_doppe_single_chat']) }).strict(),
  [IPC.avatarSetRuntime]: z
    .object({ scene: z.enum(['comment', 'format', 'im_doppe_single_chat']), external: z.boolean() })
    .strict(),

  [IPC.agentInfo]: empty,
  [IPC.agentDownloadTemplate]: empty,
  [IPC.agentInspect]: z.object({ zipPath: z.string().min(1) }).strict(),
  [IPC.agentUpload]: z.object({ zipPath: z.string().min(1) }).strict(),
  [IPC.agentPublish]: z.object({ artifactId: z.string().min(1) }).strict(),
  [IPC.agentStatus]: z.object({ jobId: z.string().min(1) }).strict(),
  [IPC.agentOpenFolder]: z.object({ path: z.string().min(1) }).strict(),

  [IPC.jobsList]: z
    .object({
      status: z.enum(['queued', 'running', 'awaiting_approval', 'succeeded', 'failed', 'unknown', 'canceled']).optional(),
      type: z.string().optional(),
      accountId: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional()
    })
    .strict(),
  [IPC.jobsDetail]: z.object({ jobId: z.string().min(1) }).strict(),
  [IPC.jobsCancel]: z.object({ jobId: z.string().min(1) }).strict(),
  [IPC.jobsReconcile]: z.object({ jobId: z.string().min(1) }).strict(),
  [IPC.jobsRetry]: z.object({ jobId: z.string().min(1) }).strict(),
  [IPC.jobsRaw]: z.object({ jobId: z.string().min(1) }).strict(),
  [IPC.jobsAudit]: z
    .object({
      limit: z.number().int().min(1).max(500).optional(),
      accountId: z.string().optional(),
      action: z.string().optional(),
      result: z.string().optional()
    })
    .strict(),
  [IPC.jobsAuditExport]: z.object({ format: z.enum(['csv', 'json']) }).strict(),

  [IPC.settingsGet]: empty,
  [IPC.settingsUpdate]: z
    .object({
      cliPath: z.string().nullable().optional(),
      requestRatePerSecond: z.number().int().min(1).max(5).optional(),
      rawRetentionDays: z.number().int().min(0).max(3650).optional(),
      demoMode: z.boolean().optional(),
      theme: z.enum(['system', 'light', 'dark']).optional(),
      sidebarCollapsed: z.boolean().optional()
    })
    .strict(),
  [IPC.settingsDiagnostics]: empty,
  [IPC.settingsExportDiagnostics]: empty,
  [IPC.settingsClearCache]: z.object({ scope: z.enum(['responses', 'all']) }).strict(),
  [IPC.settingsExportWorkspace]: z.object({ workspaceId: z.string().min(1) }).strict(),
  [IPC.settingsDeleteWorkspace]: z
    .object({ workspaceId: z.string().min(1), confirmName: z.string().min(1), deleteAuthDir: z.boolean() })
    .strict(),

  [IPC.syncStatus]: empty,
  [IPC.syncRefresh]: z
    .object({ force: z.boolean().optional(), includeComments: z.boolean().optional() })
    .strict(),

  [IPC.chatThreads]: empty,
  [IPC.chatThread]: z.object({ threadId: z.string().min(1) }).strict(),
  [IPC.chatSend]: z
    .object({
      threadId: z.string().min(1).optional(),
      text: z.string().min(1).max(8000),
      modelId: z.string().min(1).optional(),
      accountId: z.string().min(1).optional(),
      attachments: z
        .array(
          z
            .object({ path: z.string().min(1), name: z.string().min(1).max(200), kind: z.literal('image') })
            .strict()
        )
        .max(4)
        .optional()
    })
    .strict(),
  [IPC.chatCancel]: z.object({ runId: z.string().min(1) }).strict(),
  [IPC.chatDelete]: z.object({ threadId: z.string().min(1) }).strict(),
  [IPC.chatModels]: empty,
  [IPC.chatModelSave]: z
    .object({
      id: z.string().min(1).optional(),
      provider: z.enum(['openai', 'anthropic', 'gemini', 'deepseek', 'qwen', 'zhipu', 'custom']),
      label: z.string().min(1).max(60),
      baseUrl: z.string().url(),
      model: z.string().min(1).max(120),
      apiKey: z.string().min(1).max(500).optional(),
      isDefault: z.boolean().optional(),
      tools: z.boolean().optional()
    })
    .strict(),
  [IPC.chatModelRemove]: z.object({ id: z.string().min(1) }).strict(),
  [IPC.chatModelTest]: z.object({ id: z.string().min(1) }).strict(),
  [IPC.chatSkills]: empty,

  [IPC.contentList]: z.object({ kind: z.enum(['idea', 'topic', 'script', 'draft', 'plan']).optional() }).strict(),
  [IPC.contentSave]: z
    .object({
      id: z.string().min(1).optional(),
      kind: z.enum(['idea', 'topic', 'script', 'draft', 'plan']),
      title: z.string().max(200),
      body: z.string().max(20000),
      status: z.enum(['idea', 'draft', 'ready', 'published', 'archived']).optional(),
      source: z.string().max(40).optional(),
      meta: z.record(z.unknown()).optional()
    })
    .strict(),
  [IPC.contentRemove]: z.object({ id: z.string().min(1) }).strict(),

  [IPC.memoryList]: z.object({ accountId: z.string().optional() }).strict(),
  [IPC.memorySave]: z
    .object({
      id: z.string().min(1).optional(),
      kind: z.enum(['fact', 'user', 'inference']),
      category: z.string().max(40).optional(),
      content: z.string().min(1).max(2000),
      source: z.string().max(40).optional(),
      confidence: z.number().min(0).max(1).optional()
    })
    .strict(),
  [IPC.memoryRemove]: z.object({ id: z.string().min(1) }).strict(),
  [IPC.memoryClear]: empty,

  [IPC.automationList]: empty,
  [IPC.automationSave]: z
    .object({
      id: z.string().min(1).optional(),
      name: z.string().min(1).max(60),
      kind: z.enum(['sync', 'agent']),
      intervalMinutes: z.number().int().min(5).max(10080),
      prompt: z.string().max(4000).nullable().optional(),
      enabled: z.boolean().optional()
    })
    .strict(),
  [IPC.automationRemove]: z.object({ id: z.string().min(1) }).strict(),
  [IPC.automationRun]: z.object({ id: z.string().min(1) }).strict()
} satisfies Record<Channel, z.ZodTypeAny>

export type SchemaFor<C extends Channel> = (typeof requestSchemas)[C]
export type RequestOf<C extends Channel> = z.infer<SchemaFor<C>>

export interface LoginSession {
  sessionId: string
  status: 'pending' | 'logged_in' | 'expired'
  qrImageDataUrl: string | null
  message: string | null
  expiresAt: UnixMs
  retryAfterMs: number
  account: Account | null
}

export interface PublishPrepareResult {
  jobId: string
  approval: ApprovalDto
  duplicate: { publishedAt: UnixMs; videoId: string | null } | null
}

export interface CommentPrepareResult {
  jobId: string
  approval: ApprovalDto
}

export interface JobActionResult {
  jobId: string
  status: JobStatus
}


export interface SearchQueryRow {
  id: string
  kind: SearchKind
  keyword: string
  total: number
  hasMore: boolean
  createdAt: UnixMs
}

export interface ExportResult {
  path: string
  rows: number
}

export interface DiscoverExportResult extends ExportResult {}

export interface RawJobResponse {
  jobId: string
  steps: { seq: number; name: string; request: string | null; response: string | null; logId: string | null }[]
  truncated: boolean
}

export interface VoiceConfigResult {
  recordText: string
  previewText: string | null
}

export interface VoicePreviewResult {
  audioUrl: string | null
  message: string | null
}

export interface DownloadResult {
  path: string
  directory: string
}

export interface AgentStatusResult {
  jobId: string
  status: JobStatus
  deployStatus: string | null
  version: string | null
  releaseId: string
  message: string | null
  canSwitch: boolean
}

export type Unwrapped<C extends Channel> =
  C extends typeof IPC.appBootstrap
    ? Bootstrap
    : C extends typeof IPC.cliStatus
      ? CliStatus
      : C extends typeof IPC.cliReprobe
        ? CliStatus
        : C extends typeof IPC.cliUpdateCheck
          ? { current: string | null; latest: string | null; updateAvailable: boolean; note: string }
          : C extends typeof IPC.cliUpdate
            ? { status: JobStatus; version: string | null; message: string }
            : C extends typeof IPC.authStatus
              ? AuthStatus
              : C extends typeof IPC.authBegin
                ? LoginSession
                : C extends typeof IPC.authComplete
                  ? LoginSession
                  : C extends typeof IPC.authCancel
                    ? { canceled: boolean }
                    : C extends typeof IPC.authLogout
                      ? { jobId: string; verified: boolean }
                      : C extends typeof IPC.accountsList
                        ? Account[]
                        : C extends typeof IPC.accountsCreate
                          ? Account
                          : C extends typeof IPC.accountsSetActive
                            ? { accountId: string }
                            : C extends typeof IPC.accountsRename
                              ? Account
                              : C extends typeof IPC.accountsRemove
                                ? { removed: boolean }
                                : C extends typeof IPC.accountsProfile
                                  ? UserProfile
                                  : C extends typeof IPC.workspacesList
                                    ? Workspace[]
                                    : C extends typeof IPC.workspacesCreate
                                      ? Workspace
                                      : C extends typeof IPC.workspacesSetActive
                                        ? { workspaceId: string }
                                        : C extends typeof IPC.workspacesRemove
                                          ? { removed: boolean }
                                          : C extends typeof IPC.workspacesExport
                                            ? ExportResult
                                            : C extends typeof IPC.mediaPick
                                              ? MediaInfo | null
                                              : C extends typeof IPC.mediaInspect
                                                ? MediaInfo
                                                : C extends typeof IPC.dashboardGet
                                                  ? DashboardData
                                                  : C extends typeof IPC.publishPrepare
                                                    ? PublishPrepareResult
                                                    : C extends typeof IPC.publishApprove
                                                      ? JobActionResult
                                                      : C extends typeof IPC.publishHistoryForMedia
                                                        ? { publishedAt: UnixMs; videoId: string | null; status: string }[]
                                                        : C extends typeof IPC.contentsList
                                                          ? VideoPage
                                                          : C extends typeof IPC.contentsDetail
                                                            ? VideoDetail[]
                                                            : C extends typeof IPC.contentsText
                                                              ? { videoId: string; text: string | null }
                                                              : C extends typeof IPC.contentsExportRelations
                                                                ? ExportResult
                                                                : C extends typeof IPC.contentsRelations
                                                                  ? RelationPage
                                                                : C extends typeof IPC.commentsList
                                                                  ? CommentPage
                                                                  : C extends typeof IPC.commentsReplies
                                                                    ? CommentPage
                                                                    : C extends typeof IPC.commentsPrepareReply
                                                                      ? CommentPrepareResult
                                                                      : C extends typeof IPC.commentsApproveReply
                                                                        ? JobActionResult
                                                                        : C extends typeof IPC.commentsDrafts
                                                                          ? ReplyDraft[]
                                                                          : C extends typeof IPC.commentsSaveDraft
                                                                            ? ReplyDraft
                                                                            : C extends typeof IPC.commentsDeleteDraft
                                                                              ? { removed: boolean }
                                                                              : C extends typeof IPC.discoverSearch
                                                                                ? SearchPage
                                                                                : C extends typeof IPC.discoverMore
                                                                                  ? SearchPage
                                                                                  : C extends typeof IPC.discoverQueries
                                                                                    ? SearchQueryRow[]
                                                                                    : C extends typeof IPC.discoverResults
                                                                                      ? SearchPage
                                                                                      : C extends typeof IPC.discoverAnnotate
                                                                                        ? { resultId: string; mark: string | null }
                                                                                        : C extends typeof IPC.discoverExport
                                                                                          ? DiscoverExportResult
                                                                                          : C extends typeof IPC.historyExport
                                                                                            ? ExportResult
                                                                                            : C extends typeof IPC.historyList
                                                                                              ? HistoryPage
                                                                                            : C extends typeof IPC.avatarState
                                                                                              ? AvatarState
                                                                                              : C extends typeof IPC.avatarCreate
                                                                                                ? { jobId: string; status: JobStatus; approval: ApprovalDto | null; agreementRequired: boolean }
                                                                                                : C extends typeof IPC.avatarContinueAgreement
                                                                                                  ? JobActionResult
                                                                                                  : C extends typeof IPC.avatarUpdateProfile
                                                                                                    ? JobActionResult
                                                                                                    : C extends typeof IPC.avatarVoiceConfig
                                                                                                      ? VoiceConfigResult
                                                                                                      : C extends typeof IPC.avatarCreateVoice
                                                                                                        ? JobActionResult
                                                                                                        : C extends typeof IPC.avatarQueryVoice
                                                                                                          ? { state: AvatarState['voice']; matched: boolean }
                                                                                                          : C extends typeof IPC.avatarPreviewVoice
                                                                                                            ? VoicePreviewResult
                                                                                                            : C extends typeof IPC.avatarActivate
                                                                                                              ? JobActionResult
                                                                                                              : C extends typeof IPC.avatarClose
                                                                                                                ? JobActionResult
                                                                                                                : C extends typeof IPC.avatarSetRuntime
                                                                                                                  ? JobActionResult
                                                                                                                  : C extends typeof IPC.agentInfo
                                                                                                                    ? HighCodeState
                                                                                                                    : C extends typeof IPC.agentDownloadTemplate
                                                                                                                      ? DownloadResult
                                                                                                                      : C extends typeof IPC.agentInspect
                                                                                                                        ? ZipInspection
                                                                                                                        : C extends typeof IPC.agentUpload
                                                                                                                          ? JobActionResult & { inspection: ZipInspection }
                                                                                                                          : C extends typeof IPC.agentPublish
                                                                                                                            ? JobActionResult
                                                                                                                            : C extends typeof IPC.agentStatus
                                                                                                                              ? AgentStatusResult
                                                                                                                              : C extends typeof IPC.agentOpenFolder
                                                                                                                                ? { opened: boolean }
                                                                                                                                : C extends typeof IPC.jobsList
                                                                                                                                  ? JobSummary[]
                                                                                                                                  : C extends typeof IPC.jobsDetail
                                                                                                                                    ? JobDetail
                                                                                                                                    : C extends typeof IPC.jobsCancel
                                                                                                                                      ? JobActionResult
                                                                                                                                      : C extends typeof IPC.jobsReconcile
                                                                                                                                        ? JobDetail
                                                                                                                                        : C extends typeof IPC.jobsRetry
                                                                                                                                          ? JobActionResult
                                                                                                                                          : C extends typeof IPC.jobsRaw
                                                                                                                                            ? RawJobResponse
                                                                                                                                            : C extends typeof IPC.jobsAudit
                                                                                                                                              ? AuditEntry[]
                                                                                                                                              : C extends typeof IPC.jobsAuditExport
                                                                                                                                                ? ExportResult
                                                                                                                                                : C extends typeof IPC.settingsGet
                                                                                                                                                  ? AppSettings
                                                                                                                                                  : C extends typeof IPC.settingsUpdate
                                                                                                                                                    ? AppSettings
                                                                                                                                                    : C extends typeof IPC.settingsDiagnostics
                                                                                                                                                      ? DiagnosticsData
                                                                                                                                                      : C extends typeof IPC.settingsClearCache
                                                                                                                                                        ? { cleared: number }
                                                                                                                                                        : C extends typeof IPC.settingsExportWorkspace
                                                                                                                                                          ? ExportResult
                                                                                                                                                          : C extends typeof IPC.settingsDeleteWorkspace
                                                                                                                                                            ? { removed: boolean }
                                                                                                                                                            : never

/** Preload 暴露给渲染层的白名单 API。 */
export interface WbApi {
  app: {
    bootstrap(): Promise<IpcResult<Bootstrap>>
    openExternal(input: { url: string }): Promise<IpcResult<{ opened: boolean }>>
    openLogs(): Promise<IpcResult<{ opened: boolean }>>
    pickText(): Promise<IpcResult<{ name: string; content: string } | null>>
  }
  cli: {
    status(): Promise<IpcResult<CliStatus>>
    reprobe(input?: { path?: string }): Promise<IpcResult<CliStatus>>
    updateCheck(): Promise<IpcResult<{ current: string | null; latest: string | null; updateAvailable: boolean; note: string }>>
    update(): Promise<IpcResult<{ status: JobStatus; version: string | null; message: string }>>
    install(): Promise<IpcResult<CliStatus>>
    onInstallProgress(callback: (progress: CliInstallProgress) => void): () => void
    onStatusChange(callback: (status: CliStatus) => void): () => void
  }
  auth: {
    status(input?: { accountId?: string }): Promise<IpcResult<AuthStatus>>
    begin(input?: { accountId?: string }): Promise<IpcResult<LoginSession>>
    complete(input: { sessionId: string }): Promise<IpcResult<LoginSession>>
    cancel(input: { sessionId: string }): Promise<IpcResult<{ canceled: boolean }>>
    logout(input?: { accountId?: string }): Promise<IpcResult<{ jobId: string; verified: boolean }>>
  }
  accounts: {
    list(): Promise<IpcResult<Account[]>>
    create(input: { label: string; mode: 'shared' | 'isolated' }): Promise<IpcResult<Account>>
    setActive(input: { accountId: string }): Promise<IpcResult<{ accountId: string }>>
    rename(input: { accountId: string; label: string }): Promise<IpcResult<Account>>
    remove(input: { accountId: string; deleteAuthDir: boolean }): Promise<IpcResult<{ removed: boolean }>>
    profile(input?: { accountId?: string; refresh?: boolean }): Promise<IpcResult<UserProfile>>
  }
  workspaces: {
    list(): Promise<IpcResult<Workspace[]>>
    create(input: { name: string }): Promise<IpcResult<Workspace>>
    setActive(input: { workspaceId: string }): Promise<IpcResult<{ workspaceId: string }>>
    remove(input: { workspaceId: string; confirmName: string; deleteAuthDir: boolean }): Promise<IpcResult<{ removed: boolean }>>
    export(input: { workspaceId: string }): Promise<IpcResult<ExportResult>>
  }
  media: {
    pick(input: { kind: 'video' | 'image' | 'zip' | 'audio' }): Promise<IpcResult<MediaInfo | null>>
    inspect(input: { path: string; kind: 'video' | 'image' | 'zip' | 'audio' }): Promise<IpcResult<MediaInfo>>
    list(input?: { kind?: 'video' | 'image' | 'zip' | 'audio' }): Promise<IpcResult<MediaInfo[]>>
  }
  dashboard: {
    get(): Promise<IpcResult<DashboardData>>
  }
  publish: {
    prepare(input: {
      videoPath: string
      coverPath?: string
      coverTsp?: number
      text: string
      privateStatus: 0 | 1 | 2
      downloadType?: 0 | 1
      poiId?: string
    }): Promise<IpcResult<PublishPrepareResult>>
    approve(input: { jobId: string; approvalId: string; echo: Record<string, unknown> }): Promise<IpcResult<JobActionResult>>
    historyForMedia(input: { sha256: string }): Promise<IpcResult<{ publishedAt: UnixMs; videoId: string | null; status: string }[]>>
  }
  contents: {
    list(input?: { count?: number; maxTime?: string; refresh?: boolean }): Promise<IpcResult<VideoPage>>
    detail(input: { videoIds: string[] }): Promise<IpcResult<VideoDetail[]>>
    text(input: { videoId: string }): Promise<IpcResult<{ videoId: string; text: string | null }>>
    relations(input: {
      kind: 'likes' | 'favorites' | 'mutuals' | 'following'
      count?: number
      maxTime?: string
      offset?: number
    }): Promise<IpcResult<RelationPage>>
    exportRelations(input: {
      kind: 'likes' | 'favorites' | 'mutuals' | 'following'
      format: 'csv' | 'json'
    }): Promise<IpcResult<ExportResult>>
  }
  comments: {
    list(input: { videoId: string; pageToken?: string }): Promise<IpcResult<CommentPage>>
    replies(input: { videoId: string; commentId: string; pageToken?: string }): Promise<IpcResult<CommentPage>>
    prepareReply(input: {
      videoId: string
      commentId: string
      rootCommentId?: string
      replyToReplyId?: string
      text: string
      targetText: string
      targetAuthor: string
      videoTitle: string
    }): Promise<IpcResult<CommentPrepareResult>>
    approveReply(input: { jobId: string; approvalId: string; echo: Record<string, unknown> }): Promise<IpcResult<JobActionResult>>
    drafts(): Promise<IpcResult<ReplyDraft[]>>
    saveDraft(input: {
      id?: string
      videoId: string
      commentId: string
      rootCommentId?: string
      replyToReplyId?: string
      text: string
      targetText: string
      targetAuthor: string
    }): Promise<IpcResult<ReplyDraft>>
    deleteDraft(input: { id: string }): Promise<IpcResult<{ removed: boolean }>>
  }
  discover: {
    search(input: {
      kind: SearchKind
      keyword: string
      count?: number
      sortType?: number
      publishTime?: number
      duration?: string
      filter?: string
    }): Promise<IpcResult<SearchPage>>
    more(input: { queryId: string }): Promise<IpcResult<SearchPage>>
    queries(): Promise<IpcResult<SearchQueryRow[]>>
    results(input: { queryId: string }): Promise<IpcResult<SearchPage>>
    annotate(input: { resultId: string; mark: 'saved' | 'ignored' | 'none' }): Promise<IpcResult<{ resultId: string; mark: string | null }>>
    export(input: { queryId: string; format: 'csv' | 'json' }): Promise<IpcResult<DiscoverExportResult>>
  }
  history: {
    list(input: {
      kind: 'video' | 'live' | 'comment' | 'search'
      count?: number
      cursor?: string
      startTime?: string
      endTime?: string
    }): Promise<IpcResult<HistoryPage>>
    export(input: { kind: 'video' | 'live' | 'comment' | 'search'; format: 'csv' | 'json' }): Promise<IpcResult<ExportResult>>
  }
  avatar: {
    state(): Promise<IpcResult<AvatarState>>
    create(input: { profileMode: 'ai' | 'manual'; profile?: string; agreementAccepted?: boolean }): Promise<IpcResult<{ jobId: string; status: JobStatus; approval: ApprovalDto | null; agreementRequired: boolean }>>
    continueAgreement(input: { jobId: string; approvalId: string; agreed: boolean }): Promise<IpcResult<JobActionResult>>
    updateProfile(input: { profile: string }): Promise<IpcResult<JobActionResult>>
    voiceConfig(): Promise<IpcResult<VoiceConfigResult>>
    createVoice(input: { audioPath: string; format: 'm4a' | 'mp3' | 'wav'; text: string }): Promise<IpcResult<JobActionResult>>
    queryVoice(input: { tosObjectKey?: string }): Promise<IpcResult<{ state: AvatarState['voice']; matched: boolean }>>
    previewVoice(input: { input: string }): Promise<IpcResult<VoicePreviewResult>>
    activate(input: { scene: 'comment' | 'format' | 'im_doppe_single_chat'; external: boolean }): Promise<IpcResult<JobActionResult>>
    close(input: { scene: 'comment' | 'format' | 'im_doppe_single_chat' }): Promise<IpcResult<JobActionResult>>
    setRuntime(input: { scene: 'comment' | 'format' | 'im_doppe_single_chat'; external: boolean }): Promise<IpcResult<JobActionResult>>
  }
  agent: {
    info(): Promise<IpcResult<HighCodeState>>
    downloadTemplate(): Promise<IpcResult<DownloadResult>>
    inspect(input: { zipPath: string }): Promise<IpcResult<ZipInspection>>
    upload(input: { zipPath: string }): Promise<IpcResult<JobActionResult & { inspection: ZipInspection }>>
    publish(input: { artifactId: string }): Promise<IpcResult<JobActionResult>>
    status(input: { jobId: string }): Promise<IpcResult<AgentStatusResult>>
    openFolder(input: { path: string }): Promise<IpcResult<{ opened: boolean }>>
  }
  jobs: {
    list(input?: { status?: JobStatus; type?: JobType; accountId?: string; limit?: number }): Promise<IpcResult<JobSummary[]>>
    detail(input: { jobId: string }): Promise<IpcResult<JobDetail>>
    cancel(input: { jobId: string }): Promise<IpcResult<JobActionResult>>
    reconcile(input: { jobId: string }): Promise<IpcResult<JobDetail>>
    retry(input: { jobId: string }): Promise<IpcResult<JobActionResult>>
    raw(input: { jobId: string }): Promise<IpcResult<RawJobResponse>>
    audit(input?: { limit?: number; accountId?: string; action?: string; result?: string }): Promise<IpcResult<AuditEntry[]>>
    auditExport(input: { format: 'csv' | 'json' }): Promise<IpcResult<ExportResult>>
  }
  settings: {
    get(): Promise<IpcResult<AppSettings>>
    update(input: Partial<AppSettings>): Promise<IpcResult<AppSettings>>
    diagnostics(): Promise<IpcResult<DiagnosticsData>>
    exportDiagnostics(): Promise<IpcResult<ExportResult>>
    clearCache(input: { scope: 'responses' | 'all' }): Promise<IpcResult<{ cleared: number }>>
    exportWorkspace(input: { workspaceId: string }): Promise<IpcResult<ExportResult>>
    deleteWorkspace(input: { workspaceId: string; confirmName: string; deleteAuthDir: boolean }): Promise<IpcResult<{ removed: boolean }>>
  }
  sync: {
    status(): Promise<IpcResult<SyncStatus>>
    refresh(input?: { force?: boolean; includeComments?: boolean }): Promise<IpcResult<SyncStatus>>
    onEvent(callback: (event: SyncEvent) => void): () => void
  }
  chat: {
    threads(): Promise<IpcResult<AgentThreadSummary>>
    thread(input: { threadId: string }): Promise<IpcResult<AgentThreadDetail>>
    send(input: AgentSendInput): Promise<IpcResult<AgentSendResult>>
    cancel(input: { runId: string }): Promise<IpcResult<{ canceled: boolean }>>
    remove(input: { threadId: string }): Promise<IpcResult<{ removed: boolean }>>
    models(): Promise<IpcResult<{ models: ModelConfigSummary[]; defaultModelId: string | null }>>
    saveModel(input: ModelConfigInput): Promise<IpcResult<ModelConfigSummary>>
    removeModel(input: { id: string }): Promise<IpcResult<{ removed: boolean }>>
    testModel(input: { id: string }): Promise<IpcResult<ModelTestResult>>
    skills(): Promise<IpcResult<SkillInfo[]>>
    onEvent(callback: (event: AgentEvent) => void): () => void
  }
  content: {
    list(input?: { kind?: ContentKind }): Promise<IpcResult<ContentItem[]>>
    save(input: ContentInput): Promise<IpcResult<ContentItem>>
    remove(input: { id: string }): Promise<IpcResult<{ removed: boolean }>>
  }
  memory: {
    list(input?: { accountId?: string }): Promise<IpcResult<MemoryItem[]>>
    save(input: MemoryInput): Promise<IpcResult<MemoryItem>>
    remove(input: { id: string }): Promise<IpcResult<{ removed: boolean }>>
    clear(): Promise<IpcResult<{ cleared: number }>>
  }
  automation: {
    list(): Promise<IpcResult<AutomationTask[]>>
    save(input: AutomationInput): Promise<IpcResult<AutomationTask>>
    remove(input: { id: string }): Promise<IpcResult<{ removed: boolean }>>
    run(input: { id: string }): Promise<IpcResult<{ started: boolean }>>
  }
}

declare global {
  interface Window {
    wb: WbApi
  }
}
