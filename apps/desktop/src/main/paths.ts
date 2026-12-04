import { existsSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

export interface AppPaths {
  userData: string
  logs: string
  workspaces: string
  exports: string
  cli: string
  cliVersions: string
  cliConfig: string
  cliAuth: string
}

export function createPaths(userData: string): AppPaths {
  return {
    userData,
    logs: join(userData, 'logs'),
    workspaces: join(userData, 'workspaces'),
    exports: join(userData, 'exports'),
    cli: join(userData, 'cli'),
    cliVersions: join(userData, 'cli', 'versions'),
    cliConfig: join(userData, 'cli', 'config'),
    cliAuth: join(userData, 'cli', 'auth')
  }
}

export function workspaceDir(paths: AppPaths, workspaceId: string): string {
  return join(paths.workspaces, workspaceId)
}

export function workspaceMediaDir(paths: AppPaths, workspaceId: string): string {
  return join(workspaceDir(paths, workspaceId), 'media')
}

export function workspaceAgentDir(paths: AppPaths, workspaceId: string): string {
  return join(workspaceDir(paths, workspaceId), 'agent')
}

export function workspaceAuthDir(paths: AppPaths, workspaceId: string): string {
  return join(workspaceDir(paths, workspaceId), 'auth')
}

/** 目标真实路径必须位于 root 之下。 */
export function isInside(root: string, target: string): boolean {
  try {
    const realRoot = realpathSync(root)
    const realTarget = existsSync(target) ? realpathSync(target) : resolve(target)
    const rel = relative(realRoot, realTarget)
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  } catch {
    return false
  }
}
