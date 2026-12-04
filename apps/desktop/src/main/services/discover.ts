import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { dialog, type BrowserWindow } from 'electron'

import { buildSearch } from '../../shared/commands'
import { AppError } from '../../shared/errors'
import type { SearchKind, SearchPage, SearchResultItem, UnixMs } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asBool, asRecord, listFrom, mapSearchResult, pickDeep } from '../cli/mappers'
import type { AppPaths } from '../paths'
import type { AuthService } from './auth'

interface StoredParams {
  count: number
  sortType?: number
  publishTime?: number
  duration?: string
  filter?: string
}

export class DiscoverService {
  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      paths: AppPaths
      getWindow: () => BrowserWindow | null
    }
  ) {}

  async search(input: {
    kind: SearchKind
    keyword: string
    count?: number
    sortType?: number
    publishTime?: number
    duration?: string
    filter?: string
  }): Promise<SearchPage> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const count = input.count ?? 5
    const params: StoredParams = {
      count,
      ...(input.sortType !== undefined ? { sortType: input.sortType } : {}),
      ...(input.publishTime !== undefined ? { publishTime: input.publishTime } : {}),
      ...(input.duration ? { duration: input.duration } : {}),
      ...(input.filter ? { filter: input.filter } : {})
    }
    const run = await this.deps.gateway.run(
      buildSearch({
        kind: input.kind,
        keyword: input.keyword,
        count,
        ...(input.sortType !== undefined ? { sortType: input.sortType } : {}),
        ...(input.publishTime !== undefined ? { publishTime: input.publishTime } : {}),
        ...(input.duration ? { duration: input.duration } : {}),
        ...(input.filter ? { filter: input.filter } : {})
      }),
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    const items = this.mapItems(data, 0)
    const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']))
    const cursorRaw = pickDeep(data, ['cursor', 'next_cursor'])
    const cursor = cursorRaw === undefined || cursorRaw === null ? null : String(cursorRaw)
    const searchId = String(pickDeep(data, ['search_id', 'searchId']) ?? '') || null
    const queryId = this.deps.repos.search.createQuery({
      accountId: account.id,
      workspaceId: account.workspaceId,
      kind: input.kind,
      keyword: input.keyword,
      params,
      searchId,
      cursor,
      hasMore
    })
    this.deps.repos.search.insertResults(queryId, items)
    return this.buildPage(queryId)
  }

  async more(queryId: string): Promise<SearchPage> {
    await this.deps.cli.ensureReady()
    const query = this.deps.repos.search.getQuery(queryId)
    if (!query) throw new AppError('NOT_FOUND', '搜索记录不存在')
    const account = this.deps.auth.ensureAccount()
    const params = JSON.parse(String(query.params_json)) as StoredParams
    const cursor = query.cursor === null || query.cursor === undefined ? undefined : String(query.cursor)
    const run = await this.deps.gateway.run(
      buildSearch({
        kind: String(query.kind) as SearchKind,
        keyword: String(query.keyword),
        count: params.count,
        ...(cursor ? { cursor } : {}),
        ...(query.search_id ? { searchId: String(query.search_id) } : {}),
        ...(params.sortType !== undefined ? { sortType: params.sortType } : {}),
        ...(params.publishTime !== undefined ? { publishTime: params.publishTime } : {}),
        ...(params.duration ? { duration: params.duration } : {}),
        ...(params.filter ? { filter: params.filter } : {})
      }),
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    const existing = this.deps.repos.search.results(queryId)
    const items = this.mapItems(data, existing.length)
    this.deps.repos.search.insertResults(queryId, items)
    const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']))
    const cursorRaw = pickDeep(data, ['cursor', 'next_cursor'])
    this.deps.repos.search.updateQuery(
      queryId,
      cursorRaw === undefined || cursorRaw === null ? null : String(cursorRaw),
      hasMore,
      String(pickDeep(data, ['search_id', 'searchId']) ?? '') || null
    )
    return this.buildPage(queryId)
  }

  queries() {
    return this.deps.repos.search.listQueries(this.deps.auth.ensureAccount().workspaceId).map((row) => ({
      id: String(row.id),
      kind: String(row.kind) as SearchKind,
      keyword: String(row.keyword),
      total: Number(row.total),
      hasMore: Number(row.has_more) === 1,
      createdAt: Number(row.created_at)
    }))
  }

  results(queryId: string): SearchPage {
    return this.buildPage(queryId)
  }

  annotate(resultId: string, mark: 'saved' | 'ignored' | 'none') {
    this.deps.repos.search.annotate(resultId, mark === 'none' ? null : mark)
    return { resultId, mark: mark === 'none' ? null : mark }
  }

  async export(queryId: string, format: 'csv' | 'json'): Promise<{ path: string; rows: number }> {
    const page = this.buildPage(queryId)
    if (page.items.length === 0) throw new AppError('PRECONDITION_FAILED', '当前查询没有可导出的结果')
    const window = this.deps.getWindow()
    const safeKeyword = page.keyword.replace(/[/\\:*?"<>|]/g, '_').slice(0, 30)
    const file = await dialog.showSaveDialog(window!, {
      title: '导出搜索结果',
      defaultPath: join(this.deps.paths.exports, `搜索结果-${safeKeyword}.${format}`),
      filters: format === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'JSON', extensions: ['json'] }]
    })
    if (file.canceled || !file.filePath) return { path: '', rows: 0 }
    if (format === 'json') {
      writeFileSync(
        file.filePath,
        JSON.stringify(
          page.items.map((item) => ({
            id: item.id,
            type: item.itemType,
            title: item.title,
            author: item.authorName,
            digg_count: item.diggCount,
            create_time: item.createTime,
            duration: item.durationMs,
            mark: item.mark
          })),
          null,
          2
        ),
        'utf8'
      )
    } else {
      const header = ['作品ID', '类型', '标题', '作者', '点赞', '发布时间', '时长(ms)', '标注']
      const lines = [header.join(',')]
      for (const item of page.items) {
        lines.push(
          [
            csvCell(item.id, true),
            csvCell(item.itemType),
            csvCell(item.title),
            csvCell(item.authorName ?? ''),
            csvCell(item.diggCount === null ? '' : String(item.diggCount)),
            csvCell(item.createTime ? new Date(item.createTime).toISOString() : ''),
            csvCell(item.durationMs === null ? '' : String(item.durationMs)),
            csvCell(item.mark ?? '')
          ].join(',')
        )
      }
      writeFileSync(file.filePath, '\ufeff' + lines.join('\r\n'), 'utf8')
    }
    return { path: file.filePath, rows: page.items.length }
  }

  private mapItems(data: unknown, offset: number): SearchResultItem[] {
    return listFrom(data, ['item_list', 'aweme_list', 'users', 'items', 'results', 'search_result', 'data']).map((raw, index) => ({
      ...mapSearchResult(raw, offset + index),
      ...this.markFromRaw(raw)
    }))
  }

  private markFromRaw(raw: unknown): { mark: SearchResultItem['mark'] } {
    const record = asRecord(raw)
    const mark = record.mark
    return { mark: mark === 'saved' || mark === 'ignored' ? mark : null }
  }

  private buildPage(queryId: string): SearchPage {
    const query = this.deps.repos.search.getQuery(queryId)
    if (!query) throw new AppError('NOT_FOUND', '搜索记录不存在')
    return {
      queryId,
      kind: String(query.kind) as SearchKind,
      keyword: String(query.keyword),
      items: this.deps.repos.search.results(queryId),
      nextCursor: query.cursor === null || query.cursor === undefined ? null : String(query.cursor),
      hasMore: Number(query.has_more) === 1,
      total: Number(query.total)
    }
  }
}

export function csvCell(value: string, forceText = false): string {
  let text = value
  if (forceText && /^\d+$/.test(text)) {
    return `="${text}"`
  }
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export type { UnixMs }
