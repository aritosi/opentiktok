#!/usr/bin/env node
/* eslint-disable */
/**
 * 仅用于开发与测试的 fake-cli。生产包通过 electron-builder files 排除 scripts/。
 * 行为与真实 douyin-open-cli 1.0.1 的 JSON 信封保持一致：
 *   { ok, data, error, meta: { schema_version: "1" } }
 * 场景：FAKE_SCENARIO=ok|error|timeout|unknown|timeout_nocreate|non_json|schema2|legacy|upgrade_notice|agreement_required
 *      FAKE_COMMAND_SCENARIOS='{"video publish":"unknown"}'
 */
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')

const argv = process.argv.slice(2)
const STATE_DIR = process.env.FAKE_STATE_DIR || path.join(os.tmpdir(), 'douyin-workbench-fake')
const STATE_FILE = path.join(STATE_DIR, 'state.json')
const QR_FILE = path.join(STATE_DIR, 'qr.png')

fs.mkdirSync(STATE_DIR, { recursive: true })

function hasFlag(name) {
  return argv.some((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`))
}
function flagValue(name) {
  const index = argv.indexOf(`--${name}`)
  if (index >= 0) return argv[index + 1]
  const inline = argv.find((arg) => arg.startsWith(`--${name}=`))
  if (inline) return inline.slice(name.length + 3)
  return undefined
}
function boolValue(name) {
  const inline = argv.find((arg) => arg.startsWith(`--${name}=`))
  if (inline) return inline.slice(name.length + 3) === 'true'
  return hasFlag(name)
}
function dataValue() {
  const raw = flagValue('data')
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function now() {
  return Date.now()
}
function dayAgo(days) {
  return now() - days * 24 * 3600 * 1000
}

function baseState() {
  const videoBase = 7412345678901234567n
  const makeVideo = (index, title, days, stats, extra) =>
    Object.assign(
      {
        aweme_id: 'BIGINT:' + (videoBase + BigInt(index)).toString(),
        desc: title,
        create_time: dayAgo(days),
        cover_url: null,
        duration: 30000 + index * 7000,
        media_type: 1,
        is_private: 0,
        statistics: {
          digg_count: stats[0],
          comment_count: stats[1],
          share_count: stats[2],
          play_count: stats[3]
        },
        author: { nickname: '林间工作室', avatar_url: null, uid: 'BIGINT:6987654321098765432' }
      },
      extra || {}
    )

  const videos = [
    makeVideo(10, '三分钟讲清楚：短视频开头怎么写', 0, [1284, 86, 42, 18234]),
    makeVideo(9, '把一件小事拍出电影感｜幕后花絮', 1, [986, 51, 30, 12003]),
    makeVideo(8, '工作室的一天：从脚本到成片', 2, [2310, 140, 88, 30211]),
    makeVideo(7, '为什么你的视频留不住人？', 3, [654, 37, 12, 8901]),
    makeVideo(6, '复盘｜这条视频为什么突然起量', 4, [4420, 302, 190, 60123]),
    makeVideo(5, '一周选题库：12 个可以直接用的角度', 5, [1876, 95, 64, 21004]),
    makeVideo(4, '第一次直播切片，踩过的三个坑', 6, [745, 58, 21, 9930]),
    makeVideo(3, '安静地记录：雨天的工作台', 7, [3210, 210, 102, 45120]),
    makeVideo(2, '如何用一盏灯拍出干净的画面', 9, [1120, 72, 35, 14002]),
    makeVideo(1, '关于坚持更新的一点想法', 12, [560, 41, 18, 7600]),
    makeVideo(0, '设备清单｜我们真正每天在用的', 15, [8900, 512, 340, 120300])
  ]

  const comments = {}
  const rootVideo = (videoBase + 10n).toString()
  comments[rootVideo] = [
    {
      comment_id: 'BIGINT:7123456789012345001',
      text: '开头那句停顿很有力量，能展开讲讲吗？',
      create_time: dayAgo(0.2),
      user: { nickname: '晚风', avatar_url: null, uid: 'BIGINT:7000000000000000001' },
      reply_comment_total: 2,
      replies: [
        {
          comment_id: 'BIGINT:7123456789012345002',
          text: '同问，尤其是第一秒的留白。',
          create_time: dayAgo(0.15),
          user: { nickname: '小满', avatar_url: null, uid: 'BIGINT:7000000000000000002' },
          reply_comment_total: 0
        }
      ]
    },
    {
      comment_id: 'BIGINT:7123456789012345003',
      text: '已经照着练了两次，确实不一样。',
      create_time: dayAgo(0.5),
      user: { nickname: '一期一会', avatar_url: null, uid: 'BIGINT:7000000000000000003' },
      reply_comment_total: 0,
      replies: []
    },
    {
      comment_id: 'BIGINT:7123456789012345004',
      text: '请问背景音乐是什么？',
      create_time: dayAgo(1.1),
      user: { nickname: 'Amber', avatar_url: null, uid: 'BIGINT:7000000000000000004' },
      reply_comment_total: 0,
      replies: []
    }
  ]

  return {
    version: 1,
    auth: { logged_in: false, session: null, agreed: false },
    profile: {
      open_id: 'BIGINT:7412345678901234567',
      nickname: '林间工作室',
      avatar_url: null,
      unique_id: 'linjian_studio',
      signature: '把日常拍成可以反复看的东西。',
      follower_count: 12846
    },
    videos,
    comments,
    avatar: {
      biz_ids: [],
      external_biz_ids: [],
      profile: null,
      agreed: false,
      created: false,
      voice: { generate_status: 0, has_avatar_voice: false, resource_path: null, tos_object_key: null },
      high_code: {
        artifact_url: null,
        artifact_sha256: null,
        version: null,
        release_id: null,
        status: null,
        polls: 0
      }
    },
    counters: {},
    searches: {},
    publishCounter: 0
  }
}

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
      if (parsed && parsed.version === 1) return parsed
    }
  } catch {
    // 损坏时重建
  }
  const state = baseState()
  saveState(state)
  return state
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
}

function count(state, key) {
  state.counters[key] = (state.counters[key] || 0) + 1
}

function rawStringify(value) {
  return JSON.stringify(value).replace(/"BIGINT:(\d+)"/g, '$1')
}

function emitRaw(text) {
  process.stdout.write(text)
}

function ok(data, schemaVersion) {
  emitRaw(
    rawStringify({
      ok: true,
      data: Object.assign({ log_id: `fake_${Math.random().toString(36).slice(2, 10)}` }, data || {}),
      meta: { schema_version: schemaVersion || '1' }
    })
  )
  process.exit(0)
}

function fail(code, message, details) {
  emitRaw(
    rawStringify({
      ok: false,
      error: { code, message, retryable: code === 'REQUEST_TIMEOUT', details: details || undefined },
      data: details && details.data ? details.data : undefined,
      meta: { schema_version: '1' }
    })
  )
  process.exit(1)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/* ---------- PNG ---------- */
const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer) {
  let crc = -1
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crcBuffer = Buffer.alloc(4)
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crcBuffer])
}

function writeQrPng(file) {
  const modules = 29
  const scale = 8
  const margin = 3
  const size = (modules + margin * 2) * scale
  const raw = Buffer.alloc((size * 3 + 1) * size, 255)
  const cell = (x, y) => {
    if (x < margin || y < margin || x >= modules + margin || y >= modules + margin) return false
    const mx = x - margin
    const my = y - margin
    const finder = (fx, fy) => {
      if (mx < fx || my < fy || mx >= fx + 7 || my >= fy + 7) return false
      const dx = mx - fx
      const dy = my - fy
      return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
    }
    if (finder(0, 0) || finder(modules - 7, 0) || finder(0, modules - 7)) return true
    return ((mx * 7 + my * 13 + mx * my) % 5) < 2
  }
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 3 + 1)
    raw[rowStart] = 0
    for (let x = 0; x < size; x += 1) {
      const black = cell(Math.floor(x / scale), Math.floor(y / scale))
      const offset = rowStart + 1 + x * 3
      if (black) {
        raw[offset] = 0
        raw[offset + 1] = 0
        raw[offset + 2] = 0
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
  fs.writeFileSync(file, png)
}

/* ---------- help ---------- */
function helpText() {
  const legacy = process.env.FAKE_SCENARIO === 'legacy'
  return [
    '抖音开放 CLI（实验性客户端）',
    '',
    'Usage:',
    '  douyin-open-cli <command> [subcommand] [flags]',
    '',
    'Groups:',
    '  auth              账号与授权',
    '  video             作品读取、上传与投稿',
    '  search            综合、视频、图文与用户搜索',
    '  comment           评论读取与回复',
    '  user              账号资料、关系与粉丝数',
    '  history           观看、直播、评论与搜索历史',
    '  avatar            AI 分身配置',
    ...(legacy ? [] : ['  high-code-avatar  自建 Agent 代码与发布']),
    '  self              CLI 更新',
    '  help              逐层帮助',
    ''
  ].join('\n')
}

/* ---------- commands ---------- */
async function main() {
  const scenario = process.env.FAKE_SCENARIO || 'ok'
  let commandScenarios = {}
  try {
    commandScenarios = JSON.parse(process.env.FAKE_COMMAND_SCENARIOS || '{}')
  } catch {
    commandScenarios = {}
  }
  const group = argv[0]
  const sub = argv[1]
  const key = [group, sub].filter(Boolean).join(' ')
  const activeScenario = commandScenarios[key] || commandScenarios[group] || scenario

  if (argv.includes('--version') || argv.includes('-v')) {
    if (scenario === 'legacy') {
      emitRaw('douyin-open-cli 0.9.5')
      return
    }
    emitRaw('douyin-open-cli 1.0.1')
    return
  }
  if (argv.includes('--help') || group === 'help' || !group) {
    emitRaw(helpText())
    return
  }

  const state = loadState()
  count(state, key || group)
  count(state, 'total')

  if (activeScenario === 'non_json') {
    emitRaw('正在检查更新…\nThis is not json\n')
    process.exit(0)
  }
  if (activeScenario === 'schema2') {
    emitRaw(JSON.stringify({ ok: true, data: {}, meta: { schema_version: '2' } }))
    process.exit(0)
  }
  if (activeScenario === 'error') {
    fail('API_ERROR', '服务暂时不可用，请稍后重试')
  }
  if (activeScenario === 'upgrade_notice') {
    process.stderr.write('douyin-open-cli 有新版本可用，已自动升级并在本次命令中使用新版本。\n')
  }
  const commandHandlesTimeout =
    (group === 'video' && sub === 'publish') || (group === 'comment' && (sub === 'reply' || sub === 'create'))
  if (activeScenario === 'timeout' && !commandHandlesTimeout) {
    await sleep(Number(process.env.FAKE_TIMEOUT_MS) || 20000)
  }

  switch (group) {
    case 'auth':
      return handleAuth(state, sub, activeScenario)
    case 'user':
      return handleUser(state, sub, activeScenario)
    case 'video':
      return handleVideo(state, sub, activeScenario)
    case 'comment':
      return handleComment(state, sub, activeScenario)
    case 'search':
      return handleSearch(state, sub, activeScenario)
    case 'history':
      return handleHistory(state, sub, activeScenario)
    case 'avatar':
      return handleAvatar(state, sub, activeScenario)
    case 'high-code-avatar':
      return handleHighCode(state, sub, activeScenario)
    case 'self':
      return handleSelf(state, sub)
    default:
      fail('INVALID_ARGUMENT', `未知命令：${group}`)
  }
}

function requireLogin(state) {
  if (!state.auth.logged_in) fail('AUTH_REQUIRED', '请先登录抖音账号')
}

function handleAuth(state, sub, scenario) {
  if (sub === 'status') {
    return ok({
      logged_in: state.auth.logged_in,
      credential_status: state.auth.logged_in ? 'valid' : 'missing',
      expires_at: state.auth.logged_in ? now() + 7 * 24 * 3600 * 1000 : null,
      token_expired: false,
      scope_insufficient: false,
      missing_scopes: [],
      reauthorization_required: false
    })
  }
  if (sub === 'login') {
    if (hasFlag('begin')) {
      if (state.auth.logged_in) return ok({ status: 'logged_in', account: state.profile })
      writeQrPng(QR_FILE)
      state.auth.session = { id: `sess_${Date.now()}`, created_at: now(), completes: 0 }
      saveState(state)
      return ok({
        status: 'pending',
        session_id: state.auth.session.id,
        qr_image_path: QR_FILE,
        retry_after_seconds: 1,
        expires_at: now() + 3 * 60 * 1000,
        hint: '请用抖音「扫一扫」扫描二维码完成登录'
      })
    }
    if (hasFlag('complete')) {
      const session = state.auth.session
      if (!session) return fail('INVALID_ARGUMENT', '没有待完成的登录会话')
      session.completes += 1
      if (session.completes >= 1) {
        state.auth.logged_in = true
        state.auth.session = null
        saveState(state)
        return ok({
          status: process.env.FAKE_LOGIN_STATUS || 'logged_in',
          account: state.profile,
          retry_after_seconds: 1
        })
      }
      saveState(state)
      return ok({ status: 'pending', retry_after_seconds: 2 })
    }
    return fail('INVALID_ARGUMENT', '请指定 --begin 或 --complete')
  }
  if (sub === 'logout') {
    state.auth.logged_in = false
    state.auth.session = null
    saveState(state)
    return ok({ logged_out: true })
  }
  return fail('INVALID_ARGUMENT', `未知 auth 子命令：${sub}`)
}

function handleUser(state, sub, scenario) {
  requireLogin(state)
  if (sub === 'profile') {
    return ok(process.env.FAKE_WRAP === '1' ? { data: state.profile } : state.profile)
  }
  if (sub === 'follower-count') {
    return ok({ follower_count: state.profile.follower_count })
  }
  const countValue = Math.min(30, Number(flagValue('count')) || 20)
  if (sub === 'likes' || sub === 'favorites') {
    const unit = sub === 'favorites' ? 1000000 : 1000
    const items = state.videos.slice(0, countValue).map((video, index) => ({
      aweme_id: video.aweme_id,
      desc: `${sub === 'likes' ? '喜欢' : '收藏'} · ${video.desc}`,
      create_time: Math.floor(dayAgo(index + 1) / unit),
      author: video.author,
      cover_url: null,
      statistics: video.statistics
    }))
    return ok({ item_list: items, has_more: false, cursor: null })
  }
  if (sub === 'mutuals') {
    const items = [
      { user: { nickname: '晚风', avatar_url: null, uid: 'BIGINT:7000000000000000001' } },
      { user: {} },
      { user: { nickname: '一期一会', avatar_url: null, uid: 'BIGINT:7000000000000000003' } }
    ]
    return ok({ users: items, has_more: false, total: items.length })
  }
  if (sub === 'following') {
    const users = state.videos.slice(0, Math.min(countValue, 6)).map((video, index) => ({
      nickname: ['晚风', '小满', '一期一会', 'Amber', '木木', '南岸'][index] || '创作者',
      avatar_url: null,
      uid: 'BIGINT:' + (7000000000000000010n + BigInt(index)).toString()
    }))
    return ok({
      users,
      create_time_list: users.map((_, index) => Math.floor(dayAgo(index + 1) / 1000)),
      has_more: false
    })
  }
  return fail('INVALID_ARGUMENT', `未知 user 子命令：${sub}`)
}

async function handleVideo(state, sub, scenario) {
  requireLogin(state)
  if (sub === 'list') {
    const countValue = Math.min(30, Number(flagValue('count')) || 20)
    const maxTime = flagValue('max-time') ? Number(flagValue('max-time')) : null
    const minTime = flagValue('min-time') ? Number(flagValue('min-time')) : null
    let items = state.videos
    if (maxTime !== null) items = items.filter((video) => video.create_time < maxTime)
    if (minTime !== null) items = items.filter((video) => video.create_time >= minTime)
    items = items.sort((a, b) => b.create_time - a.create_time)
    const page = items.slice(0, countValue)
    const hasMore = items.length > page.length
    const cursor = hasMore && page.length > 0 ? page[page.length - 1].create_time : null
    if (process.env.FAKE_WRAP === '1') {
      return ok({ data: { aweme_list: page.map((item) => ({ aweme_info: item })), has_more: hasMore, cursor } })
    }
    return ok({ video_list: page, has_more: hasMore, cursor })
  }
  if (sub === 'get') {
    const ids = []
    for (let i = 0; i < argv.length; i += 1) {
      if (argv[i] === '--video-id' && argv[i + 1]) ids.push(argv[i + 1])
    }
    const data = dataValue()
    if (data && Array.isArray(data.VideoIds)) ids.push(...data.VideoIds.map(String))
    const found = state.videos.filter((video) => ids.includes(String(video.aweme_id).replace('BIGINT:', '')))
    return ok({ video_list: found })
  }
  if (sub === 'text' || sub === 'parse') {
    const id = flagValue('video-id')
    const video = state.videos.find((item) => String(item.aweme_id).replace('BIGINT:', '') === id)
    if (!video) return fail('INVALID_ARGUMENT', '作品不存在')
    return ok({ video_id: video.aweme_id, high_quality_text: video.desc + '\n\n#创作笔记 #幕后' })
  }
  if (sub === 'upload') {
    const file = flagValue('file')
    if (!file) return fail('INVALID_ARGUMENT', '缺少 --file')
    if (!fs.existsSync(file)) return fail('INVALID_ARGUMENT', '文件不存在')
    count(state, 'video upload')
    saveState(state)
    return ok({ video_id: 'media_' + Buffer.from(path.basename(file)).toString('hex').slice(0, 24), sha256: 'fake', log_id: 'fake_upload' })
  }
  if (sub === 'upload-image') {
    const file = flagValue('file')
    if (!file || !fs.existsSync(file)) return fail('INVALID_ARGUMENT', '文件不存在')
    count(state, 'video upload-image')
    saveState(state)
    return ok({ image_id: 'image_' + Math.random().toString(36).slice(2, 12) })
  }
  if (sub === 'publish') {
    if (scenario === 'timeout' || scenario === 'unknown') {
      // 模拟「服务端已创建，但客户端未收到可信响应」
      createPublishedVideo(state, flagValue('video-id'), dataValue())
      saveState(state)
      if (scenario === 'unknown') {
        emitRaw(
          rawStringify({
            ok: false,
            error: { code: 'WRITE_OUTCOME_UNKNOWN', message: '请求可能已发送，请对账确认', retryable: false },
            data: { log_id: 'fake_unknown', stage: 'publish' },
            meta: { schema_version: '1' }
          })
        )
        process.exit(1)
      }
      await sleep(Number(process.env.FAKE_TIMEOUT_MS) || 20000)
      return ok({ video_id: state.videos[0].aweme_id })
    }
    if (scenario === 'timeout_nocreate') {
      await sleep(Number(process.env.FAKE_TIMEOUT_MS) || 20000)
      return ok({ video_id: null })
    }
    const video = createPublishedVideo(state, flagValue('video-id'), dataValue())
    saveState(state)
    return ok({ video_id: video.aweme_id, publish_id: 'pub_' + Date.now(), log_id: 'fake_publish' })
  }
  return fail('INVALID_ARGUMENT', `未知 video 子命令：${sub}`)
}

function createPublishedVideo(state, mediaId, data) {
  const text = (data && (data.text || data.Text)) || flagValue('title') || '未命名投稿'
  state.publishCounter += 1
  const video = {
    aweme_id: 'BIGINT:' + (7412987654321000000n + BigInt(state.publishCounter)).toString(),
    desc: text,
    create_time: now(),
    cover_url: null,
    duration: 30000,
    media_type: 1,
    is_private: Number(data && data.private_status) || 0,
    video_id: mediaId || 'media_demo',
    statistics: { digg_count: 0, comment_count: 0, share_count: 0, play_count: 0 },
    author: { nickname: state.profile.nickname, avatar_url: null, uid: state.profile.open_id }
  }
  state.videos.unshift(video)
  return video
}

function pageSlice(items, pageSize, token) {
  const start = Number(token) || 0
  const page = items.slice(start, start + pageSize)
  return { page, next: start + pageSize < items.length ? String(start + pageSize) : null }
}

async function handleComment(state, sub, scenario) {
  requireLogin(state)
  const videoId = flagValue('video-id')
  if (sub === 'list') {
    const list = state.comments[videoId] || []
    const size = Math.min(50, Number(flagValue('page-size')) || 20)
    const { page, next } = pageSlice(list, size, flagValue('page-token') || '0')
    const items = page.map(({ replies, ...rest }) => rest)
    return ok({ comments: items, page_token: next, has_more: next !== null })
  }
  if (sub === 'reply-list') {
    const commentId = flagValue('comment-id')
    const list = state.comments[videoId] || []
    const parent = list.find((item) => String(item.comment_id).replace('BIGINT:', '') === commentId)
    const replies = (parent && parent.replies) || []
    const size = Math.min(50, Number(flagValue('page-size')) || 20)
    const { page, next } = pageSlice(replies, size, flagValue('page-token') || '0')
    return ok({ comments: page, page_token: next, has_more: next !== null })
  }
  if (sub === 'reply' || sub === 'create') {
    const text = flagValue('text') || (dataValue() && dataValue().Text)
    if (!text) return fail('INVALID_ARGUMENT', '缺少回复正文')
    if (scenario === 'unknown') {
      appendReply(state, videoId, flagValue('comment-id'), dataValue(), text)
      saveState(state)
      emitRaw(
        rawStringify({
          ok: false,
          error: { code: 'WRITE_OUTCOME_UNKNOWN', message: '请求可能已发送，请对账确认', retryable: false },
          data: { log_id: 'fake_comment_unknown' },
          meta: { schema_version: '1' }
        })
      )
      process.exit(1)
    }
    if (scenario === 'timeout') {
      appendReply(state, videoId, flagValue('comment-id'), dataValue(), text)
      saveState(state)
      await sleep(Number(process.env.FAKE_TIMEOUT_MS) || 20000)
      return ok({ comment_id: null })
    }
    const reply = appendReply(state, videoId, flagValue('comment-id'), dataValue(), text)
    saveState(state)
    return ok({ comment_id: reply.comment_id, log_id: 'fake_comment' })
  }
  return fail('INVALID_ARGUMENT', `未知 comment 子命令：${sub}`)
}

function appendReply(state, videoId, commentId, data, text) {
  const list = state.comments[videoId] || (state.comments[videoId] = [])
  const targetId = (data && data.ReplyId) || commentId
  const parent = list.find((item) => String(item.comment_id).replace('BIGINT:', '') === String(targetId).replace('BIGINT:', ''))
  const reply = {
    comment_id: 'BIGINT:' + (7123456789012399000n + BigInt(Object.keys(state.comments).length + Date.now() % 1000)).toString(),
    text,
    create_time: now(),
    user: { nickname: state.profile.nickname, avatar_url: null, uid: state.profile.open_id },
    reply_comment_total: 0
  }
  if (parent) {
    parent.replies = parent.replies || []
    parent.replies.push(reply)
    parent.reply_comment_total = (parent.reply_comment_total || 0) + 1
  } else {
    list.push({ ...reply, replies: [] })
  }
  return reply
}

function searchItems(kind, keyword) {
  const base = [
    { title: `${keyword}｜从 0 开始的完整拆解`, digg: 12000, days: 1, type: 'video', duration: 45000 },
    { title: `${keyword}的三个常见误区`, digg: 8600, days: 3, type: 'video', duration: 62000 },
    { title: `用 ${keyword} 做一周内容，我学到了什么`, digg: 4300, days: 6, type: 'video', duration: 38000 },
    { title: `${keyword} 图文版清单`, digg: null, days: null, type: 'image_text', duration: null },
    { title: `关于 ${keyword} 的一场直播复盘`, digg: 2100, days: 2, type: 'live', duration: null }
  ]
  if (kind === 'video') return base.filter((item) => item.type === 'video')
  if (kind === 'image_text') return base.filter((item) => item.type === 'image_text')
  if (kind === 'users') {
    return [
      { title: '林间工作室', type: 'user', digg: null, days: null, duration: null },
      { title: '晚风的内容笔记', type: 'user', digg: null, days: null, duration: null },
      { title: '一期一会', type: 'user', digg: null, days: null, duration: null }
    ]
  }
  return base
}

function handleSearch(state, sub, scenario) {
  requireLogin(state)
  const kind = sub === 'image-text' ? 'image_text' : sub
  if (!['all', 'video', 'image_text', 'users'].includes(kind)) {
    return fail('INVALID_ARGUMENT', `未知 search 子命令：${sub}`)
  }
  const keyword = flagValue('keyword') || '短视频'
  const countValue = Math.min(20, Number(flagValue('count')) || 10)
  const searchId = flagValue('search-id') || `search_${Buffer.from(keyword).toString('hex').slice(0, 10)}`
  const cursor = Number(flagValue('cursor')) || 0
  const all = []
  for (let round = 0; round < 3; round += 1) {
    for (const item of searchItems(kind, keyword)) {
      all.push({ ...item, round, index: all.length })
    }
  }
  const page = all.slice(cursor, cursor + countValue)
  const hasMore = cursor + countValue < all.length
  const items = page.map((item, index) => {
    const itemId = String(7413000000000000000n + BigInt(cursor + index))
    return {
      type: item.type,
      item_id: 'BIGINT:' + itemId,
      title: item.title,
      author: {
        nickname: item.type === 'user' ? item.title : '林间工作室',
        avatar_url: null,
        uid: 'BIGINT:6987654321098765432'
      },
      cover_url: null,
      digg_count: item.digg,
      create_time: item.days === null ? null : dayAgo(item.days),
      duration: item.duration,
      live_info: item.type === 'live' ? { room_id: 'room_demo', title: item.title } : undefined
    }
  })
  state.searches[searchId] = { keyword, kind, cursor: cursor + countValue, created_at: now() }
  saveState(state)
  return ok({ search_id: searchId, item_list: items, cursor: String(cursor + countValue), has_more: hasMore })
}

function handleHistory(state, sub, scenario) {
  requireLogin(state)
  const countValue = Math.min(30, Number(flagValue('count')) || 20)
  if (sub === 'video') {
    const items = state.videos.slice(0, countValue).map((video, index) => ({
      aweme_id: video.aweme_id,
      desc: video.desc,
      create_time: Math.floor(dayAgo(index * 0.5 + 0.1)),
      cover_url: null,
      author: video.author
    }))
    return ok({ item_list: items, has_more: false, cursor: null })
  }
  if (sub === 'live') {
    const items = [
      { room_id: '7200000000000000001', title: '夜谈：内容创作的长期主义', author: { nickname: '南岸' }, create_time: dayAgo(1) },
      { room_id: '7200000000000000002', title: '一起剪一条片子', author: { nickname: '木木' }, create_time: dayAgo(4) }
    ]
    return ok({ item_list: items, cursor: null, has_more: false })
  }
  if (sub === 'comment') {
    const items = [
      { comment_id: 'BIGINT:7123456789012399001', text: '开头那句停顿很有力量', video_id: 'BIGINT:7412345678901234577', create_time: Math.floor(dayAgo(2)) },
      { comment_id: 'BIGINT:7123456789012399002', text: '背景音乐求链接', video_id: 'BIGINT:7412345678901234576', create_time: Math.floor(dayAgo(3)) }
    ]
    return ok({ item_list: items, has_more: false })
  }
  if (sub === 'search') {
    const items = ['短视频开头', '灯光布置', '选题库', '口播节奏'].map((word, index) => ({
      keyword: word,
      create_time: Math.floor(dayAgo(index + 1) / 1000)
    }))
    return ok({ item_list: items, cursor: null, has_more: false })
  }
  return fail('INVALID_ARGUMENT', `未知 history 子命令：${sub}`)
}

const SCENES = {
  comment: { biz_id: 'biz_comment', name: '评论' },
  format: { biz_id: 'biz_format', name: 'AI 聊天' },
  im_doppe_single_chat: { biz_id: 'biz_chat', name: '私聊' }
}

function handleAvatar(state, sub, scenario) {
  requireLogin(state)
  if (sub === 'biz') {
    const action = argv[2]
    const scene = flagValue('scene')
    const external = boolValue('is-douyin-cli-external-biz-id')
    if (action === 'list') {
      return ok({
        BizIdList: state.avatar.biz_ids,
        ExternalBizIdList: state.avatar.external_biz_ids
      })
    }
    if (action === 'activate') {
      if (!SCENES[scene]) return fail('INVALID_ARGUMENT', '不支持的场景')
      const list = external ? state.avatar.external_biz_ids : state.avatar.biz_ids
      if (!list.includes(SCENES[scene].biz_id)) list.push(SCENES[scene].biz_id)
      saveState(state)
      return ok({ changed: true })
    }
    if (action === 'close') {
      const list = state.avatar.external_biz_ids.includes(SCENES[scene].biz_id)
        ? state.avatar.external_biz_ids
        : state.avatar.biz_ids
      const index = list.indexOf(SCENES[scene].biz_id)
      if (index < 0) return ok({ changed: false })
      list.splice(index, 1)
      saveState(state)
      return ok({ changed: true })
    }
    if (action === 'runtime') {
      return ok({ changed: true, runtime: external ? 'external' : 'internal' })
    }
  }
  if (sub === 'profile') {
    const action = argv[2]
    if (action === 'get') {
      return ok({
        OnlineConfigKey: state.avatar.created ? 'cfg_demo' : '',
        OnlineProfile: state.avatar.profile || ''
      })
    }
    if (action === 'update') {
      state.avatar.profile = flagValue('profile') || ''
      saveState(state)
      return ok({ status: 'submitted', message: '人设已提交，审核结果以平台为准' })
    }
  }
  if (sub === 'create') {
    if (state.avatar.biz_ids.length > 0 || state.avatar.profile) {
      return ok({ status: 'exists', already_created: true })
    }
    if (!state.avatar.agreed && scenario !== 'agreement_required') {
      return fail('AGREEMENT_REQUIRED', '需要先阅读并同意 AI 分身服务协议', {
        data: { agreement_url: 'https://open.douyin.com/docs/avatar-agreement' }
      })
    }
    if (scenario === 'agreement_required' && !boolValue('agreed')) {
      return fail('AGREEMENT_REQUIRED', '需要先阅读并同意 AI 分身服务协议', {
        data: { agreement_url: 'https://open.douyin.com/docs/avatar-agreement' }
      })
    }
    state.avatar.created = true
    state.avatar.profile = flagValue('profile') || state.avatar.profile || '一个克制、诚实的创作者分身。'
    saveState(state)
    return ok({ status: 'created', bot_id: 'bot_demo_1' })
  }
  if (sub === 'agreement') {
    if (argv[2] === 'confirm' && hasFlag('agreed')) {
      state.avatar.agreed = true
      saveState(state)
      return ok({ confirmed: true })
    }
    return fail('INVALID_ARGUMENT', '必须显式确认协议')
  }
  if (sub === 'voice') {
    const action = argv[2]
    if (action === 'config') {
      return ok({ record_text: '请用自然的语气朗读：把日常拍成可以反复看的东西。', preview_text: '你好，欢迎来到林间工作室。' })
    }
    if (action === 'create') {
      const file = flagValue('audio-data')
      if (!file) return fail('INVALID_ARGUMENT', '缺少 --audio-data')
      count(state, 'avatar voice create')
      state.avatar.voice = {
        generate_status: 1,
        has_avatar_voice: false,
        resource_path: null,
        tos_object_key: 'voice/' + Date.now() + '.m4a'
      }
      saveState(state)
      return ok({ accepted: true, tos_object_key: state.avatar.voice.tos_object_key })
    }
    if (action === 'query') {
      if (state.avatar.voice.tos_object_key) {
        state.avatar.voice.generate_status = 2
        state.avatar.voice.has_avatar_voice = true
        state.avatar.voice.resource_path = state.avatar.voice.tos_object_key
        saveState(state)
      }
      return ok({
        generate_status: state.avatar.voice.generate_status,
        has_avatar_voice: state.avatar.voice.has_avatar_voice,
        resource_path: state.avatar.voice.resource_path,
        audio_url: 'https://example.invalid/voice-demo.m4a'
      })
    }
    if (action === 'preview') {
      return ok({ audio_url: 'https://example.invalid/voice-preview.m4a' })
    }
  }
  return fail('INVALID_ARGUMENT', `未知 avatar 子命令：${[sub, argv[2]].filter(Boolean).join(' ')}`)
}

function handleHighCode(state, sub, scenario) {
  requireLogin(state)
  if (sub === 'get') {
    return ok({
      TemplateCodeURL: 'https://example.invalid/template.zip',
      CodeArtifactURL: state.avatar.high_code.artifact_url,
      CodeArtifactSHA256: state.avatar.high_code.artifact_sha256,
      Version: state.avatar.high_code.version,
      ReleaseID: state.avatar.high_code.release_id
    })
  }
  if (sub === 'code') {
    const file = flagValue('file')
    if (!file || !fs.existsSync(file)) return fail('INVALID_ARGUMENT', '文件不存在')
    state.avatar.high_code.artifact_url = 'https://example.invalid/artifact-' + Date.now() + '.zip'
    state.avatar.high_code.artifact_sha256 = 'fake-sha-' + Date.now()
    saveState(state)
    return ok({
      CodeArtifactURL: state.avatar.high_code.artifact_url,
      CodeArtifactSHA256: state.avatar.high_code.artifact_sha256
    })
  }
  if (sub === 'publish') {
    const action = argv[2]
    if (action === 'start') {
      if (!flagValue('code-artifact-url')) return fail('INVALID_ARGUMENT', '缺少本次上传返回的 URL')
      state.avatar.high_code.version = 'v' + Date.now()
      state.avatar.high_code.release_id = 'rel_' + Date.now()
      state.avatar.high_code.status = 'DEPLOYING'
      state.avatar.high_code.polls = 0
      saveState(state)
      return ok({
        Version: state.avatar.high_code.version,
        ReleaseID: state.avatar.high_code.release_id,
        Status: 'DEPLOYING'
      })
    }
    if (action === 'status') {
      state.avatar.high_code.polls += 1
      if (state.avatar.high_code.polls >= 2) state.avatar.high_code.status = 'DEPLOYED'
      saveState(state)
      return ok({
        Version: state.avatar.high_code.version,
        ReleaseID: state.avatar.high_code.release_id,
        Publish: {
          Status: state.avatar.high_code.status,
          Message: state.avatar.high_code.status === 'FAILED' ? '构建失败' : ''
        }
      })
    }
  }
  return fail('INVALID_ARGUMENT', `未知 high-code-avatar 子命令：${[sub, argv[2]].filter(Boolean).join(' ')}`)
}

function handleSelf(state, sub) {
  if (sub === 'update') {
    if (hasFlag('check')) {
      return ok({ current_version: '1.0.1', latest_version: '1.0.1', update_available: false })
    }
    return ok({ current_version: '1.0.1', updated: false })
  }
  return fail('INVALID_ARGUMENT', `未知 self 子命令：${sub}`)
}

main().catch((error) => {
  fail('API_ERROR', error instanceof Error ? error.message : String(error))
})
