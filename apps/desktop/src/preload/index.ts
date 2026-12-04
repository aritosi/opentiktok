import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import { CLI_INSTALL_PROGRESS, CLI_STATUS_CHANGED, IPC, type Channel, type IpcResult } from '../shared/ipc'
import type { WbApi } from '../shared/contracts'

function invoke<T>(channel: Channel, payload?: unknown): Promise<IpcResult<T>> {
  return ipcRenderer.invoke(channel, payload) as Promise<IpcResult<T>>
}

const wb: WbApi = {
  app: {
    bootstrap: () => invoke(IPC.appBootstrap),
    openExternal: (input) => invoke(IPC.appOpenExternal, input),
    openLogs: () => invoke(IPC.appOpenLogs)
  },
  cli: {
    status: () => invoke(IPC.cliStatus),
    reprobe: (input) => invoke(IPC.cliReprobe, input),
    updateCheck: () => invoke(IPC.cliUpdateCheck),
    update: () => invoke(IPC.cliUpdate),
    install: () => invoke(IPC.cliInstall),
    onInstallProgress: (callback) => {
      const listener = (_event: IpcRendererEvent, progress: Parameters<typeof callback>[0]): void => callback(progress)
      ipcRenderer.on(CLI_INSTALL_PROGRESS, listener)
      return () => ipcRenderer.removeListener(CLI_INSTALL_PROGRESS, listener)
    },
    onStatusChange: (callback) => {
      const listener = (_event: IpcRendererEvent, status: Parameters<typeof callback>[0]): void => callback(status)
      ipcRenderer.on(CLI_STATUS_CHANGED, listener)
      return () => ipcRenderer.removeListener(CLI_STATUS_CHANGED, listener)
    }
  },
  auth: {
    status: (input) => invoke(IPC.authStatus, input),
    begin: (input) => invoke(IPC.authBegin, input),
    complete: (input) => invoke(IPC.authComplete, input),
    cancel: (input) => invoke(IPC.authCancel, input),
    logout: (input) => invoke(IPC.authLogout, input)
  },
  accounts: {
    list: () => invoke(IPC.accountsList),
    create: (input) => invoke(IPC.accountsCreate, input),
    setActive: (input) => invoke(IPC.accountsSetActive, input),
    rename: (input) => invoke(IPC.accountsRename, input),
    remove: (input) => invoke(IPC.accountsRemove, input),
    profile: (input) => invoke(IPC.accountsProfile, input)
  },
  workspaces: {
    list: () => invoke(IPC.workspacesList),
    create: (input) => invoke(IPC.workspacesCreate, input),
    setActive: (input) => invoke(IPC.workspacesSetActive, input),
    remove: (input) => invoke(IPC.workspacesRemove, input),
    export: (input) => invoke(IPC.workspacesExport, input)
  },
  media: {
    pick: (input) => invoke(IPC.mediaPick, input),
    inspect: (input) => invoke(IPC.mediaInspect, input)
  },
  dashboard: {
    get: () => invoke(IPC.dashboardGet)
  },
  publish: {
    prepare: (input) => invoke(IPC.publishPrepare, input),
    approve: (input) => invoke(IPC.publishApprove, input),
    historyForMedia: (input) => invoke(IPC.publishHistoryForMedia, input)
  },
  contents: {
    list: (input) => invoke(IPC.contentsList, input),
    detail: (input) => invoke(IPC.contentsDetail, input),
    text: (input) => invoke(IPC.contentsText, input),
    relations: (input) => invoke(IPC.contentsRelations, input),
    exportRelations: (input) => invoke(IPC.contentsExportRelations, input)
  },
  comments: {
    list: (input) => invoke(IPC.commentsList, input),
    replies: (input) => invoke(IPC.commentsReplies, input),
    prepareReply: (input) => invoke(IPC.commentsPrepareReply, input),
    approveReply: (input) => invoke(IPC.commentsApproveReply, input),
    drafts: () => invoke(IPC.commentsDrafts),
    saveDraft: (input) => invoke(IPC.commentsSaveDraft, input),
    deleteDraft: (input) => invoke(IPC.commentsDeleteDraft, input)
  },
  discover: {
    search: (input) => invoke(IPC.discoverSearch, input),
    more: (input) => invoke(IPC.discoverMore, input),
    queries: () => invoke(IPC.discoverQueries),
    results: (input) => invoke(IPC.discoverResults, input),
    annotate: (input) => invoke(IPC.discoverAnnotate, input),
    export: (input) => invoke(IPC.discoverExport, input)
  },
  history: {
    list: (input) => invoke(IPC.historyList, input),
    export: (input) => invoke(IPC.historyExport, input)
  },
  avatar: {
    state: () => invoke(IPC.avatarState),
    create: (input) => invoke(IPC.avatarCreate, input),
    continueAgreement: (input) => invoke(IPC.avatarContinueAgreement, input),
    updateProfile: (input) => invoke(IPC.avatarUpdateProfile, input),
    voiceConfig: () => invoke(IPC.avatarVoiceConfig),
    createVoice: (input) => invoke(IPC.avatarCreateVoice, input),
    queryVoice: (input) => invoke(IPC.avatarQueryVoice, input),
    previewVoice: (input) => invoke(IPC.avatarPreviewVoice, input),
    activate: (input) => invoke(IPC.avatarActivate, input),
    close: (input) => invoke(IPC.avatarClose, input),
    setRuntime: (input) => invoke(IPC.avatarSetRuntime, input)
  },
  agent: {
    info: () => invoke(IPC.agentInfo),
    downloadTemplate: () => invoke(IPC.agentDownloadTemplate),
    inspect: (input) => invoke(IPC.agentInspect, input),
    upload: (input) => invoke(IPC.agentUpload, input),
    publish: (input) => invoke(IPC.agentPublish, input),
    status: (input) => invoke(IPC.agentStatus, input),
    openFolder: (input) => invoke(IPC.agentOpenFolder, input)
  },
  jobs: {
    list: (input) => invoke(IPC.jobsList, input),
    detail: (input) => invoke(IPC.jobsDetail, input),
    cancel: (input) => invoke(IPC.jobsCancel, input),
    reconcile: (input) => invoke(IPC.jobsReconcile, input),
    retry: (input) => invoke(IPC.jobsRetry, input),
    raw: (input) => invoke(IPC.jobsRaw, input),
    audit: (input) => invoke(IPC.jobsAudit, input),
    auditExport: (input) => invoke(IPC.jobsAuditExport, input)
  },
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (input) => invoke(IPC.settingsUpdate, input),
    diagnostics: () => invoke(IPC.settingsDiagnostics),
    exportDiagnostics: () => invoke(IPC.settingsExportDiagnostics),
    clearCache: (input) => invoke(IPC.settingsClearCache, input),
    exportWorkspace: (input) => invoke(IPC.settingsExportWorkspace, input),
    deleteWorkspace: (input) => invoke(IPC.settingsDeleteWorkspace, input)
  }
}

contextBridge.exposeInMainWorld('wb', wb)
