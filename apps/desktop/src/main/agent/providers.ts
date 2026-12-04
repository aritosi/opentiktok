import { AppError } from '../../shared/errors'

export interface ProviderMessageToolCall {
  id: string
  name: string
  arguments: string
}

export type ProviderContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; data: string }

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | ProviderContentPart[]
  toolCalls?: ProviderMessageToolCall[]
  toolCallId?: string
  toolName?: string
}

export interface ToolSchema {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ModelRequest {
  provider: string
  baseUrl: string
  model: string
  apiKey: string
  messages: ProviderMessage[]
  tools: ToolSchema[]
  signal?: AbortSignal
  onDelta?: (delta: string) => void
}

export interface ModelUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface ModelResponse {
  content: string
  toolCalls: ProviderMessageToolCall[]
  usage: ModelUsage
}

function readUsage(value: unknown): Partial<ModelUsage> {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const prompt = Number(record.prompt_tokens ?? record.input_tokens ?? 0)
  const completion = Number(record.completion_tokens ?? record.output_tokens ?? 0)
  const total = Number(record.total_tokens ?? prompt + completion)
  return {
    ...(Number.isFinite(prompt) ? { promptTokens: prompt } : {}),
    ...(Number.isFinite(completion) ? { completionTokens: completion } : {}),
    ...(Number.isFinite(total) ? { totalTokens: total } : {})
  }
}

function errorText(status: number, body: string): string {
  const trimmed = body.trim().slice(0, 600)
  return trimmed ? `模型服务返回 HTTP ${status}：${trimmed}` : `模型服务返回 HTTP ${status}`
}

async function readSse(
  response: Response,
  onEvent: (payload: Record<string, unknown>) => void
): Promise<void> {
  if (!response.body) throw new AppError('MODEL_HTTP', '模型服务没有返回流式响应')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? ''
    for (const block of blocks) {
      for (const line of block.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const payload = trimmed.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        try {
          onEvent(JSON.parse(payload) as Record<string, unknown>)
        } catch {
          // 忽略无法解析的心跳/注释
        }
      }
    }
  }
}

async function chatOpenAI(request: ModelRequest): Promise<ModelResponse> {
  const url = request.baseUrl.endsWith('/chat/completions')
    ? request.baseUrl
    : `${request.baseUrl.replace(/\/+$/, '')}/chat/completions`
  const body = {
    model: request.model,
    messages: request.messages.map((message) => {
      if (message.role === 'tool') {
        return { role: 'tool', tool_call_id: message.toolCallId, content: message.content }
      }
      if (message.role === 'assistant' && message.toolCalls?.length) {
        return {
          role: 'assistant',
          content: typeof message.content === 'string' ? message.content || null : message.content,
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: call.arguments }
          }))
        }
      }
      return {
        role: message.role,
        content:
          typeof message.content === 'string'
            ? message.content
            : message.content.map((part) =>
                part.type === 'text'
                  ? { type: 'text', text: part.text }
                  : { type: 'image_url', image_url: { url: `data:${part.mimeType};base64,${part.data}` } }
              )
      }
    }),
    ...(request.tools.length > 0
      ? {
          tools: request.tools.map((tool) => ({
            type: 'function',
            function: { name: tool.name, description: tool.description, parameters: tool.parameters }
          })),
          tool_choice: 'auto'
        }
      : {}),
    stream: true,
    stream_options: { include_usage: true },
    temperature: 0.4
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${request.apiKey}`
    },
    body: JSON.stringify(body),
    ...(request.signal ? { signal: request.signal } : {})
  })
  if (!response.ok) throw new AppError('MODEL_HTTP', errorText(response.status, await response.text()))

  let content = ''
  const calls = new Map<number, ProviderMessageToolCall>()
  const usage: ModelUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  await readSse(response, (event) => {
    if (event.error) {
      const payload = event.error as Record<string, unknown>
      throw new AppError('MODEL_HTTP', String(payload.message ?? '模型流返回错误'))
    }
    if (event.usage) Object.assign(usage, readUsage(event.usage))
    const choices = Array.isArray(event.choices) ? event.choices : []
    const delta = choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>).delta : null
    if (!delta || typeof delta !== 'object') return
    const record = delta as Record<string, unknown>
    if (typeof record.content === 'string' && record.content) {
      content += record.content
      request.onDelta?.(record.content)
    }
    const toolCalls = Array.isArray(record.tool_calls) ? record.tool_calls : []
    for (const item of toolCalls) {
      if (!item || typeof item !== 'object') continue
      const call = item as Record<string, unknown>
      const index = Number(call.index ?? 0)
      const current = calls.get(index) ?? { id: '', name: '', arguments: '' }
      const fn = call.function && typeof call.function === 'object' ? (call.function as Record<string, unknown>) : {}
      if (typeof call.id === 'string' && call.id) current.id = call.id
      if (typeof fn.name === 'string' && fn.name) current.name = fn.name
      if (typeof fn.arguments === 'string') current.arguments += fn.arguments
      calls.set(index, current)
    }
  })
  return { content, toolCalls: [...calls.values()].filter((call) => call.name), usage }
}

function anthropicMessages(
  messages: ProviderMessage[]
): { system: string; messages: { role: 'user' | 'assistant'; content: unknown }[] } {
  const system = messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n')
  const out: { role: 'user' | 'assistant'; content: unknown }[] = []
  for (const message of messages) {
    if (message.role === 'system') continue
    if (message.role === 'tool') {
      const block = {
        type: 'tool_result',
        tool_use_id: message.toolCallId,
        content: typeof message.content === 'string' ? message.content : ''
      }
      const last = out[out.length - 1]
      if (last && last.role === 'user' && Array.isArray(last.content)) {
        last.content.push(block)
      } else {
        out.push({ role: 'user', content: [block] })
      }
      continue
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      const blocks: unknown[] = []
      if (message.content) blocks.push({ type: 'text', text: message.content })
      for (const call of message.toolCalls) {
        let input: Record<string, unknown> = {}
        try {
          const parsed = JSON.parse(call.arguments || '{}')
          if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>
        } catch {
          input = {}
        }
        blocks.push({ type: 'tool_use', id: call.id, name: call.name, input })
      }
      out.push({ role: 'assistant', content: blocks })
      continue
    }
    if (Array.isArray(message.content)) {
      out.push({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: message.content.map((part) =>
          part.type === 'text'
            ? { type: 'text', text: part.text }
            : { type: 'image', source: { type: 'base64', media_type: part.mimeType, data: part.data } }
        )
      })
      continue
    }
    out.push({ role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content })
  }
  return { system, messages: out }
}

async function chatAnthropic(request: ModelRequest): Promise<ModelResponse> {
  const url = request.baseUrl.endsWith('/messages')
    ? request.baseUrl
    : `${request.baseUrl.replace(/\/+$/, '')}/messages`
  const converted = anthropicMessages(request.messages)
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': request.apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: request.model,
      max_tokens: 4096,
      system: converted.system || undefined,
      messages: converted.messages,
      ...(request.tools.length > 0
        ? {
            tools: request.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.parameters
            }))
          }
        : {}),
      stream: true
    }),
    ...(request.signal ? { signal: request.signal } : {})
  })
  if (!response.ok) throw new AppError('MODEL_HTTP', errorText(response.status, await response.text()))

  let content = ''
  const calls = new Map<number, ProviderMessageToolCall>()
  const usage: ModelUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  await readSse(response, (event) => {
    const type = String(event.type ?? '')
    if (type === 'error') {
      const payload = event.error && typeof event.error === 'object' ? (event.error as Record<string, unknown>) : {}
      throw new AppError('MODEL_HTTP', String(payload.message ?? '模型流返回错误'))
    }
    if (type === 'message_start') {
      const message = event.message && typeof event.message === 'object' ? (event.message as Record<string, unknown>) : {}
      Object.assign(usage, readUsage(message.usage))
    }
    if (type === 'message_delta' && event.usage) {
      const delta = readUsage(event.usage)
      usage.completionTokens = delta.completionTokens ?? usage.completionTokens
      usage.totalTokens = usage.promptTokens + usage.completionTokens
    }
    if (type === 'content_block_start') {
      const index = Number(event.index ?? 0)
      const block = event.content_block && typeof event.content_block === 'object'
        ? (event.content_block as Record<string, unknown>)
        : {}
      if (block.type === 'tool_use') {
        calls.set(index, {
          id: String(block.id ?? ''),
          name: String(block.name ?? ''),
          arguments: ''
        })
      }
    }
    if (type === 'content_block_delta') {
      const index = Number(event.index ?? 0)
      const delta = event.delta && typeof event.delta === 'object' ? (event.delta as Record<string, unknown>) : {}
      if (delta.type === 'text_delta' && typeof delta.text === 'string') {
        content += delta.text
        request.onDelta?.(delta.text)
      }
      if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
        const current = calls.get(index)
        if (current) current.arguments += delta.partial_json
      }
    }
  })
  return { content, toolCalls: [...calls.values()].filter((call) => call.name), usage }
}

export async function chat(request: ModelRequest): Promise<ModelResponse> {
  if (request.provider === 'anthropic') return chatAnthropic(request)
  return chatOpenAI(request)
}

export async function listModels(input: {
  provider: string
  baseUrl: string
  apiKey: string
  signal?: AbortSignal
}): Promise<string[]> {
  const url = input.provider === 'anthropic'
    ? `${input.baseUrl.replace(/\/+$/, '')}/models`
    : input.baseUrl.endsWith('/models')
      ? input.baseUrl
      : `${input.baseUrl.replace(/\/+$/, '')}/models`
  const response = await fetch(url, {
    headers: input.provider === 'anthropic'
      ? { 'x-api-key': input.apiKey, 'anthropic-version': '2023-06-01' }
      : { Authorization: `Bearer ${input.apiKey}` },
    ...(input.signal ? { signal: input.signal } : {})
  })
  if (!response.ok) throw new AppError('MODEL_HTTP', errorText(response.status, await response.text()))
  const payload = (await response.json()) as Record<string, unknown>
  const data = Array.isArray(payload.data) ? payload.data : []
  return data
    .map((item) => (item && typeof item === 'object' ? String((item as Record<string, unknown>).id ?? '') : ''))
    .filter(Boolean)
}
