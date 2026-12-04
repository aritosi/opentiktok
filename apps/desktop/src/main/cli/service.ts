import { join } from 'node:path'

import { AppError } from '../../shared/errors'
import type { CliCandidate, CliStatus } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { Logger } from '../logging/logger'
import { discoverCli } from './discover'
import type { CliGateway } from './gateway'
import { compareVersions, probeCli } from './probe'

export interface CliServiceDeps {
  repos: Repos
  gateway: CliGateway
  logger: Logger
  workspaceId: () => string
  settingsPath: () => string | null
  managedPath: () => string | null
  managedVersion: () => string | null
  managedState: () => { path: string; version: string } | null
  onStatusChange?: (status: CliStatus) => void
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
  private readyPromise: Promise<CliStatus> | null = null

  constructor(private readonly deps: CliServiceDeps) {
    this.status = emptyStatus(deps.platform, deps.arch)
  }

  async initialize(): Promise<CliStatus> {
    if (this.initPromise) return this.initPromise
    const provisional = this.provisionalStatus()
    if (provisional) {
      this.status = provisional
      this.selectedPath = provisional.path
      this.initPromise = Promise.resolve(provisional)
      this.deps.onStatusChange?.(provisional)
      this.readyPromise = this.reprobe()
      void this.readyPromise.catch((error) => {
        this.deps.logger.warn({ module: 'cli', action: 'background_probe' }, String(error))
      })
      return provisional
    }
    this.initPromise = Promise.resolve(this.status)
    this.readyPromise = this.reprobe()
    void this.readyPromise.catch((error) => {
      this.deps.logger.warn({ module: 'cli', action: 'background_probe' }, String(error))
    })
    return this.status
  }

  private provisionalStatus(): CliStatus | null {
    const managed = this.deps.managedState()
    if (!managed) return null
    const supported = compareVersions(managed.version, '1.0.1') >= 0
    return {
      found: true,
      path: managed.path,
      version: managed.version,
      latestVersion: this.status.latestVersion,
      source: 'managed',
      platform: this.deps.platform,
      arch: this.deps.arch,
      demo: false,
      writesEnabled: supported,
      writeDisabledReason: supported ? null : 'outdated',
      schemaVersion: null,
      fingerprint: null,
      missingCommands: [],
      unadaptedCommands: [],
      checkedAt: Date.now(),
      probeState: 'pending',
      error: null,
      candidates: [{ path: managed.path, source: 'managed', version: managed.version }]
    }
  }

  current(): CliStatus {
    return this.status
  }

  async ensureReady(): Promise<void> {
    if (this.selectedPath) return
    await this.initialize()
    if (this.readyPromise) {
      await this.readyPromise.catch(() => undefined)
    }
    if (!this.selectedPath) {
      await this.reprobe().catch(() => undefined)
    }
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

  private async discover(pathOverride?: string) {
    const settingsPath = pathOverride ?? this.deps.settingsPath()
    const demoPath =
      this.deps.demoEnabled() && !this.deps.isPackaged
        ? join(
            this.deps.appPath,
            'scripts',
            'fake-cli',
            process.platform === 'win32' ? 'douyin-open-cli.cmd' : 'douyin-open-cli'
          )
        : null
    const managed = this.deps.managedState()
    return discoverCli({
      settingsPath,
      managedPath: managed?.path ?? null,
      managedVersion: managed?.version ?? null,
      demoPath
    })
  }

  private applyDiscovery(discovery: Awaited<ReturnType<CliService['discover']>>): void {
    const selected = discovery.selected
    if (!selected) {
      this.selectedPath = null
      this.status = {
        ...emptyStatus(this.deps.platform, this.deps.arch),
        probeState: 'ready',
        candidates: discovery.candidates,
        checkedAt: Date.now(),
        demo: false
      }
      this.deps.onStatusChange?.(this.status)
      return
    }
    const version = selected.version
    const supported = version ? compareVersions(version, '1.0.1') >= 0 : false
    this.selectedPath = selected.path
    this.status = {
      found: true,
      path: selected.path,
      version,
      latestVersion: this.status.latestVersion,
      source: selected.source,
      platform: this.deps.platform,
      arch: this.deps.arch,
      demo: selected.source === 'demo',
      writesEnabled: supported,
      writeDisabledReason: supported ? null : version ? 'outdated' : 'schema_unknown',
      schemaVersion: null,
      fingerprint: null,
      missingCommands: [],
      unadaptedCommands: [],
      checkedAt: Date.now(),
      probeState: 'pending',
      error: null,
      candidates: discovery.candidates
    }
    this.deps.onStatusChange?.(this.status)
  }

  private async probeSelected(discovery: Awaited<ReturnType<CliService['discover']>>): Promise<void> {
    const selected = discovery.selected
    if (!selected) return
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
      probeState: probe.error ? 'error' : 'ready',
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

    this.deps.onStatusChange?.(this.status)
    this.deps.logger.info(
      {
        module: 'cli',
        action: 'probe',
        error_code: probe.error ? 'CLI_PROBE_ERROR' : undefined
      },
      `CLI ${version ?? 'unknown'} · ${demo ? 'demo' : selected.source} · writes=${probe.writesEnabled}`
    )
  }

  async reprobe(pathOverride?: string): Promise<CliStatus> {
    const discovery = await this.discover(pathOverride)
    this.applyDiscovery(discovery)
    if (discovery.selected) await this.probeSelected(discovery)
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
    checkedAt: 0,
    probeState: 'pending',
    error: null,
    candidates: [] as CliCandidate[]
  }
}
