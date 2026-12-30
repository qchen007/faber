import type { Prompt } from '../context'

export interface ModelProvider {
  generate(prompt: Prompt, signal: AbortSignal): AsyncIterable<string>
}
