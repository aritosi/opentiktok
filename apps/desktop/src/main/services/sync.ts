import { buildCommentList, buildFollowerCount, buildUserProfile, buildVideoGet, buildVideoList } from '../../shared/commands'
import type { SyncEvent, SyncStatus, UserProfile, VideoSummary } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import type { Logger } from '../logging/logger'
import { mapComment, mapUserProfile, mapVideo, mapVideoDetail, asNumber, listFrom, pickDeep } from '../cli/mappers'
import type { AuthService } from './auth'

const STALE_MS = 5 * 60 * 1000

export class SyncService {
  private inflight: Promise<SyncStatus> | null = null
  private initialized = false

  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      logger: Logger
      workspaceId: () => string
      onEvent?: (event: SyncEvent) => void
    }
  ) {}

  async status(accountId?: string): Promise<SyncStatus> {
    const account = accountId
      ? this.deps.repos.accounts.get(accountId)
      : this.deps.repos.accounts.findActive(this.deps.workspaceId())
    if (!account) {
      return {
        state: 'not_logged_in',
        lastSyncedAt: null,
        lastError: null,
        videoCount: 0,
        remoteVideoCount: null,
        profileSyncedAt: null
      }
    }
    const sync = this.deps.repos.videos.syncState(account.id)
    const videoCount = this.deps.repos.videos.count(account.id)
    return {
      state: sync.state,
      lastSyncedAt: sync.lastSyncedAt,
      lastError: sync.lastError,
      videoCount,
      remoteVideoCount: sync.remoteVideoCount,
      profileSyncedAt: account.syncedAt ?? null
    }
  }

  async initialize(): Promise<void> {
    if (this.initialized) return
    this.initialized = true
    const account = this.deps.repos.accounts.findActive(this.deps.workspaceId())
    if (!account) return
    const state = this.deps.repos.videos.syncState(account.id)
    if (state.state === 'running') {
      this.deps.repos.videos.setSyncState({ accountId: account.id, state: 'idle', lastError: null })
    }
    setTimeout(() => {
      void this.refresh().catch((error) => {
        this.deps.logger.warn({ module: 'sync', action: 'startup' }, String(error))
      })
    }, 800)
  }

  async refreshIfStale(maxAgeMs = STALE_MS): Promise<SyncStatus> {
    const status = await this.status()
    if (status.lastSyncedAt && Date.now() - status.lastSyncedAt < maxAgeMs) return status
    return this.refresh()
  }

  /** 等待当前同步结束后再发起一次，用于写入后的结果核对。 */
  async refreshAfterWrite(): Promise<SyncStatus> {
    if (this.inflight) await this.inflight.catch(() => undefined)
    return this.refresh()
  }

  async refresh(options: { force?: boolean; includeComments?: boolean } = {}): Promise<SyncStatus> {
    if (this.inflight) return this.inflight
    this.inflight = this.runRefresh(options)
    try {
      return await this.inflight
    } finally {
      this.inflight = null
    }
  }

  private emit(event: SyncEvent): void {
    this.deps.onEvent?.(event)
  }

  private async runRefresh(options: { force?: boolean; includeComments?: boolean }): Promise<SyncStatus> {
    const account = this.deps.repos.accounts.findActive(this.deps.workspaceId())
    if (!account) {
      const status = await this.status()
      this.emit({ state: status.state, message: '还没有抖音账号', progress: null, status })
      return status
    }
    const accountId = account.id
    this.deps.repos.videos.setSyncState({ accountId, state: 'running', lastError: null })
    const running = await this.status(accountId)
    this.emit({ state: 'running', message: '正在读取账号信息', progress: 0.1, status: running })

    try {
      await this.deps.cli.ensureReady()
      const auth = await this.deps.auth.status(accountId)
      if (!auth.loggedIn) {
        this.deps.repos.videos.setSyncState({ accountId, state: 'not_logged_in', lastError: null })
        const status = await this.status(accountId)
        this.emit({ state: 'not_logged_in', message: '登录状态已失效，请重新连接', progress: null, status })
        return status
      }

      const profile = await this.fetchProfile(accountId)
      this.emit({ state: 'running', message: '已读取账号资料，正在同步作品', progress: 0.35, status: running })

      const { videos, remoteCount, errors } = await this.fetchVideos(accountId)
      for (const video of videos) this.deps.repos.videos.upsert(accountId, video)

      if (options.includeComments !== false) {
        this.emit({ state: 'running', message: '正在同步最近评论', progress: 0.75, status: running })
        await this.fetchComments(accountId, videos.slice(0, 3))
      }

      this.deps.repos.videos.setSyncState({
        accountId,
        state: errors.length > 0 ? 'error' : 'ready',
        lastSyncedAt: Date.now(),
        lastError: errors.length > 0 ? errors.slice(0, 3).join('; ') : null,
        remoteVideoCount: profile.awemeCount ?? remoteCount ?? null
      })
      const status = await this.status(accountId)
      this.emit({
        state: status.state,
        message: status.state === 'ready' ? '账号数据已同步' : '部分数据未能同步',
        progress: 1,
        status
      })
      return status
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.deps.repos.videos.setSyncState({ accountId, state: 'error', lastError: message })
      const status = await this.status(accountId)
      this.emit({ state: 'error', message, progress: null, status })
      this.deps.logger.warn({ module: 'sync', action: 'refresh', account_id: accountId }, message)
      return status
    }
  }

  private async fetchProfile(accountId: string): Promise<UserProfile> {
    const account = this.deps.repos.accounts.get(accountId)!
    const run = await this.deps.gateway.run(buildUserProfile(), {
      bin: this.deps.cli.bin(),
      accountId,
      authDir: account.authDir
    })
    const profile = mapUserProfile(run.envelope.data)
    let followerCount = profile.followerCount
    if (followerCount === null) {
      try {
        const follower = await this.deps.gateway.run(buildFollowerCount(), {
          bin: this.deps.cli.bin(),
          accountId,
          authDir: account.authDir
        })
        followerCount = asNumber(pickDeep(follower.envelope.data, ['follower_count', 'followerCount', 'count']))
      } catch {
        // 粉丝数不可用时保留资料中的空值
      }
    }
    this.deps.repos.accounts.syncProfile({
      id: accountId,
      nickname: profile.nickname,
      openId: profile.openId,
      avatarUrl: profile.avatarUrl,
      uniqueId: profile.uniqueId,
      signature: profile.signature,
      followerCount,
      followingCount: profile.followingCount ?? null,
      totalFavorited: profile.totalFavorited ?? null,
      awemeCount: profile.awemeCount ?? null
    })
    return { ...profile, followerCount }
  }

  private async fetchVideos(accountId: string): Promise<{
    videos: VideoSummary[]
    remoteCount: number | null
    errors: string[]
  }> {
    const account = this.deps.repos.accounts.get(accountId)!
    const errors: string[] = []
    const seen = new Map<string, VideoSummary>()
    let maxTime: string | undefined
    let remoteCount: number | null = null

    for (let page = 0; page < 3; page += 1) {
      const run = await this.deps.gateway.run(
        buildVideoList({ count: 30, ...(maxTime ? { maxTime } : {}) }),
        { bin: this.deps.cli.bin(), accountId, authDir: account.authDir }
      )
      const data = run.envelope.data
      const list = listFrom(data, ['aweme_list', 'video_list', 'item_list'])
      for (const item of list) {
        const video = mapVideo(item)
        if (video.videoId) seen.set(video.videoId, video)
      }
      const idsRaw = pickDeep(data, ['item_ids', 'itemIds'])
      const ids = Array.isArray(idsRaw) ? idsRaw.map(String) : []
      await Promise.all(
        ids.map(async (id) => {
          const existing = seen.get(id)
          if (existing?.title) return
          try {
            const detailRun = await this.deps.gateway.run(buildVideoGet([id]), {
              bin: this.deps.cli.bin(),
              accountId,
              authDir: account.authDir
            })
            const rawItem =
              pickDeep(detailRun.envelope.data, ['item_info', 'itemInfo']) ??
              listFrom(detailRun.envelope.data, ['item_list', 'aweme_list', 'video_list'])[0] ??
              {}
            const detail = mapVideoDetail(rawItem)
            if (detail.videoId || id) seen.set(detail.videoId || id, { ...detail, videoId: detail.videoId || id })
          } catch (error) {
            errors.push(`作品 ${id}: ${error instanceof Error ? error.message : String(error)}`)
          }
        })
      )
      remoteCount = remoteCount ?? ids.length
      const hasMore = Boolean(pickDeep(data, ['has_more', 'hasMore']))
      const cursor = pickDeep(data, ['cursor', 'next_cursor', 'max_cursor'])
      if (!hasMore || cursor === undefined || cursor === null || String(cursor) === maxTime) break
      maxTime = String(cursor)
    }

    return { videos: [...seen.values()], remoteCount, errors }
  }

  private async fetchComments(accountId: string, videos: VideoSummary[]): Promise<void> {
    const account = this.deps.repos.accounts.get(accountId)!
    for (const video of videos) {
      try {
        const run = await this.deps.gateway.run(buildCommentList(video.videoId, 20, '0'), {
          bin: this.deps.cli.bin(),
          accountId,
          authDir: account.authDir
        })
        const raw = listFrom(run.envelope.data, ['comments', 'comment_list', 'item_list'])
        for (const item of raw) {
          const comment = mapComment(item, video.videoId, null)
          if (!comment.commentId) continue
          this.deps.repos.comments.upsertSnapshot({
            accountId,
            videoId: video.videoId,
            commentId: comment.commentId,
            parentId: null,
            text: comment.text,
            user: comment.user,
            raw: item
          })
        }
      } catch {
        // 评论读取受接口权限限制时不影响账号与作品同步
      }
    }
  }
}
