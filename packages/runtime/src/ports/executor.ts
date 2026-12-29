import type { Draft } from '@faber/artifacts'
import type { ModelRef, Run } from '../domain'

export type ExecutionResult = string | Draft
export interface Executor {
  readonly suggestions: readonly { name: string; description: string }[]
  currentModel?(): ModelRef | undefined
  execute(input: string, signal: AbortSignal, run?: Run): ExecutionResult | Promise<ExecutionResult>
}

export type Infer = (input: string, signal: AbortSignal, run?: Run) => Promise<string>
