import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function formatDuration(ms: number | null): string {
  if (ms === null || ms <= 0) return '—'
  const total = Math.round(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatDate(value: number | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  const now = Date.now()
  const diff = now - value
  const absolute = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (diff >= 0 && diff < 60_000) return '刚刚'
  if (diff >= 0 && diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff >= 0 && diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`
  if (diff >= 0 && diff < 7 * 86400_000) return `${Math.floor(diff / 86400_000)} 天前`
  return absolute
}

export function formatDateTime(value: number | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`
  if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`
  return String(value)
}

export function shortHash(value: string | null | undefined, length = 12): string {
  if (!value) return '—'
  return value.slice(0, length)
}

export function initials(name: string | null | undefined): string {
  if (!name) return '抖'
  return name.trim().slice(0, 1)
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
