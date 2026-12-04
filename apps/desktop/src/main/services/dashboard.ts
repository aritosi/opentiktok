import type { DashboardData, SyncStatus, UserProfile } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { AuthService } from './auth'
import type { SyncService } from './sync'

export class DashboardService {
  constructor(
    private readonly deps: {
      repos: Repos
      auth: AuthService
      sync: SyncService
      workspaceId: () => string
    }
  ) {}

  async get(): Promise<DashboardData> {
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
        sync: null,
        pending
      }
    }

    let sync: SyncStatus | null = null
    try {
      sync = await this.deps.sync.status(account.id)
      if (account.loggedIn) {
        void this.deps.sync.refreshIfStale().catch(() => undefined)
      }
    } catch {
      sync = null
    }

    const auth = {
      loggedIn: account.loggedIn,
      credentialStatus: account.credentialStatus,
      expiresAt: null,
      tokenExpired: false,
      scopeInsufficient: account.missingScopes.length > 0,
      missingScopes: account.missingScopes,
      reauthorizationRequired: account.reauthorizationRequired,
      message: null
    }

    const profile: UserProfile | null =
      account.nickname || account.syncedAt
        ? {
            nickname: account.nickname,
            avatarUrl: account.avatarUrl,
            openId: account.openId,
            openIdMasked: account.openIdMasked,
            uniqueId: account.uniqueId ?? null,
            signature: account.signature ?? null,
            followerCount: account.followerCount ?? null,
            followingCount: account.followingCount ?? null,
            totalFavorited: account.totalFavorited ?? null,
            awemeCount: account.awemeCount ?? null
          }
        : null

    return {
      account: this.deps.repos.accounts.get(account.id),
      auth,
      followerCount: account.followerCount ?? null,
      followerError: sync?.state === 'error' ? sync.lastError : null,
      profile,
      profileError: null,
      sync,
      pending
    }
  }
}
