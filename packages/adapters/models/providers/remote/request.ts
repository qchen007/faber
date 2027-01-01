import {
  normalizeEndpoint,
  parameterError,
  modelLimits,
  type ConnectionFields,
  type ModelDefinition,
} from '@faber/runtime/domain'

export class ProviderError extends Error {}

export function headers(protocol: ConnectionFields['protocol'], key?: string) {
  const result = new Headers({ 'Content-Type': 'application/json' })
  if (protocol === 'anthropic') result.set('anthropic-version', '2023-06-01')
  if (key) {
    if (protocol === 'gemini') result.set('x-goog-api-key', key)
    else if (protocol === 'anthropic') result.set('x-api-key', key)
    else result.set('Authorization', 'Bearer ' + key)
  }
  return result
}

export type ModelPrompt = string | { input: string; history: { user: string; assistant: string }[] }

export function generationRequest(connection: ConnectionFields, model: ModelDefinition, prompt: ModelPrompt, project = false) {
  const message = parameterError(connection, model)
  if (message) throw new ProviderError(message)
  const { protocol, providerId } = connection
  const endpoint = normalizeEndpoint(connection.baseUrl)
  const { parameters: p, modelId } = model
  const stream = model.capabilities.streaming && p.streaming !== false
  const { input, history } = typeof prompt === 'string' ? { input: prompt, history: [] } : prompt
  const messages = history.flatMap(({ user, assistant }) => [
    { role: 'user', content: user }, { role: 'assistant', content: assistant },
  ])
  messages.push({ role: 'user', content: input })
  const { outputTokens } = modelLimits(model, project)
  const sampling = { temperature: p.temperature, top_p: p.topP }
  const penalties = { frequency_penalty: p.frequencyPenalty, presence_penalty: p.presencePenalty }
  const base = { model: modelId, stream, ...sampling }
  const payload = (path: string, body: unknown) => ({
    url: endpoint + path,
    body: JSON.stringify(body),
    stream,
  })
  switch (protocol) {
    case 'responses':
      return payload('/responses', {
        ...base,
        store: false,
        input: messages,
        max_output_tokens: outputTokens,
        reasoning: p.reasoningEffort ? { effort: p.reasoningEffort } : undefined,
      })
    case 'chat': {
      const completion =
        providerId === 'openai' || (providerId === 'custom' && /^(o[134]|gpt-5)/i.test(modelId))
      return payload('/chat/completions', {
        ...base,
        messages,
        ...penalties,
        seed: p.seed,
        stop: p.stopSequences,
        [completion ? 'max_completion_tokens' : 'max_tokens']: outputTokens,
        top_k: p.topK,
        repetition_penalty: p.repetitionPenalty,
        reasoning_effort: p.reasoningEffort,
        thinking: p.thinkingMode ? { type: p.thinkingMode } : undefined,
      })
    }
    case 'anthropic': {
      const adaptive = /claude-(opus|sonnet)-4-[6-9]/i.test(modelId)
      const thinking =
        p.thinkingMode === 'enabled'
          ? adaptive
            ? { type: 'adaptive' }
            : { type: 'enabled', budget_tokens: p.thinkingBudget ?? 1024 }
          : p.thinkingMode === 'disabled'
            ? { type: 'disabled' }
            : undefined
      return payload('/messages', {
        ...base,
        messages,
        top_k: p.topK,
        stop_sequences: p.stopSequences,
        thinking,
        output_config: p.reasoningEffort ? { effort: p.reasoningEffort } : undefined,
        max_tokens: outputTokens,
      })
    }
    case 'gemini': {
      const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent'
      const thinkingConfig = p.reasoningEffort
        ? { thinkingLevel: p.reasoningEffort.toUpperCase() }
        : p.thinkingMode
          ? { thinkingBudget: p.thinkingMode === 'disabled' ? 0 : (p.thinkingBudget ?? -1) }
          : undefined
      return payload('/models/' + encodeURIComponent(modelId) + ':' + method, {
        contents: messages.map(({ role, content }) => ({
          role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }],
        })),
        generationConfig: {
          temperature: p.temperature,
          maxOutputTokens: outputTokens,
          topP: p.topP,
          topK: p.topK,
          frequencyPenalty: p.frequencyPenalty,
          presencePenalty: p.presencePenalty,
          stopSequences: p.stopSequences,
          seed: p.seed,
          thinkingConfig,
        },
      })
    }
  }
}
