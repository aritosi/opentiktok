import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain, dialog, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'

import {
  IPC,
  requestSchemas,
  type Channel,
  type IpcResult,
  type RequestOf
} from '../../shared/contracts'
import { AppError, toErrorDto } from '../../shared/errors'
import { buildSelfUpdate, buildSelfUpdateCheck } from '../../shared/commands'
import type { AuditEntry, JobStatus, PlatformScene } from '../../shared/types'
import type { AppContext } from '../context'
import { assertTrustedFrame, assertExternalUrl } from '../security/ipc'
import { isInside, workspaceAgentDir, workspaceAuthDir, workspaceDir, workspaceMediaDir } from '../paths'
import { asRecord, asText, pick } from '../cli/mappers'
import { csvCell } from '../services/discover'
import { redactText, redactValue } from '../cli/redact'
import { listSkills } from '../agent/skills'

export function registerIpc(
  ctx: AppContext,
  getWindow: () => BrowserWindow | null,
  devUrl: string | null
): void {
  const handle = <C extends Channel>(channel: C, fn: (payload: RequestOf<C>, event: IpcMainInvokeEvent) => unknown): void => {
    ipcMain.handle(channel, async (event, rawPayload) => {
      try {
        assertTrustedFrame(event, getWindow(), devUrl)
        const schema = requestSchemas[channel]
        const parsed = schema.parse(rawPayload ?? {})
        const data = await fn(parsed as RequestOf<C>, event)
        return { ok: true, data } satisfies IpcResult<unknown>
      } catch (error) {
        if (error instanceof AppError) {
          ctx.logger.warn(
            { module: 'ipc', action: channel, error_code: error.code },
            error.message
          )
        } else {
          ctx.logger.error({ module: 'ipc', action: channel, error_code: 'INTERNAL' }, String(error))
        }
        return { ok: false, error: toErrorDto(error) } satisfies IpcResult<unknown>
      }
    })
  }

  const requireContestable = (): void => {
    const running = ctx.jobs.list({ status: 'running', limit: 5 })
    if (running.length > 0) {
      throw new AppError('PRECONDITION_FAILED', '仍有任务在执行，请稍后再更新 CLI')
    }
  }

  const accountLabel = (accountId: string | null): string => {
    if (!accountId) return '当前账号'
    const account = ctx.repos.accounts.get(accountId)
    return account?.nickname || account?.label || '当前账号'
  }

  const sceneLabel = (scene: PlatformScene): string =>
    scene === 'comment' ? '评论' : scene === 'format' ? 'AI 聊天' : '私聊'

  const saveExport = async (
    title: string,
    defaultName: string,
    filters: Electron.FileFilter[],
    content: string
  ): Promise<{ path: string; rows: number }> => {
    const window = getWindow()
    if (!window) throw new AppError('INTERNAL', '窗口未就绪')
    mkdirSync(ctx.paths.exports, { recursive: true })
    const result = await dialog.showSaveDialog(window, {
      title,
      defaultPath: join(ctx.paths.exports, defaultName),
      filters
    })
    if (result.canceled || !result.filePath) return { path: '', rows: 0 }
    writeFileSync(result.filePath, content, 'utf8')
    return { path: result.filePath, rows: 0 }
  }

  const exportWorkspace = async (workspaceId: string): Promise<{ path: string; rows: number }> => {
    const workspace = ctx.repos.workspaces.get(workspaceId)
    if (!workspace) throw new AppError('NOT_FOUND', '工作区不存在')
    const accounts = ctx.repos.accounts.list(workspaceId).map((account) => ({
      id: account.id,
      label: account.label,
      nickname: account.nickname,
      openIdMasked: account.openIdMasked,
      isolatedAuth: Boolean(account.authDir),
      createdAt: account.createdAt
    }))
    const jobs = ctx.repos.jobs.list({ workspaceId, limit: 500 }, (id) => accountLabel(id))
    const audit = ctx.repos.audit.list({ limit: 2000 })
    const payload = {
      exportedAt: new Date().toISOString(),
      appVersion: ctx.appVersion,
      workspace,
      accounts,
      jobs,
      audit
    }
    const content = JSON.stringify(payload, null, 2)
    const result = await saveExport(
      '导出工作区',
      `工作区-${workspace.name}.json`,
      [{ name: 'JSON', extensions: ['json'] }],
      content
    )
    return { ...result, rows: jobs.length }
  }

  // ---- app ----
  handle(IPC.appBootstrap, async () => {
    void ctx.cli.initialize()
    const workspace = ctx.repos.workspaces.get(ctx.workspaceId()) ?? ctx.repos.workspaces.ensureDefault()
    const settings = ctx.settings.get()
    return {
      appVersion: ctx.appVersion,
      platform: process.platform,
      arch: process.arch,
      isPackaged: app.isPackaged,
      userDataPath: ctx.paths.userData,
      workspace,
      workspaces: ctx.repos.workspaces.list(),
      accounts: ctx.repos.accounts.list(workspace.id),
      activeAccountId: ctx.activeAccountId(),
      cli: ctx.cli.current(),
      settings,
      dbReadOnly: ctx.db.readOnly,
      dbVersion: ctx.db.version,
      dbError: ctx.db.lastError
    }
  })
  handle(IPC.appOpenExternal, ({ url }) => {
    const target = assertExternalUrl(url)
    void shell.openExternal(target.toString())
    return { opened: true }
  })
  handle(IPC.appOpenLogs, () => {
    void shell.openPath(ctx.paths.logs)
    return { opened: true }
  })
  handle(IPC.appPickText, async () => {
    const window = getWindow()
    if (!window) throw new AppError('INTERNAL', '窗口未就绪')
    const result = await dialog.showOpenDialog(window, {
      title: '选择文本文件',
      properties: ['openFile'],
      filters: [
        { name: '文本与数据', extensions: ['txt', 'md', 'markdown', 'json', 'csv', 'log'] },
        { name: '全部文件', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const path = result.filePaths[0]
    const stat = statSync(path)
    if (!stat.isFile() || stat.size > 512 * 1024) {
      throw new AppError('FILE_INVALID', '文本文件不能超过 512 KiB')
    }
    return { name: path.split(/[\\/]/).pop() ?? '附件', content: readFileSync(path, 'utf8') }
  })

  // ---- cli ----
  handle(IPC.cliStatus, () => ctx.cli.current())
  handle(IPC.cliReprobe, async ({ path }) => {
    if (path) ctx.settings.update({ cliPath: path })
    return ctx.cli.reprobe(path)
  })
  handle(IPC.cliUpdateCheck, async () => {
    const current = ctx.cli.current().version
    let latest: string | null = null
    let note = ''
    try {
      latest = await ctx.installer.latestVersion()
    } catch (error) {
      note = error instanceof Error ? error.message : String(error)
    }
    if (!latest && ctx.cli.current().found && !ctx.cli.current().demo) {
      try {
        const run = await ctx.gateway.run(buildSelfUpdateCheck(), {
          bin: ctx.cli.bin(),
          timeoutMs: 15_000
        })
        const data = asRecord(run.envelope.data)
        latest = asText(pick(data, ['latest_version', 'latest']))
      } catch {
        // 保留上面的 note
      }
    }
    ctx.cli.setLatestVersion(latest)
    return {
      current,
      latest,
      updateAvailable: Boolean(current && latest && ctx.cli.current().source !== 'demo' && current !== latest),
      note
    }
  })
  handle(IPC.cliInstall, async () => {
    requireContestable()
    const state = await ctx.installer.install()
    getWindow()?.webContents.send('wb:cli:install-progress', {
      stage: 'probe',
      message: '正在检测能力…',
      percent: null,
      version: state.version,
      error: null
    })
    const status = await ctx.cli.reprobe()
    getWindow()?.webContents.send('wb:cli:install-progress', {
      stage: 'done',
      message: '连接组件已准备好',
      percent: 100,
      version: state.version,
      error: null
    })
    ctx.repos.audit.append({
      workspaceId: ctx.workspaceId(),
      accountId: null,
      actor: ctx.auth.actor(),
      action: 'cli.install',
      target: `managed:${state.version}`,
      requestHash: null,
      result: 'verified',
      detail: { version: state.version, path: state.path }
    })
    return status
  })
  handle(IPC.cliUpdate, async () => {
    if (process.platform === 'win32') {
      throw new AppError('PRECONDITION_FAILED', 'Windows 不支持 CLI 自更新，请按设置页指引手动更新')
    }
    requireContestable()
    const managed = Boolean(ctx.installer.managedPath()) || ctx.cli.current().source === 'managed' || !ctx.cli.current().found
    if (managed) {
      try {
        const state = await ctx.installer.install()
        const status = await ctx.cli.reprobe()
        ctx.repos.audit.append({
          workspaceId: ctx.workspaceId(),
          accountId: null,
          actor: ctx.auth.actor(),
          action: 'cli.update',
          target: 'managed',
          requestHash: null,
          result: 'verified',
          detail: { version: state.version }
        })
        return { status: 'succeeded' as JobStatus, version: status.version, message: '连接组件已更新并重新检测' }
      } catch (error) {
        const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
        ctx.repos.audit.append({
          workspaceId: ctx.workspaceId(),
          accountId: null,
          actor: ctx.auth.actor(),
          action: 'cli.update',
          target: 'managed',
          requestHash: null,
          result: 'failed',
          detail: { code: appError.code, message: appError.message }
        })
        throw appError
      }
    }
    ctx.cli.assertWritable()
    try {
      const run = await ctx.gateway.run(buildSelfUpdate(), {
        bin: ctx.cli.bin(),
        timeoutMs: 180_000
      })
      const status = await ctx.cli.reprobe()
      ctx.repos.audit.append({
        workspaceId: ctx.workspaceId(),
        accountId: null,
        actor: ctx.auth.actor(),
        action: 'cli.update',
        target: 'self update',
        requestHash: null,
        result: 'verified',
        detail: { logId: run.logId, version: status.version }
      })
      return { status: 'succeeded' as JobStatus, version: status.version, message: 'CLI 已更新并重新探测' }
    } catch (error) {
      const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
      ctx.repos.audit.append({
        workspaceId: ctx.workspaceId(),
        accountId: null,
        actor: ctx.auth.actor(),
        action: 'cli.update',
        target: 'self update',
        requestHash: null,
        result: 'failed',
        detail: { code: appError.code, message: appError.message }
      })
      throw appError
    }
  })

  // ---- auth ----
  handle(IPC.authStatus, ({ accountId }) => ctx.auth.status(accountId))
  handle(IPC.authBegin, async ({ accountId }) => {
    const session = await ctx.auth.begin(accountId)
    if (session.status === 'logged_in') void ctx.sync.refresh({ force: true }).catch(() => undefined)
    return session
  })
  handle(IPC.authComplete, async ({ sessionId }) => {
    const session = await ctx.auth.complete(sessionId)
    if (session.status === 'logged_in') void ctx.sync.refresh({ force: true }).catch(() => undefined)
    return session
  })
  handle(IPC.authCancel, ({ sessionId }) => ctx.auth.cancel(sessionId))
  handle(IPC.authLogout, ({ accountId }) => ctx.auth.logout(accountId))

  // ---- accounts ----
  handle(IPC.accountsList, () => ctx.repos.accounts.list(ctx.workspaceId()))
  handle(IPC.accountsCreate, (input) => ctx.auth.createAccount(input))
  handle(IPC.accountsSetActive, ({ accountId }) => {
    ctx.auth.setActive(accountId)
    void ctx.sync.refresh({ force: true }).catch(() => undefined)
    return { accountId }
  })
  handle(IPC.accountsRename, ({ accountId, label }) => ctx.auth.rename(accountId, label))
  handle(IPC.accountsRemove, ({ accountId, deleteAuthDir }) => ctx.auth.remove(accountId, deleteAuthDir))
  handle(IPC.accountsProfile, ({ accountId, refresh }) => ctx.auth.refreshProfile(accountId, refresh ?? false))

  // ---- workspaces ----
  handle(IPC.workspacesList, () => ctx.repos.workspaces.list())
  handle(IPC.workspacesCreate, ({ name }) => {
    const created = ctx.repos.workspaces.create(name)
    ctx.repos.settings.setRaw('activeWorkspaceId', created.id)
    ctx.repos.settings.setRaw('activeAccountId', null)
    return created
  })
  handle(IPC.workspacesSetActive, ({ workspaceId }) => {
    if (!ctx.repos.workspaces.get(workspaceId)) throw new AppError('NOT_FOUND', '工作区不存在')
    ctx.repos.settings.setRaw('activeWorkspaceId', workspaceId)
    ctx.repos.settings.setRaw('activeAccountId', null)
    return { workspaceId }
  })
  handle(IPC.workspacesRemove, async ({ workspaceId, confirmName, deleteAuthDir }) => {
    await removeWorkspace(ctx, workspaceId, confirmName, deleteAuthDir)
    return { removed: true }
  })
  handle(IPC.workspacesExport, async ({ workspaceId }) => exportWorkspace(workspaceId))

  // ---- media ----
  handle(IPC.mediaPick, ({ kind }) => ctx.media.pick(kind))
  handle(IPC.mediaInspect, ({ path, kind }) => ctx.media.inspect(path, kind))
  handle(IPC.mediaList, ({ kind }) => ctx.repos.media.list(ctx.workspaceId(), kind))

  // ---- dashboard ----
  handle(IPC.dashboardGet, () => ctx.dashboard.get())

  // ---- publish ----
  handle(IPC.publishPrepare, (input) => ctx.jobs.preparePublish(input))
  handle(IPC.publishApprove, (input) => ctx.jobs.approvePublish(input))
  handle(IPC.publishHistoryForMedia, ({ sha256 }) => {
    const account = ctx.auth.ensureAccount()
    return ctx.repos.publish.historyForMedia(account.id, sha256, Date.now() - 24 * 3600 * 1000)
  })

  // ---- contents ----
  handle(IPC.contentsList, (input) => ctx.contents.list(input))
  handle(IPC.contentsDetail, ({ videoIds }) => ctx.contents.detail(videoIds))
  handle(IPC.contentsText, ({ videoId }) => ctx.contents.text(videoId))
  handle(IPC.contentsRelations, (input) => ctx.contents.relations(input))
  handle(IPC.contentsExportRelations, async ({ kind, format }) => {
    const rows: { id: string; title: string; author: string; time: string; extra: string }[] = []
    let cursor: string | undefined
    let offset = 0
    for (let page = 0; page < 3; page += 1) {
      const result = await ctx.contents.relations({
        kind,
        count: 30,
        ...(kind === 'mutuals' ? { offset } : {}),
        ...(cursor ? { maxTime: cursor } : {})
      })
      if (kind === 'likes' || kind === 'favorites') {
        for (const video of result.videos) {
          rows.push({
            id: video.videoId,
            title: video.title,
            author: video.authorName ?? '',
            time: video.createTime ? new Date(video.createTime).toISOString() : '',
            extra: `${video.stats.digg}`
          })
        }
      } else {
        for (const user of result.users) {
          rows.push({
            id: user.userId ?? '',
            title: user.nickname ?? (user.authorized ? '' : '未授权展示'),
            author: user.nickname ?? '',
            time: user.followedAt ? new Date(user.followedAt).toISOString() : '',
            extra: user.authorized ? '' : '未授权'
          })
        }
      }
      if (!result.hasMore) break
      if (kind === 'mutuals') {
        if (result.nextOffset === null || result.nextOffset === offset) break
        offset = result.nextOffset
      } else {
        if (!result.nextCursor) break
        cursor = result.nextCursor
      }
    }
    if (rows.length === 0) throw new AppError('PRECONDITION_FAILED', '当前没有可导出的记录')
    const content =
      format === 'json'
        ? JSON.stringify(rows, null, 2)
        : '\ufeff' +
          ['ID', '标题', '作者', '时间', '附加'].map((value) => csvCell(value)).join(',') +
          '\r\n' +
          rows
            .map((row) => [csvCell(row.id, true), csvCell(row.title), csvCell(row.author), csvCell(row.time), csvCell(row.extra)].join(','))
            .join('\r\n')
    const result = await saveExport(
      '导出关系列表',
      `关系-${kind}.${format}`,
      format === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'JSON', extensions: ['json'] }],
      content
    )
    return { ...result, rows: rows.length }
  })

  // ---- comments ----
  handle(IPC.commentsList, (input) => ctx.comments.list(input))
  handle(IPC.commentsReplies, (input) => ctx.comments.replies(input))
  handle(IPC.commentsPrepareReply, (input) => ctx.jobs.prepareCommentReply(input))
  handle(IPC.commentsApproveReply, (input) => ctx.jobs.approveCommentReply(input))
  handle(IPC.commentsDrafts, () => ctx.repos.drafts.list(ctx.auth.ensureAccount().id))
  handle(IPC.commentsSaveDraft, (input) => {
    const account = ctx.auth.ensureAccount()
    return ctx.repos.drafts.save({ accountId: account.id, ...input })
  })
  handle(IPC.commentsDeleteDraft, ({ id }) => {
    ctx.repos.drafts.remove(id)
    return { removed: true }
  })

  // ---- discover ----
  handle(IPC.discoverSearch, (input) => ctx.discover.search(input))
  handle(IPC.discoverMore, ({ queryId }) => ctx.discover.more(queryId))
  handle(IPC.discoverQueries, () => ctx.discover.queries())
  handle(IPC.discoverResults, ({ queryId }) => ctx.discover.results(queryId))
  handle(IPC.discoverAnnotate, (input) => ctx.discover.annotate(input.resultId, input.mark))
  handle(IPC.discoverExport, async ({ queryId, format }) => ctx.discover.export(queryId, format))

  // ---- history ----
  handle(IPC.historyList, (input) => ctx.history.list(input))
  handle(IPC.historyExport, async ({ kind, format }) => {
    const rows: { title: string; author: string; time: string; id: string }[] = []
    let cursor: string | undefined
    for (let page = 0; page < 3; page += 1) {
      const result = await ctx.history.list({
        kind,
        count: 30,
        ...(cursor ? { cursor } : {})
      })
      for (const item of result.items) {
        rows.push({
          id: item.id,
          title: item.title,
          author: item.authorName ?? '',
          time: item.occurredAt ? new Date(item.occurredAt).toISOString() : item.rawTime ?? ''
        })
      }
      if (!result.hasMore || !result.nextCursor) break
      cursor = result.nextCursor
    }
    if (rows.length === 0) throw new AppError('PRECONDITION_FAILED', '当前没有可导出的记录')
    const content =
      format === 'json'
        ? JSON.stringify(rows, null, 2)
        : '\ufeff' +
          ['标题', '作者', '时间', 'ID'].map((value) => csvCell(value)).join(',') +
          '\r\n' +
          rows
            .map((row) => [csvCell(row.title), csvCell(row.author), csvCell(row.time), csvCell(row.id, true)].join(','))
            .join('\r\n')
    const result = await saveExport(
      '导出个人历史',
      `个人数据-${kind}.${format}`,
      format === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'JSON', extensions: ['json'] }],
      content
    )
    return { ...result, rows: rows.length }
  })

  // ---- avatar ----
  handle(IPC.avatarState, () => ctx.avatar.state())
  handle(IPC.avatarCreate, (input) => {
    const result = ctx.jobs.prepareAvatarCreate({
      profileMode: input.profileMode,
      ...(input.profile ? { profile: input.profile } : {})
    })
    return result
  })
  handle(IPC.avatarContinueAgreement, (input) => ctx.jobs.continueAvatarAgreement(input))
  handle(IPC.avatarUpdateProfile, ({ profile }) => {
    const account = ctx.auth.ensureAccount()
    return ctx.jobs.createApprovedJob({
      type: 'avatar_profile_update',
      title: '更新分身人设',
      accountId: account.id,
      input: { profile },
      summary: {
        title: '确认更新人设',
        operation: '人设更新',
        accountLabel: accountLabel(account.id),
        lines: [{ label: '字数', value: `${profile.length} 字` }],
        content: profile,
        risks: ['人设需要平台审核', '审核拒绝时会保留服务端原因'],
        media: null
      },
      steps: [
        ['submit', '提交人设'],
        ['verify', '复核线上人设']
      ]
    })
  })
  handle(IPC.avatarVoiceConfig, () => ctx.avatar.voiceConfig())
  handle(IPC.avatarCreateVoice, ({ audioPath, format, text }) => {
    const account = ctx.auth.ensureAccount()
    const media = ctx.repos.media.findByPath(audioPath)
    if (!media || media.kind !== 'audio') throw new AppError('FILE_INVALID', '请重新选择音频文件')
    if (!isInside(workspaceMediaDir(ctx.paths, ctx.workspaceId()), audioPath)) {
      throw new AppError('FILE_INVALID', '音频不在工作区内')
    }
    const ext = audioPath.toLowerCase().slice(audioPath.lastIndexOf('.'))
    if (ext !== `.${format}`) throw new AppError('FILE_INVALID', '音频格式与所选文件不一致')
    return ctx.jobs.createApprovedJob({
      type: 'avatar_voice_create',
      title: '创建分身音色',
      accountId: account.id,
      input: { audioPath, format, text },
      summary: {
        title: '确认创建音色',
        operation: '音色创建',
        accountLabel: accountLabel(account.id),
        lines: [
          { label: '音频', value: media.name },
          { label: '格式', value: format },
          { label: '大小', value: `${(media.bytes / 1024 / 1024).toFixed(1)} MB` }
        ],
        content: text,
        risks: ['音色生成需要几分钟', '以 resource_path 与本次 tos_object_key 匹配为准'],
        media: { name: media.name, bytes: media.bytes, sha256Short: media.sha256.slice(0, 12), extra: null }
      },
      steps: [
        ['submit', '创建音色'],
        ['verify', '查询生成状态']
      ]
    })
  })
  handle(IPC.avatarQueryVoice, ({ tosObjectKey }) => ctx.avatar.queryVoice(tosObjectKey))
  handle(IPC.avatarPreviewVoice, ({ input }) => ctx.avatar.previewVoice(input))
  handle(IPC.avatarActivate, ({ scene, external }) => {
    const account = ctx.auth.ensureAccount()
    return ctx.jobs.createApprovedJob({
      type: 'avatar_biz_activate',
      title: `开通场景 · ${sceneLabel(scene)}`,
      accountId: account.id,
      input: { scene, external },
      summary: {
        title: '确认开通场景',
        operation: '场景开通',
        accountLabel: accountLabel(account.id),
        lines: [
          { label: '场景', value: sceneLabel(scene) },
          { label: '服务', value: external ? '自建服务' : '抖音内部服务' }
        ],
        content: null,
        risks: ['开通前会复核自建服务部署状态', '开通后仍以服务端状态为准'],
        media: null
      },
      steps: [
        ['submit', '开通场景'],
        ['verify', '复核场景列表']
      ]
    })
  })
  handle(IPC.avatarClose, ({ scene }) => {
    const account = ctx.auth.ensureAccount()
    return ctx.jobs.createApprovedJob({
      type: 'avatar_biz_close',
      title: `关闭场景 · ${sceneLabel(scene)}`,
      accountId: account.id,
      input: { scene },
      summary: {
        title: '确认关闭场景',
        operation: '场景关闭',
        accountLabel: accountLabel(account.id),
        lines: [{ label: '场景', value: sceneLabel(scene) }],
        content: null,
        risks: ['已关闭的场景不再响应，重复关闭不会重复调用'],
        media: null
      },
      steps: [
        ['submit', '关闭场景'],
        ['verify', '复核场景列表']
      ]
    })
  })
  handle(IPC.avatarSetRuntime, ({ scene, external }) => {
    const account = ctx.auth.ensureAccount()
    return ctx.jobs.createApprovedJob({
      type: 'avatar_runtime',
      title: `切换运行时 · ${sceneLabel(scene)}`,
      accountId: account.id,
      input: { scene, external },
      summary: {
        title: '确认切换服务方式',
        operation: '热切换',
        accountLabel: accountLabel(account.id),
        lines: [
          { label: '场景', value: sceneLabel(scene) },
          { label: '目标服务', value: external ? '自建服务' : '内部服务' }
        ],
        content: null,
        risks: ['切换不会改变开通状态', 'Changed=false 仍视为成功'],
        media: null
      },
      steps: [
        ['submit', '提交热切换'],
        ['verify', '复核状态']
      ]
    })
  })

  // ---- agent ----
  handle(IPC.agentInfo, () => ctx.agent.info())
  handle(IPC.agentDownloadTemplate, () => ctx.agent.downloadTemplate())
  const assertWorkspaceFile = (path: string): void => {
    if (!isInside(ctx.paths.workspaces, path)) {
      throw new AppError('FILE_INVALID', '文件必须位于工作区内')
    }
  }
  handle(IPC.agentInspect, ({ zipPath }) => {
    assertWorkspaceFile(zipPath)
    return ctx.agent.inspect(zipPath)
  })
  handle(IPC.agentUpload, ({ zipPath }) => {
    assertWorkspaceFile(zipPath)
    const inspection = ctx.agent.inspect(zipPath)
    if (!inspection.ok) throw new AppError('ZIP_INVALID', inspection.problems.join('；'))
    const result = ctx.jobs.createApprovedJob({
      type: 'code_upload',
      title: '上传代码包',
      input: { zipPath, sha256: inspection.sha256 },
      summary: {
        title: '确认上传代码包',
        operation: '代码上传',
        accountLabel: accountLabel(ctx.activeAccountId()),
        lines: [
          { label: '文件', value: inspection.name },
          { label: '大小', value: `${(inspection.bytes / 1024 / 1024).toFixed(2)} MB` },
          { label: '文件数', value: String(inspection.entries.length) }
        ],
        content: null,
        risks: ['应用不执行代码包内容', '上传后会复核本次 Artifact URL'],
        media: {
          name: inspection.name,
          bytes: inspection.bytes,
          sha256Short: inspection.sha256.slice(0, 12),
          extra: null
        }
      },
      steps: [
        ['upload', '上传代码包'],
        ['verify', '复核代码包']
      ]
    })
    return { ...result, inspection }
  })
  handle(IPC.agentPublish, async ({ artifactId }) => {
    const info = await ctx.agent.info()
    if (!info.artifactUrl) throw new AppError('PRECONDITION_FAILED', '请先上传代码包')
    if (artifactId && artifactId !== info.artifactUrl) {
      throw new AppError('PRECONDITION_FAILED', '代码包已变化，请重新确认')
    }
    return ctx.jobs.createApprovedJob({
      type: 'code_publish',
      title: '发布自建 Agent',
      input: { artifactUrl: info.artifactUrl },
      summary: {
        title: '确认发布 Agent',
        operation: 'Agent 发布',
        accountLabel: accountLabel(ctx.activeAccountId()),
        lines: [{ label: 'Artifact', value: '本次上传返回的链接' }],
        content: null,
        risks: ['发布后需要等待部署', '部署成功不会自动切流'],
        media: null
      },
      steps: [
        ['publish', '开始发布'],
        ['deploy', '等待部署']
      ]
    })
  })
  handle(IPC.agentStatus, ({ jobId }) => ctx.jobs.pollDeploy(jobId))
  handle(IPC.agentOpenFolder, ({ path }) => ctx.agent.openFolder(path))

  // ---- jobs ----
  handle(IPC.jobsList, (input) => ctx.jobs.list(input ?? {}))
  handle(IPC.jobsDetail, ({ jobId }) => ctx.jobs.detail(jobId))
  handle(IPC.jobsCancel, ({ jobId }) => ctx.jobs.cancel(jobId))
  handle(IPC.jobsReconcile, ({ jobId }) => ctx.jobs.reconcileNow(jobId))
  handle(IPC.jobsRetry, ({ jobId }) => ctx.jobs.retry(jobId))
  handle(IPC.jobsRaw, ({ jobId }) => {
    const detail = ctx.jobs.detail(jobId)
    let truncated = false
    const steps = detail.steps.map((step) => {
      const row = ctx.db
        .prepare('SELECT request_json, response_json FROM job_step WHERE job_id = ? AND seq = ?')
        .get(jobId, step.seq) as Record<string, unknown> | undefined
      let request = redactRaw(row?.request_json)
      let response = redactRaw(row?.response_json)
      if (request && request.length > 256 * 1024) {
        request = request.slice(0, 256 * 1024)
        truncated = true
      }
      if (response && response.length > 256 * 1024) {
        response = response.slice(0, 256 * 1024)
        truncated = true
      }
      return { seq: step.seq, name: step.name, request, response, logId: step.logId }
    })
    return { jobId, steps, truncated }
  })
  handle(IPC.jobsAudit, (input) => ctx.repos.audit.list(input ?? {}))
  handle(IPC.jobsAuditExport, async ({ format }) => {
    const entries = ctx.repos.audit.list({ limit: 5000 })
    const content = auditExportContent(entries, format)
    const result = await saveExport(
      '导出审计记录',
      `审计记录.${format}`,
      format === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'JSON', extensions: ['json'] }],
      content
    )
    return { ...result, rows: entries.length }
  })

  // ---- settings ----
  handle(IPC.settingsGet, () => ctx.settings.get())
  handle(IPC.settingsUpdate, async (patch) => {
    const before = ctx.settings.get()
    const updated = ctx.settings.update(patch)
    if (before.cliPath !== updated.cliPath || before.demoMode !== updated.demoMode) {
      await ctx.cli.reprobe()
    }
    return updated
  })
  const diagnosticsData = async () => {
    let authStatus = null
    try {
      authStatus = await ctx.auth.status()
    } catch {
      authStatus = null
    }
    return {
      generatedAt: Date.now(),
      appVersion: ctx.appVersion,
      platform: process.platform,
      arch: process.arch,
      cli: ctx.cli.current(),
      auth: authStatus,
      dbVersion: ctx.db.version,
      dbReadOnly: ctx.db.readOnly,
      recentErrors: ctx.repos.invocations.recentErrors(20),
      logsDir: ctx.paths.logs,
      retentionDays: ctx.settings.get().rawRetentionDays
    }
  }
  handle(IPC.settingsDiagnostics, () => diagnosticsData())
  handle(IPC.settingsExportDiagnostics, async () => {
    const diagnostics = await diagnosticsData()
    let logLines: string[] = []
    try {
      const latest = readdirSync(ctx.paths.logs)
        .filter((name) => name.startsWith('workbench-') && name.endsWith('.log'))
        .sort()
        .pop()
      if (latest) {
        const text = readFileSync(`${ctx.paths.logs}/${latest}`, 'utf8')
        logLines = text.split('\n').filter(Boolean).slice(-200)
      }
    } catch {
      logLines = []
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      note: '诊断包只含环境摘要与已脱敏日志，不含数据库、素材、二维码或凭据。',
      diagnostics,
      logs: logLines
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const result = await saveExport(
      '导出诊断包',
      `diagnostics-${stamp}.json`,
      [{ name: 'JSON', extensions: ['json'] }],
      JSON.stringify(payload, null, 2)
    )
    return { ...result, rows: logLines.length }
  })
  handle(IPC.settingsClearCache, ({ scope }) => {
    const cleared = ctx.repos.maintenance.clearResponses(
      scope === 'all' ? 0 : ctx.settings.get().rawRetentionDays
    )
    return { cleared }
  })
  handle(IPC.settingsExportWorkspace, ({ workspaceId }) => exportWorkspace(workspaceId))
  handle(IPC.settingsDeleteWorkspace, async ({ workspaceId, confirmName, deleteAuthDir }) => {
    await removeWorkspace(ctx, workspaceId, confirmName, deleteAuthDir)
    return { removed: true }
  })

  // ---- sync ----
  handle(IPC.syncStatus, () => ctx.sync.status())
  handle(IPC.syncRefresh, (input) => ctx.sync.refresh(input))

  // ---- agent chat ----
  handle(IPC.chatThreads, () => {
    const models = ctx.models.list()
    return {
      threads: ctx.repos.agent.listThreads(ctx.workspaceId(), ctx.activeAccountId()),
      models,
      defaultModelId: ctx.models.defaultId()
    }
  })
  handle(IPC.chatThread, ({ threadId }) => {
    const detail = ctx.repos.agent.detail(threadId)
    if (!detail) throw new AppError('NOT_FOUND', '会话不存在')
    const active = ctx.activeAccountId()
    if (detail.thread.accountId && active && detail.thread.accountId !== active) {
      throw new AppError('NOT_FOUND', '会话不属于当前账号')
    }
    return detail
  })
  handle(IPC.chatSend, (input) => ctx.runtime.send(input))
  handle(IPC.chatCancel, ({ runId }) => ({ canceled: ctx.runtime.cancel(runId) }))
  handle(IPC.chatDelete, ({ threadId }) => {
    ctx.repos.agent.deleteThread(threadId)
    return { removed: true }
  })
  handle(IPC.chatModels, () => ({
    models: ctx.models.list(),
    defaultModelId: ctx.models.defaultId()
  }))
  handle(IPC.chatModelSave, (input) => ctx.models.save(input))
  handle(IPC.chatModelRemove, ({ id }) => {
    ctx.models.remove(id)
    return { removed: true }
  })
  handle(IPC.chatModelTest, ({ id }) => ctx.models.test(id))
  handle(IPC.chatSkills, () => listSkills())

  // ---- content center ----
  handle(IPC.contentList, (input) =>
    ctx.repos.content.list(ctx.workspaceId(), input?.kind, ctx.activeAccountId())
  )
  handle(IPC.contentSave, (input) =>
    ctx.repos.content.save({
      workspaceId: ctx.workspaceId(),
      accountId: ctx.activeAccountId(),
      kind: input.kind,
      title: input.title,
      body: input.body,
      ...(input.status ? { status: input.status } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(input.meta ? { meta: input.meta } : {}),
      ...(input.id ? { id: input.id } : {})
    })
  )
  handle(IPC.contentRemove, ({ id }) => {
    ctx.repos.content.remove(id)
    return { removed: true }
  })

  // ---- memory ----
  handle(IPC.memoryList, (input) =>
    ctx.repos.memory.list(ctx.workspaceId(), input?.accountId ?? ctx.activeAccountId())
  )
  handle(IPC.memorySave, (input) =>
    ctx.repos.memory.save({
      workspaceId: ctx.workspaceId(),
      accountId: ctx.activeAccountId(),
      kind: input.kind,
      category: input.category ?? 'general',
      content: input.content,
      source: input.source ?? 'user',
      confidence: input.confidence ?? 1,
      ...(input.id ? { id: input.id } : {})
    })
  )
  handle(IPC.memoryRemove, ({ id }) => {
    ctx.repos.memory.remove(id)
    return { removed: true }
  })
  handle(IPC.memoryClear, () => ({
    cleared: ctx.repos.memory.clear(ctx.workspaceId(), ctx.activeAccountId())
  }))

  // ---- automation ----
  handle(IPC.automationList, () => ctx.automation.list())
  handle(IPC.automationSave, (input) => ctx.automation.save(input))
  handle(IPC.automationRemove, ({ id }) => {
    ctx.automation.remove(id)
    return { removed: true }
  })
  handle(IPC.automationRun, ({ id }) => ctx.automation.runNow(id))
}

async function removeWorkspace(
  ctx: AppContext,
  workspaceId: string,
  confirmName: string,
  deleteAuthDir: boolean
): Promise<void> {
  const workspace = ctx.repos.workspaces.get(workspaceId)
  if (!workspace) throw new AppError('NOT_FOUND', '工作区不存在')
  if (workspace.name !== confirmName) {
    throw new AppError('PRECONDITION_FAILED', '工作区名称与确认文本不一致')
  }
  if (ctx.repos.workspaces.list().length <= 1) {
    throw new AppError('PRECONDITION_FAILED', '至少保留一个工作区')
  }
  const accounts = ctx.repos.accounts.list(workspaceId)
  const authRoot = workspaceAuthDir(ctx.paths, workspaceId)
  if (deleteAuthDir) {
    for (const account of accounts) {
      if (account.authDir && isInside(authRoot, account.authDir)) {
        rmSync(account.authDir, { recursive: true, force: true })
      }
    }
  }
  ctx.repos.workspaces.remove(workspaceId)
  const dir = workspaceDir(ctx.paths, workspaceId)
  if (deleteAuthDir) {
    rmSync(dir, { recursive: true, force: true })
  } else {
    rmSync(workspaceMediaDir(ctx.paths, workspaceId), { recursive: true, force: true })
    rmSync(workspaceAgentDir(ctx.paths, workspaceId), { recursive: true, force: true })
  }
  const next = ctx.repos.workspaces.list()[0]
  if (next) {
    ctx.repos.settings.setRaw('activeWorkspaceId', next.id)
    ctx.repos.settings.setRaw('activeAccountId', null)
  }
}

function redactRaw(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  try {
    const parsed = JSON.parse(text) as unknown
    return JSON.stringify(redactValue(parsed), null, 2)
  } catch {
    return redactText(text)
  }
}

function auditExportContent(entries: AuditEntry[], format: 'csv' | 'json'): string {
  if (format === 'json') return JSON.stringify(entries, null, 2)
  const header = ['时间', '操作', '结果', '账号', '目标', '请求哈希', '详情']
  const lines = [header.join(',')]
  for (const entry of entries) {
    lines.push(
      [
        csvCell(new Date(entry.ts).toISOString()),
        csvCell(entry.action),
        csvCell(entry.result),
        csvCell(entry.target ?? ''),
        csvCell(entry.actor),
        csvCell(entry.requestHash ?? ''),
        csvCell(entry.detail ?? '')
      ].join(',')
    )
  }
  return '\ufeff' + lines.join('\r\n')
}
