import { randomUUID } from 'node:crypto'

import type {
  Account,
  AgentAttachment,
  AgentMessage,
  AgentRun,
  AgentRunStatus,
  AgentThread,
  AgentThreadDetail,
  AgentToolCall,
  AppSettings,
  ApprovalDto,
  ApprovalSummary,
  AuditEntry,
  AutomationTask,
  AvatarState,
  ContentItem,
  ContentKind,
  ContentStatus,
  JobDetail,
  JobStatus,
  JobStep,
  JobSummary,
  JobType,
  MediaInfo,
  MemoryItem,
  ModelConfigSummary,
  ModelProvider,
  ReplyDraft,
  SearchKind,
  SearchPage,
  SearchResultItem,
  StepStatus,
  SyncState,
  UnixMs,
  VideoSummary,
  Workspace
} from '../../../shared/types'
import type { Db } from '../database'

type Row = Record<string, unknown>

function asString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export class Repos {
  constructor(readonly db: Db) {}

  settings = {
    get: (defaults: AppSettings): AppSettings => {
      const rows = this.db.prepare('SELECT key, value_json FROM setting').all() as Row[]
      const out: AppSettings = { ...defaults }
      for (const row of rows) {
        const key = String(row.key)
        try {
          const value = JSON.parse(String(row.value_json)) as unknown
          if (key in out) (out as unknown as Record<string, unknown>)[key] = value
        } catch {
          // 忽略损坏的设置项
        }
      }
      return out
    },
    update: (patch: Partial<AppSettings>): void => {
      this.db.transaction(() => {
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined) continue
          this.db
            .prepare('INSERT INTO setting(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json')
            .run(key, JSON.stringify(value))
        }
      })
    },
    getRaw: <T>(key: string, fallback: T): T => {
      const row = this.db.prepare('SELECT value_json FROM setting WHERE key = ?').get(key) as Row | undefined
      if (!row) return fallback
      try {
        return JSON.parse(String(row.value_json)) as T
      } catch {
        return fallback
      }
    },
    setRaw: (key: string, value: unknown): void => {
      this.db
        .prepare('INSERT INTO setting(key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json')
        .run(key, JSON.stringify(value))
    }
  }

  workspaces = {
    ensureDefault: (): Workspace => {
      const active = this.settings.getRaw<string | null>('activeWorkspaceId', null)
      const existing = active ? this.workspaces.get(active) : null
      if (existing) return existing
      const first = this.workspaces.list()[0]
      if (first) {
        this.settings.setRaw('activeWorkspaceId', first.id)
        return first
      }
      const created = this.workspaces.create('我的工作区')
      this.settings.setRaw('activeWorkspaceId', created.id)
      return created
    },
    list: (): Workspace[] => {
      const rows = this.db.prepare('SELECT id, name, created_at FROM workspace ORDER BY created_at').all() as Row[]
      return rows.map(mapWorkspace)
    },
    get: (id: string): Workspace | null => {
      const row = this.db.prepare('SELECT id, name, created_at FROM workspace WHERE id = ?').get(id) as Row | undefined
      return row ? mapWorkspace(row) : null
    },
    create: (name: string): Workspace => {
      const now = Date.now()
      const id = randomUUID()
      this.db.prepare('INSERT INTO workspace(id, name, created_at) VALUES (?, ?, ?)').run(id, name, now)
      return { id, name, createdAt: now }
    },
    remove: (id: string): void => {
      this.db.transaction(() => {
        const accounts = this.db
          .prepare('SELECT id FROM account WHERE workspace_id = ?')
          .all(id) as Row[]
        for (const account of accounts) {
          const accountId = String(account.id)
          this.db.prepare('DELETE FROM reply_draft WHERE account_id = ?').run(accountId)
          this.db.prepare('DELETE FROM comment_snapshot WHERE account_id = ?').run(accountId)
          this.db.prepare('DELETE FROM avatar_state WHERE account_id = ?').run(accountId)
          this.db.prepare('DELETE FROM publish_record WHERE account_id = ?').run(accountId)
        }
        const queries = this.db
          .prepare('SELECT id FROM search_query WHERE workspace_id = ?')
          .all(id) as Row[]
        for (const query of queries) {
          this.db.prepare('DELETE FROM search_result WHERE query_id = ?').run(String(query.id))
        }
        this.db.prepare('DELETE FROM search_query WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM content_item WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM memory_item WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM model_config WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM automation_task WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM agent_thread WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM job WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM media WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM cli_installation WHERE id = ?').run(id)
        this.db.prepare('DELETE FROM audit_log WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM account WHERE workspace_id = ?').run(id)
        this.db.prepare('DELETE FROM workspace WHERE id = ?').run(id)
      })
    }
  }

  accounts = {
    list: (workspaceId: string): Account[] => {
      const rows = this.db
        .prepare('SELECT * FROM account WHERE workspace_id = ? ORDER BY created_at')
        .all(workspaceId) as Row[]
      return rows.map(mapAccount)
    },
    get: (id: string): Account | null => {
      const row = this.db.prepare('SELECT * FROM account WHERE id = ?').get(id) as Row | undefined
      return row ? mapAccount(row) : null
    },
    findActive: (workspaceId: string): Account | null => {
      const activeId = this.settings.getRaw<string | null>('activeAccountId', null)
      if (activeId) {
        const account = this.accounts.get(activeId)
        if (account && account.workspaceId === workspaceId) return account
      }
      const list = this.accounts.list(workspaceId)
      if (list[0]) {
        this.settings.setRaw('activeAccountId', list[0].id)
        return list[0]
      }
      return null
    },
    create: (input: {
      workspaceId: string
      label: string
      authDir: string | null
      nickname?: string | null
      openId?: string | null
      avatarUrl?: string | null
    }): Account => {
      const id = randomUUID()
      const now = Date.now()
      this.db
        .prepare(
          'INSERT INTO account(id, workspace_id, label, open_id, nickname, avatar_url, auth_dir, missing_scopes_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          id,
          input.workspaceId,
          input.label,
          input.openId ?? null,
          input.nickname ?? null,
          input.avatarUrl ?? null,
          input.authDir,
          '[]',
          now
        )
      return this.accounts.get(id)!
    },
    updateStatus: (input: {
      id: string
      nickname: string | null
      openId: string | null
      avatarUrl: string | null
      missingScopes: string[]
      reauthorizationRequired: boolean
      statusJson: string
    }): void => {
      this.db
        .prepare(
          'UPDATE account SET nickname = COALESCE(?, nickname), open_id = COALESCE(?, open_id), avatar_url = COALESCE(?, avatar_url), missing_scopes_json = ?, reauth_required = ?, last_status_json = ?, last_checked_at = ? WHERE id = ?'
        )
        .run(
          input.nickname,
          input.openId,
          input.avatarUrl,
          JSON.stringify(input.missingScopes),
          input.reauthorizationRequired ? 1 : 0,
          input.statusJson,
          Date.now(),
          input.id
        )
    },
    touch: (id: string): void => {
      this.db.prepare('UPDATE account SET last_checked_at = ? WHERE id = ?').run(Date.now(), id)
    },
    syncProfile: (input: {
      id: string
      nickname: string | null
      openId: string | null
      avatarUrl: string | null
      uniqueId: string | null
      signature: string | null
      followerCount: number | null
      followingCount: number | null
      totalFavorited: number | null
      awemeCount: number | null
    }): void => {
      const now = Date.now()
      this.db
        .prepare(
          `UPDATE account SET nickname = COALESCE(?, nickname), open_id = COALESCE(?, open_id), avatar_url = COALESCE(?, avatar_url),
             unique_id = COALESCE(?, unique_id), signature = COALESCE(?, signature), follower_count = COALESCE(?, follower_count),
             following_count = COALESCE(?, following_count), total_favorited = COALESCE(?, total_favorited),
             aweme_count = COALESCE(?, aweme_count), synced_at = ?, last_checked_at = ? WHERE id = ?`
        )
        .run(
          input.nickname,
          input.openId,
          input.avatarUrl,
          input.uniqueId,
          input.signature,
          input.followerCount,
          input.followingCount,
          input.totalFavorited,
          input.awemeCount,
          now,
          now,
          input.id
        )
    },
    setLabel: (id: string, label: string): void => {
      this.db.prepare('UPDATE account SET label = ? WHERE id = ?').run(label, id)
    },
    setAuthDir: (id: string, authDir: string | null): void => {
      this.db.prepare('UPDATE account SET auth_dir = ? WHERE id = ?').run(authDir, id)
    },
    remove: (id: string): void => {
      this.db.transaction(() => {
        this.db.prepare('DELETE FROM account WHERE id = ?').run(id)
        this.db.prepare('DELETE FROM avatar_state WHERE account_id = ?').run(id)
        this.db.prepare('DELETE FROM content_item WHERE account_id = ?').run(id)
        this.db.prepare('DELETE FROM memory_item WHERE account_id = ?').run(id)
      })
    },
    count: (workspaceId: string): number => {
      const row = this.db.prepare('SELECT COUNT(*) AS n FROM account WHERE workspace_id = ?').get(workspaceId) as Row
      return Number(row.n ?? 0)
    }
  }

  cli = {
    save: (input: {
      workspaceId: string
      path: string
      version: string
      platform: string
      arch: string
      fingerprint: string | null
    }): void => {
      this.db
        .prepare(
          `INSERT INTO cli_installation(id, path, version, channel, platform, arch, help_fingerprint, last_verified_at)
           VALUES (?, ?, ?, 'cli', ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET path = excluded.path, version = excluded.version, platform = excluded.platform,
             arch = excluded.arch, help_fingerprint = excluded.help_fingerprint, last_verified_at = excluded.last_verified_at`
        )
        .run(input.workspaceId, input.path, input.version, input.platform, input.arch, input.fingerprint, Date.now())
    },
    get: (workspaceId: string): { path: string; version: string; fingerprint: string | null; at: UnixMs } | null => {
      const row = this.db.prepare('SELECT * FROM cli_installation WHERE id = ?').get(workspaceId) as Row | undefined
      if (!row) return null
      return {
        path: String(row.path),
        version: String(row.version),
        fingerprint: asString(row.help_fingerprint),
        at: Number(row.last_verified_at)
      }
    }
  }

  videos = {
    upsert: (accountId: string, video: VideoSummary, raw?: unknown): void => {
      if (!video.videoId) return
      const now = Date.now()
      this.db
        .prepare(
          `INSERT INTO video(account_id, video_id, title, description, caption, cover_url, share_url, create_time,
             duration_ms, media_type, digg_count, comment_count, share_count, collect_count, play_count, is_private,
             author_name, raw_json, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(account_id, video_id) DO UPDATE SET title = excluded.title, description = excluded.description,
             caption = excluded.caption, cover_url = excluded.cover_url, share_url = excluded.share_url,
             create_time = excluded.create_time, duration_ms = excluded.duration_ms, media_type = excluded.media_type,
             digg_count = excluded.digg_count, comment_count = excluded.comment_count, share_count = excluded.share_count,
             collect_count = excluded.collect_count, play_count = excluded.play_count, is_private = excluded.is_private,
             author_name = excluded.author_name, raw_json = excluded.raw_json, synced_at = excluded.synced_at`
        )
        .run(
          accountId,
          video.videoId,
          video.title,
          (video as VideoSummary & { description?: string | null }).description ?? null,
          (video as VideoSummary & { caption?: string | null }).caption ?? null,
          video.coverUrl,
          video.shareUrl ?? null,
          video.createTime,
          video.durationMs,
          video.mediaType,
          video.stats.digg,
          video.stats.comment,
          video.stats.share,
          video.stats.collect ?? null,
          video.stats.play,
          video.isPrivate === null ? null : video.isPrivate ? 1 : 0,
          video.authorName,
          raw === undefined ? null : JSON.stringify(raw),
          video.syncedAt ?? now
        )
    },
    list: (accountId: string, input: { limit: number; maxTime?: string | undefined }): VideoSummary[] => {
      const params: (string | number)[] = [accountId]
      let where = 'account_id = ?'
      if (input.maxTime) {
        where += ' AND create_time IS NOT NULL AND create_time < ?'
        params.push(Number(input.maxTime))
      }
      params.push(input.limit)
      const rows = this.db
        .prepare(`SELECT * FROM video WHERE ${where} ORDER BY create_time DESC LIMIT ?`)
        .all(...params) as Row[]
      return rows.map(mapVideoRow)
    },
    get: (accountId: string, videoId: string): VideoSummary | null => {
      const row = this.db
        .prepare('SELECT * FROM video WHERE account_id = ? AND video_id = ?')
        .get(accountId, videoId) as Row | undefined
      return row ? mapVideoRow(row) : null
    },
    count: (accountId: string): number => {
      const row = this.db.prepare('SELECT COUNT(*) AS n FROM video WHERE account_id = ?').get(accountId) as Row
      return Number(row.n ?? 0)
    },
    syncState: (accountId: string): {
      state: SyncState
      lastSyncedAt: UnixMs | null
      lastError: string | null
      remoteVideoCount: number | null
    } => {
      const row = this.db
        .prepare('SELECT * FROM video_sync_state WHERE account_id = ?')
        .get(accountId) as Row | undefined
      return row
        ? {
            state: String(row.state) as SyncState,
            lastSyncedAt: asNumber(row.last_synced_at),
            lastError: asString(row.last_error),
            remoteVideoCount: asNumber(row.remote_video_count)
          }
        : { state: 'idle', lastSyncedAt: null, lastError: null, remoteVideoCount: null }
    },
    setSyncState: (input: {
      accountId: string
      state: SyncState
      lastSyncedAt?: number | null
      lastError?: string | null
      remoteVideoCount?: number | null
    }): void => {
      this.db
        .prepare(
          `INSERT INTO video_sync_state(account_id, state, last_synced_at, last_error, remote_video_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(account_id) DO UPDATE SET state = excluded.state,
             last_synced_at = COALESCE(excluded.last_synced_at, video_sync_state.last_synced_at),
             last_error = excluded.last_error,
             remote_video_count = COALESCE(excluded.remote_video_count, video_sync_state.remote_video_count),
             updated_at = excluded.updated_at`
        )
        .run(
          input.accountId,
          input.state,
          input.lastSyncedAt ?? null,
          input.lastError ?? null,
          input.remoteVideoCount ?? null,
          Date.now()
        )
    }
  }

  content = {
    list: (workspaceId: string, kind?: ContentKind | undefined, accountId?: string | null): ContentItem[] => {
      const params: (string)[] = [workspaceId]
      let where = 'workspace_id = ?'
      if (kind) {
        where += ' AND kind = ?'
        params.push(kind)
      }
      if (accountId) {
        where += ' AND account_id = ?'
        params.push(accountId)
      }
      const rows = this.db
        .prepare(`SELECT * FROM content_item WHERE ${where} ORDER BY updated_at DESC`)
        .all(...params) as Row[]
      return rows.map(mapContentRow)
    },
    get: (id: string): ContentItem | null => {
      const row = this.db.prepare('SELECT * FROM content_item WHERE id = ?').get(id) as Row | undefined
      return row ? mapContentRow(row) : null
    },
    save: (input: {
      id?: string | undefined
      workspaceId: string
      accountId: string | null
      kind: ContentKind
      title: string
      body: string
      status?: ContentStatus | undefined
      source?: string | undefined
      meta?: Record<string, unknown> | undefined
    }): ContentItem => {
      const now = Date.now()
      if (input.id) {
        this.db
          .prepare(
            `UPDATE content_item SET kind = ?, title = ?, body = ?, status = ?, source = ?, meta_json = ?, updated_at = ? WHERE id = ?`
          )
          .run(
            input.kind,
            input.title,
            input.body,
            input.status ?? 'idea',
            input.source ?? 'manual',
            JSON.stringify(input.meta ?? {}),
            now,
            input.id
          )
        return this.content.get(input.id)!
      }
      const id = randomUUID()
      this.db
        .prepare(
          `INSERT INTO content_item(id, workspace_id, account_id, kind, title, body, meta_json, status, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.workspaceId,
          input.accountId,
          input.kind,
          input.title,
          input.body,
          JSON.stringify(input.meta ?? {}),
          input.status ?? 'idea',
          input.source ?? 'manual',
          now,
          now
        )
      return this.content.get(id)!
    },
    remove: (id: string): void => {
      this.db.prepare('DELETE FROM content_item WHERE id = ?').run(id)
    }
  }

  memory = {
    list: (workspaceId: string, accountId: string | null): MemoryItem[] => {
      const rows = this.db
        .prepare(
          'SELECT * FROM memory_item WHERE workspace_id = ? AND (account_id = ? OR account_id IS NULL) ORDER BY updated_at DESC'
        )
        .all(workspaceId, accountId) as Row[]
      return rows.map(mapMemoryRow)
    },
    save: (input: {
      id?: string | undefined
      workspaceId: string
      accountId: string | null
      kind: MemoryItem['kind']
      category: string
      content: string
      source: string
      confidence: number
    }): MemoryItem => {
      const now = Date.now()
      if (input.id) {
        this.db
          .prepare(
            'UPDATE memory_item SET kind = ?, category = ?, content = ?, source = ?, confidence = ?, updated_at = ? WHERE id = ?'
          )
          .run(input.kind, input.category, input.content, input.source, input.confidence, now, input.id)
        return this.memory.get(input.id)!
      }
      const id = randomUUID()
      this.db
        .prepare(
          `INSERT INTO memory_item(id, workspace_id, account_id, kind, category, content, source, confidence, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.workspaceId,
          input.accountId,
          input.kind,
          input.category,
          input.content,
          input.source,
          input.confidence,
          now,
          now
        )
      return this.memory.get(id)!
    },
    get: (id: string): MemoryItem | null => {
      const row = this.db.prepare('SELECT * FROM memory_item WHERE id = ?').get(id) as Row | undefined
      return row ? mapMemoryRow(row) : null
    },
    remove: (id: string): void => {
      this.db.prepare('DELETE FROM memory_item WHERE id = ?').run(id)
    },
    clear: (workspaceId: string, accountId: string | null): number => {
      const result = this.db
        .prepare('DELETE FROM memory_item WHERE workspace_id = ? AND (account_id = ? OR account_id IS NULL)')
        .run(workspaceId, accountId)
      return Number(result.changes ?? 0)
    }
  }

  models = {
    list: (workspaceId: string): ModelConfigSummary[] => {
      const rows = this.db
        .prepare('SELECT * FROM model_config WHERE workspace_id = ? ORDER BY is_default DESC, updated_at DESC')
        .all(workspaceId) as Row[]
      return rows.map(mapModelRow)
    },
    getRow: (id: string): Row | null => {
      const row = this.db.prepare('SELECT * FROM model_config WHERE id = ?').get(id) as Row | undefined
      return row ?? null
    },
    save: (input: {
      id?: string | undefined
      workspaceId: string
      provider: ModelProvider
      label: string
      baseUrl: string
      model: string
      keyCipher?: string | undefined
      keyHint?: string | null | undefined
      isDefault: boolean
      tools: boolean
    }): ModelConfigSummary => {
      const now = Date.now()
      const id = input.id ?? randomUUID()
      this.db.transaction(() => {
        if (input.isDefault) {
          this.db.prepare('UPDATE model_config SET is_default = 0 WHERE workspace_id = ?').run(input.workspaceId)
        }
        if (input.id) {
          this.db
            .prepare(
              `UPDATE model_config SET provider = ?, label = ?, base_url = ?, model = ?, key_cipher = COALESCE(?, key_cipher),
                 key_hint = COALESCE(?, key_hint), is_default = ?, tools = ?, updated_at = ? WHERE id = ?`
            )
            .run(
              input.provider,
              input.label,
              input.baseUrl,
              input.model,
              input.keyCipher ?? null,
              input.keyHint ?? null,
              input.isDefault ? 1 : 0,
              input.tools ? 1 : 0,
              now,
              id
            )
        } else {
          this.db
            .prepare(
              `INSERT INTO model_config(id, workspace_id, provider, label, base_url, model, key_cipher, key_hint, is_default, tools, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              id,
              input.workspaceId,
              input.provider,
              input.label,
              input.baseUrl,
              input.model,
              input.keyCipher ?? null,
              input.keyHint ?? null,
              input.isDefault ? 1 : 0,
              input.tools ? 1 : 0,
              now,
              now
            )
        }
      })
      const row = this.models.getRow(id)!
      return mapModelRow(row)
    },
    remove: (id: string, workspaceId: string): void => {
      this.db.transaction(() => {
        this.db.prepare('DELETE FROM model_config WHERE id = ?').run(id)
        const next = this.db
          .prepare('SELECT id FROM model_config WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 1')
          .get(workspaceId) as Row | undefined
        if (next) this.db.prepare('UPDATE model_config SET is_default = 1 WHERE id = ?').run(String(next.id))
      })
    },
    markTest: (id: string, ok: boolean, error: string | null): void => {
      this.db
        .prepare('UPDATE model_config SET last_test_at = ?, last_test_ok = ?, last_test_error = ? WHERE id = ?')
        .run(Date.now(), ok ? 1 : 0, error, id)
    }
  }

  automation = {
    list: (workspaceId: string, accountId?: string | null): AutomationTask[] => {
      const rows = accountId
        ? (this.db
            .prepare('SELECT * FROM automation_task WHERE workspace_id = ? AND (account_id = ? OR account_id IS NULL) ORDER BY created_at DESC')
            .all(workspaceId, accountId) as Row[])
        : (this.db
            .prepare('SELECT * FROM automation_task WHERE workspace_id = ? ORDER BY created_at DESC')
            .all(workspaceId) as Row[])
      return rows.map(mapAutomationRow)
    },
    get: (id: string): AutomationTask | null => {
      const row = this.db.prepare('SELECT * FROM automation_task WHERE id = ?').get(id) as Row | undefined
      return row ? mapAutomationRow(row) : null
    },
    save: (input: {
      id?: string | undefined
      workspaceId: string
      accountId: string | null
      name: string
      kind: 'sync' | 'agent'
      intervalMinutes: number
      prompt: string | null
      enabled: boolean
    }): AutomationTask => {
      const now = Date.now()
      const id = input.id ?? randomUUID()
      const nextRunAt = input.enabled ? now + input.intervalMinutes * 60_000 : null
      if (input.id) {
        const current = this.automation.get(input.id)
        this.db
          .prepare(
            `UPDATE automation_task SET name = ?, kind = ?, interval_minutes = ?, prompt = ?, enabled = ?,
               next_run_at = ?, updated_at = ? WHERE id = ?`
          )
          .run(
            input.name,
            input.kind,
            input.intervalMinutes,
            input.prompt,
            input.enabled ? 1 : 0,
            input.enabled ? current?.nextRunAt ?? nextRunAt : null,
            now,
            input.id
          )
      } else {
        this.db
          .prepare(
            `INSERT INTO automation_task(id, workspace_id, account_id, name, kind, interval_minutes, prompt, enabled, next_run_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.workspaceId,
            input.accountId,
            input.name,
            input.kind,
            input.intervalMinutes,
            input.prompt,
            input.enabled ? 1 : 0,
            nextRunAt,
            now,
            now
          )
      }
      return this.automation.get(id)!
    },
    remove: (id: string): void => {
      this.db.prepare('DELETE FROM automation_task WHERE id = ?').run(id)
    },
    due: (now: number, accountId?: string | null): AutomationTask[] => {
      const rows = accountId
        ? (this.db
            .prepare('SELECT * FROM automation_task WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? AND (account_id = ? OR account_id IS NULL) ORDER BY next_run_at LIMIT 3')
            .all(now, accountId) as Row[])
        : (this.db
            .prepare('SELECT * FROM automation_task WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at LIMIT 3')
            .all(now) as Row[])
      return rows.map(mapAutomationRow)
    },
    markRun: (id: string, status: string, error: string | null, intervalMinutes: number): void => {
      const now = Date.now()
      this.db
        .prepare(
          'UPDATE automation_task SET last_run_at = ?, next_run_at = ?, last_status = ?, last_error = ?, updated_at = ? WHERE id = ?'
        )
        .run(now, now + intervalMinutes * 60_000, status, error, now, id)
    }
  }

  agent = {
    createThread: (input: { workspaceId: string; accountId: string | null; title: string }): AgentThread => {
      const id = randomUUID()
      const now = Date.now()
      this.db
        .prepare('INSERT INTO agent_thread(id, workspace_id, account_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, input.workspaceId, input.accountId, input.title, now, now)
      return this.agent.getThread(id)!
    },
    listThreads: (workspaceId: string, accountId?: string | null, limit = 50): AgentThread[] => {
      const params: (string | number)[] = [workspaceId]
      let where = 't.workspace_id = ?'
      if (accountId) {
        where += ' AND (t.account_id = ? OR t.account_id IS NULL)'
        params.push(accountId)
      }
      params.push(limit)
      const rows = this.db
        .prepare(
          `SELECT t.*, (SELECT COUNT(*) FROM agent_message m WHERE m.thread_id = t.id) AS message_count,
             (SELECT content FROM agent_message m WHERE m.thread_id = t.id AND m.role = 'user' ORDER BY m.seq DESC LIMIT 1) AS preview
           FROM agent_thread t WHERE ${where} ORDER BY t.updated_at DESC LIMIT ?`
        )
        .all(...params) as Row[]
      return rows.map(mapAgentThreadRow)
    },
    getThread: (id: string): AgentThread | null => {
      const row = this.db
        .prepare(
          `SELECT t.*, (SELECT COUNT(*) FROM agent_message m WHERE m.thread_id = t.id) AS message_count,
             (SELECT content FROM agent_message m WHERE m.thread_id = t.id AND m.role = 'user' ORDER BY m.seq DESC LIMIT 1) AS preview
           FROM agent_thread t WHERE t.id = ?`
        )
        .get(id) as Row | undefined
      return row ? mapAgentThreadRow(row) : null
    },
    detail: (id: string): AgentThreadDetail | null => {
      const thread = this.agent.getThread(id)
      if (!thread) return null
      const rows = this.db
        .prepare('SELECT * FROM agent_message WHERE thread_id = ? ORDER BY seq')
        .all(id) as Row[]
      return { thread, messages: rows.map(mapAgentMessageRow), runs: this.agent.listRuns(id) }
    },
    appendMessage: (input: {
      threadId: string
      role: AgentMessage['role']
      content: string
      toolCalls?: AgentToolCall[] | null
      toolCallId?: string | null
      toolName?: string | null
      status?: string | null
      attachments?: AgentAttachment[] | null
    }): AgentMessage => {
      const id = randomUUID()
      const now = Date.now()
      const seqRow = this.db
        .prepare('SELECT MAX(seq) AS n FROM agent_message WHERE thread_id = ?')
        .get(input.threadId) as Row
      const seq = Number(seqRow.n ?? 0) + 1
      this.db
        .prepare(
          `INSERT INTO agent_message(id, thread_id, seq, role, content, tool_calls_json, tool_call_id, tool_name, status, attachments_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.threadId,
          seq,
          input.role,
          input.content,
          input.toolCalls ? JSON.stringify(input.toolCalls) : null,
          input.toolCallId ?? null,
          input.toolName ?? null,
          input.status ?? null,
          input.attachments && input.attachments.length > 0 ? JSON.stringify(input.attachments) : null,
          now
        )
      this.db.prepare('UPDATE agent_thread SET updated_at = ? WHERE id = ?').run(now, input.threadId)
      const row = this.db.prepare('SELECT * FROM agent_message WHERE id = ?').get(id) as Row
      return mapAgentMessageRow(row)
    },
    updateToolCalls: (messageId: string, calls: AgentToolCall[]): void => {
      this.db
        .prepare('UPDATE agent_message SET tool_calls_json = ? WHERE id = ?')
        .run(JSON.stringify(calls), messageId)
    },
    deleteThread: (id: string): void => {
      this.db.prepare('DELETE FROM agent_thread WHERE id = ?').run(id)
    },
    createRun: (input: {
      threadId: string
      provider: string
      model: string
    }): AgentRun => {
      const id = randomUUID()
      const now = Date.now()
      this.db
        .prepare('INSERT INTO agent_run(id, thread_id, status, provider, model, started_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, input.threadId, 'running', input.provider, input.model, now)
      return {
        id,
        threadId: input.threadId,
        status: 'running',
        error: null,
        provider: input.provider,
        model: input.model,
        steps: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        startedAt: now,
        finishedAt: null
      }
    },
    finishRun: (
      id: string,
      status: AgentRunStatus,
      error: string | null,
      steps: number,
      usage?: { promptTokens: number; completionTokens: number; totalTokens: number }
    ): void => {
      this.db
        .prepare(
          'UPDATE agent_run SET status = ?, error = ?, steps = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ?, finished_at = ? WHERE id = ?'
        )
        .run(
          status,
          error,
          steps,
          usage?.promptTokens ?? 0,
          usage?.completionTokens ?? 0,
          usage?.totalTokens ?? 0,
          Date.now(),
          id
        )
    },
    recoverRuns: (): number => {
      const result = this.db
        .prepare("UPDATE agent_run SET status = 'failed', error = '应用重启，任务中断', finished_at = ? WHERE status = 'running'")
        .run(Date.now())
      return Number(result.changes ?? 0)
    },
    listRuns: (threadId: string, limit = 10): AgentRun[] => {
      const rows = this.db
        .prepare('SELECT * FROM agent_run WHERE thread_id = ? ORDER BY started_at DESC LIMIT ?')
        .all(threadId, limit) as Row[]
      return rows.map((row) => ({
        id: String(row.id),
        threadId: String(row.thread_id),
        status: String(row.status) as AgentRunStatus,
        error: asString(row.error),
        provider: asString(row.provider),
        model: asString(row.model),
        steps: Number(row.steps ?? 0),
        promptTokens: Number(row.prompt_tokens ?? 0),
        completionTokens: Number(row.completion_tokens ?? 0),
        totalTokens: Number(row.total_tokens ?? 0),
        startedAt: Number(row.started_at),
        finishedAt: asNumber(row.finished_at)
      }))
    }
  }

  jobs = {
    create: (input: {
      workspaceId: string
      accountId: string | null
      type: JobType
      title: string
      status: JobStatus
      idempotencyKey: string
      input: unknown
      payloadHash: string
      retryOf?: string | null
    }): string => {
      const id = randomUUID()
      const now = Date.now()
      this.db
        .prepare(
          `INSERT INTO job(id, workspace_id, account_id, type, title, status, idempotency_key, input_json, payload_hash, state_json, retry_of, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?)`
        )
        .run(
          id,
          input.workspaceId,
          input.accountId,
          input.type,
          input.title,
          input.status,
          input.idempotencyKey,
          JSON.stringify(input.input),
          input.payloadHash,
          input.retryOf ?? null,
          now,
          now
        )
      return id
    },
    getRaw: (id: string): Row | null => {
      const row = this.db.prepare('SELECT * FROM job WHERE id = ?').get(id) as Row | undefined
      return row ?? null
    },
    get: (id: string, accountLabel: (accountId: string | null) => string | null): JobSummary | null => {
      const row = this.jobs.getRaw(id)
      if (!row) return null
      return mapJob(row, accountLabel)
    },
    detail: (id: string, accountLabel: (accountId: string | null) => string | null): JobDetail | null => {
      const row = this.jobs.getRaw(id)
      if (!row) return null
      const job = mapJob(row, accountLabel)
      const steps = this.db
        .prepare('SELECT * FROM job_step WHERE job_id = ? ORDER BY seq')
        .all(id) as Row[]
      const approvalRow = this.db
        .prepare('SELECT * FROM approval WHERE job_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(id) as Row | undefined
      let inputSummary = ''
      try {
        inputSummary = summarizeInput(JSON.parse(String(row.input_json)))
      } catch {
        inputSummary = '{}'
      }
      return {
        ...job,
        inputSummary,
        steps: steps.map(mapStep),
        approval: approvalRow ? mapApproval(approvalRow) : null,
        resultSummary: asString(row.result_json)
          ? summarizeInput(JSON.parse(String(row.result_json)))
          : null,
        logId: asString(row.log_id)
      }
    },
    list: (filter: {
      workspaceId: string
      status?: JobStatus | undefined
      type?: string | undefined
      accountId?: string | undefined
      limit?: number | undefined
    }, accountLabel: (accountId: string | null) => string | null): JobSummary[] => {
      const where: string[] = ['workspace_id = ?']
      const params: (string | number)[] = [filter.workspaceId]
      if (filter.status) {
        where.push('status = ?')
        params.push(filter.status)
      }
      if (filter.type) {
        where.push('type = ?')
        params.push(filter.type)
      }
      if (filter.accountId) {
        where.push('account_id = ?')
        params.push(filter.accountId)
      }
      params.push(filter.limit ?? 50)
      const rows = this.db
        .prepare(`SELECT * FROM job WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`)
        .all(...params) as Row[]
      return rows.map((row) => mapJob(row, accountLabel))
    },
    updateStatus: (
      id: string,
      status: JobStatus,
      extra: {
        errorCode?: string | null
        errorMessage?: string | null
        result?: unknown
        logId?: string | null
        finished?: boolean
      } = {}
    ): void => {
      const now = Date.now()
      this.db
        .prepare(
          'UPDATE job SET status = ?, error_code = ?, error_message = ?, result_json = COALESCE(?, result_json), log_id = COALESCE(?, log_id), updated_at = ?, finished_at = ? WHERE id = ?'
        )
        .run(
          status,
          extra.errorCode ?? null,
          extra.errorMessage ?? null,
          extra.result === undefined ? null : JSON.stringify(extra.result),
          extra.logId ?? null,
          now,
          extra.finished === false ? null : status === 'succeeded' || status === 'failed' || status === 'canceled' ? now : null,
          id
        )
    },
    setState: (id: string, state: Record<string, unknown>): void => {
      const row = this.db.prepare('SELECT state_json FROM job WHERE id = ?').get(id) as Row | undefined
      let current: Record<string, unknown> = {}
      try {
        current = row ? (JSON.parse(String(row.state_json)) as Record<string, unknown>) : {}
      } catch {
        current = {}
      }
      this.db
        .prepare('UPDATE job SET state_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify({ ...current, ...state }), Date.now(), id)
    },
    getState: (id: string): Record<string, unknown> => {
      const row = this.db.prepare('SELECT state_json FROM job WHERE id = ?').get(id) as Row | undefined
      if (!row) return {}
      try {
        return JSON.parse(String(row.state_json)) as Record<string, unknown>
      } catch {
        return {}
      }
    },
    addStep: (input: {
      jobId: string
      seq: number
      name: string
      label: string
      status?: StepStatus
      requestSummary?: string | null
    }): void => {
      this.db
        .prepare(
          'INSERT INTO job_step(id, job_id, seq, name, label, status, request_summary) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          randomUUID(),
          input.jobId,
          input.seq,
          input.name,
          input.label,
          input.status ?? 'pending',
          input.requestSummary ?? null
        )
    },
    startStep: (jobId: string, seq: number): void => {
      this.db
        .prepare("UPDATE job_step SET status = 'running', started_at = ? WHERE job_id = ? AND seq = ?")
        .run(Date.now(), jobId, seq)
    },
    finishStep: (input: {
      jobId: string
      seq: number
      status: StepStatus
      request?: unknown
      response?: unknown
      requestSummary?: string | null
      responseSummary?: string | null
      errorCode?: string | null
      errorMessage?: string | null
      logId?: string | null
    }): void => {
      this.db
        .prepare(
          `UPDATE job_step SET status = ?, request_json = COALESCE(?, request_json), response_json = COALESCE(?, response_json),
             request_summary = COALESCE(?, request_summary), response_summary = COALESCE(?, response_summary),
             error_code = ?, error_message = ?, log_id = COALESCE(?, log_id), finished_at = ? WHERE job_id = ? AND seq = ?`
        )
        .run(
          input.status,
          input.request === undefined ? null : JSON.stringify(input.request),
          input.response === undefined ? null : JSON.stringify(input.response),
          input.requestSummary ?? null,
          input.responseSummary ?? null,
          input.errorCode ?? null,
          input.errorMessage ?? null,
          input.logId ?? null,
          Date.now(),
          input.jobId,
          input.seq
        )
    },
    stepCount: (jobId: string): number => {
      const row = this.db.prepare('SELECT COUNT(*) AS n FROM job_step WHERE job_id = ?').get(jobId) as Row
      return Number(row.n ?? 0)
    },
    markRunningUnknown: (): number => {
      const rows = this.db.prepare("SELECT id FROM job WHERE status = 'running'").all() as Row[]
      for (const row of rows) {
        const id = String(row.id)
        this.db
          .prepare("UPDATE job SET status = 'unknown', error_code = 'WRITE_OUTCOME_UNKNOWN', error_message = '应用在任务执行中被中断，结果待确认', updated_at = ? WHERE id = ?")
          .run(Date.now(), id)
        this.db
          .prepare("UPDATE job_step SET status = 'unknown', finished_at = ? WHERE job_id = ? AND status IN ('running', 'pending')")
          .run(Date.now(), id)
      }
      return rows.length
    },
    findActiveByIdem: (key: string, since: number): Row | null => {
      const row = this.db
        .prepare(
          "SELECT * FROM job WHERE idempotency_key = ? AND created_at >= ? AND status NOT IN ('failed','canceled') ORDER BY created_at DESC LIMIT 1"
        )
        .get(key, since) as Row | undefined
      return row ?? null
    },
    lastForMedia: (accountId: string, sha256: string, since: number): { publishedAt: UnixMs; videoId: string | null; status: string }[] => {
      const rows = this.db
        .prepare(
          "SELECT created_at, video_id, status FROM publish_record WHERE account_id = ? AND media_sha256 = ? AND created_at >= ? ORDER BY created_at DESC"
        )
        .all(accountId, sha256, since) as Row[]
      return rows.map((row) => ({
        publishedAt: Number(row.created_at),
        videoId: asString(row.video_id),
        status: String(row.status)
      }))
    },
    approvals: {
      create: (input: {
        jobId: string
        payloadHash: string
        summary: ApprovalSummary
        approvedBy: string
        expiresAt: number
      }): string => {
        const id = randomUUID()
        this.db
          .prepare(
            'INSERT INTO approval(id, job_id, payload_hash, summary_json, status, expires_at, approved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(id, input.jobId, input.payloadHash, JSON.stringify(input.summary), 'pending', input.expiresAt, input.approvedBy, Date.now())
        return id
      },
      get: (id: string): Row | null => {
        const row = this.db.prepare('SELECT * FROM approval WHERE id = ?').get(id) as Row | undefined
        return row ?? null
      },
      latestForJob: (jobId: string): Row | null => {
        const row = this.db
          .prepare('SELECT * FROM approval WHERE job_id = ? ORDER BY created_at DESC LIMIT 1')
          .get(jobId) as Row | undefined
        return row ?? null
      },
      approve: (id: string): void => {
        this.db.prepare("UPDATE approval SET status = 'approved', approved_at = ? WHERE id = ?").run(Date.now(), id)
      },
      decline: (id: string): void => {
        this.db.prepare("UPDATE approval SET status = 'declined' WHERE id = ?").run(Date.now(), id)
      }
    }
  }

  media = {
    insert: (input: {
      workspaceId: string
      accountId: string | null
      kind: 'video' | 'image' | 'zip' | 'audio'
      path: string
      sha256: string
      bytes: number
      width?: number | null
      height?: number | null
      durationMs?: number | null
      probe?: unknown
    }): MediaInfo => {
      const id = randomUUID()
      const now = Date.now()
      this.db
        .prepare(
          'INSERT INTO media(id, workspace_id, account_id, kind, path, sha256, bytes, width, height, duration_ms, probe_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          id,
          input.workspaceId,
          input.accountId,
          input.kind,
          input.path,
          input.sha256,
          input.bytes,
          input.width ?? null,
          input.height ?? null,
          input.durationMs ?? null,
          input.probe === undefined ? null : JSON.stringify(input.probe),
          now
        )
      return {
        id,
        name: input.path.split('/').pop() ?? input.path,
        path: input.path,
        kind: input.kind,
        bytes: input.bytes,
        sha256: input.sha256,
        width: input.width ?? null,
        height: input.height ?? null,
        durationMs: input.durationMs ?? null,
        createdAt: now
      }
    },
    findByPath: (path: string): MediaInfo | null => {
      const row = this.db
        .prepare('SELECT * FROM media WHERE path = ? ORDER BY created_at DESC LIMIT 1')
        .get(path) as Row | undefined
      return row ? mapMedia(row) : null
    },
    get: (id: string): MediaInfo | null => {
      const row = this.db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Row | undefined
      return row ? mapMedia(row) : null
    },
    list: (workspaceId: string, kind?: MediaInfo['kind']): MediaInfo[] => {
      const params: string[] = [workspaceId]
      let where = 'workspace_id = ?'
      if (kind) {
        where += ' AND kind = ?'
        params.push(kind)
      }
      const rows = this.db
        .prepare(`SELECT * FROM media WHERE ${where} ORDER BY created_at DESC LIMIT 200`)
        .all(...params) as Row[]
      return rows.map(mapMedia)
    }
  }

  publish = {
    insert: (input: {
      jobId: string
      accountId: string
      mediaId: string | null
      mediaSha256: string | null
      text: string
      privateStatus: number
    }): string => {
      const id = randomUUID()
      this.db
        .prepare(
          'INSERT INTO publish_record(id, job_id, account_id, media_id, media_sha256, cover_image_id, video_id, text, private_status, status, created_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)'
        )
        .run(id, input.jobId, input.accountId, input.mediaId, input.mediaSha256, input.text, input.privateStatus, 'pending', Date.now())
      return id
    },
    update: (jobId: string, patch: Record<string, unknown>): void => {
      const allowed = ['remote_media_id', 'cover_image_id', 'video_id', 'status', 'response_json', 'verified_at']
      const entries = Object.entries(patch).filter(([key]) => allowed.includes(key))
      if (entries.length === 0) return
      const sets = entries.map(([key]) => `${key} = ?`).join(', ')
      this.db
        .prepare(`UPDATE publish_record SET ${sets} WHERE job_id = ?`)
        .run(...entries.map(([, value]) => (typeof value === 'object' ? JSON.stringify(value) : (value as string | number | null))), jobId)
    },
    getByJob: (jobId: string): Row | null => {
      const row = this.db.prepare('SELECT * FROM publish_record WHERE job_id = ?').get(jobId) as Row | undefined
      return row ?? null
    },
    findReusable: (accountId: string, sha256: string): { remoteMediaId: string; videoId: string | null } | null => {
      const row = this.db
        .prepare(
          "SELECT remote_media_id, video_id FROM publish_record WHERE account_id = ? AND media_sha256 = ? AND remote_media_id IS NOT NULL ORDER BY created_at DESC LIMIT 1"
        )
        .get(accountId, sha256) as Row | undefined
      if (!row || !row.remote_media_id) return null
      return { remoteMediaId: String(row.remote_media_id), videoId: asString(row.video_id) }
    },
    historyForMedia: (accountId: string, sha256: string, since: number): { publishedAt: UnixMs; videoId: string | null; status: string }[] => {
      const rows = this.db
        .prepare('SELECT created_at, video_id, status FROM publish_record WHERE account_id = ? AND media_sha256 = ? AND created_at >= ? ORDER BY created_at DESC')
        .all(accountId, sha256, since) as Row[]
      return rows.map((row) => ({
        publishedAt: Number(row.created_at),
        videoId: asString(row.video_id),
        status: String(row.status)
      }))
    }
  }

  comments = {
    upsertSnapshot: (input: {
      accountId: string
      videoId: string
      commentId: string
      parentId: string | null
      text: string
      user: unknown
      raw: unknown
    }): void => {
      this.db
        .prepare(
          `INSERT INTO comment_snapshot(id, account_id, video_id, comment_id, parent_id, text, user_json, created_at, raw_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(account_id, comment_id) DO UPDATE SET text = excluded.text, user_json = excluded.user_json, raw_json = excluded.raw_json`
        )
        .run(
          randomUUID(),
          input.accountId,
          input.videoId,
          input.commentId,
          input.parentId,
          input.text,
          JSON.stringify(input.user ?? null),
          Date.now(),
          JSON.stringify(input.raw ?? null)
        )
    }
  }

  drafts = {
    list: (accountId: string): ReplyDraft[] => {
      const rows = this.db
        .prepare('SELECT * FROM reply_draft WHERE account_id = ? ORDER BY updated_at DESC')
        .all(accountId) as Row[]
      return rows.map(mapDraft)
    },
    save: (input: {
      accountId: string
      id?: string | undefined
      videoId: string
      commentId: string
      rootCommentId?: string | undefined
      replyToReplyId?: string | undefined
      text: string
      targetText: string
      targetAuthor: string
    }): ReplyDraft => {
      const now = Date.now()
      if (input.id) {
        this.db
          .prepare(
            'UPDATE reply_draft SET text = ?, target_text = ?, target_author = ?, root_comment_id = ?, reply_to_reply_id = ?, updated_at = ? WHERE id = ?'
          )
          .run(
            input.text,
            input.targetText,
            input.targetAuthor,
            input.rootCommentId ?? null,
            input.replyToReplyId ?? null,
            now,
            input.id
          )
        const row = this.db.prepare('SELECT * FROM reply_draft WHERE id = ?').get(input.id) as Row
        return mapDraft(row)
      }
      const id = randomUUID()
      this.db
        .prepare(
          'INSERT INTO reply_draft(id, account_id, video_id, comment_id, root_comment_id, reply_to_reply_id, text, target_text, target_author, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          id,
          input.accountId,
          input.videoId,
          input.commentId,
          input.rootCommentId ?? null,
          input.replyToReplyId ?? null,
          input.text,
          input.targetText,
          input.targetAuthor,
          'draft',
          now,
          now
        )
      const row = this.db.prepare('SELECT * FROM reply_draft WHERE id = ?').get(id) as Row
      return mapDraft(row)
    },
    remove: (id: string): void => {
      this.db.prepare('DELETE FROM reply_draft WHERE id = ?').run(id)
    }
  }

  search = {
    createQuery: (input: {
      accountId: string
      workspaceId: string
      kind: SearchKind
      keyword: string
      params: unknown
      searchId: string | null
      cursor: string | null
      hasMore: boolean
    }): string => {
      const id = randomUUID()
      const now = Date.now()
      this.db
        .prepare(
          'INSERT INTO search_query(id, account_id, workspace_id, kind, keyword, params_json, search_id, cursor, has_more, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
        )
        .run(
          id,
          input.accountId,
          input.workspaceId,
          input.kind,
          input.keyword,
          JSON.stringify(input.params),
          input.searchId,
          input.cursor,
          input.hasMore ? 1 : 0,
          now,
          now
        )
      return id
    },
    updateQuery: (id: string, cursor: string | null, hasMore: boolean, searchId: string | null): void => {
      this.db
        .prepare('UPDATE search_query SET cursor = ?, has_more = ?, search_id = COALESCE(?, search_id), updated_at = ? WHERE id = ?')
        .run(cursor, hasMore ? 1 : 0, searchId, Date.now(), id)
    },
    getQuery: (id: string): Row | null => {
      const row = this.db.prepare('SELECT * FROM search_query WHERE id = ?').get(id) as Row | undefined
      return row ?? null
    },
    listQueries: (workspaceId: string): Row[] => {
      return this.db
        .prepare('SELECT * FROM search_query WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 40')
        .all(workspaceId) as Row[]
    },
    insertResults: (queryId: string, items: SearchResultItem[]): void => {
      const now = Date.now()
      this.db.transaction(() => {
        for (const item of items) {
          this.db
            .prepare(
              `INSERT INTO search_result(id, query_id, item_type, item_id, rank, title, author_json, stats_json, raw_json, mark, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
               ON CONFLICT(query_id, item_id) DO NOTHING`
            )
            .run(
              randomUUID(),
              queryId,
              item.itemType,
              item.id,
              item.rank,
              item.title,
              JSON.stringify({ name: item.authorName, avatar: item.authorAvatar, id: item.authorId }),
              JSON.stringify({ digg: item.diggCount, cover: item.coverUrl, createTime: item.createTime, durationMs: item.durationMs }),
              null,
              now
            )
        }
        this.db
          .prepare('UPDATE search_query SET total = (SELECT COUNT(*) FROM search_result WHERE query_id = ?), updated_at = ? WHERE id = ?')
          .run(queryId, now, queryId)
      })
    },
    results: (queryId: string): SearchResultItem[] => {
      const rows = this.db
        .prepare('SELECT * FROM search_result WHERE query_id = ? ORDER BY rank')
        .all(queryId) as Row[]
      return rows.map(mapSearchResult)
    },
    annotate: (resultId: string, mark: string | null): void => {
      this.db.prepare('UPDATE search_result SET mark = ? WHERE id = ?').run(mark, resultId)
    }
  }

  avatar = {
    save: (accountId: string, state: AvatarState): void => {
      this.db
        .prepare(
          `INSERT INTO avatar_state(account_id, has_avatar, biz_json, profile, voice_json, publish_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(account_id) DO UPDATE SET has_avatar = excluded.has_avatar, biz_json = excluded.biz_json,
             profile = excluded.profile, voice_json = excluded.voice_json, publish_json = excluded.publish_json, updated_at = excluded.updated_at`
        )
        .run(
          accountId,
          state.hasAvatar === null ? null : state.hasAvatar ? 1 : 0,
          JSON.stringify({ bizList: state.bizList, externalBizIds: state.externalBizIds }),
          state.profile,
          JSON.stringify(state.voice),
          JSON.stringify(state.highCode),
          Date.now()
        )
    },
    get: (accountId: string): AvatarState | null => {
      const row = this.db.prepare('SELECT * FROM avatar_state WHERE account_id = ?').get(accountId) as Row | undefined
      if (!row) return null
      const biz = safeJson<{ bizList: AvatarState['bizList']; externalBizIds: string[] }>(row.biz_json, {
        bizList: null,
        externalBizIds: []
      })
      return {
        hasAvatar: row.has_avatar === null ? null : Number(row.has_avatar) === 1,
        bizList: biz.bizList,
        externalBizIds: biz.externalBizIds,
        profile: asString(row.profile),
        voice: safeJson<AvatarState['voice']>(row.voice_json, null),
        highCode: safeJson<AvatarState['highCode']>(row.publish_json, null),
        errors: [],
        fetchedAt: Number(row.updated_at)
      }
    }
  }

  audit = {
    append: (input: {
      workspaceId: string | null
      accountId: string | null
      actor: string
      action: string
      target: string | null
      requestHash: string | null
      result: string
      detail: unknown
    }): void => {
      this.db
        .prepare(
          'INSERT INTO audit_log(ts, workspace_id, account_id, actor, action, target, request_hash, result, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          Date.now(),
          input.workspaceId,
          input.accountId,
          input.actor,
          input.action,
          input.target,
          input.requestHash,
          input.result,
          JSON.stringify(input.detail ?? null)
        )
    },
    list: (filter: { limit?: number; accountId?: string; action?: string; result?: string }): AuditEntry[] => {
      const where: string[] = []
      const params: (string | number)[] = []
      if (filter.accountId) {
        where.push('account_id = ?')
        params.push(filter.accountId)
      }
      if (filter.action) {
        where.push('action = ?')
        params.push(filter.action)
      }
      if (filter.result) {
        where.push('result = ?')
        params.push(filter.result)
      }
      params.push(filter.limit ?? 200)
      const rows = this.db
        .prepare(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ts DESC LIMIT ?`)
        .all(...params) as Row[]
      return rows.map((row) => ({
        id: Number(row.id),
        ts: Number(row.ts),
        actor: String(row.actor),
        action: String(row.action),
        target: asString(row.target),
        requestHash: asString(row.request_hash),
        result: String(row.result),
        detail: asString(row.detail_json)
      }))
    }
  }

  invocations = {
    append: (record: {
      logId: string
      command: string
      argsRedacted: string[]
      jobId: string | null
      accountId: string | null
      exitCode: number | null
      durationMs: number
      errorCode: string | null
      timedOut: boolean
    }): void => {
      this.db
        .prepare(
          'INSERT INTO invocation_log(ts, log_id, command, args_redacted, account_id, job_id, exit_code, duration_ms, error_code, timed_out) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          Date.now(),
          record.logId,
          record.command,
          JSON.stringify(record.argsRedacted),
          record.accountId,
          record.jobId,
          record.exitCode,
          record.durationMs,
          record.errorCode,
          record.timedOut ? 1 : 0
        )
    },
    recentErrors: (limit = 20): { ts: UnixMs; code: string; message: string }[] => {
      const rows = this.db
        .prepare('SELECT ts, command, error_code FROM invocation_log WHERE error_code IS NOT NULL ORDER BY ts DESC LIMIT ?')
        .all(limit) as Row[]
      return rows.map((row) => ({
        ts: Number(row.ts),
        code: String(row.error_code),
        message: String(row.command)
      }))
    },
    clear: (): number => {
      const row = this.db.prepare('SELECT COUNT(*) AS n FROM invocation_log').get() as Row
      this.db.prepare('DELETE FROM invocation_log').run()
      return Number(row.n ?? 0)
    }
  }

  maintenance = {
    clearResponses: (retentionDays: number): number => {
      const cutoff =
        retentionDays <= 0 ? Number.MAX_SAFE_INTEGER : Date.now() - retentionDays * 24 * 60 * 60 * 1000
      let cleared = 0
      const step = this.db
        .prepare('UPDATE job_step SET request_json = NULL, response_json = NULL WHERE finished_at IS NOT NULL AND finished_at < ?')
        .run(cutoff)
      cleared += Number(step.changes ?? 0)
      const job = this.db
        .prepare('UPDATE job SET result_json = NULL WHERE finished_at IS NOT NULL AND finished_at < ?')
        .run(cutoff)
      cleared += Number(job.changes ?? 0)
      const publish = this.db
        .prepare('UPDATE publish_record SET response_json = NULL WHERE created_at < ?')
        .run(cutoff)
      cleared += Number(publish.changes ?? 0)
      const search = this.db
        .prepare('UPDATE search_result SET raw_json = NULL WHERE created_at < ?')
        .run(cutoff)
      cleared += Number(search.changes ?? 0)
      return cleared
    }
  }
}

export function createRepos(db: Db): Repos {
  return new Repos(db)
}

function mapWorkspace(row: Row): Workspace {
  return { id: String(row.id), name: String(row.name), createdAt: Number(row.created_at) }
}

function mapAccount(row: Row): Account {
  const openId = asString(row.open_id)
  const status = safeJson<Record<string, unknown>>(row.last_status_json, {})
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    label: String(row.label ?? ''),
    openId,
    openIdMasked: openId ? maskId(openId) : null,
    nickname: asString(row.nickname),
    avatarUrl: asString(row.avatar_url),
    authDir: asString(row.auth_dir),
    authMode: authMode(asString(row.auth_dir)),
    loggedIn: status.logged_in === true,
    credentialStatus: typeof status.credential_status === 'string' ? status.credential_status : null,
    missingScopes: safeJson<string[]>(row.missing_scopes_json, []),
    reauthorizationRequired: Number(row.reauth_required ?? 0) === 1,
    lastCheckedAt: asNumber(row.last_checked_at),
    uniqueId: asString(row.unique_id),
    signature: asString(row.signature),
    followerCount: asNumber(row.follower_count),
    followingCount: asNumber(row.following_count),
    totalFavorited: asNumber(row.total_favorited),
    awemeCount: asNumber(row.aweme_count),
    syncedAt: asNumber(row.synced_at),
    createdAt: Number(row.created_at)
  }
}

function authMode(authDir: string | null): Account['authMode'] {
  if (!authDir) return 'system'
  const last = authDir.split(/[\\/]/).pop()
  return last === 'shared' ? 'shared' : 'isolated'
}

function maskId(id: string): string {
  if (id.length <= 6) return id
  return `…${id.slice(-6)}`
}

function mapJob(row: Row, accountLabel: (id: string | null) => string | null): JobSummary {
  const accountId = asString(row.account_id)
  return {
    id: String(row.id),
    type: String(row.type) as JobType,
    title: String(row.title),
    status: String(row.status) as JobStatus,
    accountId,
    accountLabel: accountLabel(accountId),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    finishedAt: asNumber(row.finished_at),
    errorCode: asString(row.error_code),
    errorMessage: asString(row.error_message),
    retryOf: asString(row.retry_of)
  }
}

function mapStep(row: Row): JobStep {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    seq: Number(row.seq),
    name: String(row.name),
    label: String(row.label),
    status: String(row.status) as StepStatus,
    startedAt: asNumber(row.started_at),
    finishedAt: asNumber(row.finished_at),
    errorCode: asString(row.error_code),
    errorMessage: asString(row.error_message),
    requestSummary: asString(row.request_summary),
    responseSummary: asString(row.response_summary),
    logId: asString(row.log_id)
  }
}

function mapApproval(row: Row): ApprovalDto {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    payloadHash: String(row.payload_hash),
    summary: safeJson<ApprovalSummary>(row.summary_json, {
      title: '',
      operation: '',
      accountLabel: '',
      lines: [],
      content: null,
      risks: [],
      media: null
    }),
    approvedAt: asNumber(row.approved_at),
    expiresAt: Number(row.expires_at)
  }
}

function mapMedia(row: Row): MediaInfo {
  return {
    id: String(row.id),
    name: String(row.path).split('/').pop() ?? String(row.path),
    path: String(row.path),
    kind: String(row.kind) as MediaInfo['kind'],
    bytes: Number(row.bytes),
    sha256: String(row.sha256),
    width: asNumber(row.width),
    height: asNumber(row.height),
    durationMs: asNumber(row.duration_ms),
    createdAt: Number(row.created_at)
  }
}

function mapDraft(row: Row): ReplyDraft {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    commentId: String(row.comment_id),
    rootCommentId: asString(row.root_comment_id),
    replyToReplyId: asString(row.reply_to_reply_id),
    text: String(row.text),
    targetText: String(row.target_text),
    targetAuthor: String(row.target_author),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  }
}

function mapSearchResult(row: Row): SearchResultItem {
  const author = safeJson<{ name?: string; avatar?: string; id?: string }>(row.author_json, {})
  const stats = safeJson<{ digg?: number; cover?: string; createTime?: number; durationMs?: number }>(row.stats_json, {})
  return {
    id: String(row.id),
    itemType: String(row.item_type) as SearchResultItem['itemType'],
    rank: Number(row.rank),
    title: asString(row.title) ?? '',
    authorName: author.name ?? null,
    authorAvatar: author.avatar ?? null,
    authorId: author.id ?? null,
    coverUrl: stats.cover ?? null,
    diggCount: stats.digg ?? null,
    createTime: stats.createTime ?? null,
    durationMs: stats.durationMs ?? null,
    mark: (asString(row.mark) as SearchResultItem['mark']) ?? null
  }
}

function mapVideoRow(row: Row): VideoSummary {
  return {
    videoId: String(row.video_id),
    title: String(row.title ?? ''),
    coverUrl: asString(row.cover_url),
    createTime: asNumber(row.create_time),
    durationMs: asNumber(row.duration_ms),
    mediaType: String(row.media_type ?? 'unknown') as VideoSummary['mediaType'],
    stats: {
      digg: Number(row.digg_count ?? 0),
      comment: Number(row.comment_count ?? 0),
      share: Number(row.share_count ?? 0),
      collect: asNumber(row.collect_count),
      play: asNumber(row.play_count)
    },
    authorName: asString(row.author_name),
    isPrivate: row.is_private === null || row.is_private === undefined ? null : Number(row.is_private) === 1,
    shareUrl: asString(row.share_url),
    description: asString(row.description),
    caption: asString(row.caption),
    syncedAt: asNumber(row.synced_at) ?? undefined
  }
}

function mapContentRow(row: Row): ContentItem {
  return {
    id: String(row.id),
    kind: String(row.kind) as ContentKind,
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    status: String(row.status ?? 'idea') as ContentStatus,
    source: String(row.source ?? 'manual'),
    meta: safeJson<Record<string, unknown>>(row.meta_json, {}),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  }
}

function mapMemoryRow(row: Row): MemoryItem {
  return {
    id: String(row.id),
    accountId: asString(row.account_id),
    kind: String(row.kind) as MemoryItem['kind'],
    category: String(row.category ?? 'general'),
    content: String(row.content ?? ''),
    source: String(row.source ?? 'user'),
    confidence: Number(row.confidence ?? 1),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  }
}

function mapModelRow(row: Row): ModelConfigSummary {
  return {
    id: String(row.id),
    provider: String(row.provider) as ModelProvider,
    label: String(row.label),
    baseUrl: String(row.base_url),
    model: String(row.model),
    hasKey: Boolean(row.key_cipher),
    keyHint: asString(row.key_hint),
    isDefault: Number(row.is_default ?? 0) === 1,
    tools: Number(row.tools ?? 1) === 1,
    lastTestAt: asNumber(row.last_test_at),
    lastTestOk: row.last_test_ok === null || row.last_test_ok === undefined ? null : Number(row.last_test_ok) === 1,
    lastTestError: asString(row.last_test_error)
  }
}

function mapAutomationRow(row: Row): AutomationTask {
  return {
    id: String(row.id),
    accountId: asString(row.account_id),
    name: String(row.name),
    kind: String(row.kind) as AutomationTask['kind'],
    intervalMinutes: Number(row.interval_minutes),
    prompt: asString(row.prompt),
    enabled: Number(row.enabled ?? 1) === 1,
    lastRunAt: asNumber(row.last_run_at),
    nextRunAt: asNumber(row.next_run_at),
    lastStatus: asString(row.last_status),
    lastError: asString(row.last_error),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  }
}

function mapAgentThreadRow(row: Row): AgentThread {
  return {
    id: String(row.id),
    title: String(row.title),
    accountId: asString(row.account_id),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    messageCount: Number(row.message_count ?? 0),
    preview: asString(row.preview)
  }
}

function mapAgentMessageRow(row: Row): AgentMessage {
  return {
    id: String(row.id),
    threadId: String(row.thread_id),
    seq: Number(row.seq),
    role: String(row.role) as AgentMessage['role'],
    content: String(row.content ?? ''),
    toolCalls: safeJson<AgentToolCall[] | null>(row.tool_calls_json, null),
    toolCallId: asString(row.tool_call_id),
    toolName: asString(row.tool_name),
    status: asString(row.status),
    attachments: safeJson<AgentAttachment[] | null>(row.attachments_json, null),
    createdAt: Number(row.created_at)
  }
}

export function safeJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback
  try {
    return JSON.parse(String(value)) as T
  } catch {
    return fallback
  }
}

function summarizeInput(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const parts: string[] = []
    for (const key of ['text', 'title', 'profile', 'scene', 'keyword', 'videoId', 'commentId']) {
      const item = record[key]
      if (typeof item === 'string' && item.trim()) parts.push(item.trim().slice(0, 80))
    }
    return parts.join(' · ')
  }
  return String(value)
}

export type SearchPageRow = SearchPage
