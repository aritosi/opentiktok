import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createPaths } from '../../src/main/paths'
import { Logger } from '../../src/main/logging/logger'
import { CliInstaller } from '../../src/main/cli/installer'
import { captureProcess } from '../../src/main/cli/gateway'

const network = process.env.WB_TEST_NETWORK === '1'

describe.skipIf(!network)('官方 CLI 受控安装（网络）', () => {
  it('下载、校验、解压并运行官方 1.0.x', { timeout: 180_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-installer-'))
    const logger = new Logger(join(root, 'logs'))
    const paths = createPaths(root)
    const stages: string[] = []
    try {
      const installer = new CliInstaller({
        paths,
        logger,
        platform: process.platform,
        arch: process.arch,
        onProgress: (progress) => stages.push(progress.stage)
      })
      const state = await installer.install()
      expect(state.version).toMatch(/^1\./)
      expect(state.path).toContain(paths.cliVersions)
      expect(stages).toContain('download')
      expect(stages).toContain('verify')
      expect(stages.at(-1)).toBe('install')
      const version = await captureProcess(state.path, ['--version'], 20_000)
      expect(version.stdout).toContain(state.version)
      expect(installer.managedPath()).toBe(state.path)
    } finally {
      logger.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
})
