import type { Task, Run } from '@faber/domain'
import type { RunEvent } from '@faber/events'

export interface RecordEntry {
  task: Task
  run: Run
}

export interface RunStore {
  readonly persistent: boolean
  insert(entry: RecordEntry, requestId: string, operation: 'start' | 'retry'): void
  update(run: Run): void
  find(runId: string): RecordEntry | undefined
  byRequest(requestId: string): { entry: RecordEntry; operation: string } | undefined
  latest(taskId: string): RecordEntry | undefined
  history(): RecordEntry[]
  unfinished(): RecordEntry[]
  events(runId: string, after: number): RunEvent[]
}
