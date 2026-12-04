import { createHash } from 'node:crypto'

import { AppError } from '../../shared/errors'
import { buildAuthStatus, buildHelp, buildVersion } from '../../shared/commands'
import type { CliGateway } from './gateway'

export const BASELINE_VERSION = '1.0.1'
export const BASELINE_GROUPS = [
  'auth',
  'video',
  'search',
  'comment',
  'user',
  'history',
  'avatar',
  'high-code-avatar',
  'self'
] as const

const READ_GROUPS = ['auth', 'user', 'video', 'comment', 'search', 'history', 'avatar', 'high-code-avatar']

export interface ProbeResult {
  version: string | null
  schemaVersion: string | null
  fingerprint: string | null
  groups: string[]
  missingGroups: string[]
  unadaptedGroups: string[]
  writesEnabled: boolean
  writeDisabledReason: 'outdated' | 'schema_unsupported' | 'schema_unknown' | null
  error: string | null
}

export function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] =>
    value
      .replace(/^v/, '')
      .split(/[.+-]/)
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0)
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < 3; i += 1) {
    const l = left[i] ?? 0
    const r = right[i] ?? 0
    if (l !== r) return l > r ? 1 : -1
  }
  return 0
}

export function parseHelpGroups(help: string): string[] {
  const groups = new Set<string>()
  let inCommands = false
  let started = false
  for (const line of help.split('\n')) {
    if (/^(Available Commands|Groups|Commands):\s*$/i.test(line.trim())) {
      inCommands = true
      continue
    }
    if (!inCommands) continue
    if (!line.trim()) {
      if (started) break
      continue
    }
    const match = /^\s+([a-z][a-z0-9-]*)\s+\S/.exec(line)
    if (match?.[1]) {
      groups.add(match[1])
      started = true
      continue
    }
    if (started) break
  }
  return [...groups].sort()
}

export async function probeCli(
  gateway: CliGateway,
  bin: string,
  options: { accountId?: string; authDir?: string | null; timeoutMs?: number; knownVersion?: string | null } = {}
): Promise<ProbeResult> {
  let version: string | null = options.knownVersion ?? null
  let help = ''
  let schemaVersion: string | null = null
  let error: string | null = null

  const baseOptions = {
    bin,
    bypassRateLimit: true,
    accountId: options.accountId,
    authDir: options.authDir,
    timeoutMs: 10_000
  }

  const [versionResult, helpResult, statusResult] = await Promise.allSettled([
    version ? Promise.resolve(null) : gateway.run(buildVersion(), baseOptions),
    gateway.run(buildHelp(), baseOptions),
    gateway.run(buildAuthStatus(), baseOptions)
  ])

  if (versionResult.status === 'fulfilled' && versionResult.value) {
    const match = /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(
      `${versionResult.value.stdout}\n${versionResult.value.stderr}`
    )
    version = match?.[1] ?? null
  } else if (versionResult.status === 'rejected') {
    error = versionResult.reason instanceof Error ? versionResult.reason.message : String(versionResult.reason)
  }

  if (helpResult.status === 'fulfilled') {
    help = helpResult.value.stdout
  } else {
    error = error ?? (helpResult.reason instanceof Error ? helpResult.reason.message : String(helpResult.reason))
  }

  if (statusResult.status === 'fulfilled') {
    schemaVersion =
      typeof statusResult.value.envelope.meta.schema_version === 'string'
        ? statusResult.value.envelope.meta.schema_version
        : '1'
  } else if (statusResult.reason instanceof AppError && statusResult.reason.code === 'AUTH_REQUIRED') {
    schemaVersion = '1'
  }

  const groups = parseHelpGroups(help)
  const missingGroups = BASELINE_GROUPS.filter((group) => !groups.includes(group))
  const unadaptedGroups = groups.filter(
    (group) => !BASELINE_GROUPS.includes(group as (typeof BASELINE_GROUPS)[number]) && group !== 'help'
  )
  const fingerprint = help
    ? createHash('sha256').update(help.split('\n').map((line) => line.trimEnd()).join('\n')).digest('hex')
    : null

  let writeDisabledReason: ProbeResult['writeDisabledReason'] = null
  if (!version || compareVersions(version, BASELINE_VERSION) < 0) writeDisabledReason = 'outdated'
  else if (schemaVersion === null) writeDisabledReason = 'schema_unsupported'
  else if (missingGroups.some((group) => READ_GROUPS.includes(group))) writeDisabledReason = 'schema_unknown'

  return {
    version,
    schemaVersion,
    fingerprint,
    groups,
    missingGroups,
    unadaptedGroups,
    writesEnabled: writeDisabledReason === null,
    writeDisabledReason,
    error
  }
}
