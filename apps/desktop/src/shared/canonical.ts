/**
 * 稳定序列化：对象键按 Unicode 码点升序，UTF-8，无多余空白。
 * 用途：确认单哈希、幂等键、审计 request_hash。
 */
export function canonicalize(value: unknown): string {
  return JSON.stringify(stable(value))
}

function stable(value: unknown): unknown {
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) return value.map((item) => stable(item))
  if (typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
      if (source[key] === undefined) continue
      out[key] = stable(source[key])
    }
    return out
  }
  return value
}

export function stableHashInput(value: unknown): string {
  return canonicalize(value)
}
