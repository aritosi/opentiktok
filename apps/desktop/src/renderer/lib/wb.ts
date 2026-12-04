import type { IpcResult } from '@shared/contracts'

export class WbError extends Error {
  readonly code: string
  readonly details?: unknown
  readonly retryable: boolean
  readonly logId?: string

  constructor(error: { code: string; message: string; details?: unknown; retryable?: boolean; logId?: string }) {
    super(error.message)
    this.name = 'WbError'
    this.code = error.code
    this.details = error.details
    this.retryable = error.retryable ?? false
    this.logId = error.logId
  }
}

export async function call<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise
  if (!result.ok) throw new WbError(result.error)
  return result.data
}

export const api = window.wb

export const qk = {
  bootstrap: ['bootstrap'] as const,
  dashboard: ['dashboard'] as const,
  cliStatus: ['cli', 'status'] as const,
  accounts: ['accounts'] as const,
  profile: (accountId: string | null) => ['accounts', 'profile', accountId] as const,
  authStatus: (accountId: string | null) => ['auth', 'status', accountId] as const,
  videos: (accountId: string | null) => ['contents', 'list', accountId] as const,
  videoDetail: (id: string) => ['contents', 'detail', id] as const,
  relations: (kind: string, accountId: string | null) => ['contents', 'relations', kind, accountId] as const,
  comments: (videoId: string) => ['comments', 'list', videoId] as const,
  replies: (videoId: string, commentId: string) => ['comments', 'replies', videoId, commentId] as const,
  drafts: ['comments', 'drafts'] as const,
  searchQueries: ['discover', 'queries'] as const,
  searchResults: (queryId: string) => ['discover', 'results', queryId] as const,
  history: (kind: string, accountId: string | null) => ['history', kind, accountId] as const,
  avatar: ['avatar', 'state'] as const,
  agent: ['agent', 'info'] as const,
  jobs: (filters?: unknown) => ['jobs', 'list', filters ?? null] as const,
  job: (id: string) => ['jobs', 'detail', id] as const,
  jobRaw: (id: string) => ['jobs', 'raw', id] as const,
  audit: (filters?: unknown) => ['jobs', 'audit', filters ?? null] as const,
  settings: ['settings'] as const,
  diagnostics: ['settings', 'diagnostics'] as const,
  sync: ['sync', 'status'] as const,
  chatThreads: ['chat', 'threads'] as const,
  chatThread: (id: string) => ['chat', 'thread', id] as const,
  chatModels: ['chat', 'models'] as const,
  chatSkills: ['chat', 'skills'] as const,
  content: (kind?: string, accountId?: string | null) => ['content', kind ?? 'all', accountId ?? null] as const,
  memories: ['memory', 'list'] as const,
  automation: ['automation', 'list'] as const
}
