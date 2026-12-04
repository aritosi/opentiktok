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
  stats: { digg: number; comment: number; share: number; play: number | null }
  authorName: string | null
  isPrivate: boolean | null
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
