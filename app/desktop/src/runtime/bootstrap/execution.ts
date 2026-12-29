import { runTurn, type ModelProvider } from '@faber/kernel'
import { RuntimeHost, type RunStore, type Infer, type ModelRef, type Run } from '@faber/runtime'
import { desktopCommands } from './commands'

export function createDesktopHost(store: RunStore, model?: ModelProvider | ((run?: Run) => ModelProvider),
  currentModel?: () => ModelRef | undefined) {
  const infer: Infer | undefined = model ? (input, signal, run) =>
    runTurn(input, typeof model === 'function' ? model(run) : model, signal) : undefined
  const executor = desktopCommands(infer)
  executor.currentModel = currentModel
  return new RuntimeHost(store, executor)
}
