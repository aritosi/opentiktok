import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { buildAuthStatus, buildVideoList } from '../../src/shared/commands'
import { probeCli } from '../../src/main/cli/probe'
import { AppError } from '../../src/shared/errors'
import { CliGateway } from '../../src/main/cli/gateway'
import { Logger } from '../../src/main/logging/logger'

const BIN = resolve('scripts/fake-cli/douyin-open-cli')
const root = mkdtempSync(join(tmpdir(), 'wb-test-'))
const logger = new Logger(join(root, 'logs'))

const gateway = new CliGateway({ logger, getRate: () => 5 })

function stateDir(name: string): string {
  const dir = join(root, name)
  process.env.FAKE_STATE_DIR = dir
  return dir
}

function clearScenarios(): void {
  delete process.env.FAKE_SCENARIO
  delete process.env.FAKE_COMMAND_SCENARIOS
}

beforeEach(() => {
  clearScenarios()
})

afterAll(() => {
  logger.close()
  rmSync(root, { recursive: true, force: true })
})

describe('CliGateway 真实子进程', () => {
  it('登录后读取作品，大整数 ID 保持字符串', async () => {
    stateDir('ok')
    const login = await gateway.run(
      { args: ['auth', 'login', '--begin'], redactedArgs: ['auth', 'login', '--begin'], category: 'write', label: 'login' },
      { bin: BIN, timeoutMs: 5000 }
    )
    expect(login.envelope.ok).toBe(true)
    const complete = await gateway.run(
      { args: ['auth', 'login', '--complete'], redactedArgs: ['auth', 'login', '--complete'], category: 'write', label: 'complete' },
      { bin: BIN, timeoutMs: 5000 }
    )
    expect(complete.envelope.ok).toBe(true)
    const run = await gateway.run(buildVideoList({ count: 2 }), { bin: BIN, timeoutMs: 5000 })
    const data = run.envelope.data as { video_list: { aweme_id: string }[] }
    expect(data.video_list[0]?.aweme_id).toBe('7412345678901234577')
  })

  it('stdout 不是 JSON 时报 CLI_PROTOCOL_ERROR，不返回业务成功', async () => {
    stateDir('non-json')
    process.env.FAKE_SCENARIO = 'non_json'
    await expect(gateway.run(buildAuthStatus(), { bin: BIN, timeoutMs: 5000 })).rejects.toMatchObject({
      code: 'CLI_PROTOCOL_ERROR'
    })
  })

  it('schema v2 被拒绝', async () => {
    stateDir('schema')
    process.env.FAKE_SCENARIO = 'schema2'
    await expect(gateway.run(buildAuthStatus(), { bin: BIN, timeoutMs: 5000 })).rejects.toMatchObject({
      code: 'CLI_SCHEMA_UNSUPPORTED'
    })
  })

  it('超时会终止子进程并返回 CLI_TIMEOUT', async () => {
    stateDir('timeout')
    process.env.FAKE_SCENARIO = 'timeout'
    const started = Date.now()
    await expect(
      gateway.run(buildAuthStatus(), { bin: BIN, timeoutMs: 400 })
    ).rejects.toMatchObject({ code: 'CLI_TIMEOUT' })
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('写操作 unknown 保留错误码，由领域层转待确认', async () => {
    stateDir('unknown')
    await gateway.run(
      { args: ['auth', 'login', '--begin'], redactedArgs: ['auth', 'login', '--begin'], category: 'write', label: 'login' },
      { bin: BIN, timeoutMs: 5000 }
    )
    await gateway.run(
      { args: ['auth', 'login', '--complete'], redactedArgs: ['auth', 'login', '--complete'], category: 'write', label: 'complete' },
      { bin: BIN, timeoutMs: 5000 }
    )
    process.env.FAKE_COMMAND_SCENARIOS = JSON.stringify({ 'video publish': 'unknown' })
    await expect(
      gateway.run(
        {
          args: ['video', 'publish', '--video-id', 'media_x', '--title', '测试', '--yes'],
          redactedArgs: ['video', 'publish'],
          category: 'publish',
          label: 'video publish'
        },
        { bin: BIN, timeoutMs: 5000 }
      )
    ).rejects.toMatchObject({ code: 'WRITE_OUTCOME_UNKNOWN' })
  })

  it('升级提示写 stderr，不污染 stdout JSON', async () => {
    stateDir('upgrade')
    process.env.FAKE_SCENARIO = 'upgrade_notice'
    const run = await gateway.run(buildAuthStatus(), { bin: BIN, timeoutMs: 5000 })
    expect(run.envelope.ok).toBe(true)
    expect(run.stderr).toContain('新版本')
  })

  it('0.9.x 只读降级，且缺少新命令不阻塞探测', async () => {
    stateDir('legacy')
    process.env.FAKE_SCENARIO = 'legacy'
    const probe = await probeCli(gateway, BIN, {})
    expect(probe.version).toBe('0.9.5')
    expect(probe.writesEnabled).toBe(false)
    expect(probe.writeDisabledReason).toBe('outdated')
    expect(probe.missingGroups).toContain('high-code-avatar')
  })

  it('探测命令的纯文本输出不被当作 JSON 契约', async () => {
    stateDir('probe')
    const probe = await probeCli(gateway, BIN, {})
    expect(probe.version).toBe('1.0.1')
    expect(probe.schemaVersion).toBe('1')
    expect(probe.writesEnabled).toBe(true)
  })

  it('不存在的二进制映射为 CLI_NOT_FOUND', async () => {
    await expect(
      gateway.run(buildAuthStatus(), { bin: join(root, 'missing-cli'), timeoutMs: 2000 })
    ).rejects.toBeInstanceOf(AppError)
  })
})
