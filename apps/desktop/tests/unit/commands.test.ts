import { describe, expect, it } from 'vitest'

import {
  buildAvatarCreate,
  buildCommentReply,
  buildSearch,
  buildVideoGet,
  buildVideoPublish,
  buildVideoUpload
} from '../../src/shared/commands'

describe('CLI 命令构造', () => {
  it('普通投稿使用 --video-id 与 --title', () => {
    const spec = buildVideoPublish({ mediaId: 'media_1', text: '文案', privateStatus: 0 })
    expect(spec.args).toEqual(['video', 'publish', '--video-id', 'media_1', '--title', '文案', '--yes'])
    expect(spec.redactedArgs).not.toContain('文案')
  })

  it('扩展字段整体走 --data，不混用 flags', () => {
    const spec = buildVideoPublish({
      mediaId: 'media/1',
      text: '含空格 与中文',
      privateStatus: 1,
      coverImageId: 'image_9',
      downloadType: 1
    })
    expect(spec.args).toContain('--data')
    expect(spec.args).not.toContain('--video-id')
    const data = JSON.parse(spec.args[spec.args.indexOf('--data') + 1]!) as Record<string, unknown>
    expect(data).toMatchObject({
      video_id: 'media/1',
      text: '含空格 与中文',
      private_status: 1,
      custom_cover_image_url: 'image_9',
      download_type: 1
    })
  })

  it('二级回复同时包含 ReplyId 与 ReplyToReplyId', () => {
    const spec = buildCommentReply({
      videoId: '7412345678901234567',
      commentId: '7123456789012345002',
      rootCommentId: '7123456789012345001',
      replyToReplyId: '7123456789012345002',
      text: '同问'
    })
    const data = JSON.parse(spec.args[spec.args.indexOf('--data') + 1]!) as Record<string, unknown>
    expect(data.ReplyId).toBe('7123456789012345001')
    expect(data.ReplyToReplyId).toBe('7123456789012345002')
    expect(data.Text).toBe('同问')
  })

  it('图文搜索固定 content_type=2，且不带 duration', () => {
    const spec = buildSearch({ kind: 'image_text', keyword: '清单', count: 10 })
    expect(spec.args).toContain('--content-type')
    expect(spec.args[spec.args.indexOf('--content-type') + 1]).toBe('2')
    expect(spec.args).not.toContain('--duration')
  })

  it('头像创建显式传递布尔值', () => {
    const spec = buildAvatarCreate({ asyncGenerate: false, profile: '人设' })
    expect(spec.args).toContain('--async-generate-profile=false')
    expect(spec.args).toContain('--yes')
  })

  it('视频上传使用绝对路径且不经 shell', () => {
    const spec = buildVideoUpload('/tmp/视频 文件.mp4')
    expect(spec.args).toEqual(['video', 'upload', '--file', '/tmp/视频 文件.mp4', '--yes'])
    expect(spec.category).toBe('upload')
  })

  it('一次最多查询 20 个作品由服务层校验，构造器保留顺序', () => {
    const spec = buildVideoGet(['7412345678901234567', '7412345678901234568'])
    expect(spec.args.filter((value) => value === '--video-id')).toHaveLength(2)
  })
})
