import { createServer, type Server } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

import type { AgentThreadDetail } from '../../src/shared/types'

interface Running {
  app: ElectronApplication
  page: Page
  userData: string
  fakeState: string
  errors: string[]
}

async function launch(
  extraEnv: Record<string, string> = {},
  existing?: { userData: string; fakeState: string }
): Promise<Running> {
  const userData = existing?.userData ?? mkdtempSync(join(tmpdir(), 'wb-e2e-user-'))
  const fakeState = existing?.fakeState ?? mkdtempSync(join(tmpdir(), 'wb-e2e-fake-'))
  const env: Record<string, string | undefined> = { ...process.env }
  delete env.DOUYIN_OPEN_CLI_AUTH_DIR
  delete env.DOUYIN_OPEN_CLI_CONFIG_DIR
  const app = await electron.launch({
    args: ['.'],
    cwd: resolve('.'),
    env: {
      ...env,
      WB_USER_DATA: userData,
      FAKE_STATE_DIR: fakeState,
      DOUYIN_OPEN_CLI_BIN: resolve('scripts/fake-cli/douyin-open-cli'),
      ...extraEnv
    }
  })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.waitForLoadState('domcontentloaded')
  return { app, page, userData, fakeState, errors }
}

async function login(page: Page): Promise<void> {
  const connect = page.getByRole('button', { name: /扫码连接抖音|进入演示账号|^连接$/ })
  await expect(connect.first()).toBeVisible({ timeout: 25_000 })
  await connect.first().click()
  await page.getByRole('button', { name: '我已扫码' }).click()
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const result = await window.wb.app.bootstrap()
          return result.ok ? result.data.accounts.length : 0
        }),
      { timeout: 25_000 }
    )
    .toBeGreaterThan(0)
  const enter = page.getByRole('button', { name: '进入工作台' })
  await expect(enter).toBeVisible({ timeout: 25_000 })
  await enter.click()
  await expect(page.getByRole('link', { name: '首页' })).toBeVisible({ timeout: 25_000 })
}

async function waitForJob(page: Page, jobId: string, expected: string, timeoutMs = 20_000): Promise<void> {
  const started = Date.now()
  for (;;) {
    const detail = await page.evaluate(async (id) => {
      const result = await window.wb.jobs.detail({ jobId: id })
      return result.ok ? result.data : null
    }, jobId)
    if (detail?.status === expected) return
    if (Date.now() - started > timeoutMs) {
      throw new Error(`任务未在超时内到达 ${expected}，当前 ${detail?.status}`)
    }
    await page.waitForTimeout(300)
  }
}

function makeZip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    locals.push(local, entry.data)
    centrals.push(central)
    offset += local.length + entry.data.length
  }
  const centralDir = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralDir, eocd])
}

test.describe.configure({ mode: 'serial' })

test('首次启动、登录、只读页面与投稿/评论确认链路', async () => {
  const running = await launch({ FAKE_LOGIN_STATUS: 'success', FAKE_WRAP: '1' })
  const { app, page, userData, fakeState, errors } = running
  try {
    await expect(page.getByText('抖音工作台').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('heading', { name: '连接抖音' })).toBeVisible({ timeout: 20_000 })
    expect(await page.evaluate(() => typeof (globalThis as unknown as { process?: unknown }).process)).toBe('undefined')

    await login(page)
    await page.goto(`${page.url().split('#')[0]}#/contents`)
    await expect(page.getByText('三分钟讲清楚：短视频开头怎么写')).toBeVisible()

    const firstId = await page.evaluate(async () => {
      const result = await window.wb.contents.list({ count: 1 })
      return result.ok ? result.data.items[0]?.videoId ?? null : null
    })
    expect(firstId).toMatch(/^\d{19}$/)

    const workspace = await page.evaluate(async () => {
      const result = await window.wb.app.bootstrap()
      return result.ok ? result.data.workspace.id : ''
    })
    expect(workspace).toBeTruthy()
    const mediaDir = join(userData, 'workspaces', workspace, 'media')
    mkdirSync(mediaDir, { recursive: true })
    const videoPath = join(mediaDir, `e2e-${Date.now()}.mp4`)
    writeFileSync(videoPath, Buffer.from('smoke test video bytes'))

    const prepared = await page.evaluate(async (path) => {
      const inspect = await window.wb.media.inspect({ path, kind: 'video' })
      if (!inspect.ok) return { error: inspect.error }
      const prep = await window.wb.publish.prepare({
        videoPath: inspect.data.path,
        text: '端到端冒烟投稿',
        privateStatus: 1,
        downloadType: 0
      })
      return prep.ok ? { media: inspect.data, jobId: prep.data.jobId, approvalId: prep.data.approval.id } : { error: prep.error }
    }, videoPath)
    expect('error' in prepared ? prepared.error : null).toBeNull()
    if ('error' in prepared) return

    const mismatch = await page.evaluate(
      async ({ jobId, approvalId, path }) => {
        const result = await window.wb.publish.approve({
          jobId,
          approvalId,
          echo: {
            videoPath: path,
            coverPath: null,
            coverTsp: null,
            text: '被篡改的文案',
            privateStatus: 1,
            downloadType: 0,
            poiId: null
          }
        })
        return result.ok ? null : result.error.code
      },
      { jobId: prepared.jobId, approvalId: prepared.approvalId, path: prepared.media.path }
    )
    expect(mismatch).toBe('APPROVAL_MISMATCH')

    const approved = await page.evaluate(
      async ({ jobId, approvalId, path }) => {
        const result = await window.wb.publish.approve({
          jobId,
          approvalId,
          echo: {
            videoPath: path,
            coverPath: null,
            coverTsp: null,
            text: '端到端冒烟投稿',
            privateStatus: 1,
            downloadType: 0,
            poiId: null
          }
        })
        return result.ok
      },
      { jobId: prepared.jobId, approvalId: prepared.approvalId, path: prepared.media.path }
    )
    expect(approved).toBe(true)
    await waitForJob(page, prepared.jobId, 'succeeded')
    const steps = await page.evaluate(async (jobId) => {
      const result = await window.wb.jobs.detail({ jobId })
      return result.ok ? result.data.steps.map((step) => `${step.name}:${step.status}`) : []
    }, prepared.jobId)
    expect(steps).toEqual([
      'validate:succeeded',
      'upload:succeeded',
      'cover:skipped',
      'submit:succeeded',
      'verify:succeeded'
    ])

    const coverPath = join(mediaDir, `cover-${Date.now()}.png`)
    writeFileSync(coverPath, Buffer.from('fake png bytes'))
    const coverJob = await page.evaluate(async ({ videoPath, coverPath }) => {
      const video = await window.wb.media.inspect({ path: videoPath, kind: 'video' })
      const cover = await window.wb.media.inspect({ path: coverPath, kind: 'image' })
      if (!video.ok || !cover.ok) return null
      const prep = await window.wb.publish.prepare({
        videoPath: video.data.path,
        coverPath: cover.data.path,
        text: '封面冒烟投稿',
        privateStatus: 0,
        downloadType: 0
      })
      if (!prep.ok) return null
      const approved = await window.wb.publish.approve({
        jobId: prep.data.jobId,
        approvalId: prep.data.approval.id,
        echo: {
          videoPath: video.data.path,
          coverPath: cover.data.path,
          coverTsp: null,
          text: '封面冒烟投稿',
          privateStatus: 0,
          downloadType: 0,
          poiId: null
        }
      })
      return approved.ok ? prep.data.jobId : null
    }, { videoPath, coverPath })
    expect(coverJob).toBeTruthy()
    if (coverJob) {
      await waitForJob(page, coverJob, 'succeeded')
      const coverSteps = await page.evaluate(async (jobId) => {
        const result = await window.wb.jobs.detail({ jobId })
        return result.ok ? result.data.steps.map((step) => `${step.name}:${step.status}`) : []
      }, coverJob)
      expect(coverSteps[2]).toBe('cover:succeeded')
    }

    const comment = await page.evaluate(async () => {
      const pageData = await window.wb.contents.list({ count: 10 })
      if (!pageData.ok) return null
      let videoId: string | null = null
      let target: { commentId: string; text: string; user: { nickname: string | null } } | null = null
      for (const video of pageData.data.items) {
        const list = await window.wb.comments.list({ videoId: video.videoId })
        if (!list.ok) continue
        if (list.data.items[0]) {
          videoId = video.videoId
          target = list.data.items[0]
          break
        }
      }
      if (!videoId || !target) return null
      const prep = await window.wb.comments.prepareReply({
        videoId,
        commentId: target.commentId,
        text: '感谢分享，这条我先记下来。',
        targetText: target.text,
        targetAuthor: target.user.nickname ?? '',
        videoTitle: '冒烟作品'
      })
      if (!prep.ok) return null
      const approved = await window.wb.comments.approveReply({
        jobId: prep.data.jobId,
        approvalId: prep.data.approval.id,
        echo: {
          videoId,
          commentId: target.commentId,
          rootCommentId: null,
          replyToReplyId: null,
          text: '感谢分享，这条我先记下来。'
        }
      })
      return approved.ok ? prep.data.jobId : null
    })
    expect(comment).toBeTruthy()
    if (comment) {
      await waitForJob(page, comment, 'succeeded')
    }

    await page.goto(`${page.url().split('#')[0]}#/jobs`)
    await expect(page.getByText('端到端冒烟投稿')).toBeVisible()
    await page.screenshot({ path: 'test-results/jobs.png' })
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
    rmSync(fakeState, { recursive: true, force: true })
  }
})

test('投稿超时进入待确认，只读对账后确认成功且不重复上传', async () => {
  const running = await launch({
    FAKE_COMMAND_SCENARIOS: JSON.stringify({ 'video publish': 'timeout' }),
    FAKE_TIMEOUT_MS: '5000',
    WB_PUBLISH_TIMEOUT_MS: '800'
  })
  const { app, page, userData, fakeState, errors } = running
  try {
    await expect(page.getByText('抖音工作台').first()).toBeVisible({ timeout: 20_000 })
    await login(page)
    const workspace = await page.evaluate(async () => {
      const result = await window.wb.app.bootstrap()
      return result.ok ? result.data.workspace.id : ''
    })
    const mediaDir = join(userData, 'workspaces', workspace, 'media')
    mkdirSync(mediaDir, { recursive: true })
    const videoPath = join(mediaDir, `timeout-${Date.now()}.mp4`)
    writeFileSync(videoPath, Buffer.from('timeout video bytes'))

    const result = await page.evaluate(async (path) => {
      const inspect = await window.wb.media.inspect({ path, kind: 'video' })
      if (!inspect.ok) return { error: inspect.error }
      const prep = await window.wb.publish.prepare({
        videoPath: inspect.data.path,
        text: '超时对账投稿',
        privateStatus: 1
      })
      if (!prep.ok) return { error: prep.error }
      const approved = await window.wb.publish.approve({
        jobId: prep.data.jobId,
        approvalId: prep.data.approval.id,
        echo: {
          videoPath: inspect.data.path,
          coverPath: null,
          coverTsp: null,
          text: '超时对账投稿',
          privateStatus: 1,
          downloadType: null,
          poiId: null
        }
      })
      return approved.ok ? { jobId: prep.data.jobId } : { error: approved.error }
    }, videoPath)
    const jobId = 'jobId' in result && typeof result.jobId === 'string' ? result.jobId : null
    expect(jobId).toBeTruthy()
    if (!jobId) return

    await waitForJob(page, jobId, 'unknown', 20_000)
    const uploadsBefore = await page.evaluate(async (jobId) => {
      const raw = await window.wb.jobs.raw({ jobId })
      return raw.ok ? raw.data.steps.filter((step) => step.name === 'upload').length : -1
    }, jobId)
    expect(uploadsBefore).toBe(1)

    const reconciled = await page.evaluate(async (jobId) => {
      const result = await window.wb.jobs.reconcile({ jobId })
      return result.ok ? result.data.status : null
    }, jobId)
    expect(reconciled).toBe('succeeded')

    const uploadsAfter = await page.evaluate(async (jobId) => {
      const raw = await window.wb.jobs.raw({ jobId })
      return raw.ok ? raw.data.steps.filter((step) => step.name === 'upload').length : -1
    }, jobId)
    expect(uploadsAfter).toBe(1)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
    rmSync(fakeState, { recursive: true, force: true })
  }
})

test('创建分身必须通过协议门槛，再确认成功', async () => {
  const running = await launch()
  const { app, page, userData, fakeState, errors } = running
  try {
    await expect(page.getByText('抖音工作台').first()).toBeVisible({ timeout: 20_000 })
    await login(page)
    await page.goto(`${page.url().split('#')[0]}#/avatar`)
    await expect(page.getByText('还没有分身')).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: '创建分身' }).first().click()
    await page.getByRole('button', { name: '生成确认并创建' }).click()
    await expect(page.getByText('需要阅读并同意服务协议', { exact: true })).toBeVisible({ timeout: 20_000 })
    await page.getByText('我已阅读并同意 AI 分身服务协议').click()
    const continueButton = page.getByRole('button', { name: '同意并继续创建' })
    await expect(continueButton).toBeEnabled({ timeout: 10_000 })
    await continueButton.click()
    await expect
      .poll(
        async () =>
          page.evaluate(async () => {
            const result = await window.wb.jobs.list({ type: 'avatar_create', limit: 5 })
            return result.ok ? result.data[0]?.status ?? null : null
          }),
        { timeout: 30_000 }
      )
      .toBe('succeeded')
    await expect(page.getByText('已存在').first()).toBeVisible({ timeout: 20_000 })
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
    rmSync(fakeState, { recursive: true, force: true })
  }
})

test('自建 Agent：ZIP 校验、上传、发布与部署状态匹配', async () => {
  const running = await launch()
  const { app, page, userData, fakeState, errors } = running
  try {
    await expect(page.getByText('抖音工作台').first()).toBeVisible({ timeout: 20_000 })
    await login(page)
    const workspace = await page.evaluate(async () => {
      const result = await window.wb.app.bootstrap()
      return result.ok ? result.data.workspace.id : ''
    })
    const mediaDir = join(userData, 'workspaces', workspace, 'media')
    mkdirSync(mediaDir, { recursive: true })
    const zipPath = join(mediaDir, `agent-${Date.now()}.zip`)
    writeFileSync(zipPath, makeZip([
      { name: 'main.js', data: Buffer.from('console.log("agent")') },
      { name: 'README.md', data: Buffer.from('# agent') }
    ]))

    const uploaded = await page.evaluate(async (path) => {
      const inspect = await window.wb.agent.inspect({ zipPath: path })
      if (!inspect.ok) return { error: inspect.error }
      if (!inspect.data.ok) return { error: inspect.data.problems.join('；') }
      const upload = await window.wb.agent.upload({ zipPath: path })
      return upload.ok ? { jobId: upload.data.jobId } : { error: upload.error }
    }, zipPath)
    const uploadJob = 'jobId' in uploaded ? uploaded.jobId : null
    expect(uploadJob).toBeTruthy()
    if (!uploadJob) return
    await waitForJob(page, uploadJob, 'succeeded')

    const artifact = await page.evaluate(async () => {
      const info = await window.wb.agent.info()
      return info.ok ? info.data.artifactUrl : null
    })
    expect(artifact).toContain('artifact-')

    const publishJob = await page.evaluate(async (artifactId) => {
      const result = await window.wb.agent.publish({ artifactId })
      return result.ok ? result.data.jobId : null
    }, artifact!)
    expect(publishJob).toBeTruthy()
    if (!publishJob) return
    await waitForJob(page, publishJob, 'running')

    const observed: string[] = []
    let final: Awaited<ReturnType<typeof page.evaluate>> = null
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const status = await page.evaluate(async (jobId) => {
        const result = await window.wb.agent.status({ jobId })
        return result.ok ? result.data : null
      }, publishJob)
      if (status?.deployStatus) observed.push(status.deployStatus)
      final = status
      if (status?.status === 'succeeded') break
      await page.waitForTimeout(300)
    }
    expect(observed.length).toBeGreaterThan(0)
    expect(observed.every((value) => value === 'DEPLOYING' || value === 'DEPLOYED')).toBe(true)
    expect(observed).toContain('DEPLOYED')
    const finalStatus = final as { status?: string; canSwitch?: boolean } | null
    expect(finalStatus?.status).toBe('succeeded')
    expect(finalStatus?.canSwitch).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
    rmSync(fakeState, { recursive: true, force: true })
  }
})


function startMockModel(): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk
      })
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}') as { messages?: { role: string }[] }
        const tools = (parsed.messages ?? []).filter((message) => message.role === 'tool').length
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        const send = (payload: unknown): void => {
          res.write(`data: ${JSON.stringify(payload)}\n\n`)
        }
        if (tools === 0) {
          send({ choices: [{ delta: { content: '先读取真实作品数据。' } }] })
          send({
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: 'call-analyze', type: 'function', function: { name: 'analyze_performance', arguments: '{"limit":5}' } }
                  ]
                }
              }
            ]
          })
        } else if (tools === 1) {
          send({ choices: [{ delta: { content: '保存一条选题。' } }] })
          send({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call-save',
                      type: 'function',
                      function: {
                        name: 'save_content_item',
                        arguments: JSON.stringify({ kind: 'topic', title: 'E2E Agent 选题', body: '来自真实作品数据的选题。', status: 'draft' })
                      }
                    }
                  ]
                }
              }
            ]
          })
        } else {
          send({
            choices: [{ delta: { content: '分析完成，选题已保存到创作中心。' } }],
            usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 }
          })
        }
        res.write('data: [DONE]\n\n')
        res.end()
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0 })
    })
  })
}

test('Agent 多步骤工具调用并把结果保存到创作中心', async () => {
  const model = await startMockModel()
  const running = await launch({ FAKE_LOGIN_STATUS: 'success', FAKE_WRAP: '1' })
  const { app, page, errors, userData } = running
  try {
    await login(page)
    const workspace = await page.evaluate(async () => {
      const result = await window.wb.app.bootstrap()
      return result.ok ? result.data.workspace.id : ''
    })
    const imageDir = join(userData, 'workspaces', workspace, 'media')
    mkdirSync(imageDir, { recursive: true })
    const imagePath = join(imageDir, `agent-${Date.now()}.png`)
    writeFileSync(
      imagePath,
      Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000002000154a24f6c0000000049454e44ae426082', 'hex')
    )
    const attachment = await page.evaluate(async (path) => {
      const result = await window.wb.media.inspect({ path, kind: 'image' })
      return result.ok ? { path: result.data.path, name: result.data.name, kind: 'image' as const } : null
    }, imagePath)
    expect(attachment).not.toBeNull()
    const saved = await page.evaluate(
      async (port) =>
        window.wb.chat.saveModel({
          provider: 'custom',
          label: 'E2E Mock',
          baseUrl: `http://127.0.0.1:${port}/v1`,
          model: 'mock-1',
          apiKey: 'sk-e2e',
          isDefault: true,
          tools: true
        }),
      model.port
    )
    expect(saved.ok).toBe(true)

    const sent = await page.evaluate(
      async (attachmentInput) =>
        window.wb.chat.send({
          text: '分析最近作品并保存一个选题',
          ...(attachmentInput ? { attachments: [attachmentInput] } : {})
        }),
      attachment
    )
    expect(sent.ok).toBe(true)
    if (!sent.ok) return

    let detail: AgentThreadDetail | null = null
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const result = await page.evaluate(async (threadId) => {
        const data = await window.wb.chat.thread({ threadId })
        return data.ok ? data.data : null
      }, sent.data.threadId)
      detail = result as AgentThreadDetail | null
      const last = detail?.messages.at(-1)
      if (last?.role === 'assistant' && last.content.includes('选题已保存')) break
      await page.waitForTimeout(300)
    }
    const userMessage = detail?.messages.find((message) => message.role === 'user')
    expect(userMessage?.attachments?.[0]?.name).toBe(attachment?.name)
    const toolNames = detail?.messages.flatMap((message) => message.toolCalls ?? []).map((call) => `${call.name}:${call.status}`) ?? []
    expect(toolNames).toEqual(['analyze_performance:succeeded', 'save_content_item:succeeded'])
    expect(detail?.runs[0]?.totalTokens ?? 0).toBeGreaterThan(0)
    const content = await page.evaluate(async () => {
      const result = await window.wb.content.list({ kind: 'topic' })
      return result.ok ? result.data : []
    })
    expect(content.some((item) => item.title === 'E2E Agent 选题' && item.source === 'agent')).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await new Promise<void>((resolve) => model.server.close(() => resolve()))
  }
})


test('重启后恢复账号、模型、草稿与会话', async () => {
  const first = await launch({ FAKE_LOGIN_STATUS: 'success', FAKE_WRAP: '1' })
  let savedThread = ''
  try {
    await login(first.page)
    const model = await first.page.evaluate(async () =>
      window.wb.chat.saveModel({
        provider: 'custom',
        label: 'Persist Mock',
        baseUrl: 'http://127.0.0.1:9/v1',
        model: 'mock',
        apiKey: 'sk-persist',
        isDefault: true,
        tools: true
      })
    )
    expect(model.ok).toBe(true)
    const draft = await first.page.evaluate(async () =>
      window.wb.content.save({ kind: 'draft', title: '重启保留草稿', body: '正文' })
    )
    expect(draft.ok).toBe(true)
    const thread = await first.page.evaluate(async () => {
      const result = await window.wb.chat.threads()
      return result.ok ? result.data.threads[0]?.id ?? '' : ''
    })
    savedThread = thread
  } finally {
    await first.app.close()
  }

  const second = await launch({ FAKE_LOGIN_STATUS: 'success', FAKE_WRAP: '1' }, {
    userData: first.userData,
    fakeState: first.fakeState
  })
  try {
    await second.page.waitForTimeout(2500)
    const state = await second.page.evaluate(async () => {
      const bootstrap = await window.wb.app.bootstrap()
      const contents = await window.wb.content.list({ kind: 'draft' })
      const models = await window.wb.chat.models()
      return {
        accounts: bootstrap.ok ? bootstrap.data.accounts.length : 0,
        loggedIn: bootstrap.ok ? Boolean(bootstrap.data.accounts[0]?.loggedIn) : false,
        draft: contents.ok ? contents.data.some((item) => item.title === '重启保留草稿') : false,
        model: models.ok ? models.data.models.some((item) => item.label === 'Persist Mock') : false,
        dbVersion: bootstrap.ok ? bootstrap.data.dbVersion : 0
      }
    })
    expect(state.loggedIn).toBe(true)
    expect(state.draft).toBe(true)
    expect(state.model).toBe(true)
    expect(state.dbVersion).toBeGreaterThanOrEqual(3)
    if (savedThread) {
      const detail = await second.page.evaluate(async (threadId) => {
        const result = await window.wb.chat.thread({ threadId })
        return result.ok
      }, savedThread)
      expect(detail).toBe(true)
    }
  } finally {
    await second.app.close()
  }
})
