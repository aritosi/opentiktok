import { userInfo } from 'node:os'

import type { DashboardData } from '../../shared/types'
import { buildFollowerCount } from '../../shared/commands'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asNumber, asRecord, pickDeep } from '../cli/mappers'
import type { AuthService } from './auth'

export class DashboardService {
  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
      workspaceId: () => string
    }
  ) {}

  async get(): Promise<DashboardData> {
    await this.deps.cli.ensureReady()
    const workspaceId = this.deps.workspaceId()
    const account = this.deps.repos.accounts.findActive(workspaceId)
    const jobs = this.deps.repos.jobs.list({ workspaceId, limit: 200 }, () => null)
    const pending = {
      unknownJobs: jobs.filter((job) => job.status === 'unknown').length,
      awaitingApproval: jobs.filter((job) => job.status === 'awaiting_approval').length,
      running: jobs.filter((job) => job.status === 'running').length,
      deploying: 0
    }

    if (!account) {
      return {
        account: null,
        auth: null,
        followerCount: null,
        followerError: null,
        profile: null,
        profileError: null,
        pending
      }
    }

    let auth: DashboardData['auth'] = null
    let followerCount: number | null = null
    let followerError: string | null = null
    let profile: DashboardData['profile'] = null
    let profileError: string | null = null

    try {
      auth = await this.deps.auth.status(account.id)
    } catch {
      auth = null
    }

    if (auth?.loggedIn) {
      try {
        profile = await this.deps.auth.refreshProfile(account.id)
      } catch (error) {
        profileError = error instanceof Error ? error.message : String(error)
      }
      try {
        const run = await this.deps.gateway.run(buildFollowerCount(), {
          bin: this.deps.cli.bin(),
          accountId: account.id,
          authDir: account.authDir
        })
        const value = pickDeep(asRecord(run.envelope.data), ['follower_count', 'followerCount', 'count'])
        followerCount = asNumber(value)
        if (followerCount === null) followerError = '返回中缺少粉丝数字段'
      } catch (error) {
        followerError = error instanceof Error ? error.message : String(error)
      }
    }

    try {
      userInfo()
    } catch {
      // 忽略无法读取系统用户名的环境
    }

    return {
      account: this.deps.repos.accounts.get(account.id),
      auth,
      followerCount,
      followerError,
      profile,
      profileError,
      pending
    }
  }
}
