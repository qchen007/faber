import { z } from 'zod'
import { exportRef } from '@faber/runtime/domain'

const control = { requestId: z.uuid(), runId: z.uuid(), expectedControlVersion: z.int().nonnegative() }
export const agentCommands = [
  exportRef.extend({ type: z.literal('exportRevision'), requestId: z.uuid() }),
  z.strictObject({ type: z.literal('pause'), ...control }),
  z.strictObject({ type: z.literal('resume'), ...control }),
  z.strictObject({
    type: z.literal('reconcileCall'),
    requestId: z.uuid(),
    runId: z.uuid(),
    callId: z.uuid(),
  }),
] as const
