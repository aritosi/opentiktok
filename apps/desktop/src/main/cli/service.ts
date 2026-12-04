import { join } from 'node:path'

import { AppError } from '../../shared/errors'
import type { CliCandidate, CliStatus } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { Logger } from '../logging/logger'
import { discoverCli } from './discover'
import type { CliGateway } from './gateway'
import { probeCli } from './probe'

export interface CliServiceDeps {
  repos: Repos
  gateway: CliGateway
  logger: Logger
  workspaceId: () => string
  settingsPath: () => string | null
  demoEnabled: () => boolean
  isPackaged: boolean
  appPath: string
  platform: string
  arch: string
}

export class CliService {
  private status: CliStatus
  private selectedPath: string | null = null
  private initPromise: Promise<CliStatus> | null = null

  constructor(private readonly deps: CliServiceDeps) {
    this.status = emptyStatus(deps.platform, deps.arch)
  }

  async initialize(): Promise<CliStatus> {
    this.initPromise ??= this.reprobe()
    return this.initPromise
  }

  current(): CliStatus {
    return this.status
  }

  bin(): string {
    if (!this.selectedPath) throw new AppError('CLI_NOT_FOUND')
    return this.selectedPath
  }

  assertWritable(): string {
    if (!this.selectedPath) throw new AppError('CLI_NOT_FOUND')
    if (!this.status.writesEnabled) {
      if (this.status.writeDisabledReason === 'outdated') throw new AppError('CLI_VERSION_UNSUPPORTED')
      if (this.status.writeDisabledReason === 'schema_unsupported') {
        throw new AppError('CLI_SCHEMA_UNSUPPORTED')
      }
      throw new AppError('CLI_VERSION_UNSUPPORTED')
    }
    return this.selectedPath
  }

  async reprobe(pathOverride?: string): Promise<CliStatus> {
    const settingsPath = pathOverride ?? this.deps.settingsPath()
    const demoPath =
      this.deps.demoEnabled() && !this.deps.isPackaged
        ? join(this.deps.appPath, 'scripts', 'fake-cli', process.platform === 'win32' ? 'douyin-open-cli.cmd' : 'douyin-open-cli')
        : null

    const discovery = await discoverCli({ settingsPath, demoPath })
    const selected = discovery.selected
    if (!selected) {
      this.selectedPath = null
      this.status = {
        ...emptyStatus(this.deps.platform, this.deps.arch),
        candidates: discovery.candidates,
        checkedAt: Date.now(),
        demo: false
      }
      return this.status
    }

    this.selectedPath = selected.path
    const probe = await probeCli(this.deps.gateway, selected.path, {
      authDir: null,
      knownVersion: selected.version
    })
    const version = probe.version ?? selected.version
    const demo = selected.source === 'demo'

    this.status = {
      found: true,
      path: selected.path,
      version,
      latestVersion: this.status.latestVersion,
      source: selected.source,
      platform: this.deps.platform,
      arch: this.deps.arch,
      demo,
      writesEnabled: probe.writesEnabled,
      writeDisabledReason: probe.writeDisabledReason,
      schemaVersion: probe.schemaVersion,
      fingerprint: probe.fingerprint,
      missingCommands: probe.missingGroups,
      unadaptedCommands: probe.unadaptedGroups,
      checkedAt: Date.now(),
      error: probe.error,
      candidates: discovery.candidates
    }

    if (!demo && version) {
      try {
        this.deps.repos.cli.save({
          workspaceId: this.deps.workspaceId(),
          path: selected.path,
          version,
          platform: this.deps.platform,
          arch: this.deps.arch,
          fingerprint: probe.fingerprint
        })
      } catch (error) {
        this.deps.logger.warn({ module: 'cli', action: 'save_installation' }, String(error))
      }
    }

    this.deps.logger.info(
      {
        module: 'cli',
        action: 'probe',
        error_code: probe.error ? 'CLI_PROBE_ERROR' : undefined
      },
      `CLI ${version ?? 'unknown'} · ${demo ? 'demo' : selected.source} · writes=${probe.writesEnabled}`
    )

    return this.status
  }

  setLatestVersion(version: string | null): void {
    this.status = { ...this.status, latestVersion: version }
  }
}

function emptyStatus(platform: string, arch: string): CliStatus {
  return {
    found: false,
    path: null,
    version: null,
    latestVersion: null,
    source: null,
    platform,
    arch,
    demo: false,
    writesEnabled: false,
    writeDisabledReason: 'not_found',
    schemaVersion: null,
    fingerprint: null,
    missingCommands: [],
    unadaptedCommands: [],
    checkedAt: Date.now(),
    error: null,
    candidates: [] as CliCandidate[]
  }
}
