import { z } from 'zod'
import { inputText } from '@faber/domain'

export const protocolCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('describe') }),
  z.strictObject({ type: z.literal('history') }),
  z.strictObject({ type: z.literal('start'), sessionId: z.uuid(), requestId: z.uuid(), input: inputText }),
  z.strictObject({ type: z.literal('retry'), taskId: z.uuid(), requestId: z.uuid() }),
  z.strictObject({ type: z.literal('read'), runId: z.uuid() }),
  z.strictObject({ type: z.literal('cancel'), runId: z.uuid() }),
  z.strictObject({ type: z.literal('events'), runId: z.uuid(), after: z.int().nonnegative() }),
])

export type ProtocolCommand = z.infer<typeof protocolCommand>
