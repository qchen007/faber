import { runTurn, type ModelProvider } from '@faber/kernel'
import { RuntimeHost, type RunStore } from '@faber/runtime'
import { desktopCommands } from './commands'

export function createDesktopHost(store: RunStore, model?: ModelProvider) {
  const infer = model ? (input: string, signal: AbortSignal) => runTurn(input, model, signal) : undefined
  return new RuntimeHost(store, desktopCommands(infer))
}
