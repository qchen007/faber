import { isActive, type Task } from '@faber/domain'
import { RunEvents } from '@faber/events'
import type { Ports } from '@faber/kernel'
import type { ProtocolCommand, Response } from '@faber/protocol'
import type { RunStore } from '../ports/run-store'
import { RunManager } from './runs/run-manager'
import { markInterrupted } from './recovery'

type Submission = Extract<ProtocolCommand, { type: 'start' | 'retry' }>
const missing = { kind: 'error', code: 'NOT_FOUND', message: '找不到对应的任务或运行。' } as const

export class RuntimeHost {
  private readonly manager: RunManager
  private readonly events = new RunEvents()
  readonly subscribe = this.events.subscribe.bind(this.events)

  constructor(
    private readonly store: RunStore,
    private readonly ports: Ports,
    timeoutMs = 120_000,
  ) {
    markInterrupted(store)
    this.manager = new RunManager(store, ports, timeoutMs, this.events)
  }

  request(command: ProtocolCommand): Response {
    switch (command.type) {
      case 'describe':
        return { kind: 'description', commands: [...this.ports.commands.suggestions], persistent: this.store.persistent }
      case 'history':
        return { kind: 'history', entries: this.store.history() }
      case 'start':
      case 'retry':
        return this.submit(command)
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

  private submit(command: Submission): Response {
    const previous = this.store.byRequest(command.requestId)
    if (previous) {
      const { task } = previous.entry
      const same = command.type === 'start'
        ? task.input === command.input && task.sessionId === command.sessionId
        : task.taskId === command.taskId
      if (previous.operation !== command.type || !same) {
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
