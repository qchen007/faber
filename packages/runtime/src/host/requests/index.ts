import type {
  WorkCommand,
  BindDirectory,
  Repository,
  WorkDetail,
  StepResult,
  ChangeSet,
  StartOptions,
  Workspace,
  WorkspaceChange,
} from '../../domain'
import type { Executor } from '../../ports/executor'
import type { RecordEntry } from '../../ports/run-store'
import type { RunEvent } from '../../events'
import type { Revision } from '@faber/artifacts'

export type Submission =
  | { type: 'start'; sessionId: string; requestId: string; input: string; options?: StartOptions }
  | { type: 'retry'; taskId: string; requestId: string; selectionIds?: string[] }

export type HostRequest =
  | Submission
  | WorkCommand
  | BindDirectory
  | { type: 'exportRevision'; requestId: string; artifactId: string; revisionId: string }
  | { type: 'pause' | 'resume'; requestId: string; runId: string; expectedControlVersion: number }
  | { type: 'reconcileCall'; requestId: string; runId: string; callId: string }
  | { type: 'workspace'; change?: WorkspaceChange }
  | { type: 'conversation'; sessionId: string }
  | { type: 'search'; query: string }
  | { type: 'describe' | 'history' }
  | { type: 'read' | 'cancel'; runId: string }
  | { type: 'events'; runId: string; after: number }
  | { type: 'revisions'; artifactId: string }
  | { type: 'revise'; artifactId: string; baseRevisionId: string; content: string }

export type HostResult =
  | { kind: 'board'; binding?: Repository; entries: RecordEntry[] }
  | { kind: 'work'; entries: RecordEntry[]; detail: WorkDetail }
  | { kind: 'stepResult'; result: StepResult }
  | { kind: 'change'; change: ChangeSet }
  | { kind: 'description'; commands: Array<Executor['suggestions'][number]>; persistent: boolean }
  | { kind: 'workspace'; workspace: Workspace }
  | { kind: 'matches'; sessionIds: string[] }
  | { kind: 'history'; entries: RecordEntry[] }
  | { kind: 'entry'; entry: RecordEntry }
  | { kind: 'events'; events: RunEvent[] }
  | { kind: 'revisions'; revisions: Revision[] }
  | { kind: 'error'; code: 'NOT_FOUND' | 'CONFLICT'; message: string }

export function sameSubmission(
  previous: { entry: RecordEntry; operation: string; options?: StartOptions },
  command: Submission,
) {
  const { task } = previous.entry
  const coding = previous.entry.run.agent?.spec.mode === 'coding'
  if (coding || (command.type === 'start' && command.options?.mode === 'coding'))
    return (
      coding &&
      command.type === 'start' &&
      previous.operation === 'start' &&
      task.input === command.input &&
      task.sessionId === command.sessionId &&
      JSON.stringify(previous.options) === JSON.stringify(command.options)
    )
  if (previous.operation !== command.type) return false
  if (command.type === 'retry')
    return (
      task.taskId === command.taskId &&
      JSON.stringify(previous.options?.mode === 'agent' ? previous.options.selectionIds : undefined) ===
        JSON.stringify(command.selectionIds)
    )
  const original = previous.options
  if (previous.entry.run.agent?.spec.mode === 'export') return false
  if (command.options?.mode === 'agent' || original?.mode === 'agent') {
    if (
      original?.mode !== 'agent' ||
      command.options?.mode !== 'agent' ||
      original.patch !== command.options.patch ||
      original.check !== command.options.check ||
      original.deliverable !== command.options.deliverable ||
      !!original.allowPartial !== !!command.options.allowPartial ||
      JSON.stringify(original.selectionIds) !== JSON.stringify(command.options.selectionIds)
    )
      return false
  }
  return (
    task.input === command.input &&
    task.sessionId === command.sessionId &&
    original?.single === command.options?.single &&
    original?.initialProjectId === command.options?.initialProjectId &&
    original?.initialPreferences?.model === command.options?.initialPreferences?.model &&
    original?.initialPreferences?.contextEnabled === command.options?.initialPreferences?.contextEnabled &&
    original?.initialPreferences?.permission === command.options?.initialPreferences?.permission
  )
}
