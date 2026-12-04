/** Unix 毫秒时间戳。领域层禁止使用 Date。 */
export type UnixMs = number

export type JobStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'succeeded'
  | 'failed'
  | 'unknown'
  | 'canceled'

export type JobType =
  | 'publish'
  | 'comment_reply'
  | 'avatar_create'
  | 'avatar_profile_update'
  | 'avatar_voice_create'
  | 'avatar_biz_activate'
  | 'avatar_biz_close'
  | 'avatar_runtime'
  | 'code_upload'
  | 'code_publish'
  | 'logout'
  | 'cli_update'

export type StepStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'unknown' | 'skipped'

export type PlatformScene = 'comment' | 'format' | 'im_doppe_single_chat'

export interface Workspace {
  id: string
  name: string
  createdAt: UnixMs
}

export interface Account {
  id: string
  workspaceId: string
  label: string
  openId: string | null
  openIdMasked: string | null
  nickname: string | null
  avatarUrl: string | null
  authDir: string | null
  authMode: 'shared' | 'isolated' | 'system'
  loggedIn: boolean
  credentialStatus: string | null
  missingScopes: string[]
  reauthorizationRequired: boolean
  lastCheckedAt: UnixMs | null
  uniqueId?: string | null
  signature?: string | null
  followerCount?: number | null
  followingCount?: number | null
  totalFavorited?: number | null
  awemeCount?: number | null
  syncedAt?: UnixMs | null
  createdAt: UnixMs
}

export interface AuthStatus {
  loggedIn: boolean
  credentialStatus: string | null
  expiresAt: UnixMs | null
  tokenExpired: boolean
  scopeInsufficient: boolean
  missingScopes: string[]
  reauthorizationRequired: boolean
  message: string | null
}

export interface UserProfile {
  nickname: string | null
  avatarUrl: string | null
  openId: string | null
  openIdMasked: string | null
  uniqueId: string | null
  signature: string | null
  followerCount: number | null
  followingCount?: number | null
  totalFavorited?: number | null
  awemeCount?: number | null
}

export type SyncState = 'idle' | 'running' | 'ready' | 'error' | 'not_logged_in'

export interface SyncStatus {
  state: SyncState
  lastSyncedAt: UnixMs | null
  lastError: string | null
  videoCount: number
  remoteVideoCount: number | null
  profileSyncedAt: UnixMs | null
}

export interface SyncEvent {
  state: SyncState
  message: string
  progress: number | null
  status: SyncStatus
}

export type CliSource = 'settings' | 'managed' | 'env' | 'path' | 'default' | 'demo' | null

export interface CliInstallProgress {
  stage: 'resolve' | 'download' | 'verify' | 'extract' | 'install' | 'probe' | 'done' | 'error'
  message: string
  percent: number | null
  version: string | null
  error: string | null
}

export interface CliCandidate {
  path: string
  version: string | null
  source: Exclude<CliSource, null>
}

export interface CliStatus {
  found: boolean
  path: string | null
  version: string | null
  latestVersion: string | null
  source: CliSource
  platform: string
  arch: string
  demo: boolean
  writesEnabled: boolean
  writeDisabledReason: 'not_found' | 'outdated' | 'schema_unsupported' | 'schema_unknown' | null
  schemaVersion: string | null
  fingerprint: string | null
  missingCommands: string[]
  unadaptedCommands: string[]
  checkedAt: UnixMs
  probeState: 'pending' | 'ready' | 'error'
  error: string | null
  candidates: CliCandidate[]
}

export interface MediaInfo {
  id: string
  name: string
  path: string
  kind: 'video' | 'image' | 'zip' | 'audio'
  bytes: number
  sha256: string
  width: number | null
  height: number | null
  durationMs: number | null
  createdAt: UnixMs
}

export interface VideoSummary {
  videoId: string
  title: string
  coverUrl: string | null
  createTime: UnixMs | null
  durationMs: number | null
  mediaType: 'video' | 'image' | 'unknown'
  stats: { digg: number; comment: number; share: number; play: number | null; collect?: number | null }
  authorName: string | null
  isPrivate: boolean | null
  shareUrl?: string | null
  description?: string | null
  caption?: string | null
  syncedAt?: UnixMs
}

export interface VideoDetail extends VideoSummary {
  description: string | null
  text: string | null
}

export interface VideoPage {
  items: VideoSummary[]
  /** 下一页的 MaxTime 原样字符串；null 表示没有更多。 */
  nextMaxTime: string | null
  hasMore: boolean
}

export interface CommentUser {
  nickname: string | null
  avatarUrl: string | null
  userId: string | null
}

export interface CommentItem {
  commentId: string
  parentId: string | null
  videoId: string
  text: string
  createTime: UnixMs | null
  user: CommentUser
  replyCount: number
  hasReplies: boolean
}

export interface CommentPage {
  items: CommentItem[]
  nextPageToken: string | null
  hasMore: boolean
}

export type SearchKind = 'all' | 'video' | 'image_text' | 'users'

export interface SearchResultItem {
  id: string
  itemType: 'video' | 'live' | 'image_text' | 'user'
  rank: number
  title: string
  authorName: string | null
  authorAvatar: string | null
  authorId: string | null
  coverUrl: string | null
  diggCount: number | null
  createTime: UnixMs | null
  durationMs: number | null
  mark: 'saved' | 'ignored' | null
}

export interface SearchPage {
  queryId: string
  kind: SearchKind
  keyword: string
  items: SearchResultItem[]
  nextCursor: string | null
  hasMore: boolean
  total: number
}

export type HistoryKind = 'video' | 'live' | 'comment' | 'search'

export interface HistoryItem {
  id: string
  kind: HistoryKind
  title: string
  coverUrl: string | null
  videoId: string | null
  authorName: string | null
  occurredAt: number | null
  unitNote: string | null
  rawTime: string | null
}

export interface HistoryPage {
  items: HistoryItem[]
  nextCursor: string | null
  hasMore: boolean
  unitNote: string
}

export interface RelationUser {
  userId: string | null
  nickname: string | null
  avatarUrl: string | null
  authorized: boolean
  followedAt?: UnixMs
}

export interface RelationPage {
  kind: 'likes' | 'favorites' | 'mutuals' | 'following'
  videos: VideoSummary[]
  users: RelationUser[]
  nextCursor: string | null
  nextOffset: number | null
  hasMore: boolean
  unitNote: string
}

export interface AvatarBiz {
  id: string
  name: string
  scene: PlatformScene | null
  external: boolean
}

export interface AvatarVoiceState {
  generateStatus: number | null
  hasAvatarVoice: boolean | null
  resourcePath: string | null
  generating: boolean
}

export interface HighCodeState {
  exists: boolean
  templateUrl: string | null
  templateUrlExpiresAt: UnixMs | null
  artifactUrl: string | null
  artifactSha256: string | null
  version: string | null
  releaseId: string | null
  deployStatus: string | null
  deployMessage: string | null
}

export interface AvatarState {
  hasAvatar: boolean | null
  bizList: AvatarBiz[] | null
  externalBizIds: string[]
  profile: string | null
  voice: AvatarVoiceState | null
  highCode: HighCodeState | null
  errors: { area: string; message: string }[]
  fetchedAt: UnixMs
}

export interface ZipEntry {
  name: string
  size: number
  dir: boolean
}

export interface ZipInspection {
  path: string
  name: string
  bytes: number
  sha256: string
  entries: ZipEntry[]
  problems: string[]
  warnings: string[]
  ok: boolean
  totalUncompressed: number
}

export interface ApprovalSummary {
  title: string
  operation: string
  accountLabel: string
  lines: { label: string; value: string }[]
  content: string | null
  risks: string[]
  media: { name: string; bytes: number; sha256Short: string; extra: string | null } | null
}

export interface ApprovalDto {
  id: string
  jobId: string
  payloadHash: string
  summary: ApprovalSummary
  approvedAt: UnixMs | null
  expiresAt: UnixMs
}

export interface JobSummary {
  id: string
  type: JobType
  title: string
  status: JobStatus
  accountId: string | null
  accountLabel: string | null
  createdAt: UnixMs
  updatedAt: UnixMs
  finishedAt: UnixMs | null
  errorCode: string | null
  errorMessage: string | null
  retryOf: string | null
}

export interface JobStep {
  id: string
  jobId: string
  seq: number
  name: string
  label: string
  status: StepStatus
  startedAt: UnixMs | null
  finishedAt: UnixMs | null
  errorCode: string | null
  errorMessage: string | null
  requestSummary: string | null
  responseSummary: string | null
  logId: string | null
}

export interface JobDetail extends JobSummary {
  inputSummary: string
  steps: JobStep[]
  approval: ApprovalDto | null
  resultSummary: string | null
  logId: string | null
}

export interface ReplyDraft {
  id: string
  videoId: string
  commentId: string
  rootCommentId: string | null
  replyToReplyId: string | null
  text: string
  targetText: string
  targetAuthor: string
  createdAt: UnixMs
  updatedAt: UnixMs
}

export interface AuditEntry {
  id: number
  ts: UnixMs
  actor: string
  action: string
  target: string | null
  requestHash: string | null
  result: string
  detail: string | null
}

export interface AppSettings {
  cliPath: string | null
  requestRatePerSecond: number
  rawRetentionDays: number
  demoMode: boolean
  theme: 'system' | 'light' | 'dark'
  sidebarCollapsed: boolean
}

export interface Bootstrap {
  appVersion: string
  platform: string
  arch: string
  isPackaged: boolean
  userDataPath: string
  workspace: Workspace
  workspaces: Workspace[]
  accounts: Account[]
  activeAccountId: string | null
  cli: CliStatus
  settings: AppSettings
  dbReadOnly: boolean
  dbVersion: number
  dbError: string | null
}

export interface DashboardData {
  account: Account | null
  auth: AuthStatus | null
  followerCount: number | null
  followerError: string | null
  profile: UserProfile | null
  profileError: string | null
  sync: SyncStatus | null
  pending: {
    unknownJobs: number
    awaitingApproval: number
    running: number
    deploying: number
  }
}

export interface DiagnosticsData {
  generatedAt: UnixMs
  appVersion: string
  platform: string
  arch: string
  cli: CliStatus
  auth: AuthStatus | null
  dbVersion: number
  dbReadOnly: boolean
  recentErrors: { ts: UnixMs; code: string; message: string }[]
  logsDir: string
  retentionDays: number
}

/* ---------------- Agent ---------------- */

export type AgentRole = 'user' | 'assistant' | 'tool'

export type AgentToolStatus = 'running' | 'succeeded' | 'failed'

export interface AgentToolCall {
  id: string
  name: string
  arguments: string
  status: AgentToolStatus
  summary?: string | null
  error?: string | null
}

export interface AgentAttachment {
  path: string
  name: string
  kind: 'image'
}

export interface AgentMessage {
  id: string
  threadId: string
  seq: number
  role: AgentRole
  content: string
  toolCalls: AgentToolCall[] | null
  toolCallId: string | null
  toolName: string | null
  status: string | null
  attachments: AgentAttachment[] | null
  createdAt: UnixMs
}

export interface AgentThread {
  id: string
  title: string
  accountId: string | null
  createdAt: UnixMs
  updatedAt: UnixMs
  messageCount: number
  preview: string | null
}

export interface AgentThreadDetail {
  thread: AgentThread
  messages: AgentMessage[]
  runs: AgentRun[]
}

export type AgentRunStatus = 'running' | 'succeeded' | 'failed' | 'canceled'

export interface AgentRun {
  id: string
  threadId: string
  status: AgentRunStatus
  error: string | null
  provider: string | null
  model: string | null
  steps: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  startedAt: UnixMs
  finishedAt: UnixMs | null
}

export type AgentEventType =
  | 'run_started'
  | 'status'
  | 'message_delta'
  | 'message'
  | 'tool_started'
  | 'tool_finished'
  | 'run_finished'
  | 'run_error'

export interface AgentEvent {
  type: AgentEventType
  threadId: string
  runId: string
  message?: AgentMessage
  delta?: string
  toolCall?: AgentToolCall
  status?: string
  error?: string
}

export interface AgentSendInput {
  threadId?: string
  text: string
  modelId?: string
  accountId?: string
  attachments?: AgentAttachment[]
}

export interface AgentSendResult {
  threadId: string
  runId: string
}

export interface AgentThreadSummary {
  threads: AgentThread[]
  models: ModelConfigSummary[]
  defaultModelId: string | null
}

/* ---------------- Models ---------------- */

export type ModelProvider = 'openai' | 'anthropic' | 'gemini' | 'deepseek' | 'qwen' | 'zhipu' | 'custom'

export interface ModelConfigSummary {
  id: string
  provider: ModelProvider
  label: string
  baseUrl: string
  model: string
  hasKey: boolean
  keyHint: string | null
  isDefault: boolean
  tools: boolean
  lastTestAt: UnixMs | null
  lastTestOk: boolean | null
  lastTestError: string | null
}

export interface ModelConfigInput {
  id?: string
  provider: ModelProvider
  label: string
  baseUrl: string
  model: string
  apiKey?: string
  isDefault?: boolean
  tools?: boolean
}

export interface ModelTestResult {
  ok: boolean
  message: string
  latencyMs: number
  tools: boolean
  models?: string[]
}

/* ---------------- Content center ---------------- */

export type ContentKind = 'idea' | 'topic' | 'script' | 'draft' | 'plan'

export type ContentStatus = 'idea' | 'draft' | 'ready' | 'published' | 'archived'

export interface ContentItem {
  id: string
  kind: ContentKind
  title: string
  body: string
  status: ContentStatus
  source: string
  meta: Record<string, unknown>
  createdAt: UnixMs
  updatedAt: UnixMs
}

export interface ContentInput {
  id?: string
  kind: ContentKind
  title: string
  body: string
  status?: ContentStatus
  source?: string
  meta?: Record<string, unknown>
}

/* ---------------- Memory ---------------- */

export type MemoryKind = 'fact' | 'user' | 'inference'

export interface MemoryItem {
  id: string
  accountId: string | null
  kind: MemoryKind
  category: string
  content: string
  source: string
  confidence: number
  createdAt: UnixMs
  updatedAt: UnixMs
}

export interface MemoryInput {
  id?: string
  kind: MemoryKind
  category?: string
  content: string
  source?: string
  confidence?: number
}

/* ---------------- Automation ---------------- */

export type AutomationKind = 'sync' | 'agent'

export interface AutomationTask {
  id: string
  accountId?: string | null
  name: string
  kind: AutomationKind
  intervalMinutes: number
  prompt: string | null
  enabled: boolean
  lastRunAt: UnixMs | null
  nextRunAt: UnixMs | null
  lastStatus: string | null
  lastError: string | null
  createdAt: UnixMs
  updatedAt: UnixMs
}

export interface AutomationInput {
  id?: string
  name: string
  kind: AutomationKind
  intervalMinutes: number
  prompt?: string | null
  enabled?: boolean
}

export interface SkillInfo {
  id: string
  name: string
  description: string
  category: string
  builtin: boolean
}
