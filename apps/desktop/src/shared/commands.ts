/**
 * 业务意图 → CLI 参数数组。纯函数，无 IO。
 * 网关是唯一 spawn 点；Job 不得自行拼接参数。
 */

export type CommandCategory = 'probe' | 'read' | 'upload' | 'publish' | 'write'

export interface CommandSpec {
  args: string[]
  redactedArgs: string[]
  category: CommandCategory
  label: string
}

function spec(
  label: string,
  category: CommandCategory,
  args: string[],
  redactedArgs: string[]
): CommandSpec {
  return { args, redactedArgs, category, label }
}

function tail(values: Array<string | number | undefined | null>): string[] {
  const out: string[] = []
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue
    out.push(String(value))
  }
  return out
}

export function buildVersion(): CommandSpec {
  return spec('--version', 'probe', ['--version'], ['--version'])
}

export function buildHelp(path: string[] = []): CommandSpec {
  return spec('help', 'probe', [...path, '--help'], [...path, '--help'])
}

export function buildAuthStatus(): CommandSpec {
  return spec('auth status', 'read', ['auth', 'status'], ['auth', 'status'])
}

export function buildAuthLoginBegin(): CommandSpec {
  return spec('auth login --begin', 'write', ['auth', 'login', '--begin'], ['auth', 'login', '--begin'])
}

export function buildAuthLoginComplete(): CommandSpec {
  return spec(
    'auth login --complete',
    'write',
    ['auth', 'login', '--complete'],
    ['auth', 'login', '--complete']
  )
}

export function buildAuthLogout(): CommandSpec {
  return spec('auth logout', 'write', ['auth', 'logout'], ['auth', 'logout'])
}

export function buildUserProfile(): CommandSpec {
  return spec('user profile', 'read', ['user', 'profile'], ['user', 'profile'])
}

export function buildFollowerCount(): CommandSpec {
  return spec(
    'user follower-count',
    'read',
    ['user', 'follower-count'],
    ['user', 'follower-count']
  )
}

export interface VideoListInput {
  count: number
  minTime?: string
  maxTime?: string
  type?: string
}

export function buildVideoList(input: VideoListInput): CommandSpec {
  const args = ['video', 'list', '--count', String(input.count)]
  const redacted = ['video', 'list', '--count', String(input.count)]
  if (input.minTime) {
    args.push('--min-time', input.minTime)
    redacted.push('--min-time', input.minTime)
  }
  if (input.maxTime) {
    args.push('--max-time', input.maxTime)
    redacted.push('--max-time', input.maxTime)
  }
  if (input.type) {
    args.push('--type', input.type)
    redacted.push('--type', input.type)
  }
  return spec('video list', 'read', args, redacted)
}

export function buildVideoGet(videoIds: string[]): CommandSpec {
  const args = ['video', 'get']
  for (const id of videoIds) args.push('--video-id', id)
  return spec('video get', 'read', args, ['video', 'get', '--video-id', '<video-ids>'])
}

export function buildVideoText(videoId: string): CommandSpec {
  return spec(
    'video text',
    'read',
    ['video', 'text', '--video-id', videoId],
    ['video', 'text', '--video-id', '<video-id>']
  )
}

export function buildVideoUpload(file: string): CommandSpec {
  return spec(
    'video upload',
    'upload',
    ['video', 'upload', '--file', file, '--yes'],
    ['video', 'upload', '--file', '<path>', '--yes']
  )
}

export function buildVideoUploadImage(file: string): CommandSpec {
  return spec(
    'video upload-image',
    'upload',
    ['video', 'upload-image', '--file', file, '--yes'],
    ['video', 'upload-image', '--file', '<path>', '--yes']
  )
}

export interface VideoPublishInput {
  mediaId: string
  text: string
  privateStatus: 0 | 1 | 2
  coverImageId?: string
  coverTsp?: number
  downloadType?: 0 | 1
  poiId?: string
}

export function buildVideoPublish(input: VideoPublishInput): CommandSpec {
  const extended =
    Boolean(input.coverImageId) ||
    input.coverTsp !== undefined ||
    input.downloadType !== undefined ||
    Boolean(input.poiId) ||
    input.privateStatus !== 0

  if (!extended) {
    return spec(
      'video publish',
      'publish',
      ['video', 'publish', '--video-id', input.mediaId, '--title', input.text, '--yes'],
      ['video', 'publish', '--video-id', '<media-id>', '--title', '<text>', '--yes']
    )
  }

  const data: Record<string, unknown> = {
    video_id: input.mediaId,
    text: input.text,
    private_status: input.privateStatus
  }
  if (input.coverImageId) data.custom_cover_image_url = input.coverImageId
  if (input.coverTsp !== undefined) data.cover_tsp = input.coverTsp
  if (input.downloadType !== undefined) data.download_type = input.downloadType
  if (input.poiId) data.poi_id = input.poiId

  return spec(
    'video publish --data',
    'publish',
    ['video', 'publish', '--data', JSON.stringify(data), '--yes'],
    ['video', 'publish', '--data', '<json>', '--yes']
  )
}

export function buildCommentList(videoId: string, pageSize: number, pageToken: string): CommandSpec {
  const token = pageToken || '0'
  return spec(
    'comment list',
    'read',
    ['comment', 'list', '--video-id', videoId, '--page-size', String(pageSize), '--page-token', token],
    ['comment', 'list', '--video-id', '<video-id>', '--page-size', String(pageSize), '--page-token', '<cursor>']
  )
}

export function buildCommentReplyList(
  videoId: string,
  commentId: string,
  pageSize: number,
  pageToken: string
): CommandSpec {
  const token = pageToken || '0'
  return spec(
    'comment reply-list',
    'read',
    [
      'comment',
      'reply-list',
      '--video-id',
      videoId,
      '--comment-id',
      commentId,
      '--page-size',
      String(pageSize),
      '--page-token',
      token
    ],
    [
      'comment',
      'reply-list',
      '--video-id',
      '<video-id>',
      '--comment-id',
      '<comment-id>',
      '--page-size',
      String(pageSize),
      '--page-token',
      '<cursor>'
    ]
  )
}

export interface CommentReplyInput {
  videoId: string
  commentId: string
  text: string
  /** 二级回复时的一级评论 ID。 */
  rootCommentId?: string
  /** 二级回复时被回复的回复 ID。 */
  replyToReplyId?: string
}

export function buildCommentReply(input: CommentReplyInput): CommandSpec {
  if (input.replyToReplyId) {
    const data = {
      ItemId: input.videoId,
      ReplyId: input.rootCommentId ?? input.commentId,
      ReplyToReplyId: input.replyToReplyId,
      Text: input.text
    }
    return spec(
      'comment reply --data',
      'write',
      ['comment', 'reply', '--video-id', input.videoId, '--data', JSON.stringify(data), '--yes'],
      ['comment', 'reply', '--video-id', '<video-id>', '--data', '<json>', '--yes']
    )
  }
  return spec(
    'comment reply',
    'write',
    [
      'comment',
      'reply',
      '--video-id',
      input.videoId,
      '--comment-id',
      input.commentId,
      '--text',
      input.text,
      '--yes'
    ],
    ['comment', 'reply', '--video-id', '<video-id>', '--comment-id', '<comment-id>', '--text', '<text>', '--yes']
  )
}

export interface SearchInput {
  kind: 'all' | 'video' | 'image_text' | 'users'
  keyword: string
  count: number
  cursor?: string
  searchId?: string
  sortType?: number
  publishTime?: number
  duration?: string
  filter?: string
}

export function buildSearch(input: SearchInput): CommandSpec {
  const group = input.kind === 'image_text' ? 'image-text' : input.kind
  const args = ['search', group, '--keyword', input.keyword, '--count', String(input.count)]
  if (input.cursor) args.push('--cursor', input.cursor)
  if (input.searchId) args.push('--search-id', input.searchId)
  if (input.sortType !== undefined) args.push('--sort-type', String(input.sortType))
  if (input.publishTime !== undefined) args.push('--publish-time', String(input.publishTime))
  if (input.duration) args.push('--duration', input.duration)
  if (input.filter) args.push('--filter', input.filter)
  if (input.kind === 'image_text') args.push('--content-type', '2')
  const redacted = ['search', group, '--keyword', '<keyword>', '--count', String(input.count)]
  return spec(`search ${group}`, 'read', args, redacted)
}

export function buildUserLikes(count: number, minTime?: string, maxTime?: string): CommandSpec {
  const args = ['user', 'likes', '--count', String(count)]
  if (minTime) args.push('--min-time', minTime)
  if (maxTime) args.push('--max-time', maxTime)
  return spec('user likes', 'read', args, args)
}

export function buildUserFavorites(count: number, minTime?: string, maxTime?: string): CommandSpec {
  const args = ['user', 'favorites', '--count', String(count)]
  if (minTime) args.push('--min-time', minTime)
  if (maxTime) args.push('--max-time', maxTime)
  return spec('user favorites', 'read', args, args)
}

export function buildUserMutuals(count: number, offset: number): CommandSpec {
  return spec(
    'user mutuals',
    'read',
    ['user', 'mutuals', '--count', String(count), '--offset', String(offset)],
    ['user', 'mutuals', '--count', String(count), '--offset', String(offset)]
  )
}

export function buildUserFollowing(count: number, maxTime?: string, minTime?: string): CommandSpec {
  const args = ['user', 'following', '--count', String(count)]
  if (maxTime) args.push('--max-time', maxTime)
  if (minTime) args.push('--min-time', minTime)
  return spec('user following', 'read', args, args)
}

export interface HistoryInput {
  kind: 'video' | 'live' | 'comment' | 'search'
  count: number
  cursor?: string
  startTime?: string
  endTime?: string
}

export function buildHistory(input: HistoryInput): CommandSpec {
  const args = ['history', input.kind, '--count', String(input.count)]
  if (input.kind === 'live') {
    if (input.cursor) args.push('--cursor', input.cursor)
  } else if (input.kind === 'video') {
    if (input.startTime) args.push('--min-time', input.startTime)
    if (input.cursor) args.push('--max-time', input.cursor)
  } else {
    if (input.startTime) args.push('--start-time', input.startTime)
    if (input.endTime) args.push('--end-time', input.endTime)
  }
  return spec(`history ${input.kind}`, 'read', args, args)
}

export function buildAvatarBizList(): CommandSpec {
  return spec('avatar biz list', 'read', ['avatar', 'biz', 'list'], ['avatar', 'biz', 'list'])
}

export function buildAvatarProfileGet(): CommandSpec {
  return spec(
    'avatar profile get',
    'read',
    ['avatar', 'profile', 'get'],
    ['avatar', 'profile', 'get']
  )
}

export function buildAvatarProfileUpdate(profile: string): CommandSpec {
  return spec(
    'avatar profile update',
    'write',
    ['avatar', 'profile', 'update', '--profile', profile, '--yes'],
    ['avatar', 'profile', 'update', '--profile', '<profile>', '--yes']
  )
}

export interface AvatarCreateInput {
  profile?: string
  asyncGenerate: boolean
}

export function buildAvatarCreate(input: AvatarCreateInput): CommandSpec {
  const args = ['avatar', 'create']
  const redacted = ['avatar', 'create']
  if (input.profile) {
    args.push('--profile', input.profile)
    redacted.push('--profile', '<profile>')
  }
  args.push('--async-generate-profile=' + String(input.asyncGenerate))
  redacted.push('--async-generate-profile=' + String(input.asyncGenerate))
  args.push('--yes')
  redacted.push('--yes')
  return spec('avatar create', 'write', args, redacted)
}

export function buildAvatarAgreementConfirm(): CommandSpec {
  return spec(
    'avatar agreement confirm',
    'write',
    ['avatar', 'agreement', 'confirm', '--agreed', '--yes'],
    ['avatar', 'agreement', 'confirm', '--agreed', '--yes']
  )
}

export function buildAvatarVoiceConfig(): CommandSpec {
  return spec(
    'avatar voice config',
    'read',
    ['avatar', 'voice', 'config'],
    ['avatar', 'voice', 'config']
  )
}

export function buildAvatarVoiceQuery(): CommandSpec {
  return spec(
    'avatar voice query',
    'read',
    ['avatar', 'voice', 'query'],
    ['avatar', 'voice', 'query']
  )
}

export function buildAvatarVoicePreview(input: string): CommandSpec {
  return spec(
    'avatar voice preview',
    'read',
    ['avatar', 'voice', 'preview', '--input', input],
    ['avatar', 'voice', 'preview', '--input', '<text>']
  )
}

export interface VoiceCreateInput {
  audioPath: string
  format: 'm4a' | 'mp3' | 'wav'
  text: string
}

export function buildAvatarVoiceCreate(input: VoiceCreateInput): CommandSpec {
  return spec(
    'avatar voice create',
    'write',
    [
      'avatar',
      'voice',
      'create',
      '--audio-data',
      '@' + input.audioPath,
      '--audio-format',
      input.format,
      '--audio-text',
      input.text,
      '--yes'
    ],
    [
      'avatar',
      'voice',
      'create',
      '--audio-data',
      '@<path>',
      '--audio-format',
      input.format,
      '--audio-text',
      '<text>',
      '--yes'
    ]
  )
}

export function buildAvatarBizActivate(scene: string, external: boolean): CommandSpec {
  return spec(
    'avatar biz activate',
    'write',
    [
      'avatar',
      'biz',
      'activate',
      '--scene',
      scene,
      '--is-douyin-cli-external-biz-id=' + String(external),
      '--yes'
    ],
    ['avatar', 'biz', 'activate', '--scene', scene, '--is-douyin-cli-external-biz-id=' + String(external), '--yes']
  )
}

export function buildAvatarBizClose(scene: string): CommandSpec {
  return spec(
    'avatar biz close',
    'write',
    ['avatar', 'biz', 'close', '--scene', scene, '--yes'],
    ['avatar', 'biz', 'close', '--scene', scene, '--yes']
  )
}

export function buildAvatarRuntime(scene: string, external: boolean): CommandSpec {
  return spec(
    'avatar biz runtime update',
    'write',
    [
      'avatar',
      'biz',
      'runtime',
      'update',
      '--scene',
      scene,
      '--is-douyin-cli-external-biz-id=' + String(external),
      '--yes'
    ],
    ['avatar', 'biz', 'runtime', 'update', '--scene', scene, '--is-douyin-cli-external-biz-id=' + String(external), '--yes']
  )
}

export function buildHighCodeGet(): CommandSpec {
  return spec(
    'high-code-avatar get',
    'read',
    ['high-code-avatar', 'get'],
    ['high-code-avatar', 'get']
  )
}

export function buildHighCodeUpload(zipPath: string): CommandSpec {
  return spec(
    'high-code-avatar code upload',
    'write',
    ['high-code-avatar', 'code', 'upload', '--file', zipPath, '--yes'],
    ['high-code-avatar', 'code', 'upload', '--file', '<path>', '--yes']
  )
}

export function buildHighCodePublishStart(artifactUrl: string): CommandSpec {
  return spec(
    'high-code-avatar publish start',
    'write',
    ['high-code-avatar', 'publish', 'start', '--code-artifact-url', artifactUrl, '--yes'],
    ['high-code-avatar', 'publish', 'start', '--code-artifact-url', '<url>', '--yes']
  )
}

export function buildHighCodePublishStatus(): CommandSpec {
  return spec(
    'high-code-avatar publish status',
    'read',
    ['high-code-avatar', 'publish', 'status'],
    ['high-code-avatar', 'publish', 'status']
  )
}

export function buildSelfUpdateCheck(): CommandSpec {
  return spec('self update --check', 'read', ['self', 'update', '--check'], ['self', 'update', '--check'])
}

export function buildSelfUpdate(): CommandSpec {
  return spec('self update', 'write', ['self', 'update', '--yes'], ['self', 'update', '--yes'])
}

export function joinTail(values: Array<string | number | null | undefined>): string[] {
  return tail(values)
}
