import type { Draft } from '@faber/artifacts'

export type ExecutionResult = string | Draft
export interface Executor {
  readonly suggestions: readonly { name: string; description: string }[]
  execute(input: string, signal: AbortSignal): ExecutionResult | Promise<ExecutionResult>
}

export type Infer = (input: string, signal: AbortSignal) => Promise<string>
