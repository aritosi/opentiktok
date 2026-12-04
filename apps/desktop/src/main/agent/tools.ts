import { AppError } from '../../shared/errors'
import { buildSearch } from '../../shared/commands'
import type { ContentKind, MemoryKind, VideoSummary } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import type { Logger } from '../logging/logger'
import { listFrom, mapSearchResult } from '../cli/mappers'
import type { AuthService } from '../services/auth'
import type { CommentsService } from '../services/comments'
import type { SyncService } from '../services/sync'
import type { JobEngine } from '../jobs/engine'
import { findSkill, listSkills } from './skills'
import type { ToolSchema } from './providers'

export interface ToolContext {
  accountId: string
}

export interface ToolResult {
  content: unknown
  summary: string
  isError?: boolean
}

interface ToolDefinition {
  schema: ToolSchema
  execute: (args: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>
}

export class ToolRegistry {
  private readonly tools: Map<string, ToolDefinition>

  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      sync: SyncService
      comments: CommentsService
      jobs: JobEngine
      logger: Logger
      workspaceId: () => string
    }
  ) {
    this.tools = new Map(
      [
        this.accountOverview(),
        this.listVideos(),
        this.getVideo(),
        this.analyzePerformance(),
        this.listComments(),
        this.searchDouyin(),
        this.saveContent(),
        this.listContent(),
        this.saveMemory(),
        this.listMemories(),
        this.refreshData(),
        this.listMedia(),
        this.preparePublish(),
        this.prepareReply(),
        this.listSkillsTool(),
        this.getSkill()
      ].map((tool) => [tool.schema.name, tool])
    )
  }

  schemas(): ToolSchema[] {
    return [...this.tools.values()].map((tool) => tool.schema)
  }

  async execute(name: string, rawArgs: string, context: ToolContext): Promise<ToolResult> {
    const tool = this.tools.get(name)
    if (!tool) return { content: { error: `未知工具：${name}` }, summary: `未知工具 ${name}`, isError: true }
    let args: Record<string, unknown> = {}
    if (rawArgs.trim()) {
      try {
        const parsed = JSON.parse(rawArgs)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>
      } catch {
        return { content: { error: '工具参数不是合法 JSON' }, summary: `${name} 参数解析失败`, isError: true }
      }
    }
    try {
      return await tool.execute(args, context)
    } catch (error) {
      const message = error instanceof AppError ? error.message : error instanceof Error ? error.message : String(error)
      this.deps.logger.warn({ module: 'agent', action: name, account_id: context.accountId }, message)
      return { content: { error: message }, summary: `${name} 执行失败`, isError: true }
    }
  }

  private accountOverview(): ToolDefinition {
    return {
      schema: {
        name: 'get_account_overview',
        description: '读取当前抖音账号的真实资料、粉丝数、作品数和同步状态。回答账号表现问题前优先调用。',
        parameters: { type: 'object', properties: {}, additionalProperties: false }
      },
      execute: async (_args, context) => {
        const account = this.deps.repos.accounts.get(context.accountId)
        if (!account) throw new AppError('NOT_FOUND', '账号不存在')
        const sync = await this.deps.sync.status(context.accountId)
        return {
          summary: `已读取账号资料（${account.nickname ?? account.label}）`,
          content: {
            nickname: account.nickname,
            uniqueId: account.uniqueId,
            signature: account.signature,
            followerCount: account.followerCount,
            followingCount: account.followingCount,
            totalFavorited: account.totalFavorited,
            awemeCount: account.awemeCount,
            loggedIn: account.loggedIn,
            sync
          }
        }
      }
    }
  }

  private listVideos(): ToolDefinition {
    return {
      schema: {
        name: 'list_videos',
        description: '列出账号已发布的真实作品，可按最新或互动表现排序。数据来自本地同步的作品库。',
        parameters: {
          type: 'object',
          properties: {
            limit: { type: 'number', description: '返回数量，1-50，默认 20' },
            sort: { type: 'string', enum: ['recent', 'engagement'], description: '排序方式' }
          },
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        if (this.deps.repos.videos.count(context.accountId) === 0) await this.deps.sync.refresh({ includeComments: false })
        const limit = Math.min(50, Math.max(1, Number(args.limit ?? 20)))
        const sort = args.sort === 'engagement' ? 'engagement' : 'recent'
        const videos = this.deps.repos.videos.list(context.accountId, { limit: 100 })
        const sorted =
          sort === 'engagement'
            ? [...videos].sort((a, b) => engagement(b) - engagement(a))
            : videos
        const items = sorted.slice(0, limit).map(compactVideo)
        return {
          summary: `已获取 ${items.length} 条作品`,
          content: { total: videos.length, sort, items }
        }
      }
    }
  }

  private getVideo(): ToolDefinition {
    return {
      schema: {
        name: 'get_video_detail',
        description: '读取一条作品的完整文案、数据和链接。',
        parameters: {
          type: 'object',
          properties: {
            videoId: { type: 'string', description: '作品 ID；可省略，省略时取最新作品' }
          },
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        const videos = this.deps.repos.videos.list(context.accountId, { limit: 100 })
        const videoId = String(args.videoId ?? videos[0]?.videoId ?? '')
        if (!videoId) throw new AppError('NOT_FOUND', '还没有可读取的作品')
        const video = this.deps.repos.videos.get(context.accountId, videoId)
        if (!video) throw new AppError('NOT_FOUND', '本地还没有这条作品，请先刷新账号数据')
        return {
          summary: `已读取作品「${video.title.slice(0, 20)}」`,
          content: { ...compactVideo(video), description: video.description, caption: video.caption }
        }
      }
    }
  }

  private analyzePerformance(): ToolDefinition {
    return {
      schema: {
        name: 'analyze_performance',
        description: '用真实作品数据计算互动表现、头部作品、均值与发布间隔。只返回可核对的数据和简单统计。',
        parameters: {
          type: 'object',
          properties: { limit: { type: 'number', description: '分析最近多少条，默认 20，最大 50' } },
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        if (this.deps.repos.videos.count(context.accountId) === 0) await this.deps.sync.refresh({ includeComments: false })
        const limit = Math.min(50, Math.max(1, Number(args.limit ?? 20)))
        const videos = this.deps.repos.videos.list(context.accountId, { limit })
        if (videos.length === 0) return { summary: '目前没有作品数据', content: { videos: 0 } }
        const ranked = [...videos].sort((a, b) => engagement(b) - engagement(a))
        const avgDigg = Math.round(videos.reduce((sum, video) => sum + video.stats.digg, 0) / videos.length)
        const avgComment = Math.round(videos.reduce((sum, video) => sum + video.stats.comment, 0) / videos.length)
        const timed = videos.filter((video) => video.createTime).sort((a, b) => (b.createTime ?? 0) - (a.createTime ?? 0))
        const gaps = timed.slice(0, -1).map((video, index) => ((video.createTime ?? 0) - (timed[index + 1]?.createTime ?? 0)) / 86_400_000)
        return {
          summary: `已分析 ${videos.length} 条作品`,
          content: {
            sampleSize: videos.length,
            averages: { digg: avgDigg, comment: avgComment },
            top: ranked.slice(0, 5).map((video) => ({ ...compactVideo(video), engagement: engagement(video) })),
            bottom: ranked.slice(-3).map((video) => compactVideo(video)),
            publishIntervalDays: gaps.length > 0 ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null
          }
        }
      }
    }
  }

  private listComments(): ToolDefinition {
    return {
      schema: {
        name: 'list_comments',
        description: '读取一条作品的最新评论。省略 videoId 时使用最新作品。',
        parameters: {
          type: 'object',
          properties: {
            videoId: { type: 'string', description: '作品 ID' },
            limit: { type: 'number', description: '最多返回条数，默认 20' }
          },
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        const videos = this.deps.repos.videos.list(context.accountId, { limit: 20 })
        const videoId = String(args.videoId ?? videos[0]?.videoId ?? '')
        if (!videoId) throw new AppError('NOT_FOUND', '还没有可读取评论的作品')
        const limit = Math.min(30, Math.max(1, Number(args.limit ?? 20)))
        const page = await this.deps.comments.list({ videoId, pageToken: '0' })
        const items = page.items.slice(0, limit).map((comment) => ({
          commentId: comment.commentId,
          text: comment.text,
          author: comment.user.nickname,
          createTime: comment.createTime,
          replyCount: comment.replyCount
        }))
        return {
          summary: `已读取 ${items.length} 条评论`,
          content: { videoId, total: page.items.length, hasMore: page.hasMore, items }
        }
      }
    }
  }

  private searchDouyin(): ToolDefinition {
    return {
      schema: {
        name: 'search_douyin',
        description: '搜索抖音公开内容或用户，用于选题研究和竞品参考。',
        parameters: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '关键词' },
            kind: { type: 'string', enum: ['all', 'video', 'image_text', 'users'], description: '搜索类型' },
            count: { type: 'number', description: '返回数量，5-10，默认 5' },
            sortType: { type: 'number', enum: [0, 1, 2], description: '0 相关，1 点赞，2 最新' }
          },
          required: ['keyword'],
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        const keyword = String(args.keyword ?? '').trim()
        if (!keyword) throw new AppError('INVALID_ARGUMENT', '关键词不能为空')
        const kind = args.kind === 'video' || args.kind === 'image_text' || args.kind === 'users' ? args.kind : 'all'
        const count = Math.min(10, Math.max(5, Number(args.count ?? 5)))
        const account = this.deps.repos.accounts.get(context.accountId)
        const run = await this.deps.gateway.run(
          buildSearch({
            kind,
            keyword,
            count,
            ...(typeof args.sortType === 'number' ? { sortType: args.sortType } : {})
          }),
          { bin: this.deps.cli.bin(), accountId: context.accountId, authDir: account?.authDir ?? null }
        )
        const raw = listFrom(run.envelope.data, ['item_list', 'result', 'results', 'items'])
        const items = raw.slice(0, count).map((item, index) => compactSearch(mapSearchResult(item, index + 1)))
        return { summary: `已搜索到 ${items.length} 条结果`, content: { keyword, items } }
      }
    }
  }

  private saveContent(): ToolDefinition {
    return {
      schema: {
        name: 'save_content_item',
        description: '把选题、脚本、文案或发布计划保存到创作中心。本地操作，不会发布到抖音。',
        parameters: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['idea', 'topic', 'script', 'draft', 'plan'] },
            title: { type: 'string' },
            body: { type: 'string' },
            status: { type: 'string', enum: ['idea', 'draft', 'ready'] }
          },
          required: ['kind', 'title', 'body'],
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        const kind = ['idea', 'topic', 'script', 'draft', 'plan'].includes(String(args.kind))
          ? (args.kind as ContentKind)
          : 'draft'
        const title = String(args.title ?? '').trim()
        const body = String(args.body ?? '').trim()
        if (!title || !body) throw new AppError('INVALID_ARGUMENT', '标题和正文不能为空')
        const item = this.deps.repos.content.save({
          workspaceId: this.deps.workspaceId(),
          accountId: context.accountId,
          kind,
          title,
          body,
          ...(args.status === 'idea' || args.status === 'draft' || args.status === 'ready' ? { status: args.status } : {}),
          source: 'agent'
        })
        return { summary: `已保存到创作中心：${title}`, content: { id: item.id, kind, title, status: item.status } }
      }
    }
  }

  private listContent(): ToolDefinition {
    return {
      schema: {
        name: 'list_content_items',
        description: '读取创作中心已有的选题、脚本、文案或计划，避免重复创作。',
        parameters: {
          type: 'object',
          properties: { kind: { type: 'string', enum: ['idea', 'topic', 'script', 'draft', 'plan'] } },
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        const kind = ['idea', 'topic', 'script', 'draft', 'plan'].includes(String(args.kind))
          ? (args.kind as ContentKind)
          : undefined
        const items = this.deps.repos.content.list(this.deps.workspaceId(), kind, context.accountId).slice(0, 30)
        return {
          summary: `已读取 ${items.length} 条创作内容`,
          content: items.map((item) => ({
            id: item.id,
            kind: item.kind,
            title: item.title,
            status: item.status,
            updatedAt: item.updatedAt
          }))
        }
      }
    }
  }

  private saveMemory(): ToolDefinition {
    return {
      schema: {
        name: 'save_memory',
        description: '记录账号定位、受众、表达偏好或用户明确提出的运营规则。区分用户提供与 AI 推断。',
        parameters: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['fact', 'user', 'inference'] },
            category: { type: 'string', description: '例如 positioning / audience / style / rule' },
            content: { type: 'string' },
            confidence: { type: 'number', description: '0-1，AI 推断时必填' }
          },
          required: ['kind', 'content'],
          additionalProperties: false
        }
      },
      execute: async (args, context) => {
        const kind = ['fact', 'user', 'inference'].includes(String(args.kind))
          ? (args.kind as MemoryKind)
          : 'inference'
        const content = String(args.content ?? '').trim()
        if (!content) throw new AppError('INVALID_ARGUMENT', '记忆内容不能为空')
        const item = this.deps.repos.memory.save({
          workspaceId: this.deps.workspaceId(),
          accountId: context.accountId,
          kind,
          category: String(args.category ?? 'general'),
          content,
          source: kind === 'inference' ? 'agent' : 'user',
          confidence: kind === 'inference' ? Math.min(1, Math.max(0, Number(args.confidence ?? 0.6))) : 1
        })
        return { summary: `已记录记忆：${content.slice(0, 24)}`, content: { id: item.id } }
      }
    }
  }

  private listMemories(): ToolDefinition {
    return {
      schema: {
        name: 'list_memories',
        description: '读取当前账号的长期记忆，用于保持创作风格和运营规则一致。',
        parameters: { type: 'object', properties: {}, additionalProperties: false }
      },
      execute: async (_args, context) => {
        const items = this.deps.repos.memory.list(this.deps.workspaceId(), context.accountId).slice(0, 40)
        return {
          summary: `已读取 ${items.length} 条账号记忆`,
          content: items.map((item) => ({
            kind: item.kind,
            category: item.category,
            content: item.content,
            confidence: item.confidence
          }))
        }
      }
    }
  }

  private refreshData(): ToolDefinition {
    return {
      schema: {
        name: 'refresh_account_data',
        description: '调用抖音 CLI 重新同步账号资料、作品和最近评论。耗时较长，仅在数据可能过期时使用。',
        parameters: { type: 'object', properties: {}, additionalProperties: false }
      },
      execute: async () => {
        const status = await this.deps.sync.refresh()
        return {
          summary: status.state === 'ready' ? '账号数据已刷新' : '刷新未完全成功',
          content: status,
          isError: status.state === 'error'
        }
      }
    }
  }

  private listMedia(): ToolDefinition {
    return {
      schema: {
        name: 'list_media',
        description: '列出工作区已导入的视频、封面和音频素材，用于准备发布。',
        parameters: {
          type: 'object',
          properties: { kind: { type: 'string', enum: ['video', 'image', 'audio'] } },
          additionalProperties: false
        }
      },
      execute: async (args) => {
        const kind = args.kind === 'video' || args.kind === 'image' || args.kind === 'audio' ? args.kind : undefined
        const items = this.deps.repos.media.list(this.deps.workspaceId(), kind).slice(0, 30)
        return {
          summary: `已读取 ${items.length} 个素材`,
          content: items.map((item) => ({
            id: item.id,
            name: item.name,
            kind: item.kind,
            bytes: item.bytes,
            durationMs: item.durationMs,
            width: item.width,
            height: item.height
          }))
        }
      }
    }
  }

  private preparePublish(): ToolDefinition {
    return {
      schema: {
        name: 'prepare_video_publish',
        description:
          '用工作区里的视频素材创建投稿确认单。必须经用户在发布页确认后才会真正上传和投稿；绝不能声称已经发布。',
        parameters: {
          type: 'object',
          properties: {
            mediaId: { type: 'string', description: 'list_media 返回的视频素材 ID' },
            text: { type: 'string', description: '发布文案，最多 1000 字' },
            privateStatus: { type: 'number', enum: [0, 1, 2], description: '0 公开，1 仅自己可见，2 好友可见' }
          },
          required: ['mediaId', 'text'],
          additionalProperties: false
        }
      },
      execute: async (args) => {
        const media = this.deps.repos.media.get(String(args.mediaId ?? ''))
        if (!media || media.kind !== 'video') throw new AppError('NOT_FOUND', '视频素材不存在')
        const status = args.privateStatus === 1 || args.privateStatus === 2 ? args.privateStatus : 0
        const result = this.deps.jobs.preparePublish({
          videoPath: media.path,
          text: String(args.text ?? ''),
          privateStatus: status
        })
        return {
          summary: '已生成投稿确认单，等待你在发布页确认',
          content: { jobId: result.jobId, approvalId: result.approval.id, requiresApproval: true }
        }
      }
    }
  }

  private prepareReply(): ToolDefinition {
    return {
      schema: {
        name: 'prepare_comment_reply',
        description:
          '为一条公开评论创建回复确认单。必须在用户明确要求回复时使用；创建后仍需用户在界面确认，绝不能声称已经发布。',
        parameters: {
          type: 'object',
          properties: {
            videoId: { type: 'string' },
            commentId: { type: 'string' },
            text: { type: 'string', description: '回复正文' },
            targetText: { type: 'string', description: '原评论内容，用于确认单核对' },
            targetAuthor: { type: 'string' },
            videoTitle: { type: 'string' }
          },
          required: ['videoId', 'commentId', 'text'],
          additionalProperties: false
        }
      },
      execute: async (args) => {
        const result = this.deps.jobs.prepareCommentReply({
          videoId: String(args.videoId ?? ''),
          commentId: String(args.commentId ?? ''),
          text: String(args.text ?? ''),
          targetText: String(args.targetText ?? ''),
          targetAuthor: String(args.targetAuthor ?? ''),
          videoTitle: String(args.videoTitle ?? '')
        })
        return {
          summary: '已生成回复确认单，等待你确认',
          content: { jobId: result.jobId, approvalId: result.approval.id, requiresApproval: true }
        }
      }
    }
  }

  private listSkillsTool(): ToolDefinition {
    return {
      schema: {
        name: 'list_skills',
        description: '列出可用的专业创作与运营技能。',
        parameters: { type: 'object', properties: {}, additionalProperties: false }
      },
      execute: async () => {
        const skills = listSkills()
        return { summary: `可用技能 ${skills.length} 个`, content: skills }
      }
    }
  }

  private getSkill(): ToolDefinition {
    return {
      schema: {
        name: 'get_skill',
        description: '读取一个专业技能的执行步骤，然后按步骤调用其他工具完成任务。',
        parameters: {
          type: 'object',
          properties: { id: { type: 'string', description: '技能 ID，来自 list_skills' } },
          required: ['id'],
          additionalProperties: false
        }
      },
      execute: async (args) => {
        const skill = findSkill(String(args.id ?? ''))
        if (!skill) throw new AppError('NOT_FOUND', '技能不存在')
        return {
          summary: `已加载技能：${skill.name}`,
          content: { id: skill.id, name: skill.name, instructions: skill.instructions }
        }
      }
    }
  }
}

function engagement(video: VideoSummary): number {
  return video.stats.digg + video.stats.comment * 2 + video.stats.share * 3 + (video.stats.collect ?? 0) * 2
}

function compactVideo(video: VideoSummary): Record<string, unknown> {
  return {
    videoId: video.videoId,
    title: video.title,
    createTime: video.createTime,
    durationMs: video.durationMs,
    coverUrl: video.coverUrl,
    shareUrl: video.shareUrl,
    stats: video.stats,
    isPrivate: video.isPrivate
  }
}

function compactSearch(item: ReturnType<typeof mapSearchResult>): Record<string, unknown> {
  return {
    id: item.id,
    type: item.itemType,
    title: item.title,
    author: item.authorName,
    digg: item.diggCount,
    createTime: item.createTime
  }
}
