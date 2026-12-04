import { AppError } from '../../shared/errors'

export interface CliEnvelope<T = unknown> {
  ok: boolean
  data: T
  error: { code: string; message: string; retryable?: boolean; details?: unknown } | null
  meta: { schema_version?: string; [key: string]: unknown }
  logId: string | null
}

const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/

/**
 * 在第一次 JSON 解码前，把超出安全整数范围的整数字面量转成 JSON 字符串，
 * 保证 int64 作品/评论 ID 不发生精度丢失。
 */
export function preserveLargeIntegers(text: string): string {
  let out = ''
  let i = 0
  let inString = false
  while (i < text.length) {
    const ch = text[i]!
    if (inString) {
      out += ch
      if (ch === '\\') {
        const next = text[i + 1]
        if (next !== undefined) {
          out += next
          i += 2
          continue
        }
      } else if (ch === '"') {
        inString = false
      }
      i += 1
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      i += 1
      continue
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const rest = text.slice(i)
      const match = JSON_NUMBER.exec(rest)
      if (match) {
        const token = match[0]
        const isInteger = !token.includes('.') && !token.includes('e') && !token.includes('E')
        if (isInteger) {
          const big = BigInt(token)
          if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < BigInt(Number.MIN_SAFE_INTEGER)) {
            out += `"${token}"`
            i += token.length
            continue
          }
        }
        out += token
        i += token.length
        continue
      }
    }
    out += ch
    i += 1
  }
  return out
}

export function parseEnvelope(stdout: string): CliEnvelope {
  const trimmed = stdout.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    throw new AppError('CLI_PROTOCOL_ERROR', 'CLI 输出不是单个 JSON 对象', {
      details: { snippet: trimmed.slice(0, 8192) }
    })
  }
  let raw: unknown
  try {
    raw = JSON.parse(preserveLargeIntegers(trimmed))
  } catch (error) {
    throw new AppError('CLI_PROTOCOL_ERROR', 'CLI 输出 JSON 无法解析', {
      details: { snippet: trimmed.slice(0, 8192), cause: String(error) }
    })
  }
  if (typeof raw !== 'object' || raw === null) {
    throw new AppError('CLI_PROTOCOL_ERROR', 'CLI 输出不是 JSON 对象', {
      details: { snippet: trimmed.slice(0, 8192) }
    })
  }
  const record = raw as Record<string, unknown>
  if (typeof record.ok !== 'boolean') {
    throw new AppError('CLI_PROTOCOL_ERROR', 'CLI 输出缺少 ok 字段', {
      details: { snippet: trimmed.slice(0, 8192) }
    })
  }
  const meta =
    typeof record.meta === 'object' && record.meta !== null
      ? (record.meta as Record<string, unknown>)
      : {}
  const schemaVersion = typeof meta.schema_version === 'string' ? meta.schema_version : undefined
  if (schemaVersion !== undefined && schemaVersion !== '1') {
    throw new AppError('CLI_SCHEMA_UNSUPPORTED', `不支持的 CLI schema：${schemaVersion}`, {
      details: { schemaVersion }
    })
  }
  const error =
    typeof record.error === 'object' && record.error !== null
      ? (record.error as CliEnvelope['error'])
      : null
  const data = record.data ?? {}
  const logId =
    pickString(data, ['log_id', 'logId']) ??
    pickString(meta, ['log_id', 'logId']) ??
    pickString(error, ['log_id', 'logId']) ??
    pickString(record, ['log_id', 'logId'])

  return {
    ok: record.ok,
    data,
    error,
    meta: meta as CliEnvelope['meta'],
    logId
  }
}

function pickString(value: unknown, keys: string[]): string | null {
  if (typeof value !== 'object' || value === null) return null
  for (const key of keys) {
    const item = (value as Record<string, unknown>)[key]
    if (typeof item === 'string' && item.length > 0) return item
    if (typeof item === 'number') return String(item)
  }
  return null
}

export function envelopeError(envelope: CliEnvelope): AppError {
  const code = envelope.error?.code ?? 'API_ERROR'
  const message = envelope.error?.message ?? '抖音服务返回错误'
  const retryable = envelope.error?.retryable === true
  const known = [
    'INVALID_ARGUMENT',
    'AUTH_REQUIRED',
    'AUTH_REFRESH_FAILED',
    'AUTH_DEVICE_UNAVAILABLE',
    'AGREEMENT_REQUIRED',
    'REQUEST_TIMEOUT',
    'REQUEST_CANCELED',
    'WRITE_OUTCOME_UNKNOWN',
    'INVALID_RESPONSE',
    'API_ERROR'
  ]
  const appCode = known.includes(code) ? (code as AppError['code']) : 'API_ERROR'
  return new AppError(appCode, message, {
    retryable,
    details: envelope.error?.details,
    ...(envelope.logId ? { logId: envelope.logId } : {})
  })
}

export function expectOk<T = unknown>(envelope: CliEnvelope): T {
  if (!envelope.ok) throw envelopeError(envelope)
  return envelope.data as T
}
