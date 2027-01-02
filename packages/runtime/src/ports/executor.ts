import type { Draft, Revision } from '@faber/artifacts'
import type { ActionRecord, Progress, StepRecord, ModelRoute, Run, RunContext } from '../domain'
import type { ContextTurn } from './run-store'

export interface PromptHistory {
  sessionId: string
  history: { user: string; assistant: string }[]
}

export interface ContextPlan {
  history: PromptHistory['history']
  snapshot: Pick<RunContext, 'estimatedTokens' | 'contextWindow' | 'truncated' | 'sourceRunIds'>
}

export type ExecutionResult = string | Draft
export interface AgentExecution {
  run: Run
  prompt: PromptHistory
  signal: AbortSignal
  report(progress: Progress, record?: StepRecord): void
  ready(): Promise<void>
  controlVersion(): number
  text?: () => Promise<string>
  outputTokens?: number
  revision?: Revision
}
export interface Executor {
  agent?(input: string, execution: AgentExecution): Promise<ExecutionResult>
  reconcile?(call: ActionRecord): ActionRecord
  readonly suggestions: readonly { name: string; description: string }[]
  projectToolsEnabled?(): boolean
  currentModel?(choice: string): ModelRoute | undefined
  planContext?(input: string, candidates: Iterable<ContextTurn>, route: ModelRoute): ContextPlan | undefined
  execute(
    input: string,
    signal: AbortSignal,
    run?: Run,
    prompt?: PromptHistory,
  ): ExecutionResult | Promise<ExecutionResult>
}

export type Infer = (input: string, signal: AbortSignal, run?: Run, prompt?: PromptHistory) => Promise<string>
