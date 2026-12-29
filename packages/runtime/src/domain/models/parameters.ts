import type { ConnectionFields, ModelDefinition, ModelParameters } from './index'

type Range = { min: number; max: number; step: number }
type Parameter = keyof ModelParameters
export type ParameterRules = Partial<Record<Parameter, Range | readonly string[] | true>>
const range = (min: number, max: number, step = 1): Range => ({ min, max, step })

// Both the editor and the outbound adapter use these same constraints.
export function parameterRules(connection: ConnectionFields, model: ModelDefinition): ParameterRules {
  const { protocol, providerId } = connection
  const { capabilities: caps, parameters: p } = model
  const id = model.modelId.toLowerCase()
  const openAI = protocol === 'chat' || protocol === 'responses'
  const anthropic = protocol === 'anthropic'
  const gemini = protocol === 'gemini'
  const deep = providerId === 'deepseek'
  const glm = providerId === 'zai'
  const max = Math.min(model.maxOutput ?? 1_000_000, model.contextWindow ?? 1_000_000)
  const rules: ParameterRules = { maxOutputTokens: range(1, max) }
  if (caps.streaming) rules.streaming = true
  if (caps.reasoning) {
    if (anthropic && /claude-(opus|sonnet)-4-[6-9]/.test(id)) {
      rules.thinkingMode = ['enabled', 'disabled']
      if (p.thinkingMode !== 'disabled') rules.reasoningEffort = ['low', 'medium', 'high']
    } else if (anthropic || (gemini && !/^gemini-3/.test(id))) {
      rules.thinkingMode = gemini && /2\.5-pro/.test(id) ? ['enabled'] : ['enabled', 'disabled']
      if (p.thinkingMode === 'enabled') rules.thinkingBudget = range(anthropic ? 1024 : 128, max)
    } else if (deep || glm) {
      rules.thinkingMode = ['enabled', 'disabled']
      if (deep && id.startsWith('deepseek-v4') && p.thinkingMode !== 'disabled')
        rules.reasoningEffort = ['high', 'xhigh']
    } else {
      rules.reasoningEffort = gemini && id.includes('pro') ? ['low', 'high'] : ['low', 'medium', 'high']
    }
  }
  const reasoningOnly =
    caps.reasoning &&
    ((openAI && !deep && !glm) ||
      (deep && p.thinkingMode !== 'disabled') ||
      (anthropic && p.thinkingMode === 'enabled'))
  const legacyClaude =
    /^claude-(3|(?:sonnet|opus|haiku)-4(?:-|$))/.test(id) && !/claude-(?:opus|sonnet)-4-[7-9]/.test(id)
  if (anthropic) rules.stopSequences = true
  if (!reasoningOnly && (!anthropic || legacyClaude || providerId === 'custom')) {
    rules.temperature = range(0, anthropic || glm ? 1 : 2, 0.01)
    rules.topP = range(0, 1, 0.01)
    if (anthropic || gemini || (protocol === 'chat' && providerId === 'custom')) rules.topK = range(1, 1000)
    if (protocol !== 'responses') rules.stopSequences = true
    if (gemini || (protocol === 'chat' && !glm)) {
      rules.frequencyPenalty = range(-2, 2, 0.01)
      rules.presencePenalty = range(-2, 2, 0.01)
      if (!deep) rules.seed = range(0, 2147483647)
    }
    if (protocol === 'chat' && providerId === 'custom') rules.repetitionPenalty = range(0.01, 2, 0.01)
  }
  if (anthropic && /claude-(opus|sonnet)-4-[5-9]/.test(id)) delete rules.topK
  return rules
}

export function parameterError(connection: ConnectionFields, model: ModelDefinition) {
  const rules = parameterRules(connection, model)
  for (const [key, value] of Object.entries(model.parameters)) {
    if (value === undefined) continue
    const rule = rules[key as Parameter]
    if (!rule) return '当前模型或思考模式不支持参数 ' + key
    if (typeof value === 'number' && rule !== true && 'min' in rule) {
      const { min, max } = rule
      if (value < min || value > max) return key + ' 超出允许范围'
    }
    if (typeof value === 'string' && Array.isArray(rule) && !rule.includes(value)) return key + ' 的选项无效'
  }
  const p = model.parameters
  if (connection.protocol === 'anthropic') {
    if (p.temperature !== undefined && p.topP !== undefined) return 'Claude 的温度和 Top P 只能设置其中一项。'
    if (
      p.thinkingMode === 'enabled' &&
      rules.thinkingBudget &&
      (p.thinkingBudget ?? 1024) >= (p.maxOutputTokens ?? model.maxOutput ?? model.contextWindow ?? 4096)
    ) {
      return '思考预算必须小于最大输出。'
    }
  }
  if (model.maxOutput && model.contextWindow && model.maxOutput > model.contextWindow)
    return '最大输出不能超过上下文窗口。'
}
