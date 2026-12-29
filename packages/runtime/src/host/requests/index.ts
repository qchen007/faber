import type { Workspace, WorkspaceChange } from '../../domain'
import type { Executor } from '../../ports/executor'
import type { RecordEntry } from '../../ports/run-store'
import type { RunEvent } from '../../events'
import type { Revision } from '@faber/artifacts'

export type Submission =
  | { type: 'start'; sessionId: string; requestId: string; input: string }
  | { type: 'retry'; taskId: string; requestId: string }

export type HostRequest = Submission
  | { type: 'workspace'; change?: WorkspaceChange }
  | { type: 'conversation'; sessionId: string }
  | { type: 'search'; query: string }
  | { type: 'describe' | 'history' }
  | { type: 'read' | 'cancel'; runId: string }
  | { type: 'events'; runId: string; after: number }
  | { type: 'revisions'; artifactId: string }
  | { type: 'revise'; artifactId: string; baseRevisionId: string; content: string }

export type HostResult =
  | { kind: 'description'; commands: Array<Executor['suggestions'][number]>; persistent: boolean }
  | { kind: 'workspace'; workspace: Workspace }
  | { kind: 'matches'; sessionIds: string[] }
  | { kind: 'history'; entries: RecordEntry[] }
  | { kind: 'entry'; entry: RecordEntry }
  | { kind: 'events'; events: RunEvent[] }
  | { kind: 'revisions'; revisions: Revision[] }
  | { kind: 'error'; code: 'NOT_FOUND' | 'CONFLICT'; message: string }

export function sameSubmission(previous: { entry: RecordEntry; operation: string }, command: Submission) {
  const { task } = previous.entry
  if (previous.operation !== command.type) return false
  return command.type === 'start'
    ? task.input === command.input && task.sessionId === command.sessionId
    : task.taskId === command.taskId
}
