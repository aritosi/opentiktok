import { homedir } from 'node:os'
import { describe, expect, it } from 'vitest'

import { canonicalize } from '../../src/shared/canonical'
import { AppError } from '../../src/shared/errors'
import { parseEnvelope, preserveLargeIntegers } from '../../src/main/cli/parse'
import { redactText, redactValue } from '../../src/main/cli/redact'

describe('JSON 契约解析', () => {
  it('首次解码保留 19 位整数精度', () => {
    const raw = '{"ok":true,"data":{"aweme_id":7412345678901234567,"count":20},"meta":{"schema_version":"1"}}'
    const envelope = parseEnvelope(raw)
    const data = envelope.data as { aweme_id: string; count: number }
    expect(data.aweme_id).toBe('7412345678901234567')
    expect(typeof data.aweme_id).toBe('string')
    expect(data.count).toBe(20)
  })

  it('字符串中的数字与浮点数不被改写', () => {
    const input = '{"a":"7412345678901234567","b":12.5,"c":-7412345678901234567}'
    const output = preserveLargeIntegers(input)
    expect(output).toContain('"7412345678901234567"')
    expect(output).toContain('12.5')
    expect(output).toContain('"-7412345678901234567"')
  })

  it('非 JSON 输出报 CLI_PROTOCOL_ERROR 并保留摘要', () => {
    try {
      parseEnvelope('upgraded and then not json')
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('CLI_PROTOCOL_ERROR')
      expect((error as AppError).details).toMatchObject({ snippet: expect.stringContaining('not json') })
    }
  })

  it('schema_version 不为 1 时拒绝', () => {
    expect(() => parseEnvelope('{"ok":true,"data":{},"meta":{"schema_version":"2"}}')).toThrowError(
      /不支持的 CLI schema/
    )
  })

  it('ok:false 保留错误码与 log_id', () => {
    const envelope = parseEnvelope(
      '{"ok":false,"error":{"code":"WRITE_OUTCOME_UNKNOWN","message":"待确认","retryable":false},"data":{"log_id":"abc"},"meta":{"schema_version":"1"}}'
    )
    expect(envelope.ok).toBe(false)
    expect(envelope.error?.code).toBe('WRITE_OUTCOME_UNKNOWN')
    expect(envelope.logId).toBe('abc')
  })
})

describe('稳定序列化与脱敏', () => {
  it('对象键递归排序，数组保持顺序', () => {
    expect(canonicalize({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}')
    expect(canonicalize({ a: 1, b: undefined })).toBe('{"a":1}')
  })

  it('敏感字段与长文本被脱敏', () => {
    const output = redactValue({
      access_token: 'secret-value',
      nested: { Authorization: 'Bearer abc.def' },
      text: 'x'.repeat(300),
      path: `${homedir()}/media/a.mp4`
    }) as Record<string, unknown>
    expect(output.access_token).toBe('[REDACTED]')
    expect((output.nested as Record<string, unknown>).Authorization).toBe('[REDACTED]')
    expect(String(output.text)).toContain('…')
    expect(String(output.path)).toContain('~')
  })

  it('Bearer 与 token 查询参数被替换', () => {
    expect(redactText('Authorization: Bearer abc.def.ghi')).toContain('[REDACTED]')
    expect(redactText('https://x?access_token=123456789')).toContain('access_token=[REDACTED]')
  })
})
