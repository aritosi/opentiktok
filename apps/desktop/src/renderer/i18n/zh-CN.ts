export const t = {
  appName: '抖音工作台',
  nav: {
    overview: '总览',
    publish: '发布',
    contents: '作品库',
    comments: '评论运营',
    discover: '选题搜索',
    history: '观看历史',
    avatar: 'AI 分身',
    agent: '自建 Agent',
    jobs: '任务中心',
    settings: '设置',
    setup: '初始化'
  },
  groups: {
    work: '工作台',
    content: '内容',
    account: '分身',
    system: '系统'
  },
  jobStatus: {
    queued: '等待执行',
    running: '执行中',
    awaiting_approval: '待确认',
    succeeded: '已完成',
    failed: '失败',
    unknown: '结果待确认',
    canceled: '已取消'
  },
  visibility: {
    0: '公开',
    1: '仅自己可见',
    2: '好友可见'
  },
  scenes: {
    comment: '评论',
    format: 'AI 聊天',
    im_doppe_single_chat: '私聊'
  },
  cliSource: {
    settings: '手动指定',
    env: '环境变量',
    path: 'PATH',
    default: '默认安装位置',
    demo: '演示 CLI'
  },
  scopeNames: {
    'video.create': '发布作品',
    'user.video.list.info': '读取作品',
    'user.video.engagement.records': '作品互动记录',
    'aweme.dy.search_v3': '综合搜索',
    'aweme.dy.video_search_v3': '视频搜索',
    'aweme.experience.search_v3': '图文搜索',
    'aweme.discover.search_v3': '用户搜索',
    douyin_comment_write: '评论与回复',
    'aweme_ai.avatar.openapi_create_avatar': 'AI 分身创建',
    'aweme_ai.avatar.openapi_biz': '分身场景',
    'aweme_ai.avatar.openapi_biz_write': '分身场景写入',
    'aweme_ai.avatar.openapi_profile': '分身人设',
    'aweme_ai.avatar.openapi_profile_write': '分身人设写入',
    'aweme_ai.avatar.openapi_voice': '分身音色',
    'aweme_ai.avatar.openapi_voice_write': '分身音色写入',
    'aweme_ai.avatar.manage': '自建 Agent',
    friend_list: '互关列表',
    follower_count: '粉丝数',
    'user.following.list': '关注列表',
    'user.live.view.history': '直播历史',
    'user.serach.history_words': '搜索历史'
  } as Record<string, string>,
  errors: {
    CLI_NOT_FOUND: '未找到抖音 CLI',
    CLI_VERSION_UNSUPPORTED: 'CLI 版本过低',
    CLI_PROTOCOL_ERROR: 'CLI 输出无法解析',
    CLI_SCHEMA_UNSUPPORTED: 'CLI 协议版本不兼容',
    CLI_PROCESS_FAILED: 'CLI 进程异常退出',
    CLI_TIMEOUT: 'CLI 执行超时',
    AUTH_REQUIRED: '登录已失效',
    AUTH_DEVICE_UNAVAILABLE: '当前设备无法完成抖音设备校验',
    WRITE_OUTCOME_UNKNOWN: '结果暂时无法确认',
    INVALID_RESPONSE: '服务返回无法解析',
    APPROVAL_MISMATCH: '内容已变更，请重新确认',
    APPROVAL_EXPIRED: '确认已过期',
    FILE_INVALID: '文件不符合要求',
    ZIP_INVALID: '代码包不符合要求',
    PRECONDITION_FAILED: '前置条件不满足'
  } as Record<string, string>
}

export function scopeLabel(scope: string): string {
  return t.scopeNames[scope] ?? scope
}
