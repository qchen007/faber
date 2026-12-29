import { z } from 'zod'
import { modelRef } from '../models'

export const runStatus = z.enum(['queued', 'running', 'completed', 'failed', 'cancelled', 'interrupted'])
export type RunStatus = z.infer<typeof runStatus>

export const run = z.strictObject({
  runId: z.uuid(),
  model: modelRef.optional(),
  taskId: z.uuid(),
  status: runStatus,
  text: z.string(),
  sequence: z.int().positive(),
  updatedAt: z.int(),
})
export type Run = z.infer<typeof run>

const transitions: Record<RunStatus, readonly RunStatus[]> = {
  queued: ['running', 'cancelled', 'interrupted'],
  running: ['completed', 'failed', 'cancelled', 'interrupted'],
  completed: [],
  failed: [],
  cancelled: [],
  interrupted: [],
}

export function isActive(status: RunStatus) {
  return transitions[status].length > 0
}

export function transition(current: Run, status: RunStatus, text = ''): Run {
  if (!transitions[current.status].includes(status)) {
    throw new Error('非法运行状态变更 ' + current.status + ' → ' + status)
  }
  return { ...current, status, text, sequence: current.sequence + 1, updatedAt: Date.now() }
}
