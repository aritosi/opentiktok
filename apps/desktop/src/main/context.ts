import { join } from 'node:path'

import type { BrowserWindow } from 'electron'
import { app } from 'electron'

import { createPaths, type AppPaths } from './paths'
import { openDatabase } from './db/database'
import { createRepos, type Repos } from './db/repositories'
import { Logger } from './logging/logger'
import { CliGateway } from './cli/gateway'
import { CliService } from './cli/service'
import { CliInstaller } from './cli/installer'
import { SettingsService } from './services/settings'
import { AuthService } from './services/auth'
import { MediaService } from './media/service'
import { ContentsService } from './services/contents'
import { CommentsService } from './services/comments'
import { DiscoverService } from './services/discover'
import { HistoryService } from './services/history'
import { AvatarService } from './services/avatar'
import { AgentService } from './services/agent'
import { DashboardService } from './services/dashboard'
import { SyncService } from './services/sync'
import { ModelService } from './services/models'
import { ToolRegistry } from './agent/tools'
import { AgentRuntime } from './agent/runtime'
import { loadExternalSkills } from './agent/skills'
import { AutomationService } from './services/automation'
import { JobEngine } from './jobs/engine'
import type { AppSettings } from '../shared/types'
import { AGENT_EVENT, CLI_INSTALL_PROGRESS, CLI_STATUS_CHANGED, SYNC_EVENT } from '../shared/ipc'

export interface AppContext {
  paths: AppPaths
  db: ReturnType<typeof openDatabase>
  repos: Repos
  logger: Logger
  gateway: CliGateway
  cli: CliService
  installer: CliInstaller
  settings: SettingsService
  auth: AuthService
  media: MediaService
  contents: ContentsService
  comments: CommentsService
  discover: DiscoverService
  history: HistoryService
  avatar: AvatarService
  agent: AgentService
  dashboard: DashboardService
  sync: SyncService
  models: ModelService
  tools: ToolRegistry
  runtime: AgentRuntime
  automation: AutomationService
  jobs: JobEngine
  workspaceId: () => string
  activeAccountId: () => string | null
  setActiveAccountId: (id: string | null) => void
  appVersion: string
}

export function createContext(getWindow: () => BrowserWindow | null): AppContext {
  const paths = createPaths(app.getPath('userData'))
  const logger = new Logger(paths.logs)
  const db = openDatabase(`${paths.userData}/workbench.db`)
  const repos = createRepos(db)
  const isPackaged = app.isPackaged

  const settings = new SettingsService(repos, isPackaged)

  let workspaceId = repos.workspaces.ensureDefault().id

  const workspaceIdFn = (): string => {
    const active = repos.settings.getRaw<string | null>('activeWorkspaceId', null)
    if (active && repos.workspaces.get(active)) {
      workspaceId = active
    }
    return workspaceId
  }

  const activeAccountId = (): string | null => {
    const id = repos.settings.getRaw<string | null>('activeAccountId', null)
    if (id && repos.accounts.get(id)) return id
    return repos.accounts.findActive(workspaceIdFn())?.id ?? null
  }

  const setActiveAccountId = (id: string | null): void => {
    repos.settings.setRaw('activeAccountId', id)
  }

  const gateway = new CliGateway({
    logger,
    getRate: () => settings.get().requestRatePerSecond,
    configDir: () => paths.cliConfig,
    onInvocation: (record) => {
      try {
        repos.invocations.append(record)
      } catch {
        // 诊断写入失败不影响主流程
      }
    }
  })

  const installer = new CliInstaller({
    paths,
    logger,
    platform: process.platform,
    arch: process.arch,
    onProgress: (progress) => {
      getWindow()?.webContents.send(CLI_INSTALL_PROGRESS, progress)
    }
  })

  const cli = new CliService({
    repos,
    gateway,
    logger,
    workspaceId: workspaceIdFn,
    settingsPath: () => settings.get().cliPath,
    managedPath: () => installer.managedPath(),
    managedVersion: () => installer.managedState()?.version ?? null,
    managedState: () => {
      const state = installer.managedState()
      return state ? { path: state.path, version: state.version } : null
    },
    onStatusChange: (status) => {
      getWindow()?.webContents.send(CLI_STATUS_CHANGED, status)
    },
    demoEnabled: () => settings.get().demoMode,
    isPackaged,
    appPath: app.getAppPath(),
    platform: process.platform,
    arch: process.arch
  })

  const auth = new AuthService({
    repos,
    gateway,
    cli,
    logger,
    paths,
    workspaceId: workspaceIdFn,
    activeAccountId,
    setActiveAccountId
  })

  const sync = new SyncService({
    repos,
    gateway,
    cli,
    auth,
    logger,
    workspaceId: workspaceIdFn,
    onEvent: (event) => {
      getWindow()?.webContents.send(SYNC_EVENT, event)
    }
  })

  const media = new MediaService({
    repos,
    paths,
    workspaceId: workspaceIdFn,
    accountId: activeAccountId,
    getWindow
  })

  const contents = new ContentsService({
    repos,
    gateway,
    cli,
    auth,
    sync
  })

  const comments = new CommentsService({ repos, gateway, cli, auth })
  const discover = new DiscoverService({ repos, gateway, cli, auth, paths, getWindow })
  const history = new HistoryService({ gateway, cli, auth })
  const avatar = new AvatarService({ repos, gateway, cli, auth })
  const agent = new AgentService({ gateway, cli, auth, paths, workspaceId: workspaceIdFn })
  const dashboard = new DashboardService({ repos, auth, sync, workspaceId: workspaceIdFn })
  const jobs = new JobEngine({
    repos,
    gateway,
    cli,
    auth,
    contents,
    comments,
    agent,
    logger,
    paths,
    workspaceId: workspaceIdFn
  })

  const models = new ModelService({ repos, workspaceId: workspaceIdFn })
  const externalSkills = loadExternalSkills(join(paths.userData, 'skills'))
  if (externalSkills > 0) {
    logger.info({ module: 'agent', action: 'skills' }, `已加载 ${externalSkills} 个外部技能`)
  }
  const tools = new ToolRegistry({
    repos,
    gateway,
    cli,
    auth,
    sync,
    comments,
    jobs,
    logger,
    workspaceId: workspaceIdFn
  })
  const runtime = new AgentRuntime({
    repos,
    models,
    tools,
    logger,
    paths,
    workspaceId: workspaceIdFn,
    activeAccountId,
    onEvent: (event) => {
      getWindow()?.webContents.send(AGENT_EVENT, event)
    }
  })
  const automation = new AutomationService({
    repos,
    sync,
    runtime,
    logger,
    workspaceId: workspaceIdFn,
    activeAccountId
  })

  const recovered = jobs.recoverInterrupted()
  if (recovered > 0) {
    logger.warn({ module: 'jobs', action: 'recover' }, `${recovered} 个任务从 running 转为 unknown`)
  }
  const recoveredRuns = repos.agent.recoverRuns()
  if (recoveredRuns > 0) {
    logger.warn({ module: 'agent', action: 'recover' }, `${recoveredRuns} 个 Agent 任务因重启中断`)
  }

  return {
    paths,
    db,
    repos,
    logger,
    gateway,
    cli,
    installer,
    settings,
    auth,
    media,
    contents,
    comments,
    discover,
    history,
    avatar,
    agent,
    dashboard,
    sync,
    models,
    tools,
    runtime,
    automation,
    jobs,
    workspaceId: workspaceIdFn,
    activeAccountId,
    setActiveAccountId,
    appVersion: app.getVersion()
  }
}

export function settingsOrThrow(ctx: AppContext, patch: Partial<AppSettings>): AppSettings {
  return ctx.settings.update(patch)
}
