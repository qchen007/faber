import { z } from 'zod'
import { agentRun } from './agent-run'
import { modelRef } from '../models'

export const runStatus = z.enum(['queued', 'running', 'completed', 'failed', 'cancelled', 'interrupted'])
export type RunStatus = z.infer<typeof runStatus>
export const maxHistoryTurns = 64
export const maxPromptBytes = 512 * 1024
export const runContext = z.strictObject({
  version: z.literal(1),
  mode: z.enum(['history', 'single']),
  afterTaskId: z.uuid().optional(),
  afterRunId: z.uuid().optional(),
  sourceRunIds: z.array(z.uuid()).max(maxHistoryTurns),
  codingHistory: z.literal(true).optional(),
  estimatedTokens: z.int().positive(),
  contextWindow: z.int().positive(),
  truncated: z.boolean(),
})
export type RunContext = z.infer<typeof runContext>

export const run = z.strictObject({
  runId: z.uuid(),
  agent: agentRun.optional(),
  model: modelRef.optional(),
  context: runContext.optional(),
  taskId: z.uuid(),
  status: runStatus,
  text: z.string(),
  sequence: z.int().positive(),
  updatedAt: z.int(),
})
export type Run = z.infer<typeof run>

const transitions: Record<RunStatus, readonly RunStatus[]> = {
  queued: ['running', 'failed', 'cancelled', 'interrupted'],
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
  return {
    ...current,
    ...(current.agent &&
      status !== 'running' && {
        agent: {
          ...current.agent,
          phase: 'closed' as const,
          controlVersion: current.agent.controlVersion + 1,
          detail: status === 'completed' ? current.agent.detail : text.slice(0, 500),
          approvalId: undefined,
        },
      }),
    status,
    text,
    sequence: current.sequence + 1,
    updatedAt: Date.now(),
  }
}
