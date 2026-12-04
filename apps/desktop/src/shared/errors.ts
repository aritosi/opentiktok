export type ErrorCode =
  | 'CLI_NOT_FOUND'
  | 'CLI_INSTALL_FAILED'
  | 'CLI_CHECKSUM_MISMATCH'
  | 'CLI_VERSION_UNSUPPORTED'
  | 'CLI_PROTOCOL_ERROR'
  | 'CLI_SCHEMA_UNSUPPORTED'
  | 'CLI_PROCESS_FAILED'
  | 'CLI_TIMEOUT'
  | 'CLI_CANCELED'
  | 'AUTH_REQUIRED'
  | 'AUTH_REFRESH_FAILED'
  | 'AUTH_DEVICE_UNAVAILABLE'
  | 'INVALID_ARGUMENT'
  | 'REQUEST_TIMEOUT'
  | 'REQUEST_CANCELED'
  | 'WRITE_OUTCOME_UNKNOWN'
  | 'INVALID_RESPONSE'
  | 'API_ERROR'
  | 'AGREEMENT_REQUIRED'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_EXPIRED'
  | 'APPROVAL_MISMATCH'
  | 'PRECONDITION_FAILED'
  | 'FILE_INVALID'
  | 'ZIP_INVALID'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'DB_READ_ONLY'
  | 'INTERNAL'
  | 'UNTRUSTED_FRAME'
  | 'SCOPE_MISSING'
  | 'MODEL_REQUIRED'
  | 'MODEL_HTTP'
  | 'KEYCHAIN_UNAVAILABLE'

export interface ErrorDto {
  code: ErrorCode
  message: string
  details?: unknown
  retryable?: boolean
  logId?: string
}

const MESSAGES: Record<ErrorCode, string> = {
  CLI_NOT_FOUND: '未找到抖音连接组件',
  CLI_INSTALL_FAILED: '连接组件安装失败',
  CLI_CHECKSUM_MISMATCH: '连接组件校验失败',
  CLI_VERSION_UNSUPPORTED: 'CLI 版本过低，写操作已禁用',
  CLI_PROTOCOL_ERROR: 'CLI 输出无法解析',
  CLI_SCHEMA_UNSUPPORTED: 'CLI 协议版本不兼容',
  CLI_PROCESS_FAILED: 'CLI 进程异常退出',
  CLI_TIMEOUT: 'CLI 执行超时',
  CLI_CANCELED: '执行已取消',
  AUTH_REQUIRED: '登录已失效，请重新扫码',
  AUTH_REFRESH_FAILED: '登录续期失败',
  AUTH_DEVICE_UNAVAILABLE: '当前设备无法完成抖音设备校验',
  INVALID_ARGUMENT: '参数不合法',
  REQUEST_TIMEOUT: '请求超时',
  REQUEST_CANCELED: '请求已取消',
  WRITE_OUTCOME_UNKNOWN: '暂时无法确认是否成功',
  INVALID_RESPONSE: '服务返回无法解析',
  API_ERROR: '抖音服务返回错误',
  AGREEMENT_REQUIRED: '需要先阅读并同意服务协议',
  APPROVAL_REQUIRED: '请先确认本次操作',
  APPROVAL_EXPIRED: '确认已过期，请重新确认',
  APPROVAL_MISMATCH: '内容已变更，请重新确认',
  PRECONDITION_FAILED: '前置条件不满足',
  FILE_INVALID: '文件不符合要求',
  ZIP_INVALID: '代码包不符合要求',
  RATE_LIMITED: '操作过于频繁',
  NOT_FOUND: '未找到对应记录',
  DB_READ_ONLY: '数据库处于只读模式',
  INTERNAL: '应用内部错误',
  UNTRUSTED_FRAME: '来源不受信任',
  SCOPE_MISSING: '该功能需要重新授权',
  MODEL_REQUIRED: '请先配置 AI 模型',
  MODEL_HTTP: '模型服务调用失败',
  KEYCHAIN_UNAVAILABLE: '系统安全存储不可用'
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly details?: unknown
  readonly retryable: boolean
  readonly logId?: string

  constructor(
    code: ErrorCode,
    message?: string,
    options: { details?: unknown; retryable?: boolean; logId?: string } = {}
  ) {
    super(message ?? MESSAGES[code])
    this.name = 'AppError'
    this.code = code
    this.retryable = options.retryable ?? false
    if (options.details !== undefined) this.details = options.details
    if (options.logId !== undefined) this.logId = options.logId
  }
}

export function messageFor(code: ErrorCode): string {
  return MESSAGES[code]
}

export function toErrorDto(error: unknown): ErrorDto {
  if (error instanceof AppError) {
    const dto: ErrorDto = { code: error.code, message: error.message, retryable: error.retryable }
    if (error.details !== undefined) dto.details = error.details
    if (error.logId !== undefined) dto.logId = error.logId
    return dto
  }
  const message = error instanceof Error ? error.message : String(error)
  return { code: 'INTERNAL', message, retryable: false }
}

/** 只读重试只允许在未收到任何响应时进行。 */
export function isUnknownWriteOutcome(code: ErrorCode | string): boolean {
  return (
    code === 'WRITE_OUTCOME_UNKNOWN' ||
    code === 'REQUEST_TIMEOUT' ||
    code === 'CLI_TIMEOUT' ||
    code === 'REQUEST_CANCELED' ||
    code === 'CLI_CANCELED' ||
    code === 'CLI_PROCESS_FAILED' ||
    code === 'INVALID_RESPONSE'
  )
}

export function friendlyMessage(error: { code?: string; message: string }): string {
  if (error.code && error.code in MESSAGES) {
    const base = MESSAGES[error.code as ErrorCode]
    return error.message && error.message !== base ? `${base}：${error.message}` : base
  }
  return error.message
}
