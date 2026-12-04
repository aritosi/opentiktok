import type {
  CommentItem,
  HistoryItem,
  HistoryKind,
  RelationUser,
  SearchResultItem,
  UnixMs,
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
  return undefined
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
  for (const key of keys) {
    const value = pick(data, [key])
    if (Array.isArray(value)) return value
  }
  if (Array.isArray(data)) return data
  return []
}

export function mapVideo(rawValue: unknown): VideoSummary {
  const raw = asRecord(rawValue)
  const stats = asRecord(pick(raw, ['statistics', 'stats', 'Statistics']))
  const author = asRecord(pick(raw, ['author', 'Author', 'user']))
  const mediaType = asNumber(pick(raw, ['media_type', 'mediaType', 'type']))
  const cover = asText(pick(raw, ['cover_url', 'cover', 'Cover', 'origin_cover']))
  const createTime = asUnixMs(pick(raw, ['create_time', 'createTime', 'CreateTime', 'publish_time']))
  return {
    videoId: asLongId(pick(raw, ['aweme_id', 'video_id', 'item_id', 'itemId', 'VideoId'])) ?? '',
    title: asText(pick(raw, ['desc', 'title', 'text', 'Description'])) ?? '',
    coverUrl: cover,
    createTime,
    durationMs: asNumber(pick(raw, ['duration', 'duration_ms', 'Duration'])),
    mediaType: mediaType === 2 ? 'image' : mediaType === null ? 'unknown' : 'video',
    stats: {
      digg: asNumber(pick(stats, ['digg_count', 'diggCount', 'DiggCount'])) ?? 0,
      comment: asNumber(pick(stats, ['comment_count', 'commentCount', 'CommentCount'])) ?? 0,
      share: asNumber(pick(stats, ['share_count', 'shareCount', 'ShareCount'])) ?? 0,
      play: asNumber(pick(stats, ['play_count', 'playCount', 'PlayCount']))
    },
    authorName: asText(pick(author, ['nickname', 'name', 'Nickname'])),
    isPrivate: asNumber(pick(raw, ['is_private', 'private_status', 'IsPrivate'])) !== null
      ? asNumber(pick(raw, ['is_private', 'private_status', 'IsPrivate'])) !== 0
      : null
  }
}

export function mapVideoDetail(rawValue: unknown): VideoSummary & {
  description: string | null
  text: string | null
} {
  const raw = asRecord(rawValue)
  const video = mapVideo(raw)
  return {
    ...video,
    description: asText(pick(raw, ['description', 'desc', 'text'])),
    text: asText(pick(raw, ['high_quality_text', 'text', 'desc']))
  }
}

export function mapComment(rawValue: unknown, videoId: string, parentId: string | null): CommentItem {
  const raw = asRecord(rawValue)
  const user = asRecord(pick(raw, ['user', 'author', 'User']))
  const id = asLongId(pick(raw, ['comment_id', 'cid', 'id', 'CommentId'])) ?? ''
  const replyCount = asNumber(pick(raw, ['reply_comment_total', 'reply_count', 'replyCount'])) ?? 0
  return {
    commentId: id,
    parentId,
    videoId,
    text: asText(pick(raw, ['text', 'content', 'Text'])) ?? '',
    createTime: asUnixMs(pick(raw, ['create_time', 'createTime', 'CreateTime'])),
    user: {
      nickname: asText(pick(user, ['nickname', 'name', 'Nickname'])),
      avatarUrl: asText(pick(user, ['avatar_url', 'avatar', 'AvatarUrl'])),
      userId: asLongId(pick(user, ['uid', 'user_id', 'userId', 'Uid']))
    },
    replyCount,
    hasReplies: replyCount > 0
  }
}

export function mapSearchResult(rawValue: unknown, rank: number): SearchResultItem {
  const raw = asRecord(rawValue)
  const author = asRecord(pick(raw, ['author', 'user', 'user_info']))
  const live = asRecord(pick(raw, ['live_info', 'live']))
  const typeRaw = asText(pick(raw, ['type', 'item_type', 'content_type']))
  let itemType: SearchResultItem['itemType'] = 'video'
  if (typeRaw === 'live') itemType = 'live'
  else if (typeRaw === 'user' || typeRaw === 'users') itemType = 'user'
  else if (typeRaw === 'image_text' || typeRaw === 'image-text' || typeRaw === '2') itemType = 'image_text'
  const stats = asRecord(pick(raw, ['statistics', 'stats']))
  return {
    id: asLongId(pick(raw, ['item_id', 'id', 'aweme_id', 'uid', 'room_id'])) ?? `item_${rank}`,
    itemType,
    rank,
    title: asText(pick(raw, ['title', 'desc', 'keyword'])) ?? asText(pick(author, ['nickname'])) ?? asText(pick(live, ['title'])) ?? '',
    authorName: asText(pick(author, ['nickname', 'name'])),
    authorAvatar: asText(pick(author, ['avatar_url', 'avatar'])),
    authorId: asLongId(pick(author, ['uid', 'user_id', 'sec_uid'])),
    coverUrl: asText(pick(raw, ['cover_url', 'cover'])),
    diggCount: asNumber(pick(raw, ['digg_count', 'diggCount']) ?? pick(stats, ['digg_count'])),
    createTime: asUnixMs(pick(raw, ['create_time', 'publish_time'])),
    durationMs: asNumber(pick(raw, ['duration', 'duration_ms'])),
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
  const raw = asRecord(rawValue)
  const author = asRecord(pick(raw, ['author', 'user']))
  const rawTime = pick(raw, ['create_time', 'CreateTime', 'time'])
  const occurredAt = asUnixMs(rawTime)
  return {
    id:
      asLongId(pick(raw, ['aweme_id', 'video_id', 'room_id', 'comment_id', 'keyword', 'id'])) ??
      `${kind}_${Math.random().toString(36).slice(2, 9)}`,
    kind,
    title: asText(pick(raw, ['desc', 'title', 'text', 'keyword', 'room_title'])) ?? '（无标题）',
    coverUrl: asText(pick(raw, ['cover_url', 'cover'])),
    videoId: asLongId(pick(raw, ['aweme_id', 'video_id'])),
    authorName: asText(pick(author, ['nickname', 'name'])),
    occurredAt,
    unitNote: HISTORY_NOTES[kind],
    rawTime: rawTime === undefined || rawTime === null ? null : String(rawTime)
  }
}

export function mapRelationUser(rawValue: unknown): RelationUser {
  const raw = asRecord(rawValue)
  const user = asRecord(pick(raw, ['user', 'author']))
  const hasUser = Object.keys(user).length > 0
  return {
    userId: asLongId(pick(user, ['uid', 'user_id', 'sec_uid'])) ?? asLongId(pick(raw, ['uid', 'user_id'])),
    nickname: asText(pick(user, ['nickname', 'name'])),
    avatarUrl: asText(pick(user, ['avatar_url', 'avatar'])),
    authorized: hasUser
  }
}

export function asDateLabel(value: UnixMs | null): string {
  if (value === null) return '—'
  const date = new Date(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
