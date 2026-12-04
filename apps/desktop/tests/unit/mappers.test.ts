import { describe, expect, it } from 'vitest'

import { listFrom, mapComment, mapSearchResult, mapUserProfile, mapVideo, pickDeep } from '../../src/main/cli/mappers'

describe('真实 OpenAPI 字段（PascalCase / 深层包装）', () => {
  it('解析 AwemeList -> ItemInfo.BaseInfo/StatisticsInfo/VideoInfo', () => {
    const payload = {
      data: {
        err_no: 0,
        data: {
          AwemeList: [
            {
              ItemInfo: {
                BaseInfo: { Id: '7412345678901234567', Desc: '第一行标题\n第二行', ItemTitle: '', CreateTime: 1760000000 },
                VideoInfo: { Cover: { UrlList: ['https://example.com/cover.jpg'] } },
                StatisticsInfo: { DiggCountI64: 18, CommentCountI64: 3, ShareCountI64: 2, CollectCount: 12 }
              }
            }
          ],
          Cursor: 1750000000000,
          HasMore: false
        }
      }
    }
    const items = listFrom(payload, ['aweme_list', 'video_list', 'item_list'])
    expect(items).toHaveLength(1)
    const video = mapVideo(items[0])
    expect(video.videoId).toBe('7412345678901234567')
    expect(video.title).toBe('第一行标题')
    expect(video.coverUrl).toBe('https://example.com/cover.jpg')
    expect(video.createTime).toBe(1760000000000)
    expect(video.stats).toMatchObject({ digg: 18, comment: 3, share: 2, collect: 12 })
    expect(video.mediaType).toBe('video')
  })

  it('解析 UserInfo 与 AvatarLarger.url_list', () => {
    const profile = mapUserProfile({
      data: {
        data: {
          UserInfo: {
            Nickname: '测试账号',
            OpenUid: 'open_123456',
            UniqueId: 'demo_01',
            Signature: '简介',
            FollowerCount: 1026,
            FollowingCount: 58,
            TotalFavorited: 35946,
            AwemeCount: 93,
            AvatarLarger: { url_list: ['https://example.com/avatar.jpg'] }
          }
        }
      }
    })
    expect(profile).toMatchObject({
      nickname: '测试账号',
      uniqueId: 'demo_01',
      followerCount: 1026,
      followingCount: 58,
      totalFavorited: 35946,
      awemeCount: 93,
      avatarUrl: 'https://example.com/avatar.jpg'
    })
  })

  it('解析评论 BaseInfo + 用户信息', () => {
    const comment = mapComment(
      {
        CommentInfo: {
          BaseInfo: { CommentId: '7123456789012345001', Text: '真实评论', CreateTime: 1760000000 },
          UserInfo: { BaseInfo: { Nickname: '晚风', OpenId: 'open_1' } }
        }
      },
      '7412345678901234567',
      null
    )
    expect(comment.commentId).toBe('7123456789012345001')
    expect(comment.text).toBe('真实评论')
    expect(comment.user.nickname).toBe('晚风')
  })
  it('解析搜索 result -> aweme_info.video.cover 与 author', () => {
    const item = mapSearchResult(
      {
        type: 1,
        aweme_info: {
          aweme_id: '7715010952902528256',
          desc: '搜索结果标题',
          create_time: 1760000000,
          video: { cover: { url_list: ['https://example.com/search-cover.jpg'] } },
          author: { nickname: '作者', avatar_thumb: { url_list: ['https://example.com/avatar.jpg'] } },
          statistics: { digg_count: 18 }
        }
      },
      1
    )
    expect(item).toMatchObject({
      id: '7715010952902528256',
      title: '搜索结果标题',
      authorName: '作者',
      authorAvatar: 'https://example.com/avatar.jpg',
      coverUrl: 'https://example.com/search-cover.jpg',
      diggCount: 18
    })
  })
})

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
