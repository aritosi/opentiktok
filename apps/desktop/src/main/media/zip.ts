import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'

import { AppError } from '../../shared/errors'
import type { ZipEntry, ZipInspection } from '../../shared/types'

const MAX_ZIP = 20 * 1024 * 1024
const MAX_UNCOMPRESSED = 200 * 1024 * 1024
const EOCD = 0x06054b50
const CENTRAL = 0x02014b50

const SENSITIVE_NAME = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx))$|(api[-_]?key|secret|token|password)/i

export function inspectZip(path: string): ZipInspection {
  let stat
  try {
    stat = statSync(path)
  } catch {
    throw new AppError('FILE_INVALID', 'ZIP 文件不存在')
  }
  if (!stat.isFile()) throw new AppError('FILE_INVALID', '请选择普通 ZIP 文件')
  if (stat.size === 0) throw new AppError('ZIP_INVALID', 'ZIP 文件为空')
  if (stat.size > MAX_ZIP) {
    throw new AppError('ZIP_INVALID', `ZIP 超过 20 MiB 上限（当前 ${(stat.size / 1024 / 1024).toFixed(1)} MiB）`)
  }
  const buffer = readFileSync(path)
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  const problems: string[] = []
  const warnings: string[] = []
  const entries: ZipEntry[] = []

  const eocdOffset = findEocd(buffer)
  if (eocdOffset < 0) throw new AppError('ZIP_INVALID', '无法读取 ZIP 目录（文件可能损坏）')
  const entryCount = buffer.readUInt16LE(eocdOffset + 10)
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16)
  if (centralOffset >= buffer.length) throw new AppError('ZIP_INVALID', 'ZIP 目录偏移无效')
  if (entryCount === 0) throw new AppError('ZIP_INVALID', 'ZIP 中没有文件')

  let cursor = centralOffset
  let totalCompressed = 0
  let totalUncompressed = 0
  let hasRootFile = false
  let topLevel: string | null = null
  let nestedOnly = true

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL) {
      problems.push('ZIP 目录结构损坏')
      break
    }
    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const compressed = buffer.readUInt32LE(cursor + 20)
    const uncompressed = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const externalAttrs = buffer.readUInt32LE(cursor + 38)
    const nameStart = cursor + 46
    const nameEnd = nameStart + nameLength
    if (nameEnd > buffer.length) {
      problems.push('ZIP 条目名称越界')
      break
    }
    const name = buffer.subarray(nameStart, nameEnd).toString('utf8')
    const dir = name.endsWith('/')
    entries.push({ name, size: uncompressed, dir })
    totalCompressed += compressed
    totalUncompressed += uncompressed

    if ((flags & 0x1) !== 0) problems.push(`加密条目不支持：${name}`)
    if (method !== 0 && method !== 8) problems.push(`不支持的压缩方式（${method}）：${name}`)
    if (name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.includes('\\')) {
      problems.push(`绝对路径条目：${name}`)
    }
    const segments = name.split('/')
    if (segments.includes('..')) problems.push(`路径穿越条目：${name}`)
    if (segments.includes('node_modules')) problems.push(`包含 node_modules：${name}`)
    if (segments.includes('.git')) problems.push(`包含 .git：${name}`)
    const unixMode = externalAttrs >>> 16
    if ((unixMode & 0xf000) === 0xa000) problems.push(`符号链接条目：${name}`)
    if (SENSITIVE_NAME.test(name)) warnings.push(`疑似敏感文件：${name}`)

    const first = segments[0]
    if (!dir) {
      if (segments.length === 1) {
        hasRootFile = true
        nestedOnly = false
      }
      if (topLevel === null) topLevel = first ?? null
      else if (topLevel !== first) nestedOnly = false
    }
    cursor = nameEnd + extraLength + commentLength
  }

  if (totalCompressed > 0 && totalUncompressed / totalCompressed > 100) {
    problems.push('压缩比超过 100:1，已阻止上传')
  }
  if (totalUncompressed > MAX_UNCOMPRESSED) problems.push('解压后体积超过 200 MiB 上限')
  if (!hasRootFile && nestedOnly) warnings.push('入口文件可能不在 ZIP 根目录，请确认平台要求')
  if (entries.some((entry) => !entry.dir && /\.log$/i.test(entry.name))) warnings.push('包含日志文件')
  if (entries.length > 2000) problems.push('文件数量超过 2000 个')

  return {
    path,
    name: basename(path),
    bytes: stat.size,
    sha256,
    entries: entries.slice(0, 300),
    problems: [...new Set(problems)],
    warnings: [...new Set(warnings)],
    ok: problems.length === 0,
    totalUncompressed
  }
}

function findEocd(buffer: Buffer): number {
  const minimum = Math.max(0, buffer.length - 65557)
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD) return offset
  }
  return -1
}
