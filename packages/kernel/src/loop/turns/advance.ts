import type { LoopFrame, ModelResponse, NextStep, ToolIntent } from '../../ports/agent'

export function advance(
  frame: LoopFrame,
  now: number,
  response?: ModelResponse,
  limits = { turns: 8, tools: 16 },
): NextStep {
  if (frame.cancelled || now >= frame.deadlineAt) return { kind: 'stop', reason: '已取消或超过时限。' }
  if (response && !response.calls.length) return { kind: 'proposeDelivery', text: response.text }
  if (frame.turns >= limits.turns || frame.tokensLeft <= 0)
    return { kind: 'stop', reason: '已达到运行预算上限。' }
  if (response) return { kind: 'requestTools', calls: response.calls }
  return { kind: 'requestModel', finalOnly: frame.turns === limits.turns - 1 || frame.tools >= limits.tools }
}

export function joinResults(intents: ToolIntent[], results: { id: string; content: string }[]) {
  const mapped = new Map(results.map((r) => [r.id, r.content]))
  if (
    mapped.size !== results.length ||
    mapped.size !== intents.length ||
    new Set(intents.map((c) => c.id)).size !== intents.length
  )
    throw new Error('TOOL_PAIRING')
  return intents.map((c) => {
    const content = mapped.get(c.id)
    if (content === undefined) throw new Error('TOOL_PAIRING')
    return { role: 'tool', tool_call_id: c.id, content }
  })
}

export class ProgressGuard {
  private attempts = new Map<string, { result: string; count: number }>()
  blocked(key: string) {
    return (this.attempts.get(key)?.count ?? 0) >= 2
  }
  observe(key: string, result: string, deny = false) {
    const prev = this.attempts.get(key)
    this.attempts.set(key, { result, count: deny ? 2 : prev?.result === result ? prev.count + 1 : 1 })
  }
}
