import { buildHistory } from '../../shared/commands'
import type { HistoryKind, HistoryPage } from '../../shared/types'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asBool, historyUnitNote, listFrom, mapHistoryItem, pickDeep } from '../cli/mappers'
import type { AuthService } from './auth'

export class HistoryService {
  constructor(
    private readonly deps: {
      gateway: CliGateway
      cli: CliService
      auth: AuthService
    }
  ) {}

  async list(input: {
    kind: HistoryKind
    count?: number
    cursor?: string
    startTime?: string
    endTime?: string
  }): Promise<HistoryPage> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const run = await this.deps.gateway.run(
      buildHistory({
        kind: input.kind,
        count: input.count ?? 20,
        ...(input.cursor ? { cursor: input.cursor } : {}),
        ...(input.startTime ? { startTime: input.startTime } : {}),
        ...(input.endTime ? { endTime: input.endTime } : {})
      }),
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    const items = listFrom(data, ['item_list', 'items', 'aweme_list', 'history_list', 'list']).map((raw) => mapHistoryItem(raw, input.kind))
    const hasMore = asBool(pickDeep(data, ['has_more', 'hasMore']))
    const cursorRaw = pickDeep(data, ['cursor', 'next_cursor', 'after_cursor', 'nextCursor'])
    return {
      items,
      nextCursor: cursorRaw === undefined || cursorRaw === null ? null : String(cursorRaw),
      hasMore,
      unitNote: historyUnitNote(input.kind)
    }
  }
}
