import { z } from 'zod'

export const action = z.strictObject({
  type: z.enum(['handler', 'skill', 'tool', 'agent', 'workflow']),
  target: z.string().min(1),
})

export type Action = z.infer<typeof action>

export function capabilityId({ type, target }: Action) {
  return type + ':' + target
}
