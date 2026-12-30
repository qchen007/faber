import type { Revision, RevisionStore } from '@faber/artifacts'
import type { Chat, Task, Run, Workspace, WorkspaceChange, Schedule, StartOptions } from '../domain'
import type { RunEvent } from '../events'

export interface RecordEntry {
  task: Task
  run: Run
  artifactId?: string
}

export interface RunStore extends RevisionStore {
  readonly persistent: boolean
  insert(entry: RecordEntry, requestId: string, operation: 'start' | 'retry', slot?: string, options?: StartOptions): void
  update(run: Run, initial?: Revision): void
  find(runId: string): RecordEntry | undefined
  byRequest(requestId: string): { entry: RecordEntry; operation: string; options?: StartOptions } | undefined
  chatState(sessionId: string): Pick<Chat, 'preferences' | 'contextStartTaskId'> | undefined
  hasActivePrompt(sessionId: string): boolean
  contextTurns(sessionId: string, afterTaskId?: string): Iterable<ContextTurn>
  latest(taskId: string): RecordEntry | undefined
  history(): RecordEntry[]
  conversation(sessionId: string): RecordEntry[]
  workspace(change?: WorkspaceChange): Workspace
  search(query: string): string[]
  schedules(): (Schedule & { lastSlot: string | null })[]
  unfinished(): RecordEntry[]
  events(runId: string, after: number): RunEvent[]
}

export interface ContextTurn {
  runId: string
  user: string
  assistant: string
}
