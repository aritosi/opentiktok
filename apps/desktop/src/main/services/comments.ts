import { AppError } from '../../shared/errors'
import { buildCommentList, buildCommentReplyList } from '../../shared/commands'
import type { CommentItem, CommentPage } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asBool, asRecord, listFrom, mapComment, pickDeep } from '../cli/mappers'
import type { AuthService } from './auth'

export class CommentsService {
  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
    }
  ) {}

  async list(input: { videoId: string; pageToken?: string }): Promise<CommentPage> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const pageToken = input.pageToken ?? '0'
    const run = await this.deps.gateway.run(buildCommentList(input.videoId, 20, pageToken), {
      bin: this.deps.cli.bin(),
      accountId: account.id,
      authDir: account.authDir
    })
    return this.mapPage(run.envelope.data, input.videoId, null, account.id)
  }

  async replies(input: {
    videoId: string
    commentId: string
    pageToken?: string
  }): Promise<CommentPage> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const pageToken = input.pageToken ?? '0'
    const run = await this.deps.gateway.run(
      buildCommentReplyList(input.videoId, input.commentId, 20, pageToken),
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    return this.mapPage(run.envelope.data, input.videoId, input.commentId, account.id)
  }

  async findReply(input: {
    videoId: string
    rootCommentId: string
    text: string
    author: string | null
  }): Promise<CommentItem | null> {
    let token: string | undefined
    for (let page = 0; page < 5; page += 1) {
      const result = await this.replies({
        videoId: input.videoId,
        commentId: input.rootCommentId,
        ...(token ? { pageToken: token } : {})
      })
      const match = result.items.find(
        (item) =>
          item.text.trim() === input.text.trim() &&
          (!input.author || !item.user.nickname || item.user.nickname === input.author)
      )
      if (match) return match
      if (!result.hasMore || !result.nextPageToken) break
      token = result.nextPageToken
    }
    let listToken: string | undefined
    for (let page = 0; page < 3; page += 1) {
      const result = await this.list({
        videoId: input.videoId,
        ...(listToken ? { pageToken: listToken } : {})
      })
      const match = result.items.find(
        (item) =>
          item.text.trim() === input.text.trim() &&
          (!input.author || !item.user.nickname || item.user.nickname === input.author)
      )
      if (match) return match
      if (!result.hasMore || !result.nextPageToken) break
      listToken = result.nextPageToken
    }
    return null
  }

  private mapPage(data: unknown, videoId: string, parentId: string | null, accountId: string): CommentPage {
    const rawItems = listFrom(data, ['comments', 'comment_list', 'item_list', 'replies', 'reply_list', 'reply_comment_list'])
    const items = rawItems.map((raw) => mapComment(raw, videoId, parentId))
    for (const raw of rawItems) {
      const record = asRecord(raw)
      const comment = mapComment(raw, videoId, parentId)
      if (!comment.commentId) continue
      this.deps.repos.comments.upsertSnapshot({
        accountId,
        videoId,
        commentId: comment.commentId,
        parentId,
        text: comment.text,
        user: pickDeep(record, ['user', 'author']),
        raw
      })
    }
    const tokenRaw = pickDeep(data, ['page_token', 'next_page_token', 'cursor', 'next_cursor'])
    const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']))
    const nextPageToken = tokenRaw !== undefined && tokenRaw !== null ? String(tokenRaw) : null
    if (hasMore && nextPageToken === null) {
      throw new AppError('INVALID_RESPONSE', '评论分页缺少下一页游标')
    }
    return { items, nextPageToken, hasMore }
  }
}
