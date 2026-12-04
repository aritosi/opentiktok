import { describe, expect, it } from 'vitest'

import { listFrom, mapComment, mapSearchResult, mapVideo, pickDeep } from '../../src/main/cli/mappers'

describe('真实响应包装兼容', () => {
  it('从 data.data.aweme_list 中读取作品并解开 aweme_info', () => {
    const payload = {
      data: {
        data: {
          aweme_list: [
            {
              aweme_info: {
                aweme_id: '7412345678901234567',
                desc: '真实作品标题',
                create_time: 1760000000000,
                statistics: { digg_count: '1284', comment_count: 86 }
              }
            }
          ]
        },
        has_more: 1,
        max_cursor: '1750000000000'
      }
    }
    const items = listFrom(payload, ['video_list', 'aweme_list', 'item_list'])
    expect(items).toHaveLength(1)
    const video = mapVideo(items[0])
    expect(video.videoId).toBe('7412345678901234567')
    expect(video.title).toBe('真实作品标题')
    expect(video.stats.digg).toBe(1284)
    expect(pickDeep(payload, ['max_cursor'])).toBe('1750000000000')
  })

  it('评论响应嵌套 comment_info 时仍能取到正文与作者', () => {
    const comment = mapComment(
      {
        comment_info: {
          comment_id: '7123456789012345001',
          text: '真实评论',
          create_time: 1760000000000,
          user: { nickname: '晚风', uid: '7000000000000000001' },
          reply_comment_total: 2
        }
      },
      '7412345678901234567',
      null
    )
    expect(comment.commentId).toBe('7123456789012345001')
    expect(comment.text).toBe('真实评论')
    expect(comment.user.nickname).toBe('晚风')
    expect(comment.replyCount).toBe(2)
  })

  it('搜索响应嵌套 item_list 与 aweme_info 时保留类型', () => {
    const item = mapSearchResult(
      {
        type: 'video',
        aweme_info: {
          aweme_id: '7412345678901234567',
          desc: '搜索结果',
          author: { nickname: '林间工作室' },
          statistics: { digg_count: 99 },
          create_time: 1760000000000
        }
      },
      0
    )
    expect(item.id).toBe('7412345678901234567')
    expect(item.title).toBe('搜索结果')
    expect(item.diggCount).toBe(99)
  })
})
