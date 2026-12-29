import {
  normalizeEndpoint,
  parameterError,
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

export function generationRequest(connection: ConnectionFields, model: ModelDefinition, input: string) {
  const message = parameterError(connection, model)
  if (message) throw new ProviderError(message)
  const { protocol, providerId } = connection
  const endpoint = normalizeEndpoint(connection.baseUrl)
  const { parameters: p, modelId } = model
  const stream = model.capabilities.streaming && p.streaming !== false
  const messages = [{ role: 'user', content: input }]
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
        input,
        max_output_tokens: p.maxOutputTokens,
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
        [completion ? 'max_completion_tokens' : 'max_tokens']: p.maxOutputTokens,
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
      const limit = Math.min(model.maxOutput ?? Infinity, model.contextWindow ?? Infinity)
      return payload('/messages', {
        ...base,
        messages,
        top_k: p.topK,
        stop_sequences: p.stopSequences,
        thinking,
        output_config: p.reasoningEffort ? { effort: p.reasoningEffort } : undefined,
        max_tokens: p.maxOutputTokens ?? Math.min(limit, Math.max(4096, (p.thinkingBudget ?? 0) + 1024)),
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
        contents: [{ role: 'user', parts: [{ text: input }] }],
        generationConfig: {
          temperature: p.temperature,
          maxOutputTokens: p.maxOutputTokens,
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
