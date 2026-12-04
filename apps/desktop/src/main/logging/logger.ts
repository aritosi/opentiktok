/**
 * 按天轮转的 JSON Lines 日志。写入前统一脱敏。
 * 保留 14 天，单文件按 10MB 滚动。
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'

import { redactText, redactValue } from '../cli/redact'

export type LogLevel = 'error' | 'warn' | 'info' | 'debug'

export interface LogFields {
  module: string
  job_id?: string | undefined
  account_id?: string | undefined
  action?: string | undefined
  duration_ms?: number | undefined
  error_code?: string | undefined
  log_id?: string | undefined
  [key: string]: unknown
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

export class Logger {
  readonly dir: string
  private stream: WriteStream | null = null
  private day = ''
  private bytes = 0
  private level: LogLevel = 'info'

  constructor(dir: string) {
    this.dir = dir
    mkdirSync(dir, { recursive: true })
    this.rotateIfNeeded()
    this.prune()
  }

  setLevel(level: LogLevel): void {
    this.level = level
  }

  debug(fields: LogFields, msg: string): void {
    this.write('debug', fields, msg)
  }

  info(fields: LogFields, msg: string): void {
    this.write('info', fields, msg)
  }

  warn(fields: LogFields, msg: string): void {
    this.write('warn', fields, msg)
  }

  error(fields: LogFields, msg: string): void {
    this.write('error', fields, msg)
  }

  private write(level: LogLevel, fields: LogFields, msg: string): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.level]) return
    this.rotateIfNeeded()
    const entry = {
      ts: Date.now(),
      level,
      msg: redactText(msg),
      ...(redactValue(fields) as Record<string, unknown>)
    }
    const line = JSON.stringify(entry) + '\n'
    this.bytes += Buffer.byteLength(line)
    this.stream?.write(line)
    if (process.env.NODE_ENV !== 'test') {
      // 开发期同时输出到终端，不包含用户内容。
      const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log
      if (level !== 'debug' || process.env.WB_DEBUG === '1') consoleFn(line.trim())
    }
  }

  private rotateIfNeeded(): void {
    const now = new Date()
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    if (this.stream && day === this.day && this.bytes < 10 * 1024 * 1024) return
    this.stream?.end()
    const suffix = this.bytes >= 10 * 1024 * 1024 ? `-${now.getTime()}` : ''
    const file = join(this.dir, `workbench-${day}${suffix}.log`)
    this.day = day
    try {
      this.bytes = existsSync(file) ? statSync(file).size : 0
    } catch {
      this.bytes = 0
    }
    this.stream = createWriteStream(file, { flags: 'a' })
  }

  private prune(): void {
    try {
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000
      for (const name of readdirSync(this.dir)) {
        if (!name.startsWith('workbench-') || !name.endsWith('.log')) continue
        const path = join(this.dir, name)
        if (statSync(path).mtimeMs < cutoff) unlinkSync(path)
      }
    } catch {
      // 清理失败不阻塞启动
    }
  }

  close(): void {
    this.stream?.end()
    this.stream = null
  }
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}
