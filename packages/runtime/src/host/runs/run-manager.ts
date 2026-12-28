import { transition, UserError, type Run, type Task } from '@faber/domain'
import { runTurn, type Ports } from '@faber/kernel'
import type { RunEvents } from '@faber/events'
import type { RecordEntry, RunStore } from '../../ports/run-store'

export class RunManager {
  private readonly active = new Map<string, AbortController>()

  constructor(
    private readonly store: RunStore,
    private readonly ports: Ports,
    private readonly timeoutMs: number,
    private readonly events: RunEvents,
  ) {}

  enqueue(task: Task, requestId: string, operation: 'start' | 'retry') {
    const run: Run = {
      runId: crypto.randomUUID(), taskId: task.taskId, status: 'queued',
      sequence: 1, text: '', updatedAt: Date.now(),
    }
    const entry = { task, run }
    this.store.insert(entry, requestId, operation)
    this.events.publish(run)
    queueMicrotask(() => {
      void this.execute(entry).catch(error => console.error('运行状态写入失败', error))
    })
    return entry
  }

  cancel(run: Run) {
    return this.stop(run, 'cancelled', '已取消运行。')
  }

  private stop(run: Run, status: 'cancelled' | 'failed', message: string) {
    const next = transition(run, status, message)
    this.store.update(next)
    this.active.get(run.runId)?.abort()
    this.active.delete(run.runId)
    this.events.publish(next)
    return next
  }

  private async execute({ task, run }: RecordEntry) {
    if (this.store.find(run.runId)?.run.status !== 'queued') return
    const running = transition(run, 'running')
    this.store.update(running)
    const controller = new AbortController()
    this.active.set(run.runId, controller)
    const timer = setTimeout(() => {
      if (!controller.signal.aborted) this.stop(running, 'failed', '任务已超过运行时限。')
    }, this.timeoutMs)
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    this.events.publish(running)

    let result: Run
    try {
      const output = await runTurn(task, this.ports, controller.signal)
      result = transition(running, 'completed', output)
    } catch (error) {
      result = transition(running, 'failed', error instanceof UserError ? error.message : '任务执行失败。')
    } finally {
      clearTimeout(timer)
      this.active.delete(run.runId)
    }
    // Cancellation can win while a provider is still resolving.
    if (!controller.signal.aborted) {
      this.store.update(result)
      this.events.publish(result)
    }
  }
}
