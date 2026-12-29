export interface ModelProvider {
  generate(input: string, signal: AbortSignal): AsyncIterable<string>
}
