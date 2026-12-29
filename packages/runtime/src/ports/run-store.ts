import type { Revision, RevisionStore } from '@faber/artifacts'
import type { Task, Run } from '../domain'
import type { RunEvent } from '../events'

export interface RecordEntry {
  task: Task
  run: Run
  artifactId?: string
}

export interface RunStore extends RevisionStore {
  readonly persistent: boolean
  insert(entry: RecordEntry, requestId: string, operation: 'start' | 'retry'): void
  update(run: Run, initial?: Revision): void
  find(runId: string): RecordEntry | undefined
  byRequest(requestId: string): { entry: RecordEntry; operation: string } | undefined
  latest(taskId: string): RecordEntry | undefined
  history(): RecordEntry[]
  unfinished(): RecordEntry[]
  events(runId: string, after: number): RunEvent[]
}
