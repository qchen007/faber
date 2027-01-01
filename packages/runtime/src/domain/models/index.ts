import { z } from 'zod'

export const protocols = {
  chat: 'OpenAI Chat Completions',
  responses: 'OpenAI Responses',
  anthropic: 'Anthropic Messages',
  gemini: 'Gemini Native',
}
export type ModelProtocol = keyof typeof protocols
export const providers = {
  openai: { name: 'OpenAI', urls: ['https://api.openai.com/v1'], protocols: ['responses', 'chat'] },
  anthropic: { name: 'Anthropic · Claude', urls: ['https://api.anthropic.com/v1'], protocols: ['anthropic'] },
  google: {
    name: 'Google Gemini',
    urls: ['https://generativelanguage.googleapis.com/v1beta'],
    protocols: ['gemini'],
  },
  deepseek: { name: 'DeepSeek', urls: ['https://api.deepseek.com'], protocols: ['chat'] },
  zai: {
    name: 'Z.AI · 智谱',
    urls: ['https://api.z.ai/api/paas/v4', 'https://open.bigmodel.cn/api/paas/v4'],
    protocols: ['chat'],
  },
  custom: { name: '自定义', urls: [''], protocols: ['chat', 'responses', 'anthropic', 'gemini'] },
} as const
export type ProviderId = keyof typeof providers

export function normalizeEndpoint(raw: string) {
  const url = new URL(raw.trim())
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    url.username ||
    url.password ||
    /[?#\\]/.test(raw)
  )
    throw new Error('无效的服务地址')
  return url.href.replace(/\/+$/, '')
}

const name = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const remoteId = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[\w][\w.:@/+-]*$/)
  .refine((s) => !s.includes('..'))
export const connectionFields = z.strictObject({
  id: z.uuid(),
  providerId: z.enum(['openai', 'anthropic', 'google', 'deepseek', 'zai', 'custom']),
  name,
  protocol: z.enum(['chat', 'responses', 'anthropic', 'gemini']),
  baseUrl: z
    .string()
    .trim()
    .max(512)
    .refine((raw) => {
      try {
        normalizeEndpoint(raw)
        return true
      } catch {
        return false
      }
    }),
  enabled: z.boolean(),
})
export type ConnectionFields = z.infer<typeof connectionFields>
export const modelParameters = z.strictObject({
  streaming: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.int().positive().max(1_000_000).optional(),
  topP: z.number().min(0).max(1).optional(),
  topK: z.int().positive().max(1000).optional(),
  frequencyPenalty: z.number().min(-2).max(2).optional(),
  presencePenalty: z.number().min(-2).max(2).optional(),
  repetitionPenalty: z.number().min(0.01).max(2).optional(),
  seed: z.int().min(0).max(2147483647).optional(),
  stopSequences: z.array(z.string().min(1).max(100)).min(1).max(4).optional(),
  thinkingMode: z.enum(['enabled', 'disabled']).optional(),
  reasoningEffort: z.enum(['low', 'medium', 'high', 'xhigh']).optional(),
  thinkingBudget: z.int().positive().max(1_000_000).optional(),
})
export type ModelParameters = z.infer<typeof modelParameters>
export const capabilityNames = {
  text: '文本',
  streaming: '流式',
  reasoning: '推理',
  vision: '视觉',
  tools: '工具',
  structuredOutput: '结构化输出',
} as const
export const modelDefinition = z.strictObject({
  id: z.uuid(),
  modelId: remoteId,
  displayName: name,
  enabled: z.boolean(),
  source: z.enum(['manual', 'discovered']),
  contextWindow: z.int().positive().max(100_000_000).optional(),
  maxOutput: z.int().positive().max(1_000_000).optional(),
  capabilities: z.strictObject({
    text: z.boolean(),
    streaming: z.boolean(),
    reasoning: z.boolean(),
    vision: z.boolean(),
    tools: z.boolean(),
    structuredOutput: z.boolean(),
  }),
  parameters: modelParameters,
})
export type ModelDefinition = z.infer<typeof modelDefinition>
export const connectionView = connectionFields.extend({
  revision: z.int().positive(),
  models: z.array(modelDefinition).max(2000),
  credential: z.enum(['none', 'saved', 'session', 'unavailable']),
})
export type ModelConnection = z.infer<typeof connectionView>
export const modelCatalog = z.strictObject({
  connections: z.array(connectionView).max(100),
  defaultId: z.uuid().nullable(),
  canEncrypt: z.boolean(),
  warning: z.string().optional(),
})
export type ModelCatalog = z.infer<typeof modelCatalog>

// A run pins only this non-secret reference. Budget limits are sent separately to the worker.
export const modelRef = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid(),
  revision: z.int().positive(),
  name,
})
export type ModelRef = z.infer<typeof modelRef>

export const modelRoute = z.strictObject({
  tools:z.boolean().optional(),
  ref: modelRef,
  contextWindow: z.int().positive(),
  outputTokens: z.int().positive(),
  projectOutputTokens: z.int().positive().optional(),
})
export type ModelRoute = z.infer<typeof modelRoute>

// The worker and the provider must reserve the same space, including thinking tokens.
export function modelLimits(model: ModelDefinition, project = false) {
  const contextWindow = model.contextWindow ?? 8192
  const p = model.parameters
  // Project messages also need space for tool schemas, file excerpts and tool responses.
  const share = Math.floor(contextWindow / (project ? 5 : 2))
  const automatic = Math.max(Math.min(4096, share), p.thinkingBudget ? p.thinkingBudget + 1024 : 1)
  const outputTokens = p.maxOutputTokens ?? Math.min(model.maxOutput ?? Infinity, automatic)
  return { contextWindow, outputTokens }
}

export function usable(connection: ModelConnection, model: ModelDefinition) {
  return (
    connection.enabled &&
    model.enabled &&
    model.capabilities.text &&
    (connection.credential === 'session' ||
      connection.credential === 'saved' ||
      (connection.providerId === 'custom' && connection.credential === 'none'))
  )
}

export function selectedModel(catalog: ModelCatalog, id = catalog.defaultId) {
  for (const connection of catalog.connections) {
    const model = connection.models.find((m) => m.id === id)
    if (model) return { connection, model, ready: usable(connection, model) }
  }
}

export function createModel(modelId: string, source: ModelDefinition['source'] = 'manual'): ModelDefinition {
  const id = modelId.toLowerCase()
  const text =
    !/(embedding|rerank|moderation|tts|transcribe|whisper|imagen|image-generation|dall-e|gpt-image|sora-|realtime)/.test(
      id,
    )
  return {
    id: crypto.randomUUID(),
    modelId,
    displayName: modelId.slice(0, 128),
    source,
    enabled: source === 'manual' && text,
    capabilities: {
      text,
      streaming: text,
      reasoning:
        /^(o[134]|gpt-5|deepseek-(reasoner|v4)|glm-(4\.[5-9]|5)|gemini-(2\.5|3)|claude-(3-7|\w+-4))/.test(id),
      vision: /^(gpt-4o|gpt-4\.1|gpt-5|claude-|gemini-|glm-.*v)/.test(id),
      tools: /^(gpt-4|gpt-5|claude-|gemini-|deepseek-chat|glm-)/.test(id),
      structuredOutput: /^(gpt-4o|gpt-4\.1|gpt-5|gemini-)/.test(id),
    },
    parameters: {},
  }
}

export * from './parameters'
