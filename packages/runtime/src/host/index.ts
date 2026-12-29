import { isActive, type Task } from '../domain'
import { RunEvents } from '../events'
import { revise } from '@faber/artifacts'
import type { Executor } from '../ports/executor'
import { sameSubmission, type HostRequest, type HostResult, type Submission } from './requests'
import type { RunStore } from '../ports/run-store'
import { RunManager } from './runs/run-manager'
import { markInterrupted } from './recovery'

const missing = { kind: 'error', code: 'NOT_FOUND', message: '找不到对应的任务或运行。' } as const

export class RuntimeHost {
  private readonly manager: RunManager
  private readonly events = new RunEvents()
  readonly subscribe = this.events.subscribe.bind(this.events)

  constructor(
    private readonly store: RunStore,
    private readonly executor: Executor,
    timeoutMs = 120_000,
  ) {
    markInterrupted(store)
    this.manager = new RunManager(store, executor, timeoutMs, this.events)
  }

  request(command: HostRequest): HostResult {
    switch (command.type) {
      case 'describe':
        return { kind: 'description', commands: [...this.executor.suggestions], persistent: this.store.persistent }
      case 'history':
        return { kind: 'history', entries: this.store.history() }
      case 'start':
      case 'retry':
        return this.submit(command)
      case 'revisions':
      case 'revise': {
        const revisions = this.store.revisions(command.artifactId)
        const base = revisions.at(-1)
        if (!base) return { kind: 'error', code: 'NOT_FOUND', message: '找不到对应的草稿。' }
        if (command.type === 'revise') {
          if (command.baseRevisionId !== base.revisionId) {
            return { kind: 'error', code: 'CONFLICT', message: '草稿已更新，请重新打开后再编辑。' }
          }
          if (command.content !== base.content) {
            const next = revise(base, command.content)
            this.store.appendRevision(next)
            revisions.push(next)
          }
        }
        return { kind: 'revisions', revisions }
      }
      case 'read':
      case 'events':
      case 'cancel': {
        const entry = this.store.find(command.runId)
        if (!entry) return missing
        if (command.type === 'events') {
          return { kind: 'events', events: this.store.events(command.runId, command.after) }
        }
        if (command.type === 'cancel' && isActive(entry.run.status)) {
          entry.run = this.manager.cancel(entry.run)
        }
        return { kind: 'entry', entry }
      }
    }
  }

  private submit(command: Submission): HostResult {
    const previous = this.store.byRequest(command.requestId)
    if (previous) {
      if (!sameSubmission(previous, command)) {
        return { kind: 'error', code: 'CONFLICT', message: '同一请求标识不能用于不同操作。' }
      }
      return { kind: 'entry', entry: previous.entry }
    }

    let task: Task
    if (command.type === 'retry') {
      const latest = this.store.latest(command.taskId)
      if (!latest) return missing
      if (isActive(latest.run.status)) {
        return { kind: 'error', code: 'CONFLICT', message: '任务正在运行。' }
      }
      task = latest.task
    } else {
      task = { taskId: crypto.randomUUID(), sessionId: command.sessionId, input: command.input, createdAt: Date.now() }
    }
    const entry = this.manager.enqueue(task, command.requestId, command.type)
    return { kind: 'entry', entry }
  }
}
