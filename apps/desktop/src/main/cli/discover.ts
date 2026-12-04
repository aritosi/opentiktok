import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

import type { CliCandidate } from '../../shared/types'
import { captureProcess } from './gateway'

const BIN_NAME = process.platform === 'win32' ? 'douyin-open-cli.exe' : 'douyin-open-cli'

export interface DiscoveryResult {
  selected: CliCandidate | null
  candidates: CliCandidate[]
}

function isExecutable(path: string): boolean {
  try {
    const stat = statSync(path)
    if (!stat.isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function parseVersion(output: string): string | null {
  const match = /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(output)
  return match?.[1] ?? null
}

async function inspectCandidate(path: string, source: CliCandidate['source']): Promise<CliCandidate | null> {
  if (!isExecutable(path)) return null
  const result = await captureProcess(path, ['--version'], 12_000)
  return { path, source, version: parseVersion(`${result.stdout}\n${result.stderr}`) }
}

function defaultPaths(): string[] {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
    return [join(localAppData, 'douyin-open-cli', 'bin', BIN_NAME)]
  }
  const home = homedir()
  return [
    join(home, '.local', 'bin', BIN_NAME),
    '/opt/homebrew/bin/' + BIN_NAME,
    '/usr/local/bin/' + BIN_NAME
  ]
}

function pathCandidates(): string[] {
  const entries = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  return entries.map((dir) => join(dir, BIN_NAME))
}

export async function discoverCli(options: {
  settingsPath: string | null
  managedPath: string | null
  managedVersion: string | null
  demoPath: string | null
}): Promise<DiscoveryResult> {
  const candidates: CliCandidate[] = []
  const seen = new Set<string>()
  const ordered: { path: string; source: CliCandidate['source'] }[] = []

  if (options.settingsPath) ordered.push({ path: options.settingsPath, source: 'settings' })
  if (options.managedPath) ordered.push({ path: options.managedPath, source: 'managed' })
  if (process.env.DOUYIN_OPEN_CLI_BIN) {
    ordered.push({ path: process.env.DOUYIN_OPEN_CLI_BIN, source: 'env' })
  }
  for (const path of pathCandidates()) ordered.push({ path, source: 'path' })
  for (const path of defaultPaths()) ordered.push({ path, source: 'default' })
  if (options.demoPath) ordered.push({ path: options.demoPath, source: 'demo' })

  let selected: CliCandidate | null = null
  for (const item of ordered) {
    if (seen.has(item.path)) continue
    seen.add(item.path)
    if (!existsSync(item.path)) continue
    if (item.source === 'managed') {
      if (isExecutable(item.path)) {
        const candidate: CliCandidate = { path: item.path, source: 'managed', version: options.managedVersion }
        candidates.push(candidate)
        selected = candidate
        break
      }
      continue
    }
    const inspected = await inspectCandidate(item.path, item.source)
    if (inspected) {
      candidates.push(inspected)
      if (inspected.version) {
        selected = inspected
        break
      }
    }
  }

  selected ??= candidates.find((candidate) => candidate.version) ?? candidates[0] ?? null

  return { selected, candidates }
}
