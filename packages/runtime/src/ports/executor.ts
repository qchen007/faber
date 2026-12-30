import type { Draft } from '@faber/artifacts'
import type { ModelRoute, Run, RunContext } from '../domain'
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
export interface Executor {
  readonly suggestions: readonly { name: string; description: string }[]
  currentModel?(choice: string): ModelRoute | undefined
  planContext?(input: string, candidates: Iterable<ContextTurn>, route: ModelRoute): ContextPlan | undefined
  execute(input: string, signal: AbortSignal, run?: Run, prompt?: PromptHistory): ExecutionResult | Promise<ExecutionResult>
}

export type Infer = (input: string, signal: AbortSignal, run?: Run, prompt?: PromptHistory) => Promise<string>
