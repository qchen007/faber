import { agentProgress, modelOutput, run, workActivity } from '../domain'
import type { z } from 'zod'

// Each run has its own contiguous cursor. Reading events never executes actions.
export const runEvent = run
  .pick({ runId: true, sequence: true, status: true, updatedAt: true })
  .extend({ progress: agentProgress.optional(), activity: workActivity.optional(), modelOutput: modelOutput.optional() })
export type RunEvent = z.infer<typeof runEvent>

export type Listener = (event: RunEvent) => void

export class RunEvents {
  private readonly listeners = new Set<Listener>()

  subscribe(listener: Listener) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  publish(value: RunEvent) {
    const { runId, sequence, status, updatedAt } = value
    const progress = projectProgress(value)
    // A failed observer must not change the result of a committed operation.
    for (const notify of this.listeners) {
      try {
        notify({ runId, sequence, status, updatedAt, ...(progress && { progress }) })
      } catch (error) {
        console.error('运行事件通知失败', error)
      }
    }
  }
}
export function projectProgress(value: RunEvent) {
  if ('agent' in value && value.agent) return agentProgress.strip().parse(value.agent)
  return value.progress
}
