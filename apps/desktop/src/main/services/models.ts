import { safeStorage } from 'electron'

import { AppError } from '../../shared/errors'
import type {
  ModelConfigInput,
  ModelConfigSummary,
  ModelTestResult
} from '../../shared/types'
import type { Repos } from '../db/repositories'
import { chat, listModels } from '../agent/providers'

export interface ResolvedModel {
  id: string
  provider: string
  label: string
  baseUrl: string
  model: string
  apiKey: string
  tools: boolean
}

export class ModelService {
  constructor(
    private readonly deps: {
      repos: Repos
      workspaceId: () => string
    }
  ) {}

  list(): ModelConfigSummary[] {
    return this.deps.repos.models.list(this.deps.workspaceId())
  }

  defaultId(): string | null {
    return this.list().find((model) => model.isDefault)?.id ?? this.list()[0]?.id ?? null
  }

  save(input: ModelConfigInput): ModelConfigSummary {
    let keyCipher: string | undefined
    let keyHint: string | null | undefined
    if (input.apiKey !== undefined && input.apiKey.trim()) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new AppError('KEYCHAIN_UNAVAILABLE', '系统安全凭据存储不可用，暂不能保存 API Key')
      }
      keyCipher = safeStorage.encryptString(input.apiKey.trim()).toString('base64')
      keyHint = `••••${input.apiKey.trim().slice(-4)}`
    }
    const existing = input.id ? this.deps.repos.models.getRow(input.id) : null
    if (input.id && !existing) throw new AppError('NOT_FOUND', '模型配置不存在')
    if (!input.id && !keyCipher) throw new AppError('INVALID_ARGUMENT', '请填写 API Key')
    const isDefault = input.isDefault ?? !this.defaultId()
    return this.deps.repos.models.save({
      workspaceId: this.deps.workspaceId(),
      provider: input.provider,
      label: input.label,
      baseUrl: input.baseUrl,
      model: input.model,
      isDefault,
      tools: input.tools ?? true,
      ...(keyCipher !== undefined ? { keyCipher } : {}),
      ...(keyHint !== undefined ? { keyHint } : {})
    })
  }

  remove(id: string): void {
    this.deps.repos.models.remove(id, this.deps.workspaceId())
  }

  resolve(id?: string): ResolvedModel {
    const summary = id
      ? this.list().find((model) => model.id === id)
      : this.list().find((model) => model.isDefault) ?? this.list()[0]
    if (!summary) throw new AppError('MODEL_REQUIRED', '请先在设置中配置 AI 模型')
    const row = this.deps.repos.models.getRow(summary.id)
    if (!row) throw new AppError('NOT_FOUND', '模型配置不存在')
    let apiKey = ''
    const cipher = row.key_cipher
    if (typeof cipher === 'string' && cipher) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new AppError('KEYCHAIN_UNAVAILABLE', '系统安全凭据存储不可用，无法读取 API Key')
      }
      try {
        apiKey = safeStorage.decryptString(Buffer.from(cipher, 'base64'))
      } catch {
        throw new AppError('KEYCHAIN_UNAVAILABLE', 'API Key 无法解密，请重新保存')
      }
    }
    return {
      id: summary.id,
      provider: summary.provider,
      label: summary.label,
      baseUrl: summary.baseUrl,
      model: summary.model,
      apiKey,
      tools: summary.tools
    }
  }

  async test(id: string): Promise<ModelTestResult> {
    const model = this.resolve(id)
    const started = Date.now()
    let availableModels: string[] = []
    try {
      availableModels = await listModels({
        provider: model.provider,
        baseUrl: model.baseUrl,
        apiKey: model.apiKey,
        signal: AbortSignal.timeout(20_000)
      })
    } catch {
      availableModels = []
    }
    try {
      let toolSupported = false
      const response = await chat({
        ...model,
        messages: [
          {
            role: 'system',
            content: 'You are a connection test. Use the provided ping tool exactly once.'
          },
          { role: 'user', content: 'Call ping with value "ok".' }
        ],
        tools: [
          {
            name: 'ping',
            description: 'Connection test tool',
            parameters: {
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value']
            }
          }
        ],
        signal: AbortSignal.timeout(30_000)
      })
      toolSupported = response.toolCalls.some((call) => call.name === 'ping')
      const latencyMs = Date.now() - started
      const message = toolSupported ? '连接正常，已检测到工具调用能力' : '连接正常；该模型未返回工具调用，Agent 将无法执行多步骤任务'
      this.deps.repos.models.markTest(id, true, null)
      return { ok: true, message, latencyMs, tools: toolSupported, ...(availableModels.length > 0 ? { models: availableModels } : {}) }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.deps.repos.models.markTest(id, false, message)
      return {
        ok: false,
        message,
        latencyMs: Date.now() - started,
        tools: false,
        ...(availableModels.length > 0 ? { models: availableModels } : {})
      }
    }
  }
}
