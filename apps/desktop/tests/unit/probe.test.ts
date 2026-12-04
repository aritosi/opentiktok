import { describe, expect, it } from 'vitest'

import { compareVersions, parseHelpGroups } from '../../src/main/cli/probe'

describe('能力探测', () => {
  it('解析 help 一级命令', () => {
    const groups = parseHelpGroups(`
抖音开放 CLI
  auth              账号与授权
  video             作品
  high-code-avatar  自建 Agent
`)
    expect(groups).toEqual(['auth', 'high-code-avatar', 'video'])
  })

  it('版本比较遵循 1.0.1 基线', () => {
    expect(compareVersions('1.0.1', '1.0.1')).toBe(0)
    expect(compareVersions('1.0.2', '1.0.1')).toBe(1)
    expect(compareVersions('0.9.9', '1.0.1')).toBe(-1)
    expect(compareVersions('v1.10.0', '1.0.1')).toBe(1)
  })
})
