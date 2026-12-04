import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'

import { AppError } from '../../shared/errors'
import type { CliInstallProgress } from '../../shared/types'
import type { AppPaths } from '../paths'
import { isInside } from '../paths'
import type { Logger } from '../logging/logger'

const VERSION_URL = 'https://open.douyin.com/api/douyin/v1/cli/version/'
const RELEASE_BASE = 'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli'
const MAX_ARCHIVE = 128 * 1024 * 1024
const execFileAsync = promisify(execFile)

interface ManagedState {
  version: string
  path: string
  installedAt: number
}

export interface InstallerDeps {
  paths: AppPaths
  logger: Logger
  platform: NodeJS.Platform
  arch: string
  onProgress?: (progress: CliInstallProgress) => void
}

export class CliInstaller {
  private readonly deps: InstallerDeps
  private cachedLatest: { version: string; at: number } | null = null
  private installing = false

  constructor(deps: InstallerDeps) {
    this.deps = deps
  }

  managedState(): ManagedState | null {
    const pointer = join(this.deps.paths.cli, 'current.json')
    try {
      if (!existsSync(pointer)) return null
      const parsed = JSON.parse(readFileSync(pointer, 'utf8')) as ManagedState
      if (!parsed || typeof parsed.path !== 'string' || typeof parsed.version !== 'string') return null
      if (!isInside(this.deps.paths.cliVersions, parsed.path)) return null
      if (!existsSync(parsed.path) || !statSync(parsed.path).isFile()) return null
      return parsed
    } catch {
      return null
    }
  }

  managedPath(): string | null {
    return this.managedState()?.path ?? null
  }

  async latestVersion(): Promise<string> {
    if (this.cachedLatest && Date.now() - this.cachedLatest.at < 5 * 60 * 1000) {
      return this.cachedLatest.version
    }
    const response = await fetch(VERSION_URL, {
      signal: AbortSignal.timeout(15_000),
      redirect: 'follow',
      headers: { accept: 'application/json' }
    })
    if (!response.ok) throw new AppError('CLI_INSTALL_FAILED', `无法获取最新版本（HTTP ${response.status}）`)
    const text = await response.text()
    if (Buffer.byteLength(text) > 4096) throw new AppError('CLI_INSTALL_FAILED', '版本响应异常')
    let version: string | null = null
    try {
      const parsed = JSON.parse(text) as { data?: { latest_version?: string } }
      version = parsed.data?.latest_version ?? null
    } catch {
      const match = /"latest_version"\s*:\s*"([^"]+)"/.exec(text)
      version = match?.[1] ?? null
    }
    if (!version || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new AppError('CLI_INSTALL_FAILED', '最新版本号无效')
    }
    this.cachedLatest = { version, at: Date.now() }
    return version
  }

  async install(): Promise<ManagedState> {
    if (this.installing) throw new AppError('PRECONDITION_FAILED', '正在准备连接组件，请稍候')
    this.installing = true
    const tempRoot = join(this.deps.paths.cli, 'tmp')
    const work = join(tempRoot, randomUUID())
    try {
      mkdirSync(work, { recursive: true })
      this.progress('resolve', '正在获取最新版本…', null, null)
      const version = await this.latestVersion()
      const archiveName = this.archiveName(version)
      const archivePath = join(work, archiveName)

      this.progress('download', '正在下载官方连接组件…', 0, version)
      const archive = await this.download(`${RELEASE_BASE}/${archiveName}`, (received, total) => {
        const percent = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : null
        this.progress('download', '正在下载官方连接组件…', percent, version)
      })

      this.progress('verify', '正在校验完整性…', null, version)
      const manifest = await this.fetchText(`${RELEASE_BASE}/SHA256SUMS-${version}`, 64 * 1024)
      const expected = manifest
        .split('\n')
        .map((line) => line.trim().split(/\s+/))
        .filter((parts) => parts.length >= 2 && parts[1] === archiveName)
        .map((parts) => parts[0]?.toLowerCase())
      const expectedHash = expected[0]
      if (expected.length !== 1 || !expectedHash || !/^[0-9a-f]{64}$/.test(expectedHash)) {
        throw new AppError('CLI_CHECKSUM_MISMATCH', '官方校验清单中缺少唯一记录')
      }
      const actual = createHash('sha256').update(archive).digest('hex')
      if (actual !== expectedHash) {
        throw new AppError('CLI_CHECKSUM_MISMATCH', '下载文件与官方 SHA-256 不一致，已停止安装')
      }
      writeFileSync(archivePath, archive, { mode: 0o600 })

      this.progress('extract', '正在安全解压…', null, version)
      const staging = join(work, 'staging')
      mkdirSync(staging, { recursive: true })
      await this.extractArchive(archivePath, staging, version)
      const binaryName = this.deps.platform === 'win32' ? 'douyin-open-cli.exe' : 'douyin-open-cli'
      const binary = join(staging, binaryName)
      if (!existsSync(binary) || !statSync(binary).isFile()) {
        throw new AppError('CLI_INSTALL_FAILED', '安装包中缺少可执行文件')
      }
      if (this.deps.platform !== 'win32') chmodSync(binary, 0o755)

      this.progress('install', '正在安装到应用目录…', null, version)
      mkdirSync(this.deps.paths.cliVersions, { recursive: true })
      const target = join(this.deps.paths.cliVersions, version)
      if (existsSync(target)) rmSync(target, { recursive: true, force: true })
      renameSync(staging, target)
      const finalBinary = join(target, binaryName)
      if (!existsSync(finalBinary)) throw new AppError('CLI_INSTALL_FAILED', '安装后未找到可执行文件')

      const state: ManagedState = { version, path: finalBinary, installedAt: Date.now() }
      this.writePointer(state)
      this.cleanupVersions(version)
      this.progress('install', '正在检测能力…', 100, version)
      this.deps.logger.info(
        { module: 'cli', action: 'managed_install', error_code: undefined },
        `已安装官方连接组件 ${version}`
      )
      return state
    } catch (error) {
      const appError =
        error instanceof AppError ? error : new AppError('CLI_INSTALL_FAILED', error instanceof Error ? error.message : String(error))
      this.progress('error', appError.message, null, null, appError.message)
      this.deps.logger.warn({ module: 'cli', action: 'managed_install_failed' }, appError.message)
      throw appError
    } finally {
      this.installing = false
      rmSync(work, { recursive: true, force: true })
    }
  }

  private archiveName(version: string): string {
    const platform = this.deps.platform
    const arch = this.deps.arch === 'x64' ? 'amd64' : this.deps.arch === 'arm64' ? 'arm64' : null
    if (!arch) throw new AppError('CLI_INSTALL_FAILED', `暂不支持当前架构：${this.deps.arch}`)
    if (platform === 'darwin' || platform === 'linux') {
      return `douyin-open-cli-${version}-${platform}-${arch}.tar.gz`
    }
    if (platform === 'win32') return `douyin-open-cli-${version}-windows-${arch}.zip`
    throw new AppError('CLI_INSTALL_FAILED', `暂不支持当前平台：${platform}`)
  }

  private async download(url: string, onProgress: (received: number, total: number) => void): Promise<Buffer> {
    const response = await fetch(url, { signal: AbortSignal.timeout(180_000), redirect: 'follow' })
    if (!response.ok || !response.body) {
      throw new AppError('CLI_INSTALL_FAILED', `下载失败（HTTP ${response.status}）`)
    }
    const total = Number(response.headers.get('content-length') ?? 0)
    if (total > MAX_ARCHIVE) throw new AppError('CLI_INSTALL_FAILED', '安装包超过大小上限')
    const chunks: Buffer[] = []
    let received = 0
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const buffer = Buffer.from(value)
      received += buffer.length
      if (received > MAX_ARCHIVE) throw new AppError('CLI_INSTALL_FAILED', '安装包超过大小上限')
      chunks.push(buffer)
      onProgress(received, total)
    }
    return Buffer.concat(chunks)
  }

  private async fetchText(url: string, limit: number): Promise<string> {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'follow' })
    if (!response.ok) throw new AppError('CLI_INSTALL_FAILED', `下载校验清单失败（HTTP ${response.status}）`)
    const text = await response.text()
    if (Buffer.byteLength(text) > limit) throw new AppError('CLI_INSTALL_FAILED', '校验清单异常')
    return text
  }

  private async extractArchive(archive: string, staging: string, version: string): Promise<void> {
    const isZip = archive.endsWith('.zip')
    const listArgs = isZip ? ['-tf', archive] : ['-tzf', archive]
    let listing: string
    try {
      const result = await execFileAsync('tar', listArgs, { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 })
      listing = result.stdout
    } catch {
      throw new AppError('CLI_INSTALL_FAILED', '无法读取安装包（系统 tar 不可用或文件损坏）')
    }
    const entries = listing.split('\n').map((line) => line.trim()).filter(Boolean)
    if (entries.length === 0) throw new AppError('CLI_INSTALL_FAILED', '安装包为空')
    try {
      const verbose = await execFileAsync(
        'tar',
        isZip ? ['-tvf', archive] : ['-tvzf', archive],
        { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }
      )
      for (const line of verbose.stdout.split('\n')) {
        if (!line.trim()) continue
        if (!line.startsWith('-') && !line.startsWith('d')) {
          throw new AppError('CLI_INSTALL_FAILED', '安装包包含不允许的条目类型')
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('CLI_INSTALL_FAILED', '无法校验安装包条目')
    }
    for (const entry of entries) {
      if (entry.startsWith('/') || /^[A-Za-z]:/.test(entry) || entry.split('/').includes('..')) {
        throw new AppError('CLI_INSTALL_FAILED', '安装包包含不安全路径')
      }
    }
    if (!entries.some((entry) => entry === 'douyin-open-cli' || entry === 'douyin-open-cli.exe')) {
      throw new AppError('CLI_INSTALL_FAILED', '安装包结构不符合预期')
    }
    const extractArgs = isZip ? ['-xf', archive, '-C', staging] : ['-xzf', archive, '-C', staging]
    try {
      await execFileAsync('tar', extractArgs, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 })
    } catch {
      throw new AppError('CLI_INSTALL_FAILED', '解压失败')
    }
    const extracted = join(staging, this.deps.platform === 'win32' ? 'douyin-open-cli.exe' : 'douyin-open-cli')
    if (!isInside(staging, extracted)) throw new AppError('CLI_INSTALL_FAILED', '解压路径校验失败')
    this.deps.logger.info({ module: 'cli', action: 'managed_extract' }, `已校验官方连接组件 ${version}`)
  }

  private writePointer(state: ManagedState): void {
    mkdirSync(this.deps.paths.cli, { recursive: true })
    const target = join(this.deps.paths.cli, 'current.json')
    const temp = `${target}.${randomUUID()}.tmp`
    writeFileSync(temp, JSON.stringify(state, null, 2), { mode: 0o600 })
    renameSync(temp, target)
  }

  private cleanupVersions(current: string): void {
    try {
      const root = this.deps.paths.cliVersions
      const versions = readdirSafe(root).filter((name) => name !== current)
      const keep = versions
        .map((name) => ({ name, at: safeMtime(join(root, name)) }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 1)
        .map((item) => item.name)
      for (const name of versions) {
        if (!keep.includes(name)) rmSync(join(root, name), { recursive: true, force: true })
      }
    } catch {
      // 清理失败不影响安装
    }
  }

  private progress(
    stage: CliInstallProgress['stage'],
    message: string,
    percent: number | null,
    version: string | null,
    error: string | null = null
  ): void {
    this.deps.onProgress?.({ stage, message, percent, version, error })
  }
}

function readdirSafe(path: string): string[] {
  try {
    return readdirSync(path)
  } catch {
    return []
  }
}

function safeMtime(path: string): number {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

