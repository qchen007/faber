import { buildContext, runTurn, type ModelProvider } from '@faber/kernel'
import {
  RuntimeHost,
  maxHistoryTurns,
  maxPromptBytes,
  type RunStore,
  type Infer,
  type Executor,
  type Run,
} from '@faber/runtime'
import { desktopCommands } from './commands'

export function createDesktopHost(
  store: RunStore,
  model?: ModelProvider | ((run?: Run, sessionId?: string) => ModelProvider),
  currentModel?: Executor['currentModel'],
  agent?: Executor['agent'],
) {
  const infer: Infer | undefined = model
    ? (input, signal, run, prompt) =>
        runTurn(
          input,
          typeof model === 'function' ? model(run, prompt?.sessionId) : model,
          signal,
          prompt?.history,
        )
    : undefined
  const executor = desktopCommands(infer)
  executor.agent = agent
  // Main obtains an explicit human acknowledgement. It is not a success receipt.
  if (agent) executor.reconcile = (call) => ({ ...call, state: 'reviewed', evidence: 'manual-review' })
  executor.currentModel = currentModel && ((choice) => {
    const route = currentModel(choice)
    if (route?.tools && (process.env.FABER_WORKBENCH === '0' || process.env.FABER_AGENT === '0'))
      return { ...route, tools: false }
    return route
  })
  executor.planContext = (input, candidates, route) =>
    buildContext(input, candidates, {
      ...route,
      maxTurns: maxHistoryTurns,
      maxBytes: maxPromptBytes,
    })
  return new RuntimeHost(store, executor)
}
