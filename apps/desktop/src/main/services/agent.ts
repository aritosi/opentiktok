import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { shell } from 'electron'

import { buildHighCodeGet } from '../../shared/commands'
import { AppError } from '../../shared/errors'
import type { HighCodeState, ZipInspection } from '../../shared/types'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import type { AppPaths } from '../paths'
import { isInside, workspaceAgentDir } from '../paths'
import type { AuthService } from './auth'
import { mapHighCode } from './avatar'
import { inspectZip } from '../media/zip'

const ALLOWED_HOSTS = [
  'douyinpic.com',
  'douyin.com',
  'byteimg.com',
  'bytecdn.cn',
  'volccdn.com',
  'volces.com'
]

export class AgentService {
  constructor(
    private readonly deps: {
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      paths: AppPaths
      workspaceId: () => string
    }
  ) {}

  async info(): Promise<HighCodeState> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const run = await this.deps.gateway.run(buildHighCodeGet(), {
      bin: this.deps.cli.bin(),
      accountId: account.id,
      authDir: account.authDir
    })
    return mapHighCode(run.envelope.data)
  }

  async downloadTemplate(): Promise<{ path: string; directory: string }> {
    const info = await this.info()
    if (!info.templateUrl) throw new AppError('PRECONDITION_FAILED', '当前账号没有可下载的模板链接')
    let url: URL
    try {
      url = new URL(info.templateUrl)
    } catch {
      throw new AppError('PRECONDITION_FAILED', '模板链接无效')
    }
    if (url.protocol !== 'https:' || !ALLOWED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
      throw new AppError('PRECONDITION_FAILED', '模板链接不在官方 CDN 白名单内')
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new AppError('API_ERROR', `下载模板失败：HTTP ${response.status}`)
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > 20 * 1024 * 1024) throw new AppError('ZIP_INVALID', '模板超过 20 MiB 上限')
    const directory = join(workspaceAgentDir(this.deps.paths, this.deps.workspaceId()), String(Date.now()))
    mkdirSync(directory, { recursive: true })
    const path = join(directory, 'template.zip')
    writeFileSync(path, buffer)
    const inspection = inspectZip(path)
    if (!inspection.ok) throw new AppError('ZIP_INVALID', inspection.problems.join('；'))
    return { path, directory }
  }

  inspect(zipPath: string): ZipInspection {
    return inspectZip(zipPath)
  }

  openFolder(path: string): { opened: boolean } {
    if (!isInside(this.deps.paths.workspaces, path)) {
      throw new AppError('FILE_INVALID', '只能打开工作区内的目录')
    }
    void shell.openPath(path)
    return { opened: true }
  }
}
