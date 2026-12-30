export interface Turn {
  user: string
  assistant: string
}

export interface Prompt {
  input: string
  history: Turn[]
}

interface Candidate extends Turn {
  runId: string
}

interface Limits {
  contextWindow: number
  outputTokens: number
  maxTurns: number
  maxBytes: number
}

const encoder = new TextEncoder()
const bytes = (value: string) => encoder.encode(value).byteLength

// Count message framing separately. A provider-specific tokenizer can replace the estimate.
export function buildContext(input: string, newestFirst: Iterable<Candidate>, limits: Limits,
  count?: (value: string) => number) {
  const { contextWindow, outputTokens, maxTurns, maxBytes } = limits
  const safety = Math.max(32, Math.ceil(contextWindow / 32))
  const available = contextWindow - outputTokens - safety
  const cost = (text: string, length: number) => (count ? count(text) : Math.ceil(length / 2)) + 6
  let size = bytes(input)
  let estimatedTokens = cost(input, size)
  if (estimatedTokens > available || size > maxBytes) return undefined

  const history: Turn[] = []
  const sourceRunIds: string[] = []
  let truncated = false
  for (const { runId, user, assistant } of newestFirst) {
    const question = bytes(user)
    const answer = bytes(assistant)
    const tokens = cost(user, question) + cost(assistant, answer)
    if (history.length >= maxTurns || size + question + answer > maxBytes || estimatedTokens + tokens > available) {
      truncated = true
      break
    }
    estimatedTokens += tokens
    size += question + answer
    history.push({ user, assistant })
    sourceRunIds.push(runId)
  }
  return {
    history: history.reverse(),
    snapshot: { estimatedTokens, contextWindow, truncated, sourceRunIds: sourceRunIds.reverse() },
  }
}
