import type { AppSettings } from '../../shared/types'
import type { Repos } from '../db/repositories'

export function defaultSettings(isPackaged: boolean): AppSettings {
  return {
    cliPath: null,
    requestRatePerSecond: 2,
    rawRetentionDays: 30,
    demoMode: !isPackaged,
    theme: 'system',
    sidebarCollapsed: false
  }
}

export class SettingsService {
  constructor(
    private readonly repos: Repos,
    private readonly isPackaged: boolean
  ) {}

  get(): AppSettings {
    return this.repos.settings.get(defaultSettings(this.isPackaged))
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const clean: Partial<AppSettings> = {}
    if (patch.cliPath !== undefined) {
      clean.cliPath = patch.cliPath && patch.cliPath.trim() ? patch.cliPath.trim() : null
    }
    if (patch.requestRatePerSecond !== undefined) {
      clean.requestRatePerSecond = Math.min(5, Math.max(1, Math.round(patch.requestRatePerSecond)))
    }
    if (patch.rawRetentionDays !== undefined) {
      clean.rawRetentionDays = Math.max(0, Math.min(3650, Math.round(patch.rawRetentionDays)))
    }
    if (patch.demoMode !== undefined) clean.demoMode = Boolean(patch.demoMode)
    if (patch.theme !== undefined) clean.theme = patch.theme
    if (patch.sidebarCollapsed !== undefined) clean.sidebarCollapsed = Boolean(patch.sidebarCollapsed)
    this.repos.settings.update(clean)
    return this.get()
  }
}
