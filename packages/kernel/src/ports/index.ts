export interface CommandPort {
  readonly suggestions: readonly { name: string; description: string }[]
  execute(input: string, signal: AbortSignal): string | Promise<string>
}

export interface ModelProvider {
  generate(input: string, signal: AbortSignal): AsyncIterable<string>
}

export interface Ports {
  commands: CommandPort
  model?: ModelProvider
}
