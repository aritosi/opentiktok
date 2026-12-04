import type {
  CommentItem,
  HistoryItem,
  HistoryKind,
  RelationUser,
  SearchResultItem,
  UnixMs,
  UserProfile,
  VideoSummary
} from '../../shared/types'

type Obj = Record<string, unknown>

export function asRecord(value: unknown): Obj {
  return typeof value === 'object' && value !== null ? (value as Obj) : {}
}

export function pick(source: unknown, keys: string[]): unknown {
  const record = asRecord(source)
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key]
  }
  // 真实 OpenAPI 返回 PascalCase / snake_case 混用，按归一化键再匹配一次。
  const wanted = new Set(keys.map((key) => key.toLowerCase().replace(/[_-]/g, '')))
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined && value !== null && wanted.has(key.toLowerCase().replace(/[_-]/g, ''))) {
      return value
    }
  }
  return undefined
}

const ITEM_WRAPPERS = ['aweme_info', 'video_info', 'aweme', 'item', 'comment_info', 'comment', 'user_info', 'live_info']

function unwrapRecord(source: unknown): Record<string, unknown> {
  const record = asRecord(source)
  for (const key of ITEM_WRAPPERS) {
    const nested = record[key]
    if (typeof nested === 'object' && nested !== null && !Array.isArray(nested)) {
      return { ...record, ...(nested as Record<string, unknown>) }
    }
  }
  return record
}

/** 在 CLI 响应可能出现的 data / data.data / business_data 包装中查找字段。 */
export function pickDeep(source: unknown, keys: string[], depth = 5): unknown {
  if (depth < 0 || source === null || source === undefined) return undefined
  if (Array.isArray(source)) {
    for (const item of source.slice(0, 30)) {
      const found = pickDeep(item, keys, depth - 1)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (typeof source !== 'object') return undefined
  const record = source as Record<string, unknown>
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key]
  }
  const wanted = new Set(keys.map((key) => key.toLowerCase().replace(/[_-]/g, '')))
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined && value !== null && wanted.has(key.toLowerCase().replace(/[_-]/g, ''))) {
      return value
    }
  }
  for (const value of Object.values(record)) {
    if (typeof value === 'object' && value !== null) {
      const found = pickDeep(value, keys, depth - 1)
      if (found !== undefined) return found
    }
  }
  return undefined
}

export function listFromDeep(source: unknown, keys: string[]): unknown[] {
  const value = pickDeep(source, keys)
  if (Array.isArray(value)) return value
  const record = asRecord(value)
  for (const key of ['list', 'items', 'data', 'result']) {
    const nested = record[key]
    if (Array.isArray(nested)) return nested
  }
  return []
}

export function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

export function asLongId(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      // 理论上已被解析器提前转成字符串；这里只做安全降级。
      return value.toFixed(0)
    }
    return String(value)
  }
  const nested = asRecord(value)
  const id = nested.id ?? nested.Id ?? nested.ID
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null
}

export function asBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true'
}

export function asNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

export function asUnixMs(value: unknown): UnixMs | null {
  const n = asNumber(value)
  if (n === null) return null
  if (n <= 0) return null
  if (n < 100_000_000_000) return Math.round(n * 1000)
  return Math.round(n)
}

export function listFrom(data: unknown, keys: string[]): unknown[] {
  return listFromDeep(data, keys)
}

export function mapUserProfile(data: unknown): UserProfile {
  const record = asRecord(data)
  const infoCandidate = asRecord(pickDeep(record, ['user_info', 'userInfo', 'UserInfo']))
  const info = Object.keys(infoCandidate).length > 0 ? infoCandidate : record
  const avatar = asRecord(pick(info, ['avatar_larger', 'avatarLarger', 'avatar_medium', 'avatarThumb']))
  const avatarUrls = pick(avatar, ['url_list', 'urlList'])
  const avatarUrl = Array.isArray(avatarUrls) ? asText(avatarUrls[0]) : asText(avatarUrls)
  const openId = asText(pick(info, ['open_id', 'openId', 'OpenUid', 'OpenId']))
  const uniqueId =
    asText(pick(info, ['unique_id', 'uniqueId', 'UniqueId'])) ??
    asText(pick(info, ['short_id', 'shortId', 'ShortId']))
  return {
    nickname: asText(pick(info, ['nickname', 'Nickname'])),
    avatarUrl: avatarUrl ?? asText(pick(info, ['avatar_url', 'avatarUrl'])),
    openId,
    openIdMasked: openId ? `…${openId.slice(-6)}` : null,
    uniqueId,
    signature: asText(pick(info, ['signature', 'Signature'])),
    followerCount: asNumber(pick(info, ['follower_count', 'followerCount', 'FollowerCount'])),
    followingCount: asNumber(pick(info, ['following_count', 'followingCount', 'FollowingCount'])),
    totalFavorited: asNumber(pick(info, ['total_favorited', 'totalFavorited', 'TotalFavorited'])),
    awemeCount: asNumber(pick(info, ['aweme_count', 'awemeCount', 'AwemeCount']))
  }
}

export function mapVideo(rawValue: unknown): VideoSummary {
  const raw = unwrapRecord(rawValue)
  const item = asRecord(pick(raw, ['item_info', 'itemInfo']))
  const source = Object.keys(item).length > 0 ? item : raw
  const baseCandidate = asRecord(pick(source, ['base_info', 'baseInfo', 'BaseInfo']))
  const base = Object.keys(baseCandidate).length > 0 ? baseCandidate : source
  const stats = asRecord(pick(source, ['statistics_info', 'statisticsInfo', 'statistics', 'stats']))
  const videoInfo = asRecord(pick(source, ['video_info', 'videoInfo']))
  const coverSource = Object.keys(videoInfo).length > 0 ? videoInfo : source
  const coverValue = pickDeep(coverSource, ['cover', 'origin_cover'])
  const coverList = Array.isArray(coverValue) ? coverValue : pickDeep(coverValue, ['url_list', 'urlList', 'url'])
  const cover = Array.isArray(coverList) ? asText(coverList[0]) : asText(coverList)
  const createTime = asUnixMs(pick(base, ['create_time', 'createTime', 'publish_time']))
  const related = asRecord(pick(raw, ['related_user_info', 'relatedUserInfo']))
  const firstRelated = Object.values(related)[0]
  const author = asRecord(pickDeep(firstRelated ?? raw, ['base_info', 'author', 'user']))
  const mediaType = asNumber(pick(source, ['media_type', 'mediaType', 'type']))
  const itemTitle = asText(pick(base, ['item_title', 'itemTitle']))?.trim() ?? ''
  const description = asText(pick(base, ['desc', 'caption', 'description'])) ?? ''
  const title = itemTitle || description.split('\n')[0]?.slice(0, 80) || ''
  const privateRaw = pick(source, ['is_private', 'private_status'])
  const shareInfo = asRecord(pickDeep(source, ['share_info', 'shareInfo']))
  const shareUrl = asText(pick(shareInfo, ['url']))
  return {
    videoId:
      asLongId(pick(base, ['id', 'aweme_id', 'video_id', 'item_id', 'groupId'])) ??
      asLongId(pick(raw, ['aweme_id', 'video_id', 'item_id'])) ??
      '',
    title,
    coverUrl: cover,
    createTime,
    durationMs: asNumber(pickDeep(videoInfo, ['duration', 'duration_ms'])) ?? asNumber(pick(source, ['duration'])),
    mediaType:
      mediaType === 2 || shareUrl?.includes('/share/note/')
        ? 'image'
        : mediaType === null
          ? Object.keys(videoInfo).length > 0
            ? 'video'
            : 'unknown'
          : 'video',
    stats: {
      digg: asNumber(pick(stats, ['digg_count', 'DiggCountI64', 'diggCount'])) ?? 0,
      comment: asNumber(pick(stats, ['comment_count', 'CommentCountI64', 'commentCount'])) ?? 0,
      share: asNumber(pick(stats, ['share_count', 'ShareCountI64', 'shareCount'])) ?? 0,
      play: asNumber(pick(stats, ['play_count', 'PlayCount', 'playCount'])),
      collect: asNumber(pick(stats, ['collect_count', 'CollectCount', 'collectCount']))
    },
    authorName: asText(pick(author, ['nickname', 'name'])),
    isPrivate: privateRaw === undefined || privateRaw === null ? null : asNumber(privateRaw) !== 0,
    shareUrl: shareUrl ?? null,
    description: description || null,
    caption: asText(pick(base, ['caption'])) || null
  }
}

export function mapVideoDetail(rawValue: unknown): VideoSummary & {
  description: string | null
  caption: string | null
  text: string | null
} {
  const raw = unwrapRecord(rawValue)
  const item = asRecord(pick(raw, ['item_info', 'itemInfo']))
  const source = Object.keys(item).length > 0 ? item : raw
  const baseCandidate = asRecord(pick(source, ['base_info', 'baseInfo', 'BaseInfo']))
  const base = Object.keys(baseCandidate).length > 0 ? baseCandidate : source
  const video = mapVideo(raw)
  const description = asText(pick(base, ['desc', 'caption', 'description']))
  const caption = asText(pick(base, ['caption']))
  return {
    ...video,
    description,
    caption,
    text: asText(pick(base, ['high_quality_text', 'caption', 'desc'])) ?? description
  }
}

export function mapComment(rawValue: unknown, videoId: string, parentId: string | null): CommentItem {
  const raw = unwrapRecord(rawValue)
  const info = asRecord(pick(raw, ['comment_info', 'commentInfo']))
  const source = Object.keys(info).length > 0 ? info : raw
  const baseCandidate = asRecord(pick(source, ['base_info', 'baseInfo']))
  const base = Object.keys(baseCandidate).length > 0 ? baseCandidate : source
  const user = asRecord(pickDeep(source, ['user_info', 'userInfo', 'user', 'author']))
  const id =
    asLongId(pick(base, ['comment_id', 'commentId', 'id', 'cid'])) ??
    asLongId(pick(source, ['comment_id', 'commentId', 'id', 'cid'])) ??
    ''
  const replyCount =
    asNumber(pick(base, ['reply_comment_total', 'replyCommentTotal', 'reply_count', 'replyCount'])) ?? 0
  return {
    commentId: id,
    parentId,
    videoId,
    text: asText(pick(base, ['text', 'content', 'comment_text'])) ?? '',
    createTime: asUnixMs(pick(base, ['create_time', 'createTime'])),
    user: {
      nickname: asText(pickDeep(user, ['nickname', 'name'])),
      avatarUrl: asText(pickDeep(user, ['avatar_url', 'avatarUrl', 'avatar', 'url_list'])),
      userId: asLongId(pickDeep(user, ['uid', 'user_id', 'open_id', 'openId', 'sec_uid']))
    },
    replyCount,
    hasReplies: replyCount > 0
  }
}

export function mapSearchResult(rawValue: unknown, rank: number): SearchResultItem {
  const raw = unwrapRecord(rawValue)
  const author = asRecord(pickDeep(raw, ['author', 'user', 'user_info']))
  const live = asRecord(pickDeep(raw, ['live_info', 'live']))
  const typeRaw = asText(pickDeep(raw, ['type', 'item_type', 'content_type']))
  let itemType: SearchResultItem['itemType'] = 'video'
  if (typeRaw === 'live') itemType = 'live'
  else if (typeRaw === 'user' || typeRaw === 'users') itemType = 'user'
  else if (typeRaw === 'image_text' || typeRaw === 'image-text' || typeRaw === '2') itemType = 'image_text'
  const stats = asRecord(pickDeep(raw, ['statistics', 'stats']))
  const video = asRecord(pickDeep(raw, ['video', 'video_info']))
  const coverValue = pickDeep(video, ['cover']) ?? pickDeep(raw, ['cover'])
  const coverUrls = pickDeep(coverValue, ['url_list', 'urlList'])
  const avatarValue = pickDeep(author, ['avatar_thumb', 'avatarThumb', 'avatar_url', 'avatar'])
  const avatarUrls = pickDeep(avatarValue, ['url_list', 'urlList'])
  return {
    id: asLongId(pickDeep(raw, ['item_id', 'id', 'aweme_id', 'uid', 'room_id'])) ?? `item_${rank}`,
    itemType,
    rank,
    title: asText(pickDeep(raw, ['title', 'desc', 'keyword'])) ?? asText(pick(author, ['nickname'])) ?? asText(pick(live, ['title'])) ?? '',
    authorName: asText(pickDeep(author, ['nickname', 'name'])),
    authorAvatar: Array.isArray(avatarUrls) ? asText(avatarUrls[0]) : asText(avatarUrls),
    authorId: asLongId(pickDeep(author, ['uid', 'user_id', 'sec_uid', 'open_id'])),
    coverUrl: Array.isArray(coverUrls) ? asText(coverUrls[0]) : asText(coverUrls),
    diggCount: asNumber(pickDeep(raw, ['digg_count', 'diggCount']) ?? pick(stats, ['digg_count'])),
    createTime: asUnixMs(pickDeep(raw, ['create_time', 'publish_time'])),
    durationMs: asNumber(pickDeep(raw, ['duration', 'duration_ms'])),
    mark: null
  }
}

const HISTORY_NOTES: Record<HistoryKind, string> = {
  video: '时间单位为毫秒，按原值提交',
  live: '游标为 AfterCursor',
  comment: '时间单位未确认，按原值展示与提交',
  search: '时间单位为秒'
}

export function historyUnitNote(kind: HistoryKind): string {
  return HISTORY_NOTES[kind]
}

export function mapHistoryItem(rawValue: unknown, kind: HistoryKind): HistoryItem {
  const raw = unwrapRecord(rawValue)
  const author = asRecord(pickDeep(raw, ['author', 'user']))
  const rawTime = pickDeep(raw, ['create_time', 'CreateTime', 'time'])
  const occurredAt = asUnixMs(rawTime)
  return {
    id:
      asLongId(pickDeep(raw, ['aweme_id', 'video_id', 'room_id', 'comment_id', 'keyword', 'id'])) ??
      `${kind}_${Math.random().toString(36).slice(2, 9)}`,
    kind,
    title: asText(pickDeep(raw, ['desc', 'title', 'text', 'keyword', 'room_title'])) ?? '（无标题）',
    coverUrl: asText(pickDeep(raw, ['cover_url', 'cover'])),
    videoId: asLongId(pickDeep(raw, ['aweme_id', 'video_id'])),
    authorName: asText(pickDeep(author, ['nickname', 'name'])),
    occurredAt,
    unitNote: HISTORY_NOTES[kind],
    rawTime: rawTime === undefined || rawTime === null ? null : String(rawTime)
  }
}

export function mapRelationUser(rawValue: unknown): RelationUser {
  const raw = unwrapRecord(rawValue)
  const user = asRecord(pickDeep(raw, ['user', 'author']))
  const hasUser = Object.keys(user).length > 0
  return {
    userId: asLongId(pickDeep(user, ['uid', 'user_id', 'sec_uid'])) ?? asLongId(pickDeep(raw, ['uid', 'user_id'])),
    nickname: asText(pickDeep(user, ['nickname', 'name'])),
    avatarUrl: asText(pickDeep(user, ['avatar_url', 'avatar'])),
    authorized: hasUser
  }
}

export function asDateLabel(value: UnixMs | null): string {
  if (value === null) return '—'
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
