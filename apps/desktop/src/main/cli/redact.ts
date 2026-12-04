import { homedir } from 'node:os'

const SENSITIVE_KEY = /(access_?token|refresh_?token|authorization|cookie|secret|password|private_?key|credential|voice_ids?|audio_?data|base64)/i
const FULL_REDACT_KEY = /(^|_)(user_json|raw_user|qr_content|token)$/i
const MAX_STRING = 256

export function redactText(input: string): string {
  if (!input) return ''
  let out = input
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/(access_token|refresh_token|authorization|password|secret)=([^&\s"']+)/gi, '$1=[REDACTED]')
    .replace(/(["']?(?:access_token|refresh_token|authorization|cookie|secret|password)["']?\s*[:=]\s*["'])([^"']{4,})(["'])/gi, '$1[REDACTED]$3')
  out = out
    .split('\n')
    .filter((line) => !/[█▀▄■]/.test(line) && !line.trimStart().startsWith('QR image:'))
    .join('\n')
  out = out.replace(/(user_code=)[A-Za-z0-9_-]+/gi, '$1[REDACTED]')
  out = out.split(homedir()).join('~')
  if (out.length > MAX_STRING) out = `${out.slice(0, 64)}…${out.slice(-16)}`
  return out
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactString(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (depth > 6) return '[TRUNCATED]'
  if (Buffer.isBuffer(value)) return `[bytes:${value.length}]`
  if (Array.isArray(value)) {
    const capped = value.slice(0, 50).map((item) => redactValue(item, depth + 1))
    if (value.length > 50) capped.push(`…${value.length - 50} more`)
    return capped
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(key) || FULL_REDACT_KEY.test(key)) {
        out[key] = '[REDACTED]'
      } else if (key === 'qr_image_path') {
        out[key] = typeof item === 'string' ? redactPath(item) : '[REDACTED]'
      } else {
        out[key] = redactValue(item, depth + 1)
      }
    }
    return out
  }
  return String(value)
}

function redactString(value: string): string {
  const trimmed = redactText(value)
  return trimmed
}

export function redactPath(path: string): string {
  return path.split(homedir()).join('~')
}

/** 诊断用：截断到指定字节数（默认 8 KiB）。 */
export function truncateBytes(text: string, limit = 8192): string {
  if (Buffer.byteLength(text) <= limit) return text
  return Buffer.from(text, 'utf8').subarray(0, limit).toString('utf8')
}
