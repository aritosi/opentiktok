import { AppError } from '../../shared/errors'
import {
  buildUserFavorites,
  buildUserFollowing,
  buildUserLikes,
  buildUserMutuals,
  buildVideoGet,
  buildVideoList,
  buildVideoText
} from '../../shared/commands'
import type { RelationPage, VideoDetail, VideoPage, VideoSummary } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import {
  asBool,
  asNumber,
  asRecord,
  asText,
  asUnixMs,
  listFrom,
  mapRelationUser,
  mapVideo,
  mapVideoDetail,
  pickDeep
} from '../cli/mappers'
import type { AuthService } from './auth'
import type { SyncService } from './sync'

export class ContentsService {
  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      sync: SyncService
    }
  ) {}

  async list(input: { count?: number; maxTime?: string; refresh?: boolean }): Promise<VideoPage> {
    const account = this.deps.auth.ensureAccount()
    const count = input.count ?? 20
    if (input.refresh || this.deps.repos.videos.count(account.id) === 0) {
      await this.deps.sync.refresh({ includeComments: false })
    }
    const rows = this.deps.repos.videos.list(account.id, {
      limit: count + 1,
      ...(input.maxTime ? { maxTime: input.maxTime } : {})
    })
    const hasMore = rows.length > count
    const items = hasMore ? rows.slice(0, count) : rows
    const last = items[items.length - 1]
    return {
      items,
      nextMaxTime: hasMore && last?.createTime ? String(last.createTime) : null,
      hasMore: hasMore && Boolean(last?.createTime)
    }
  }

  async detail(videoIds: string[]): Promise<VideoDetail[]> {
    if (videoIds.length === 0) return []
    if (videoIds.length > 20) throw new AppError('INVALID_ARGUMENT', '一次最多查询 20 个作品')
    const account = this.deps.auth.ensureAccount()
    const results: VideoDetail[] = []
    const missing: string[] = []
    for (const id of videoIds) {
      const cached = this.deps.repos.videos.get(account.id, id)
      if (cached) {
        results.push({
          ...cached,
          description: cached.description ?? null,
          caption: cached.caption ?? null,
          text: cached.caption ?? cached.description ?? null
        })
      } else {
        missing.push(id)
      }
    }
    if (missing.length > 0) {
      await this.deps.cli.ensureReady()
      for (const id of missing) {
        try {
          const run = await this.deps.gateway.run(buildVideoGet([id]), {
            bin: this.deps.cli.bin(),
            accountId: account.id,
            authDir: account.authDir
          })
          const rawItem =
            pickDeep(run.envelope.data, ['item_info', 'itemInfo']) ??
            listFrom(run.envelope.data, ['video_list', 'aweme_list', 'item_list', 'videos'])[0] ??
            null
          if (!rawItem) continue
          const video = mapVideoDetail(rawItem)
          if (!video.videoId) continue
          this.deps.repos.videos.upsert(account.id, video)
          results.push(video)
        } catch {
          // 单条作品不可读时保留其余结果
        }
      }
    }
    return videoIds
      .map((id) => results.find((video) => video.videoId === id))
      .filter((video): video is VideoDetail => Boolean(video))
  }

  async text(videoId: string): Promise<{ videoId: string; text: string | null }> {
    const account = this.deps.auth.ensureAccount()
    const cached = this.deps.repos.videos.get(account.id, videoId)
    if (cached?.caption || cached?.description) {
      return { videoId, text: cached.caption ?? cached.description ?? null }
    }
    await this.deps.cli.ensureReady()
    const run = await this.deps.gateway.run(buildVideoText(videoId), {
      bin: this.deps.cli.bin(),
      accountId: account.id,
      authDir: account.authDir
    })
    const data = asRecord(run.envelope.data)
    return {
      videoId,
      text: asText(pickDeep(data, ['high_quality_text', 'caption', 'text', 'desc'])) ?? null
    }
  }

  async relations(input: {
    kind: 'likes' | 'favorites' | 'mutuals' | 'following'
    count?: number
    maxTime?: string
    offset?: number
  }): Promise<RelationPage> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const count = input.count ?? 20
    const options = { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }

    if (input.kind === 'likes' || input.kind === 'favorites') {
      const spec =
        input.kind === 'likes'
          ? buildUserLikes(count, undefined, input.maxTime)
          : buildUserFavorites(count, undefined, input.maxTime)
      const run = await this.deps.gateway.run(spec, options)
      const data = run.envelope.data
      const videos = listFrom(data, ['item_list', 'video_list', 'aweme_list', 'videos']).map(mapVideo)
      const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']) ?? false)
      const cursorRaw = pickDeep(data, ['cursor', 'next_cursor'])
      const last = videos[videos.length - 1]
      return {
        kind: input.kind,
        videos,
        users: [],
        nextCursor:
          cursorRaw !== undefined && cursorRaw !== null
            ? String(cursorRaw)
            : hasMore && last?.createTime
              ? String(input.kind === 'favorites' ? Math.floor(last.createTime / 1000) : last.createTime)
              : null,
        nextOffset: null,
        hasMore,
        unitNote:
          input.kind === 'favorites'
            ? '时间单位为微秒；以上一页 Cursor 作为 MaxTime'
            : '时间单位为毫秒；区间左闭右开'
      }
    }

    if (input.kind === 'mutuals') {
      const offset = input.offset ?? 0
      const run = await this.deps.gateway.run(buildUserMutuals(count, offset), options)
      const data = run.envelope.data
      const users = listFrom(data, ['users', 'user_list', 'followers']).map(mapRelationUser)
      const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']) ?? false)
      return {
        kind: 'mutuals',
        videos: [],
        users,
        nextCursor: null,
        nextOffset: offset + users.length,
        hasMore,
        unitNote: '仅返回同样授权的互关用户；空对象表示对方未授权展示'
      }
    }

    const run = await this.deps.gateway.run(buildUserFollowing(count, input.maxTime), options)
    const data = run.envelope.data
    const rawUsers = listFrom(data, ['users', 'user_list', 'followers'])
    const times = listFrom(data, ['create_time_list', 'createTimeList'])
    const users = rawUsers.map((raw, index) => {
      const mapped = mapRelationUser(raw)
      const occurred = asUnixMs(times[index])
      return { ...mapped, ...(occurred !== null ? { followedAt: occurred } : {}) }
    })
    const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']) ?? false)
    const cursorRaw = pickDeep(data, ['cursor', 'next_cursor'])
    const lastTime = times[times.length - 1]
    return {
      kind: 'following',
      videos: [],
      users,
      nextCursor:
        cursorRaw !== undefined && cursorRaw !== null
          ? String(cursorRaw)
          : hasMore && lastTime !== undefined
            ? String(Math.floor(Number(lastTime)))
            : null,
      nextOffset: null,
      hasMore,
      unitNote: '时间单位为秒；MaxTime 包含，按原索引配对'
    }
  }

  cacheVideo(video: VideoSummary): void {
    if (!video.videoId) return
    const account = this.deps.auth.ensureAccount()
    this.deps.repos.videos.upsert(account.id, video)
  }

  async findVideoByTitle(title: string, since: number): Promise<VideoSummary | null> {
    const account = this.deps.auth.ensureAccount()
    try {
      await this.deps.sync.refreshAfterWrite()
    } catch {
      // 同步失败时继续用只读列表直接核对
    }
    const mirrored = this.deps.repos.videos
      .list(account.id, { limit: 200 })
      .find((video) => video.title.trim() === title.trim() && (video.createTime ?? 0) >= since)
    if (mirrored) return mirrored
    await this.deps.cli.ensureReady()
    const run = await this.deps.gateway.run(buildVideoList({ count: 30 }), {
      bin: this.deps.cli.bin(),
      accountId: account.id,
      authDir: account.authDir
    })
    const items = listFrom(run.envelope.data, ['video_list', 'aweme_list', 'item_list', 'videos']).map(mapVideo)
    const match = items.find((video) => video.title.trim() === title.trim() && (video.createTime ?? 0) >= since)
    if (match) this.deps.repos.videos.upsert(account.id, match)
    return match ?? null
  }

  countFrom(value: unknown): number | null {
    return asNumber(value)
  }
}
