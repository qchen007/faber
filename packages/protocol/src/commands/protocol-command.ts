import { z } from 'zod'
import { workCommands, inputText, startOptions, workspaceChange } from '@faber/runtime/domain'
import { agentCommands } from './agent'
import { content } from '@faber/artifacts'

export const protocolCommand = z.discriminatedUnion('type', [
  ...agentCommands,
  ...workCommands,
  z.strictObject({ type: z.literal('describe') }),
  z.strictObject({ type: z.literal('history') }),
  z.strictObject({ type: z.literal('workspace'), change: workspaceChange.optional() }),
  z.strictObject({ type: z.literal('conversation'), sessionId: z.uuid() }),
  z.strictObject({ type: z.literal('search'), query: z.string().trim().min(1).max(200) }),
  z.strictObject({
    type: z.literal('start'),
    sessionId: z.uuid(),
    requestId: z.uuid(),
    input: inputText,
    options: startOptions.optional(),
  }),
  z.strictObject({
    type: z.literal('retry'),
    taskId: z.uuid(),
    requestId: z.uuid(),
    selectionIds: z
      .array(z.uuid())
      .max(8)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
  }),
  z.strictObject({ type: z.literal('revisions'), artifactId: z.uuid() }),
  z.strictObject({ type: z.literal('revise'), artifactId: z.uuid(), baseRevisionId: z.uuid(), content }),
  z.strictObject({ type: z.literal('read'), runId: z.uuid() }),
  z.strictObject({ type: z.literal('cancel'), runId: z.uuid() }),
  z.strictObject({ type: z.literal('events'), runId: z.uuid(), after: z.int().nonnegative() }),
])

export type ProtocolCommand = z.infer<typeof protocolCommand>
