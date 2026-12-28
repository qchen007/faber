import { z } from 'zod'
import { action } from './action'

export const commandSpec = z.strictObject({
  name: z.string().regex(/^\/[a-z-]+(?: [a-z-]+)*$/),
  description: z.string().min(1),
  action,
})

export type CommandSpec = z.infer<typeof commandSpec>
