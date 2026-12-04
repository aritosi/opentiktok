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

interface CacheEntry {
  at: number
  page: VideoPage
}

export class ContentsService {
  private readonly listCache = new Map<string, CacheEntry>()
  private readonly detailCache = new Map<string, { at: number; video: VideoDetail }>()

  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      cacheRaw: (key: string, value: unknown) => void
    }
  ) {}

  async list(input: { count?: number; maxTime?: string; refresh?: boolean }): Promise<VideoPage> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const count = input.count ?? 20
    const cacheKey = `${account.id}:${input.maxTime ?? 'first'}:${count}`
    const cached = this.listCache.get(cacheKey)
    if (!input.refresh && cached && Date.now() - cached.at < 60_000) return cached.page

    const run = await this.deps.gateway.run(
      buildVideoList({
        count,
        ...(input.maxTime ? { maxTime: input.maxTime } : {})
      }),
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    const items = listFrom(data, ['video_list', 'aweme_list', 'item_list', 'videos']).map(mapVideo)
    const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']) ?? false)
    const cursorRaw = pickDeep(data, ['cursor', 'next_cursor', 'max_cursor', 'max_time', 'nextMaxTime'])
    const cursor = cursorRaw === undefined || cursorRaw === null ? null : String(cursorRaw)
    const last = items[items.length - 1]
    const nextMaxTime = hasMore
      ? cursor ?? (last?.createTime !== null && last?.createTime !== undefined ? String(last.createTime) : null)
      : null
    const page: VideoPage = { items, nextMaxTime, hasMore: hasMore && nextMaxTime !== null }
    this.listCache.set(cacheKey, { at: Date.now(), page })
    this.deps.cacheRaw(`contents:${account.id}:${input.maxTime ?? 'first'}`, data)
    return page
  }

  async detail(videoIds: string[]): Promise<VideoDetail[]> {
    await this.deps.cli.ensureReady()
    if (videoIds.length === 0) return []
    if (videoIds.length > 20) throw new AppError('INVALID_ARGUMENT', '一次最多查询 20 个作品')
    const account = this.deps.auth.ensureAccount()
    const misses = videoIds.filter((id) => {
      const cached = this.detailCache.get(`${account.id}:${id}`)
      return !cached || Date.now() - cached.at > 5 * 60 * 1000
    })
    if (misses.length > 0) {
      const run = await this.deps.gateway.run(buildVideoGet(misses), {
        bin: this.deps.cli.bin(),
        accountId: account.id,
        authDir: account.authDir
      })
      const items = listFrom(run.envelope.data, ['video_list', 'aweme_list', 'item_list', 'videos'])
      for (const raw of items) {
        const video = mapVideoDetail(raw)
        this.detailCache.set(`${account.id}:${video.videoId}`, { at: Date.now(), video })
      }
    }
    return videoIds
      .map((id) => this.detailCache.get(`${account.id}:${id}`)?.video)
      .filter((video): video is VideoDetail => Boolean(video))
  }

  async text(videoId: string): Promise<{ videoId: string; text: string | null }> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const run = await this.deps.gateway.run(buildVideoText(videoId), {
      bin: this.deps.cli.bin(),
      accountId: account.id,
      authDir: account.authDir
    })
    const data = asRecord(run.envelope.data)
    return {
      videoId,
      text: asText(pickDeep(data, ['high_quality_text', 'text', 'desc'])) ?? null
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
    this.detailCache.set(`${account.id}:${video.videoId}`, {
      at: Date.now(),
      video: { ...video, description: null, text: null }
    })
  }

  async findVideoByTitle(title: string, since: number): Promise<VideoSummary | null> {
    const page = await this.list({ count: 30, refresh: true })
    return (
      page.items.find(
        (video) => video.title.trim() === title.trim() && (video.createTime ?? 0) >= since
      ) ?? null
    )
  }

  countFrom(value: unknown): number | null {
    return asNumber(value)
  }
}
