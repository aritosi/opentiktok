export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown; retryable?: boolean; logId?: string } }

export const IPC = {
  appBootstrap: 'wb:app:bootstrap',
  appOpenExternal: 'wb:app:openExternal',
  appOpenLogs: 'wb:app:openLogs',
  appPickText: 'wb:app:pickText',

  cliStatus: 'wb:cli:status',
  cliReprobe: 'wb:cli:reprobe',
  cliUpdateCheck: 'wb:cli:updateCheck',
  cliUpdate: 'wb:cli:update',
  cliInstall: 'wb:cli:install',

  authStatus: 'wb:auth:status',
  authBegin: 'wb:auth:begin',
  authComplete: 'wb:auth:complete',
  authCancel: 'wb:auth:cancel',
  authLogout: 'wb:auth:logout',

  accountsList: 'wb:accounts:list',
  accountsCreate: 'wb:accounts:create',
  accountsSetActive: 'wb:accounts:setActive',
  accountsRename: 'wb:accounts:rename',
  accountsRemove: 'wb:accounts:remove',
  accountsProfile: 'wb:accounts:profile',

  workspacesList: 'wb:workspaces:list',
  workspacesCreate: 'wb:workspaces:create',
  workspacesSetActive: 'wb:workspaces:setActive',
  workspacesRemove: 'wb:workspaces:remove',
  workspacesExport: 'wb:workspaces:export',

  mediaPick: 'wb:media:pick',
  mediaInspect: 'wb:media:inspect',
  mediaList: 'wb:media:list',

  dashboardGet: 'wb:dashboard:get',

  publishPrepare: 'wb:publish:prepare',
  publishApprove: 'wb:publish:approve',
  publishHistoryForMedia: 'wb:publish:historyForMedia',

  contentsList: 'wb:contents:list',
  contentsDetail: 'wb:contents:detail',
  contentsText: 'wb:contents:text',
  contentsRelations: 'wb:contents:relations',
  contentsExportRelations: 'wb:contents:exportRelations',

  commentsList: 'wb:comments:list',
  commentsReplies: 'wb:comments:replies',
  commentsPrepareReply: 'wb:comments:prepareReply',
  commentsApproveReply: 'wb:comments:approveReply',
  commentsDrafts: 'wb:comments:drafts',
  commentsSaveDraft: 'wb:comments:saveDraft',
  commentsDeleteDraft: 'wb:comments:deleteDraft',

  discoverSearch: 'wb:discover:search',
  discoverMore: 'wb:discover:more',
  discoverQueries: 'wb:discover:queries',
  discoverResults: 'wb:discover:results',
  discoverAnnotate: 'wb:discover:annotate',
  discoverExport: 'wb:discover:export',

  historyList: 'wb:history:list',
  historyExport: 'wb:history:export',

  avatarState: 'wb:avatar:state',
  avatarCreate: 'wb:avatar:create',
  avatarContinueAgreement: 'wb:avatar:continueAgreement',
  avatarUpdateProfile: 'wb:avatar:updateProfile',
  avatarVoiceConfig: 'wb:avatar:voiceConfig',
  avatarCreateVoice: 'wb:avatar:createVoice',
  avatarQueryVoice: 'wb:avatar:queryVoice',
  avatarPreviewVoice: 'wb:avatar:previewVoice',
  avatarActivate: 'wb:avatar:activate',
  avatarClose: 'wb:avatar:close',
  avatarSetRuntime: 'wb:avatar:setRuntime',

  agentInfo: 'wb:agent:info',
  agentDownloadTemplate: 'wb:agent:downloadTemplate',
  agentInspect: 'wb:agent:inspect',
  agentUpload: 'wb:agent:upload',
  agentPublish: 'wb:agent:publish',
  agentStatus: 'wb:agent:status',
  agentOpenFolder: 'wb:agent:openFolder',

  jobsList: 'wb:jobs:list',
  jobsDetail: 'wb:jobs:detail',
  jobsCancel: 'wb:jobs:cancel',
  jobsReconcile: 'wb:jobs:reconcile',
  jobsRetry: 'wb:jobs:retry',
  jobsRaw: 'wb:jobs:raw',
  jobsAudit: 'wb:jobs:audit',
  jobsAuditExport: 'wb:jobs:auditExport',

  settingsGet: 'wb:settings:get',
  settingsUpdate: 'wb:settings:update',
  settingsDiagnostics: 'wb:settings:diagnostics',
  settingsExportDiagnostics: 'wb:settings:exportDiagnostics',
  settingsClearCache: 'wb:settings:clearCache',
  settingsExportWorkspace: 'wb:settings:exportWorkspace',
  settingsDeleteWorkspace: 'wb:settings:deleteWorkspace',

  syncStatus: 'wb:sync:status',
  syncRefresh: 'wb:sync:refresh',

  chatThreads: 'wb:chat:threads',
  chatThread: 'wb:chat:thread',
  chatSend: 'wb:chat:send',
  chatCancel: 'wb:chat:cancel',
  chatDelete: 'wb:chat:delete',
  chatModels: 'wb:chat:models',
  chatModelSave: 'wb:chat:modelSave',
  chatModelRemove: 'wb:chat:modelRemove',
  chatModelTest: 'wb:chat:modelTest',
  chatSkills: 'wb:chat:skills',

  contentList: 'wb:content:list',
  contentSave: 'wb:content:save',
  contentRemove: 'wb:content:remove',

  memoryList: 'wb:memory:list',
  memorySave: 'wb:memory:save',
  memoryRemove: 'wb:memory:remove',
  memoryClear: 'wb:memory:clear',

  automationList: 'wb:automation:list',
  automationSave: 'wb:automation:save',
  automationRemove: 'wb:automation:remove',
  automationRun: 'wb:automation:run'
} as const

export const CLI_INSTALL_PROGRESS = 'wb:cli:install-progress'
export const CLI_STATUS_CHANGED = 'wb:cli:status-changed'
export const SYNC_EVENT = 'wb:sync:event'
export const AGENT_EVENT = 'wb:agent:event'

export type Channel = (typeof IPC)[keyof typeof IPC]

