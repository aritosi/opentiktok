import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { homedir } from 'node:os'

import { dialog, type BrowserWindow } from 'electron'

import { AppError } from '../../shared/errors'
import type { MediaInfo } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { AppPaths } from '../paths'
import { isInside, workspaceMediaDir } from '../paths'
import { captureProcess } from '../cli/gateway'

const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm'])
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const AUDIO_EXT = new Set(['.m4a', '.mp3', '.wav'])
const ZIP_EXT = new Set(['.zip'])

const KIND_EXT: Record<MediaInfo['kind'], Set<string>> = {
  video: VIDEO_EXT,
  image: IMAGE_EXT,
  audio: AUDIO_EXT,
  zip: ZIP_EXT
}

const SIZE_LIMIT: Record<MediaInfo['kind'], number> = {
  video: 2 * 1024 * 1024 * 1024,
  image: 300 * 1024 * 1024,
  audio: 8 * 1024 * 1024,
  zip: 20 * 1024 * 1024
}

const FILTERS: Record<MediaInfo['kind'], Electron.FileFilter[]> = {
  video: [{ name: '视频', extensions: ['mp4', 'mov', 'm4v', 'webm'] }],
  image: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  audio: [{ name: '音频', extensions: ['m4a', 'mp3', 'wav'] }],
  zip: [{ name: 'ZIP', extensions: ['zip'] }]
}

export class MediaService {
  private readonly picked = new Set<string>()

  constructor(
    private readonly deps: {
      repos: Repos
      paths: AppPaths
      workspaceId: () => string
      accountId: () => string | null
      getWindow: () => BrowserWindow | null
    }
  ) {}

  async pick(kind: MediaInfo['kind']): Promise<MediaInfo | null> {
    const window = this.deps.getWindow()
    if (!window) throw new AppError('INTERNAL', '窗口未就绪')
    const result = await dialog.showOpenDialog(window, {
      title: kind === 'video' ? '选择视频' : kind === 'image' ? '选择封面图片' : kind === 'audio' ? '选择音频' : '选择 ZIP 代码包',
      properties: ['openFile'],
      filters: FILTERS[kind]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const file = result.filePaths[0]
    this.picked.add(file)
    return this.snapshot(file, kind)
  }

  async inspect(path: string, kind: MediaInfo['kind']): Promise<MediaInfo> {
    if (!this.picked.has(path)) {
      // 只允许已经通过系统选择器选定、或位于工作区媒体目录内的文件。
      const mediaRoot = workspaceMediaDir(this.deps.paths, this.deps.workspaceId())
      if (!isInside(mediaRoot, path)) {
        throw new AppError('FILE_INVALID', '文件路径未经选择器授权')
      }
    }
    return this.snapshot(path, kind)
  }

  async snapshot(sourcePath: string, kind: MediaInfo['kind']): Promise<MediaInfo> {
    if (!existsSync(sourcePath)) throw new AppError('FILE_INVALID', '文件不存在')
    const stat = statSync(sourcePath)
    if (!stat.isFile()) throw new AppError('FILE_INVALID', '请选择普通文件')
    if (stat.size === 0) throw new AppError('FILE_INVALID', '文件为空')
    const ext = extname(sourcePath).toLowerCase()
    if (!KIND_EXT[kind].has(ext)) {
      throw new AppError('FILE_INVALID', `不支持的文件类型：${ext || '未知'}`)
    }
    if (stat.size > SIZE_LIMIT[kind]) {
      throw new AppError('FILE_INVALID', `文件超过 ${Math.round(SIZE_LIMIT[kind] / 1024 / 1024)} MiB 上限`)
    }

    const sha256 = await hashFile(sourcePath)
    const dir = workspaceMediaDir(this.deps.paths, this.deps.workspaceId())
    mkdirSync(dir, { recursive: true })
    const target = join(dir, `${sha256}${ext}`)
    if (!existsSync(target)) copyFileSync(sourcePath, target)

    let probe: { width: number | null; height: number | null; durationMs: number | null } = {
      width: null,
      height: null,
      durationMs: null
    }
    if (kind === 'video' || kind === 'audio') {
      probe = await probeMedia(target)
    }

    return this.deps.repos.media.insert({
      workspaceId: this.deps.workspaceId(),
      accountId: this.deps.accountId(),
      kind,
      path: target,
      sha256,
      bytes: stat.size,
      width: probe.width,
      height: probe.height,
      durationMs: probe.durationMs,
      probe
    })
  }

  resolveMedia(mediaId: string): MediaInfo {
    const media = this.deps.repos.media.get(mediaId)
    if (!media) throw new AppError('NOT_FOUND', '素材记录不存在')
    return media
  }
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

async function probeMedia(path: string): Promise<{
  width: number | null
  height: number | null
  durationMs: number | null
}> {
  const result = await captureProcess(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
    6000
  )
  if (result.code !== 0 || !result.stdout) return { width: null, height: null, durationMs: null }
  try {
    const parsed = JSON.parse(result.stdout) as {
      streams?: { width?: number; height?: number; codec_type?: string }[]
      format?: { duration?: string }
    }
    const stream = parsed.streams?.find((item) => item.codec_type === 'video') ?? parsed.streams?.[0]
    const duration = parsed.format?.duration ? Number(parsed.format.duration) : null
    return {
      width: stream?.width ?? null,
      height: stream?.height ?? null,
      durationMs: duration && Number.isFinite(duration) ? Math.round(duration * 1000) : null
    }
  } catch {
    return { width: null, height: null, durationMs: null }
  }
}

export function displayPath(path: string): string {
  return path.split(homedir()).join('~')
}

export function mediaFromPath(path: string): string {
  return basename(path)
}
