import type { ModelProvider } from '../../ports'

// The caller provides an authorized model. No command dispatch or run state lives here.
export async function runTurn(input: string, model: ModelProvider, signal: AbortSignal) {
  signal.throwIfAborted()
  let output = ''
  for await (const chunk of model.generate(input, signal)) {
    signal.throwIfAborted()
    output += chunk
  }
  signal.throwIfAborted()
  return output
}
