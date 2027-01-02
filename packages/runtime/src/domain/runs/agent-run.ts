import { bindingRef, type WorkStep } from '../workspace'
import { z } from 'zod'

export const exportRef = z.strictObject({ artifactId: z.uuid(), revisionId: z.uuid() })
export const agentOptions = z.strictObject({
  selectionIds: z
    .array(z.uuid())
    .max(8)
    .refine((ids) => new Set(ids).size === ids.length),
  deliverable: z.enum(['answer', 'document']),
  allowPartial: z.boolean().optional(),
})
export type AgentOptions = z.infer<typeof agentOptions>
export const agentProgress = z.strictObject({
  phase: z.enum([
    'planning',
    'preparing',
    'generating',
    'classifying',
    'tools',
    'joining',
    'verifying',
    'paused',
    'closed',
  ]),
  turn: z.int().nonnegative(),
  controlVersion: z.int().nonnegative(),
  tokens: z.int().nonnegative(),
  tools: z.int().nonnegative(),
  detail: z.string().max(500),
  callId: z.uuid().optional(),
  approvalId: z.uuid().optional(),
  outcome: z.enum(['complete', 'partial', 'unknown', 'reviewed']).optional(),
})
export const permission = z.enum(['read', 'project', 'full'])
export const agentRun = agentProgress.extend({
  permission: permission.optional(),
  spec: agentOptions.extend({
    binding: bindingRef.optional(),
    export: exportRef.optional(),
    tools: z.boolean(),
  }),
  hasEffects: z.boolean().optional(),
  deadlineAt: z.int(),
})
export type AgentRun = z.infer<typeof agentRun>
export type Progress = Partial<z.infer<typeof agentProgress>>
export type CallState =
  | 'proposed'
  | 'awaitingApproval'
  | 'authorized'
  | 'dispatchCommitted'
  | 'reviewed'
  | 'succeeded'
  | 'failed'
  | 'notExecuted'
  | 'unknown'
  | 'rejected'
  | 'voided'

// These fields stay in the Host. Only the safe progress projection crosses the public bridge.
export interface ActionRecord {
  callId: string
  key: string
  operation: string
  digest: string
  target: string
  state: CallState
  approvalId?: string
  expiresAt?: number
  dispatchId?: string
  evidence?: string
}
export const modelOutput = z.strictObject({
  text: z.string().max(64_000),
  reasoned: z.boolean(),
  reasoning: z.string().max(64_000).optional(),
})

export interface StepRecord {
  modelOutput?: z.infer<typeof modelOutput>
  workspaceStep?: WorkStep
  control?: { type: 'pause' | 'resume'; requestId: string; expectedControlVersion: number }
  action?: ActionRecord
  manifest?: { version: number; digest: string; sources: string[]; reserved: number }
  usage?: { callId: string; tokens: number }
  checkpoint?: { closed: boolean; callIds: string[] }
}
