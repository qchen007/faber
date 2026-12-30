import type { ModelProvider } from '../../ports'
import type { Turn } from '../../context'

// The caller provides an authorized model. No command dispatch or run state lives here.
export async function runTurn(input: string, model: ModelProvider, signal: AbortSignal, history: Turn[] = []) {
  signal.throwIfAborted()
  let output = ''
  for await (const chunk of model.generate({ input, history }, signal)) {
    signal.throwIfAborted()
    output += chunk
  }
  signal.throwIfAborted()
  return output
}
