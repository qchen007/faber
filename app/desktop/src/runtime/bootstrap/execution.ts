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
  const executor = desktopCommands(agent ? undefined : infer)
  if (agent)
    executor.agent = (input, ctx) =>
      agent(input, {
        ...ctx,
        text: infer && (() => infer(input, ctx.signal, ctx.run, ctx.prompt)),
      })
  // Main obtains an explicit human acknowledgement. It is not a success receipt.
  if (agent) executor.reconcile = (call) => ({ ...call, state: 'reviewed', evidence: 'manual-review' })
  executor.currentModel = currentModel
  executor.projectToolsEnabled = () => process.env.FABER_WORKBENCH !== '0' && process.env.FABER_AGENT !== '0'
  executor.planContext = (input, candidates, route) =>
    buildContext(input, candidates, {
      ...route,
      maxTurns: maxHistoryTurns,
      maxBytes: maxPromptBytes,
    })
  return new RuntimeHost(store, executor)
}
