import { modelLimits, type ConnectionFields, type ModelDefinition } from '@faber/runtime/domain'
import { generationRequest, ProviderError } from '../providers/remote/request'

export interface ChatInput {
  project?: boolean
  messages: Record<string, unknown>[]
  tools: Record<string, unknown>[]
}
export function prepareRequest(connection: ConnectionFields, model: ModelDefinition, input: ChatInput) {
  if (connection.protocol !== 'chat' || !model.capabilities.tools)
    throw new ProviderError('Agent 需要支持原生工具的 Chat Completions 模型。')
  const base = generationRequest(connection, model, '', input.project)
  const raw = JSON.parse(base.body)
  raw.messages = input.messages
  if (input.tools.length) raw.tools = input.tools
  else raw.tool_choice = 'none'
  const body = JSON.stringify(raw)
  const { contextWindow, outputTokens } = modelLimits(model, input.project)
  const estimate = Buffer.byteLength(body) + input.messages.length * 8
  if (estimate + outputTokens + Math.ceil(contextWindow / 32) > contextWindow)
    throw new ProviderError('请求超出模型窗口，请缩小资料范围。')
  return { ...base, body, estimate, outputTokens }
}
